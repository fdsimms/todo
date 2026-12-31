// The food log's entry sheet: pick a food, a box of one or a cooked dish, say
// how much, and save it as a helping. One component of ~1,900 lines, so grep a
// landmark rather than reading it start to finish:
//
//   ==== <name> ====        the section banners through the logic half
//   makeStyles              styles, at the bottom
//
// The refusals are the design and they are argued in the doc comment below:
// nothing is offered that has no panel, and no amount is logged that cannot be
// measured against one. See also `foodLog.ts` for the scaling and
// `docs/arch/health-data.md` for why a wrong figure here is expensive.
import React, { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import type { RecipePhoto } from '../utils/recipePhoto';
import { FactLines, FactRow } from './FactLines';
import { captureModes, type CaptureMode } from '../utils/foodCapture';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SheetModal } from './SheetModal';
import { LimitImpactLines } from './LimitImpactLines';
import { useLimitImpact } from '../hooks/useLimitImpact';
import { useWeighIn } from '../hooks/useWeighIn';
import { CookwareWeighIn } from './CookwareWeighIn';
import { plainGramsReading } from '../utils/cookware';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useNavigation } from '@react-navigation/native';
import { useStoreWhileOpen } from '../hooks/useStoreWhileOpen';
import { useColors } from '../theme/ThemeContext';
import { border, font, fontWeight, iconSize, interaction, radius, spacing, type Colors } from '../theme';
import { fieldLabel } from '../theme/textStyles';
import { NUTRIENT_KEYS, MEAL_SLOT_LABELS, isPortionBox, type FoodLogEntry, type FoodNutrition, type GroceryItem, type ItemProduct, type ItemSubLink, type Leftover, type NutrientKey, type MealSlot, type Recipe, type SavedMeal, type SavedMealItem } from '../types';
import { itemFromPick } from '../utils/savedMealReview';
import { useGroceryStore } from '../store/useGroceryStore';
import { useRecipeStore } from '../store/useRecipeStore';
import { useFoodLogStore, type FoodLogDraft } from '../store/useFoodLogStore';
import { subDays } from 'date-fns/subDays';
import { addCustomPortion, catalogPanelWrite, nutritionFor } from '../utils/foodNutrition';
import { foodListEmptyNote } from '../utils/foodListEmptyNote';
import { parseGroceryInput } from '../utils/groceryParse';
import {
  amountExample,
  amountHint,
  servingMeaning,
  combineFoodNutrition,
  composeFoodAmount,
  describeFoodLogEntry,
  foodLogEntryEdit,
  foodUnitOptionsFor,
  type FoodUnitOption,
  helpingNutrition,
  isDescriptionDraft,
  isNutrientUnitOption,
  keptDatabasePanel,
  panelToKeep,
  wholeEstimate,
  type EstimateAmountPatch,
  parseFoodAmount,
  convertAmountNumber,
  foodSearchKeys,
  typedGrams,
  largeAmountWarning,
  recallAmount,
  describeRecalledAmount,
  recipeHelpingNutrition,
  savedMealCalories,
  savedMealsMatching,
  scalePanelToAmount,
} from '../utils/foodLog';
import { cookedDishGrams, mealHelping, servingGrams, weighedHelping } from '../utils/mealLog';
import { UNANSWERED } from '../utils/itemEither';
import { askedRecipeLines } from '../utils/askedRecipeLines';
import { perServing, recipeNutrition, recipesWithoutFigures, type NutritionLine } from '../utils/recipeNutrition';
import { standingSwapMap } from '../utils/standingSwaps';
import { describeProduct, describeProductOfItem } from '../utils/groceryProduct';
import { isNonFoodAisle } from '../utils/groceryAisles';
import { groceryNameKey } from '../utils/groceryParse';
import { dayKeyOf, getCurrentDayStart, getLogicalDayKey } from '../utils/dateUtils';
import { plannedMealForLog } from '../utils/plannedMealForLog';
import { useSettingsStore } from '../store/useSettingsStore';
import { useLeftoverStore } from '../store/useLeftoverStore';
import { leftoverFacts, liveLeftovers } from '../utils/leftovers';
import { containerFigures, fridgeMatches, type ContainerFigures } from '../utils/leftoverFigures';
import { featureShown } from '../utils/simpleMode';
import {
  foodLastAmounts,
  foodLogRecency,
  helpingAgain,
  rankByRecency,
  recentUnlinkedHelpings,
  usualForSlot,
  sameMealYesterday,
  entriesCalories,
  usualSavedMeals,
} from '../utils/foodLogRecents';
import { haptics } from '../utils/haptics';
import { hasChoices } from '../utils/savedMealChoice';
import type { PantryReviewAnswer } from '../utils/pantryReview';
import { PantryAnswerField } from './PantryAnswerField';
import { PanelCheckNote } from './PanelCheckNote';
import { HoldFromHealthRow } from './HoldFromHealthRow';
import { weighableLine, type LineWeighing } from '../utils/ingredientGrams';
import { useAmountOperators } from '../hooks/useAmountOperators';
import { useKeyboardInsetScroll } from '../hooks/useKeyboardInsetScroll';
import { useKeyboardHeight } from '../hooks/useKeyboardHeight';
import { CatalogLinkPicker } from './CatalogLinkPicker';
import { EmptyNote } from './EmptyNote';
import { InlineAction } from './InlineAction';
import { PieceWeightRow } from './PieceWeightRow';
import { PIECE_LABEL } from '../utils/pieceWeight';
import { Skeleton } from './Skeleton';
import { GhostFoodRows } from './SkeletonRows';
import { GlassLayer, glassSupported } from './GlassLayer';
import { NutritionPanelSheet } from './NutritionPanelSheet';
import { LabelSubjectSheet, type LabelSubject } from './LabelSubjectSheet';
import { FoodCameraSheet } from './FoodCameraSheet';
import { PressableScale } from './PressableScale';
import { navigateToFoodSearchSettings } from './NutritionSearchSheet';
import { EstimatePanel, type EstimateLogAction } from './EstimatePanel';
import type { PendingEstimate } from '../utils/estimateQueue';
import { useFoodDatabaseSearch } from '../hooks/useFoodDatabaseSearch';
import type { RankedFood } from '../utils/foodSearchMatch';
import { confirmDiscard } from '../utils/confirmDiscard';
import { changedList } from '../utils/editorChangeSummary';
import { confirmLargeAmount } from '../utils/confirmLargeAmount';
import { EstimateAmountSheet } from './EstimateAmountSheet';
import { ContainerShareSheet } from './ContainerShareSheet';
import { useSheetSubject } from '../hooks/useSheetSubject';
import { NumberPadAccessory, NUMBER_PAD_ACCESSORY_ID } from './NumberPadAccessory';
import { SegmentedControl, type SegmentOption } from './SegmentedControl';
import { MealPickerRow } from './MealPickerRow';
import { MealPillRow } from './MealPillRow';
import { CountStepper } from './CountStepper';
import { Toggle } from './Toggle';
import { NameSheet, type NameRequest } from './NameSheet';
import {
  DRINK_PRESETS,
  DRINK_STEP,
  MAX_ENTRY_DRINKS,
  alcoholGramsOf,
  describeAlcoholGrams,
  drinksFromGrams,
  gramsFromDrinks,
  presetForDrinks,
  suggestDrinksForName,
  withAlcoholG,
} from '../utils/alcohol';
import { SheetHeaderButton } from './SheetHeaderButton';
import { useFilterField } from '../hooks/useFilterField';
import { FieldClearButton } from './FieldClearButton';
import { TextField } from './TextField';
import { OTHER_UNIT_KEY, UnitMenuChip } from './UnitMenuChip';
import { ChoiceMenuChip } from './ChoiceMenuChip';
import { HelpText } from './HelpText';
import { holdOnLog } from '../utils/foodHold';
import { CheckInFields } from './CheckInFields';
import { allowCheckInNotification, startCheckIn } from '../utils/checkInRecording';
import { defaultWaitMinutes } from '../utils/checkIns';
import { BUTTON_LABEL } from '../copy/shared';
import {
  describedGrams,
  descriptionClauses,
  helpingAtTypedWeight,
  typedEstimateFactor,
  type RecalledHelping,
} from '../utils/foodRecall';
import { HoverTouchable } from './HoverTouchable';
import { factLines } from '../utils/factLines';

/**
 * Writing down something eaten.
 *
 * **It logs only what it can measure.** Every candidate here already has a
 * nutrition panel, and the amount has to resolve against that panel's own
 * portion table before Save will do anything. A guessed helping is a wrong
 * calorie count with nothing on screen to say so, and these figures are what a
 * day's totals are built from. `scalePanelToAmount` states the three ways an
 * amount fails to resolve.
 *
 * **A dish is offered per serving and a food by its own amount**, because those
 * are the two questions that have answers. "How much of this lasagne did you
 * eat" is answerable in servings and not in grams; "how much milk" is the other
 * way round.
 *
 * **Unless the dish has been weighed, and then grams is the better question.**
 * `Recipe.cookedWeightG` is what the whole finished dish came to, so a plate
 * weighed against it is the fraction that was eaten — no servings count and no
 * assumption that the dish was divided evenly. A weighed dish opens on grams
 * and offers servings beside it; a dish nobody has weighed is offered in
 * servings as before, and one with neither a servings count nor a weight is
 * not offered at all rather than counted as one helping.
 *
 * **Nothing is written until Save**, so the swipe-down is guarded. What it
 * would otherwise lose is a picked food and a typed amount.
 *
 * **A refused amount can be weighed on the spot, which writes back to the
 * food itself, not just this entry.** When the typed amount names a unit
 * ("1 cup") the food's own portion table doesn't have, offering to weigh it
 * is cheaper than telling someone to go find a different way to say the same
 * thing they just measured. The offer is `weighableLine`'s to make rather
 * than this file's, and it is verified rather than inferred from the shape of
 * the amount: several of the ways `scalePanelToAmount` refuses are ones a
 * portion row cannot fix, and offering there costs a trip to the scale and
 * settles nothing. What's recorded is `{ unit, grams }`, exactly the
 * shape `FoodPortion` already holds — `addCustomPortion` (`foodNutrition.ts`)
 * appends it with `custom: true`, and it's written through `setItemNutrition`/
 * `setProductNutrition` so it's there the next time this food is logged, not
 * just for this entry.
 *
 * **A dish can carry lines nothing will ever fix for it.** "1 baguette,
 * warmed, for serving" has no amount to weigh and no figures to correct —
 * `recipeNutrition.ts`'s rollup already leaves it out, and `RecipeNutritionSheet`
 * has nothing to offer it either, because there is no single right answer to
 * write down once. What varies is how much of it this particular plate had,
 * which is a fact about this entry, not about the recipe — so it's asked for
 * here instead, per line, every time the dish is logged, and answering is
 * always optional. `combineFoodNutrition` folds whichever lines got an answer
 * into the dish's own figures; the rest are left out exactly as the recipe
 * page already leaves them out.
 *
 * **Correcting an entry is this same sheet, reopened on it** (`editing`), and
 * that is the whole reason a wrong portion is no longer a delete and a retype.
 * A second, smaller editor was the alternative and would have had to grow its
 * own amount field, its own portion hints and its own refusal copy, and could
 * offer neither the weigh-it rescue above nor a dish's varying lines — which
 * is the drift `InlineAction` and `RuleListSheet` exist to undo, one sheet up.
 * Reopening here also means a corrected amount is measured by the code that
 * measured the original, rather than multiplied out of figures that are
 * already one helping's worth. `foodLogEntryEdit` decides which entries can
 * come back at all and what their amount field opens on.
 *
 * **A food with no row is offered again as the helping it was** (#2914). The
 * list can only offer rows, so an estimate or a database food nobody filed
 * was a second request or a second search every time it was eaten. The ones
 * logged lately sit above the list (`recentUnlinkedHelpings`) and log on the
 * tap as Duplicate does, the same figures under the same claim. That keeps the
 * rule above rather than bending it: nothing is measured, because nothing new
 * is being said about how much.
 */

interface Props {
  visible: boolean;
  /** Which meal it lands in, chosen by the section the add came from. */
  slot: MealSlot | null;
  /**
   * An existing entry to correct rather than a new one to write.
   *
   * The sheet opens on that entry's own food, with its amount and its meal
   * already in the fields, and Save patches the row through `reviseEntry`
   * instead of inserting one. The row keeps its id, so its place in the day
   * and the meal plan square it points back at both survive the correction.
   *
   * A caller offers this only for an entry `foodLogEntryEdit` accepts. A food
   * a database answered and nobody filed has no row on the list, so it reopens
   * on the panel it kept (`FoodLogEntry.sourcePanel`), built into a candidate
   * the way a fresh database pick is. The one case that still opens unseeded
   * is a food whose catalog row or recipe has since been deleted: the list has
   * nothing to pick, so the search field opens on the entry's own name and
   * whatever is chosen replaces it. That is the honest answer for a food the
   * app no longer has.
   */
  editing?: FoodLogEntry | null;
  /** The logical day being logged, so a backdated entry lands where it is shown. */
  at: Date;
  /**
   * The search field's starting text, for a caller that already knows what
   * this entry is probably about — `LogMealEntrySheet`, opening on a meal
   * plan entry's own name so finding it is a tap rather than a retype.
   * Ordinary text, not a pick: it filters `candidates` exactly as if it had
   * been typed, and nothing is chosen until a row is tapped.
   */
  initialQuery?: string;
  /**
   * The planned meal this entry is logging, carried onto whatever gets
   * saved. Omitted
   * (or null) for every other caller, which is why `FoodLogDraft`'s field
   * defaults to null rather than this prop defaulting to it: a screen simply
   * adding an entry has no meal plan row to point back at.
   */
  mealPlanEntryId?: string | null;
  /**
   * A meal queued while offline, opened on its saved estimate to be refined
   * (`PendingEstimatesCard`'s Refine). The sheet opens with the estimate panel
   * already up on that estimate, so a caller also passes the meal's own `slot`,
   * `at`, `mealPlanEntryId` and `initialQuery` (its description). Logging it
   * removes the queued row; dismissing the panel drops the review and leaves
   * the row where it was.
   */
  reviewing?: PendingEstimate | null;
  /**
   * Whether "Add another" may keep this sheet open after a save instead of
   * closing it, for a caller with an open-ended run of foods to log rather
   * than one thing to log and be done.
   *
   * Only the plain "add a food" mount sets this. `LogMealEntrySheet` answers
   * one particular planned meal (`mealPlanEntryId`/`initialQuery` name it),
   * and closing once that's logged is the point, the same reasoning
   * `QuickAddModal` gives for gating its own burst mode off a seeded sheet.
   * Ignored whenever `editing` is set, regardless of what a caller passes: a
   * correction is never a burst of one.
   */
  allowBurst?: boolean;
  onClose: () => void;
  /**
   * Whether the Estimate button is offered: describing the meal instead of
   * finding it, estimated by a model in a panel inside this sheet
   * (`EstimatePanel`). Left off by a caller that has nowhere to send that (no
   * API key, no on-device engine), the same gate `FoodLogScreen`'s own sparkles
   * action uses, read by the caller instead of duplicated here.
   *
   * **It reads whatever is in the search field**, so a food the search came up
   * empty on is estimated from the words already typed. This is the one route
   * by which a composed or homemade thing gets logged at all: a grilled cheese
   * with mozzarella is in no barcode source and no food database.
   */
  canEstimate?: boolean;
  /**
   * Opens the barcode scanner, handing off to `ScanToLogFlow` — the third way
   * in, beside searching and describing. Omitted by a caller with nowhere to
   * send it, same split `canEstimate` draws.
   *
   * It is here rather than only on the screen's header because a packaged food
   * is most often reached for *after* the search has come up empty: the sheet
   * is open, the packet is in hand, and cancelling out to find a header button
   * is the step this removes.
   *
   * Called with the barcode when the food log's own camera read one, so the
   * scanner opens on its lookup; with nothing, it opens empty and scans live.
   */
  onScan?: (code?: string) => void;
  /**
   * Photographs the nutrition panel of a packaged food that has no barcode
   * entry, handing off to `ScanToLogFlow`'s label panel with the name to file
   * it under. Takes the name from the search field, or asks for one when the
   * field is empty, since the figures are saved against a catalog row and a
   * row needs a name. Omitted by a caller with nowhere to send it, same split
   * `onScan` draws.
   */
  onPhotographLabel?: (subject: LabelSubject) => void;
  /**
   * Opens the saved-meals list — the fourth way in, beside searching,
   * describing and scanning. Logs several entries at once rather than one,
   * so unlike the other three it never hands control back to this sheet: the
   * caller closes this one and opens `SavedMealsSheet` in its place, same
   * split `onScan` already draws. Omitted by a caller with
   * nowhere to send it, or nothing yet saved to offer.
   */
  onSavedMeal?: () => void;
  /**
   * The saved meals, so a name typed in the search finds them beside the foods
   * (`savedMealsMatching`). A row's body opens the meal for changes through
   * `onPickSavedMeal`, and its plus logs it as saved through `onLogSavedMeal`,
   * the same split an earlier helping's row draws. All three are needed for the
   * rows to show; omitted by a caller with nowhere to send them, and never
   * offered while correcting an entry or picking a food for a saved meal.
   */
  savedMeals?: SavedMeal[];
  onPickSavedMeal?: (meal: SavedMeal) => void;
  /** Logs a saved meal as it was saved, into the meal the sheet has chosen. */
  onLogSavedMeal?: (meal: SavedMeal, slot: MealSlot | null) => void;
  /**
   * "Don't ask about this meal" — the manual sheet's counterpart to
   * `LogMealPrompt`'s own secondary button of the same name. Present only
   * while there's a meal to decline: `LogMealEntrySheet` supplies it exactly
   * when its `pending.mealPlanEntryId` is set, and every other caller (the
   * plain "add a food" flow) leaves it out, since there's
   * no meal here to say no to. Writing the flag and closing the sheet is left
   * to the caller, same split `onScan` already draws.
   */
  onDeclineMeal?: () => void;
  /**
   * The sheets `onScan`/`onSavedMeal` raise, rendered **inside**
   * this sheet's own Modal rather than beside it in the caller.
   *
   * That placement is the whole point and is not a tidiness choice. iOS
   * presents a Modal from `[self reactViewController]`, the nearest view
   * controller up the responder chain, and one view controller can present
   * only one thing at a time. A sheet rendered as this one's *sibling* asks
   * the root view controller to present while it is already presenting this
   * sheet: UIKit refuses, nothing appears, and RN has already set its own
   * `_isPresented`, so the flow wedges with no error. Rendered in here it
   * presents from this sheet's view controller, which is presenting nothing,
   * exactly as `EstimateAmountSheet` below already does.
   *
   * Nesting rather than hiding this sheet is what keeps what the user typed:
   * a hidden Modal unmounts its children once it finishes dismissing, so the
   * search field would come back empty from a cancelled scan.
   *
   * The caller still owns the sheets and their state and passes them through;
   * only where they render is fixed here. It is given the meal chosen on this
   * sheet, which is what a scan or a saved meal raised from it is filed under.
   */
  overlays?: (slot: MealSlot | null) => React.ReactNode;
  /**
   * Turns the sheet into a picker: the food chosen and measured here is handed
   * back as a `SavedMealItem` instead of being written to the log. The saved
   * meal review uses it to swap one food for another or add one before
   * anything is logged.
   *
   * Everything up to the save is unchanged, so an amount is measured by the
   * code that measures a logged one. Nothing reaches the store, the pantry
   * review or the meal plan, and a caller leaves `canEstimate`, `onScan` and
   * `onSavedMeal` off: Describe writes through its own panel, which this does
   * not intercept.
   */
  onPickFood?: (item: SavedMealItem) => void;
  /**
   * Lets a sheet raised from `overlays` (a scan or a saved meal) report a
   * food it logged, so this sheet can apply "Add another" to it the same way it
   * applies to its own saves. See `FoodLogEntrySheetHandle`.
   */
  ref?: React.Ref<FoodLogEntrySheetHandle>;
}

/**
 * What a caller that logged a food from a sheet raised above this one reports
 * back. `keepOpenAfterLog` returns true when "Add another" is on and this sheet
 * has taken the save (reset for the next food, count bumped), and false when it
 * is off, in which case the caller closes this sheet as before.
 */
export interface FoodLogEntrySheetHandle {
  keepOpenAfterLog: (label: string) => boolean;
}

/** The two ways of saying how much of a dish was eaten. */
type DishMeasure = 'weight' | 'servings';

const DISH_MEASURE_OPTIONS: SegmentOption<DishMeasure>[] = [
  { value: 'weight', label: 'By weight' },
  { value: 'servings', label: 'By servings' },
];

/** What Save is about to write, once the typed amount resolves to something. */
interface Built {
  nutrition: FoodNutrition;
  grams: number | null;
  /** How the amount is written down, when the helping named itself. Foods use what was typed. */
  quantity?: string;
  /** True when the figures came from `scalePanelToAmount`'s beverage density fallback. */
  approximate?: boolean;
}

/** One thing that can be logged: a catalog food, a box of one, or a cooked dish. */
interface Candidate {
  key: string;
  label: string;
  detail: string | null;
  /** A dish is logged in servings; everything else in its own amount. */
  kind: 'food' | 'dish';
  panel: FoodNutrition | null;
  recipeId: string | null;
  itemId: string | null;
  productId: string | null;
  /**
   * The catalog row this panel actually lives on, which is not always the row
   * the entry is filed as.
   *
   * The two are the same for every candidate the catalog itself offers, and
   * part company for a food found in a database and then filed against a row
   * that already stated figures of its own: the entry points at that row, and
   * the figures being logged are still the database's. **`handleSaveWeighedPortion`
   * writes against this one and never `itemId`**, or weighing out a cup of the
   * database's flour would overwrite the panel somebody had transcribed off
   * their own bag.
   */
  panelItemId: string | null;
  /**
   * Whether this food came out of a food database rather than off a row this
   * app already had.
   *
   * Recorded rather than inferred from `itemId`/`productId`/`recipeId` all
   * being null, which is what it used to be read as: those three go on being
   * null for a row the catalog simply hasn't got, and once filing sets `itemId`
   * the shape stops telling you anything at all. It is what says whether the
   * catalog offer below belongs on screen, and afterwards what lets the sheet
   * say where the food went.
   */
  fromDatabase: boolean;
  /** Present for a dish: what one serving of it works out to, when it says how many it makes. */
  servingPanel: FoodNutrition | null;
  /** Present for a dish: what the whole finished dish weighs, when somebody has weighed it. */
  cookedGrams: number | null;
  /** Present for a dish: how many servings its figures are, so a serving's own weight can be worked out. */
  dishServings: number | null;
}

/**
 * A food a database answered, as a candidate: its panel and nothing filed.
 *
 * One builder for the two ways one arrives, a fresh pick from the database
 * search and an entry reopened on the panel it kept, so a correction measures
 * against exactly the candidate the original was logged from.
 */
function databaseCandidate(key: string, label: string, panel: FoodNutrition): Candidate {
  return {
    key,
    label,
    detail: 'From a food database',
    kind: 'food',
    panel,
    recipeId: null,
    itemId: null,
    productId: null,
    panelItemId: null,
    fromDatabase: true,
    servingPanel: null,
    cookedGrams: null,
    dishServings: null,
  };
}

/**
 * A catalog row as a candidate, carrying the panel that answers for it.
 *
 * One builder for the list's own rows and for a food whose nutrition was just
 * typed in, so the candidate chosen straight after typing is the same one the
 * list would have offered next time. `panelItemId` is the row itself: its
 * figures are the ones a weighed portion or a correction writes back to.
 */
function itemCandidate(item: GroceryItem, panel: FoodNutrition): Candidate {
  return {
    key: `i:${item.id}`,
    label: item.name,
    detail: null,
    kind: 'food',
    panel,
    recipeId: null,
    itemId: item.id,
    productId: null,
    panelItemId: item.id,
    fromDatabase: false,
    servingPanel: null,
    cookedGrams: null,
    dishServings: null,
  };
}

// What the store bindings read before the sheet has ever opened.
const NO_ITEMS: GroceryItem[] = [];
const NO_PRODUCTS: ItemProduct[] = [];
const NO_AISLES: string[] = [];
const NO_RECIPES: Recipe[] = [];
const NO_SUBS: ItemSubLink[] = [];
const NO_LEFTOVERS: Leftover[] = [];
/** How many containers the fridge block lists before the rest of the search. */
const FRIDGE_ROWS_SHOWN = 5;

export function FoodLogEntrySheet({
  visible, slot, at, initialQuery, mealPlanEntryId, editing, reviewing, allowBurst, onClose, canEstimate, onScan, onPhotographLabel, onSavedMeal, savedMeals, onPickSavedMeal, onLogSavedMeal, onPickFood, onDeclineMeal,
  overlays, ref,
}: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const navigation = useNavigation();
  // Lifts the amount field (which autofocuses, so the keyboard is already up
  // when this half renders) clear of the keyboard instead of leaving it to a
  // plain ScrollView — same mechanism as every other keyboard-heavy sheet.
  const keyboardScroll = useKeyboardInsetScroll<ScrollView>({ ownsSheet: true });
  // The search half's results list is a FlatList, so it needs its own: without
  // one the last rows sit behind the keyboard with nothing to scroll them
  // clear. `fieldAbove` because the search field sits over the list rather than
  // in it, and carries the Done bar (see the hook's note on that option).
  const listScroll = useKeyboardInsetScroll<FlatList>({ ownsSheet: true, fieldAbove: true });
  // The search field, refocused after a burst save — see handleSave.
  // Set by handleSave's burst branch, consumed by the effect below once the
  // search field it wants to focus has actually mounted.
  const pendingBurstFocus = useRef(false);

  // ==== store bindings ====
  // Read only while the sheet is open. It is mounted for the life of the app
  // (and twice more on the food log), and everything it offers is built from
  // these: every grocery or recipe write anywhere rebuilt that list, with
  // nutrition worked out for every recipe, under a sheet nobody had open.
  const items = useStoreWhileOpen(useGroceryStore, visible, s => s.items, NO_ITEMS);
  const itemProducts = useStoreWhileOpen(useGroceryStore, visible, s => s.itemProducts, NO_PRODUCTS);
  const nonFoodAisles = useStoreWhileOpen(useGroceryStore, visible, s => s.nonFoodAisles, NO_AISLES);
  const recipes = useStoreWhileOpen(useRecipeStore, visible, s => s.recipes, NO_RECIPES);
  // Every recipe, not just the one being logged: a composed dish measures its
  // components through this map, and `recipeNutrition`'s default (a map of the
  // outer recipe alone) silently dropped everything they contribute. The same
  // map `LogMealPrompt` passes, so the figures a recipe logs with and the ones
  // an edit re-measures it against come off one rollup.
  const recipesById = useMemo(() => new Map(recipes.map(r => [r.id, r])), [recipes]);
  // "Always use oat milk for milk", so a dish logs as the recipe page's
  // nutrition row reads it rather than as written. See standingSwaps.ts.
  const itemSubs = useStoreWhileOpen(useGroceryStore, visible, s => s.itemSubs, NO_SUBS);
  const swaps = useMemo(() => standingSwapMap(itemSubs, items), [itemSubs, items]);
  const addEntry = useFoodLogStore(s => s.addEntry);
  const reviseEntry = useFoodLogStore(s => s.reviseEntry);
  const setItemNutrition = useGroceryStore(s => s.setItemNutrition);
  const answerPantryReview = useGroceryStore(s => s.answerPantryReview);
  const setProductNutrition = useGroceryStore(s => s.setProductNutrition);
  const ensureCatalogItem = useGroceryStore(s => s.ensureCatalogItem);
  const addProduct = useGroceryStore(s => s.addProduct);
  const recentEntries = useFoodLogStore(s => s.recentEntries);
  const keepOpenAfterFoodLog = useSettingsStore(s => s.keepOpenAfterFoodLog);
  // Searching a food database by name needs a FoodData Central key, and the
  // empty list below is where a newcomer with no foods reaches for that search
  // first. Said there rather than after a search fails.
  const productLookupEnabled = useSettingsStore(s => s.productLookupEnabled);
  const hasFdcKey = useSettingsStore(s => !!s.fdcApiKey);
  const setKeepOpenAfterFoodLog = useSettingsStore(s => s.setKeepOpenAfterFoodLog);

  // Whether this save should stay open for another food instead of closing —
  // see `allowBurst`'s own doc comment for why a correction never takes this,
  // whatever the caller passes.
  const burstMode = !!allowBurst && !editing && keepOpenAfterFoodLog;

  // ==== local state (what is picked, how much, and which extra form is open) ====
  const searchFilter = useFilterField();
  const query = searchFilter.query;
  const [picked, setPicked] = useState<Candidate | null>(null);
  const [namingItem, setNamingItem] = useState<NameRequest | null>(null);
  /** The fridge container whose share is being asked, with the figures it would log. */
  const [shareAsk, setShareAsk] = useState<{ leftover: Leftover; figures: ContainerFigures } | null>(null);
  const shownShareAsk = useSheetSubject(shareAsk);
  const [amount, setAmount] = useState('');
  // The split view of `amount` a food with a matched unit renders as: a unit
  // pill plus a number-only field, kept in step with `amount` at every write
  // rather than derived from it, so a value `parseFoodAmount` can't read back
  // (see its own doc comment) doesn't lose what was actually typed or saved.
  const [amountUnit, setAmountUnit] = useState<string | null>(null);
  const [amountNumber, setAmountNumber] = useState('');
  // Plates the food was weighed on, for a grams amount typed as the scale read.
  // `amount` always holds the food alone: the plate comes off before it is set.
  const weighIn = useWeighIn('plate');
  // The amount `choose` filled in from the last time this food was logged, or
  // null when it opened on the ordinary default. Compared against `amount`
  // rather than cleared on edit, so the hint that says where the number came
  // from goes the moment it stops being that number.
  const [recalledAmount, setRecalledAmount] = useState<string | null>(null);
  // The amount picking a food left in the field (recalled or the default), so
  // Cancel can tell a number somebody typed from one nobody touched.
  const pickedAmountRef = useRef('');
  // Which question the amount field is asking of a dish. Set from the picked
  // dish rather than remembered across picks — see `choose`.
  const [dishMeasure, setDishMeasure] = useState<DishMeasure>('servings');
  const [chosenSlot, setChosenSlot] = useState<MealSlot | null>(slot);
  // "Check in later": a follow-up question after this food. Off for every new log.
  const [checkIn, setCheckIn] = useState(false);
  const [checkInMinutes, setCheckInMinutes] = useState<number | null>(null);
  const [checkInAbout, setCheckInAbout] = useState('');
  // "Hold from Apple Health": logged before it is eaten, so it is written to
  // Health only once confirmed or `HELD_RELEASE_HOURS` later. On for every new
  // log (when Health writing is on); the switch lets one go straight through.
  // See `healthHeldUntil`.
  const [holdFromHealth, setHoldFromHealth] = useState(true);
  const healthWriteEnabled = useSettingsStore(s => s.healthWriteEnabled);
  useEffect(() => {
    if (!visible) return;
    setHoldFromHealth(true);
    setCheckIn(false);
    setCheckInMinutes(null);
    setCheckInAbout('');
  }, [visible]);
  const standardDrinkGrams = useSettingsStore(s => s.standardDrinkGrams);
  // The alcohol row's own answer, or null while it has none and the entry's
  // figures (or a name that is plainly a drink) are speaking for it.
  const [alcohol, setAlcohol] = useState<{ on: boolean; drinks: number } | null>(null);
  // What the person says about the picked item's pantry stock while logging it.
  // Null leaves the pantry alone. Staged until Add, like the meal, so Cancel
  // discards it; reset whenever the picked food changes (effect below).
  const [pantryAnswer, setPantryAnswer] = useState<PantryReviewAnswer | null>(null);
  // Whether "Running low" also lists it; undefined follows the setting.
  const [pantryAddToList, setPantryAddToList] = useState<boolean | undefined>(undefined);
  const [pantryAnyProduct, setPantryAnyProduct] = useState(false);
  const [weighGrams, setWeighGrams] = useState('');
  // The food database section under the search field: open once its button
  // is tapped, and ranked against what was searched rather than the live
  // field, since the field may have moved on to something unrelated.
  const [dbOpen, setDbOpen] = useState(false);
  const [dbQuery, setDbQuery] = useState('');
  const [dbShowAll, setDbShowAll] = useState(false);
  const db = useFoodDatabaseSearch(dbQuery);
  // The estimate panel, and a key bumped on each opening so the panel starts
  // over (it resets by remounting; see `EstimatePanel`).
  const [estimateOpen, setEstimateOpen] = useState(false);
  const [estimateKey, setEstimateKey] = useState(0);
  // The plate photo the open panel is estimating from ("Photograph your
  // meal"), or null for a typed estimate. Dropped whenever the panel closes,
  // so the next estimate doesn't quietly carry an old photo along.
  const [estimatePhoto, setEstimatePhoto] = useState<RecipePhoto | null>(null);
  useEffect(() => { if (!estimateOpen) setEstimatePhoto(null); }, [estimateOpen]);
  /**
   * Which queued meal the open panel is refining, or null. Cleared when the
   * panel is dismissed, so tapping Estimate again afterwards asks afresh
   * instead of reopening the saved estimate.
   */
  const [reviewId, setReviewId] = useState<string | null>(null);
  // The open estimate's Log button, drawn at the foot of the sheet rather than
  // at the end of the card, which a long estimate pushes below the fold.
  const [estimateLog, setEstimateLog] = useState<EstimateLogAction | null>(null);
  // The Log button is pinned to the foot of the sheet, which the keyboard covers
  // while the description is still being typed, so it rides above it.
  const keyboardHeight = useKeyboardHeight(estimateOpen && !!estimateLog);
  // With the keyboard down the bar's bottom edge is the screen's, so it clears
  // the home indicator; the keyboard already does that while it is up.
  const bottomInset = useSafeAreaInsets().bottom;
  // The earlier estimated helping whose amount is being changed before it is
  // logged again (`openHelping`).
  const [amountHelping, setAmountHelping] = useState<FoodLogEntry | null>(null);
  /** The multiple of the whole a weight typed in the search opens that card on. */
  const [amountHelpingFactor, setAmountHelpingFactor] = useState<number | null>(null);
  /** Whether the "which item is this" picker is open under a database food. */
  const [catalogPickOpen, setCatalogPickOpen] = useState(false);
  // The label panel for the food on screen, opened from "Edit nutrition facts".
  const [factsOpen, setFactsOpen] = useState(false);
  // The food and product a label is being typed in under, from "Add nutrition"
  // on a search that found nothing. A value rather than a flag, so editing the
  // search field while the sheet is up can't change what the figures are filed under.
  const [typedFacts, setTypedFacts] = useState<LabelSubject | null>(null);
  // Held through the sheet's fade, so its title doesn't blank as it closes.
  const shownTypedFacts = useSheetSubject(typedFacts);
  // The "About this label" card asked first, so the figures land on the brand
  // they were copied from. The name it opens with is the one the catalog would use.
  const [typedAskName, setTypedAskName] = useState<string | null>(null);
  const shownTypedAskName = useSheetSubject(typedAskName);
  // What was typed for each of a dish's amount-varies lines, keyed by the
  // recipe ingredient's own id. See `varyingLines` below.
  const [varyingEntries, setVaryingEntries] = useState<Record<string, { number: string; unit: string | null }>>({});
  // The grams typed for a unit a food has no weight for yet, and the line whose
  // figures are being added, each keyed by the recipe line's id.
  const [varyingWeighGrams, setVaryingWeighGrams] = useState<Record<string, string>>({});
  const [figuresLineId, setFiguresLineId] = useState<string | null>(null);
  // Foods filed since the sheet opened, while "Add another" is on — the
  // sheet's own record of a burst, since nothing behind it is announcing
  // them (see handleSave). Cleared with the rest of the fields on open.
  const [burstAdded, setBurstAdded] = useState<string[]>([]);

  useEffect(() => {
    if (!visible) return;
    searchFilter.seed(initialQuery ?? '');
    setPicked(null);
    setAlcohol(null);
    setAmount('');
    setAmountUnit(null);
    setAmountNumber('');
    setRecalledAmount(null);
    setChosenSlot(slot);
    setPantryAnswer(null);
    setPantryAddToList(undefined);
    setPantryAnyProduct(false);
    closeDatabase();
    setEstimateOpen(false);
    setReviewId(null);
    if (reviewing?.estimate) {
      // Opens straight onto the saved estimate: the field already holds the
      // description, so the panel is the whole point of this open.
      setEstimateKey(k => k + 1);
      setReviewId(reviewing.id);
      setEstimateOpen(true);
    }
    setCatalogPickOpen(false);
    setBurstAdded([]);
    quickLogKey.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, slot]);

  // Fires once a burst save's reset has committed and the search field it
  // wants to focus has actually mounted — see `pendingBurstFocus`'s own note.
  useEffect(() => {
    if (!pendingBurstFocus.current) return;
    pendingBurstFocus.current = false;
    searchFilter.inputRef.current?.focus();
    // The keyboard is already up while the list mounts again, so it arrives
    // with the keyboard's bottom inset in place and iOS can settle it below
    // its top. A fresh search always starts at the first row.
    const toTop = () => listScroll.ref.current?.scrollToOffset({ offset: 0, animated: false });
    toTop();
    const frame = requestAnimationFrame(toTop);
    return () => cancelAnimationFrame(frame);
  }, [picked]);

  // A new search is a new list: its first row, and the Food database / Estimate
  // buttons above it, belong at the top. Without this the list keeps the offset
  // the previous results left it at (after "Log several" the field is typed
  // into again with the keyboard up), and the buttons sit scrolled out of view.
  useEffect(() => {
    listScroll.ref.current?.scrollToOffset({ offset: 0, animated: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  // Clears whatever was typed into the weight field whenever the picked food
  // or its panel changes out from under it — including right after a
  // weighed portion is saved, which is also when it should clear.
  useEffect(() => {
    setWeighGrams('');
    setCatalogPickOpen(false);
    setPantryAnswer(null);
    setPantryAddToList(undefined);
    setPantryAnyProduct(false);
  }, [picked]);

  // A fresh dish starts with none of its varying lines answered, same as a
  // fresh food starts with no weighed portion above.
  useEffect(() => {
    setVaryingEntries({});
    setVaryingWeighGrams({});
  }, [picked]);


  // Only foods with a panel, because an entry with no figures records nothing a
  // total could use. A row offered here and then refused at Save would be worse
  // than not offering it.
  // ==== the list: what can be logged, and what to put in front of it ====
  const candidates = useMemo<Candidate[]>(() => {
    const out: Candidate[] = [];
    for (const product of itemProducts) {
      // A frozen portion is some of an item rather than a brand of it; the
      // item's own row below already offers it. See ItemProduct.isPortion.
      if (!product.nutrition || isPortionBox(product)) continue;
      const item = items.find(i => i.id === product.itemId);
      if (!item || isNonFoodAisle(item.aisle, nonFoodAisles)) continue;
      out.push({
        key: `p:${product.id}`,
        label: `${item.name}${describeProduct(product) ? `, ${describeProduct(product)}` : ''}`,
        detail: null,
        kind: 'food',
        panel: product.nutrition,
        recipeId: null,
        itemId: item.id,
        productId: product.id,
        panelItemId: item.id,
        fromDatabase: false,
        servingPanel: null,
        cookedGrams: null,
        dishServings: null,
      });
    }
    for (const item of items) {
      if (isNonFoodAisle(item.aisle, nonFoodAisles)) continue;
      const panel = nutritionFor(item);
      if (!panel) continue;
      out.push(itemCandidate(item, panel));
    }
    for (const recipe of recipes) {
      const dish = recipeNutrition(recipe, items, itemProducts, recipesById, UNANSWERED, 1, swaps);
      if (!dish) continue;
      const serving = recipeHelpingNutrition(perServing(dish), 1);
      // Scale 1: this sheet logs the recipe as written rather than one night's
      // cooking of it, which is the same basis its figures above are on.
      const cookedGrams = cookedDishGrams(recipe.cookedWeightG, 1);
      // One or the other is enough. A dish that says how many it serves can be
      // logged in servings, and a dish somebody has weighed can be logged in
      // grams whether or not it ever named a serving count.
      if (!serving && cookedGrams === null) continue;
      out.push({
        key: `r:${recipe.id}`,
        label: recipe.name,
        // Named rather than implied: a dish's figures come from its
        // ingredients' panels through a coverage floor, so it is an estimate
        // however good those panels were.
        detail: dish.covered === dish.lines
          ? 'Estimated from every ingredient'
          : `Estimated from ${dish.covered} of ${dish.lines} ingredients`,
        kind: 'dish',
        panel: null,
        recipeId: recipe.id,
        itemId: null,
        productId: null,
        panelItemId: null,
        fromDatabase: false,
        servingPanel: serving,
        cookedGrams,
        dishServings: dish.servings,
      });
    }
    return out;
  }, [items, itemProducts, recipes, nonFoodAisles, swaps]);


  /**
   * Picking one, and opening it on the question it can actually answer: grams
   * for a dish that has been weighed, servings for one that hasn't. The weight
   * field opens empty because there is nothing sensible to pre-fill — a plate
   * has to be weighed — while a servings count opens at one.
   *
   * **Unless it has been logged before**, and then it opens on the amount it
   * was last logged in (`foodLastAmounts`), re-measured against the panel it
   * has now by `recallAmount`. The same yogurt at the same 250 g every morning
   * was a food found in one tap and an amount retyped every time. The number
   * is still only a starting point: Save measures it like anything typed, and
   * an old amount the food can no longer measure opens on the default above
   * rather than on a refusal.
   */
  /**
   * Back from the amount step to the list, keeping what was typed. Picking
   * the wrong row used to mean Cancel, which closed the whole sheet, and a
   * retyped search. Only for a new entry: a correction's food is the entry
   * itself (see `foodLogEntryEdit`), so it has nothing to go back to.
   */
  const changeFood = () => {
    haptics.tap();
    searchFilter.seed(query);
    setPicked(null);
    setAlcohol(null);
    setAmount('');
    setAmountUnit(null);
    setAmountNumber('');
    setRecalledAmount(null);
    setVaryingEntries({});
    setPantryAnswer(null);
    setPantryAddToList(undefined);
    setPantryAnyProduct(false);
    setCatalogPickOpen(false);
  };

  /** The amount a food was last logged in, re-measured against what it has now. */
  const recallFor = (candidate: Candidate) => {
    const weigh = candidate.kind === 'dish' && candidate.cookedGrams !== null;
    return recallAmount(
      lastAmounts.get(candidate.key),
      candidate.kind === 'food' && candidate.panel
        ? { kind: 'food', panel: candidate.panel, name: candidate.label }
        : { kind: 'dish', weighed: weigh, served: !!candidate.servingPanel },
    );
  };

  const choose = (candidate: Candidate) => {
    setPicked(candidate);
    setAlcohol(null);
    const weigh = candidate.kind === 'dish' && candidate.cookedGrams !== null;
    const options = candidate.kind === 'food' && candidate.panel ? foodUnitOptionsFor(candidate.panel) : [];
    // An amount typed with the food ("10g sugar") outranks last time's.
    const gramOption = candidate.kind === 'food' ? options.find(o => o.key === 'g') : undefined;
    const typed = gramOption ? typedGrams(query) : null;
    if (gramOption && typed) {
      const start = composeFoodAmount(typed, gramOption);
      setRecalledAmount(null);
      pickedAmountRef.current = start;
      setDishMeasure('servings');
      setAmount(start);
      setAmountUnit(gramOption.key);
      setAmountNumber(typed);
      return;
    }
    // The same for a dish that can be weighed ("195g frijoles"): grams typed
    // with the name are the plate, and outrank the weight it was last logged at.
    const typedPlate = weigh ? typedGrams(query) : null;
    if (typedPlate) {
      setRecalledAmount(null);
      pickedAmountRef.current = typedPlate;
      setDishMeasure('weight');
      setAmount(typedPlate);
      setAmountUnit(null);
      setAmountNumber(typedPlate);
      return;
    }
    const recalled = recallFor(candidate);
    setRecalledAmount(recalled?.amount ?? null);
    pickedAmountRef.current = recalled ? recalled.amount : (candidate.kind === 'dish' && !weigh ? '1' : '');
    if (recalled) {
      setDishMeasure(recalled.dishMeasure ?? (weigh ? 'weight' : 'servings'));
      setAmount(recalled.amount);
      setAmountUnit(recalled.unitKey);
      setAmountNumber(recalled.number);
      return;
    }
    setDishMeasure(weigh ? 'weight' : 'servings');
    // A food with a serving of its own starts at one of them.
    const serving = options.find(o => o.key === 'serving' && o.key === options[0]?.key);
    const start = serving ? composeFoodAmount('1', serving) : candidate.kind === 'dish' && !weigh ? '1' : '';
    pickedAmountRef.current = start;
    setAmount(start);
    setAmountUnit(options[0]?.key ?? null);
    setAmountNumber(serving ? '1' : '');
  };

  /**
   * What has actually been eaten lately, read once when the sheet opens.
   *
   * A snapshot rather than a subscription: nothing that happens while this is
   * open should reorder the list under the finger picking from it. The one
   * thing that could — saving an entry — closes the sheet anyway, unless
   * burst mode kept it open for another food, which is exactly why
   * `handleSave` retakes this same snapshot on that path: a burst continuing
   * onto the search list is the "something happened while this stayed open"
   * case this comment used to say couldn't occur. Ninety days because the
   * question is "what do you eat", which a fortnight answers badly for
   * anything weekly.
   */
  const [recency, setRecency] = useState(() => foodLogRecency([]));
  // Read off the same snapshot, for the amount `choose` opens a food on.
  const [lastAmounts, setLastAmounts] = useState(() => foodLastAmounts([]));
  // And the snapshot itself, for the earlier helpings offered above the list:
  // the foods logged under no row, which `recency` cannot promote.
  const [recentLog, setRecentLog] = useState<FoodLogEntry[]>([]);
  const refreshRecency = () => {
    const today = getCurrentDayStart();
    const entries = recentEntries(dayKeyOf(subDays(today, 90)), dayKeyOf(today));
    setRecency(foodLogRecency(entries));
    setLastAmounts(foodLastAmounts(entries));
    setRecentLog(entries);
  };
  useEffect(() => {
    if (!visible) return;
    refreshRecency();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, recentEntries]);

  // ==== reopening an existing entry ====
  /**
   * What a correction opened on, so Cancel can tell one that has changed
   * something from one that has only been looked at, and so the seeding below
   * happens once per opening rather than on every rebuild of `candidates`.
   *
   * Null for an ordinary add, where an untouched sheet is simply an empty one.
   */
  const seededRef = useRef<{ id: string; key: string | null; amount: string; slot: MealSlot | null } | null>(null);

  useEffect(() => {
    if (!visible) { seededRef.current = null; return; }
    if (!editing || seededRef.current?.id === editing.id) return;

    const plan = foodLogEntryEdit(editing);
    // Matched on the entry's own links rather than on a candidate key, so this
    // file and `foodLog.ts` need not agree on a string format. Most specific
    // first, the order `foodLogEntryEdit` reads them in; the last arm rules
    // out a box, whose row is the one above it.
    //
    // An entry linked to nothing has no row to find, and matching its null
    // links against the list would land on a dish (whose item and product are
    // null too). A database food that kept its panel is rebuilt from it
    // instead, which is the candidate it was logged from.
    const linked = !!(editing.recipeId || editing.productId || editing.itemId);
    const candidate = !linked
      ? (editing.sourcePanel ? databaseCandidate(`kept:${editing.id}`, editing.label, editing.sourcePanel) : undefined)
      : candidates.find(c => (
        editing.recipeId ? c.recipeId === editing.recipeId
          : editing.productId ? c.productId === editing.productId
            : c.itemId === editing.itemId && c.productId === null
      ));

    // Recorded either way, so a food that could not be seeded is attempted
    // once rather than on every catalog write while the sheet sits open.
    seededRef.current = {
      id: editing.id,
      key: candidate?.key ?? null,
      amount: plan && candidate ? plan.amount : '',
      slot: editing.slot,
    };
    setChosenSlot(editing.slot);

    if (!plan || !candidate) {
      // The catalog row or the recipe is gone, so there is nothing to reopen
      // on. Opening the search on the entry's own name is all this can offer,
      // and is still the delete and the retype it replaces, minus the delete.
      searchFilter.seed(editing.label);
      return;
    }
    setPicked(candidate);
    // The entry's own alcohol, so correcting an amount does not read the food's
    // panel afresh and drop a figure that was typed onto this entry.
    const savedAlcoholG = alcoholGramsOf(editing.nutrition);
    setAlcohol({ on: savedAlcoholG > 0, drinks: drinksFromGrams(savedAlcoholG, standardDrinkGrams) });
    setAmount(plan.amount);
    setRecalledAmount(null);
    if (plan.dishMeasure) setDishMeasure(plan.dishMeasure);
    const options = candidate.kind === 'food' && candidate.panel ? foodUnitOptionsFor(candidate.panel) : [];
    const parsed = options.length > 0 ? parseFoodAmount(plan.amount, options) : null;
    // A saved amount this sheet's own units can't reconstruct — a fraction, a
    // per100ml volume, a weighed one-off — reopens on "Something else" with
    // the exact text intact, rather than silently defaulting to the first
    // pill with a blank number (see `parseFoodAmount`'s own doc comment).
    setAmountUnit(parsed?.unitKey ?? (options.length > 0 ? 'other' : null));
    setAmountNumber(parsed?.number ?? '');
  }, [visible, editing, candidates]);

  // What this meal usually is, put in front before anything is typed
  // (`usualForSlot`). Once typing starts the search decides, so it goes.
  const usual = useMemo(
    () => (editing || query.trim() ? [] : usualForSlot(candidates, recentLog, chosenSlot)),
    [editing, query, candidates, recentLog, chosenSlot],
  );

  const results = useMemo(() => {
    const keys = foodSearchKeys(query);
    // Ranked before the cap, not after, which is the whole point: a food eaten
    // every morning was landing below forty things bought once and being cut
    // off by the slice, so the list promised what it could not be searched for.
    const ranked = rankByRecency(candidates, recency);
    // A row already offered as this meal's usual isn't offered twice.
    const shown = new Set(usual.map(c => c.key));
    if (keys.length === 0) return ranked.filter(c => !shown.has(c.key)).slice(0, 40);
    return ranked.filter(c => {
      const name = groceryNameKey(c.label);
      return keys.some(key => name.includes(key));
    }).slice(0, 40);
  }, [candidates, query, recency, usual]);

  // A recipe the search matches by name but the list dropped for want of
  // figures, so the empty state can say that instead of "No matching food".
  const unfiguredRecipes = useMemo(() => {
    const loggable = new Set<string>();
    for (const c of candidates) if (c.recipeId) loggable.add(c.recipeId);
    return recipesWithoutFigures(recipes, loggable, query);
  }, [candidates, recipes, query]);

  // Earlier helpings of foods with no row (an estimate, a database food nobody
  // filed), offered above the list to log again as they were, since the list
  // itself can only offer rows. Narrowed by the same search. Not offered while
  // correcting an entry: that replaces one helping, and logging another from
  // there would add a second.
  const helpings = useMemo(
    () => (editing ? [] : recentUnlinkedHelpings(recentLog, query)),
    [editing, recentLog, query],
  );

  // Saved meals whose name matches what is typed. Nothing before typing starts:
  // the list of every one is the "Log a saved meal" button's.
  //
  // With nothing typed, the ones this meal usually is (`usualSavedMeals`), the
  // way the usual foods lead: a saved meal's foods each credit their own row,
  // so the weekday breakfast never reached the usual list on its own.
  const savedMatches = useMemo(
    () => (editing || onPickFood || !onPickSavedMeal || !onLogSavedMeal || !savedMeals
      ? []
      : query.trim()
        ? savedMealsMatching(savedMeals, query)
        : usualSavedMeals(recentLog, savedMeals, chosenSlot)),
    [editing, onPickFood, onPickSavedMeal, onLogSavedMeal, savedMeals, query, recentLog, chosenSlot],
  );

  // ==== the fridge ====
  // The containers in the fridge and freezer, logged from here with their own
  // figures. The kitchen's switch and simplified mode decide whether they show
  // at all, but a person who already has a live container is never shown less
  // than what they put there (`featureShown`'s own rule).
  const leftovers = useStoreWhileOpen(useLeftoverStore, visible, s => s.leftovers, NO_LEFTOVERS);
  const kitchenEnabled = useSettingsStore(s => s.kitchenEnabled);
  const simpleMode = useSettingsStore(s => s.simpleMode);
  const liveContainers = useMemo(() => liveLeftovers(leftovers), [leftovers]);
  const fridge = useMemo(
    () => (editing || onPickFood || !kitchenEnabled || !featureShown('pantryTracking', simpleMode, liveContainers.length > 0)
      ? []
      : fridgeMatches(liveContainers, query).slice(0, FRIDGE_ROWS_SHOWN)),
    [editing, onPickFood, kitchenEnabled, simpleMode, liveContainers, query],
  );
  // Each row's figures: its own panel, the recipe scaled to what it weighs, or
  // the same name logged before. Null is a container nothing can log yet.
  const fridgeFigures = useMemo(() => {
    const out = new Map<string, ContainerFigures | null>();
    if (fridge.length === 0) return out;
    const now = new Date();
    const entries = fridge.some(l => !l.nutrition) ? recentLog : [];
    for (const l of fridge) {
      let dish = null;
      const recipe = l.recipeId && !l.nutrition && l.weightG ? recipesById.get(l.recipeId) : undefined;
      if (recipe) {
        const rollup = recipeNutrition(recipe, items, itemProducts, recipesById, UNANSWERED, 1, swaps);
        if (rollup) {
          dish = { total: rollup.total, perServing: perServing(rollup), servings: rollup.servings, cookedGrams: cookedDishGrams(recipe.cookedWeightG, 1) };
        }
      }
      out.set(l.id, containerFigures({ leftover: l, dish, entries, now }));
    }
    return out;
  }, [fridge, recentLog, recipesById, items, itemProducts, swaps]);
  // The container an estimate is being made for, so that what it comes to is
  // kept on the container and the next log needs no estimate.
  const fridgeEstimateRef = useRef<{ id: string; title: string } | null>(null);

  // What this meal was yesterday, to log again in one tap. Only before
  // anything is typed, and never while correcting an entry or picking a food.
  const yesterday = useMemo(
    () => (editing || onPickFood || query.trim() || !chosenSlot
      ? []
      : sameMealYesterday(recentLog, getLogicalDayKey(at), chosenSlot)),
    [editing, onPickFood, query, chosenSlot, recentLog, at],
  );

  // The dish's own lines with no fixed amount to count them by — a serving
  // suggestion like "1 baguette, warmed, for serving" rather than an
  // ingredient nobody's weighed yet. Excludes anything `weighableLine` could
  // settle with a one-time catalog weighing (RecipeNutritionSheet's own
  // remedy for that): what's left is genuinely different every time the dish
  // is made, so asking here — for this one helping — is the only place left
  // to ask it, rather than a fact `recipeNutrition.ts`'s static rollup could
  // ever hold for the recipe as a whole.
  // ==== the amount: what it resolves to, and the two ways it can be rescued ====
  const varyingLines = useMemo<NutritionLine[]>(() => {
    if (!picked || picked.kind !== 'dish') return [];
    const recipe = recipes.find(r => r.id === picked.recipeId);
    if (!recipe) return [];
    return askedRecipeLines(recipe, items, itemProducts, recipesById, swaps);
  }, [picked, recipes, recipesById, items, itemProducts, swaps]);

  // The units each of those lines can be measured in, taken from the food's own
  // panel, so the person picks a unit rather than typing one.
  const varyingUnitOptions = useMemo(() => {
    const out: Record<string, FoodUnitOption[]> = {};
    for (const line of varyingLines) {
      const panel = line.nutrition;
      if (!panel) { out[line.id] = []; continue; }
      // An amount of one nutrient ("200 cal") is no way to say how much of a
      // food you ate. The food's own name stands for one of it ("1 egg") on
      // anything not measured by volume, and a weight asked for the first time
      // it is used (`varyingWeighings`) makes it work.
      const base = foodUnitOptionsFor(panel).filter(o => !isNutrientUnitOption(o));
      const ownName = line.name.trim().toLowerCase();
      if (panel.basis !== 'per100ml' && ownName && !base.some(o => o.key === ownName)) {
        const firstFixed = base.findIndex(o => !panel.portions.some(p => p.label.toLowerCase() === o.key));
        const own: FoodUnitOption = { key: ownName, label: ownName, suffix: ` ${ownName}` };
        base.splice(firstFixed === -1 ? base.length : firstFixed, 0, own);
      }
      out[line.id] = base;
    }
    return out;
  }, [varyingLines]);

  // What each line's number and unit come to as amount text, the shape
  // `scalePanelToAmount` and the dirty check read. An unpicked unit is the
  // food's first one.
  const varyingAmounts = useMemo(() => {
    const out: Record<string, string> = {};
    for (const line of varyingLines) {
      const entry = varyingEntries[line.id];
      if (!entry) continue;
      const options = varyingUnitOptions[line.id] ?? [];
      out[line.id] = options.length > 0
        ? composeFoodAmount(entry.number, options.find(o => o.key === entry.unit) ?? options[0])
        : entry.number;
    }
    return out;
  }, [varyingLines, varyingEntries, varyingUnitOptions]);

  const varyingResolved = useMemo(
    () => varyingLines.map(line => {
      const typed = varyingAmounts[line.id]?.trim() ?? '';
      const resolved = typed && line.nutrition
        ? scalePanelToAmount(line.nutrition, typed, line.prep, undefined, line.item?.name ?? null)
        : null;
      // A unit the food has no weight for yet: asks for one of it, once, in
      // the same shape the recipe's nutrition sheet saves a portion in.
      const entry = varyingEntries[line.id];
      const options = varyingUnitOptions[line.id] ?? [];
      const unit = options.find(o => o.key === entry?.unit) ?? options[0];
      const number = Number((entry?.number ?? '').trim().replace(',', '.'));
      const weighing = typed && !resolved && line.nutrition && unit && number > 0
        ? weighableLine(composeFoodAmount('1', unit), line.prep, line.nutrition, line.item?.name ?? line.name)
        : null;
      return { line, typed, resolved, weighing };
    }),
    [varyingLines, varyingAmounts, varyingEntries, varyingUnitOptions],
  );

  // Figures or a weight for one of those lines go to the food's own catalog row
  // (or its preferred box, whichever `nutritionFor` read), so they answer every
  // later meal too. A food with no catalog row yet gets one here.
  const writeLinePanel = (line: NutritionLine, next: FoodNutrition | null) => {
    if (line.product?.nutrition) { setProductNutrition(line.product.id, next); return; }
    const item = line.item ?? ensureCatalogItem(line.name);
    if (item) setItemNutrition(item.id, next);
  };

  const saveVaryingWeight = (line: NutritionLine, weighing: LineWeighing) => {
    const grams = Number((varyingWeighGrams[line.id] ?? '').trim().replace(',', '.'));
    const updated = line.nutrition && grams > 0
      ? addCustomPortion(line.nutrition, weighing.label, weighing.amount, grams)
      : null;
    if (!updated) { haptics.error(); return; }
    writeLinePanel(line, updated);
    haptics.success();
    setVaryingWeighGrams(w => ({ ...w, [line.id]: '' }));
  };

  const figuresLine = figuresLineId ? varyingLines.find(l => l.id === figuresLineId) ?? null : null;

  // Every unit this food's panel can resolve — its stated portions, plus
  // grams and/or servings wherever they'd actually work (`foodUnitOptionsFor`).
  // A unit is a pill rather than a `SegmentedControl` — see that component's
  // own doc comment — because it pairs with the free number beside it, the
  // shape that doc comment itself calls out ("a unit beside a stepper").
  // Empty only for the rare panel with no portions and no resolvable grams or
  // servings (a `per100ml` panel with nothing stated), which keeps the plain
  // free-text amount field below instead.
  const foodUnitOptions = useMemo(() => {
    if (!picked || picked.kind !== 'food' || !picked.panel) return [];
    return foodUnitOptionsFor(picked.panel);
  }, [picked]);

  const usingFoodUnitPills = picked?.kind === 'food' && foodUnitOptions.length > 0 && amountUnit !== 'other';

  const built = useMemo<Built | null>(() => {
    if (!picked) return null;
    if (picked.kind === 'dish') {
      // A plate weighed on cookware: the field is the scale's reading and the
      // food is what is left. A reading at or under the cookware builds
      // nothing, and the weigh-in row says why.
      const weighed = dishMeasure === 'weight' && weighIn.picked.length > 0 ? weighIn.convert(amount) : null;
      const typed = weighed ? (weighed.ok ? weighed.grams : 0) : Number(amount.trim().replace(',', '.'));
      if (!Number.isFinite(typed) || typed <= 0) return null;
      // Rebuilt from the dish rather than scaled off the one-serving panel, so
      // the rounding happens once against the real per-serving figures.
      //
      // Looked up rather than asserted: the recipe can be deleted from another
      // screen while this sheet is open, and a non-null assertion turned that
      // into a crash rather than a Save that quietly stays disabled.
      const recipe = recipes.find(r => r.id === picked.recipeId);
      if (!recipe) return null;
      const dish = recipeNutrition(recipe, items, itemProducts, recipesById, UNANSWERED, 1, swaps);
      if (!dish) return null;
      const figures = {
        total: dish.total,
        perServing: perServing(dish),
        servings: dish.servings,
        cookedGrams: picked.cookedGrams,
      };
      const helping = dishMeasure === 'weight'
        ? weighedHelping(figures, typed)
        : mealHelping(figures, typed);
      if (!helping) return null;
      const base = helpingNutrition(helping.amounts, helping.servingText, helping.grams);
      if (!base) return null;
      const extras = varyingResolved.filter(r => r.resolved).map(r => ({ nutrition: r.resolved!.nutrition }));
      const nutrition = extras.length > 0 ? combineFoodNutrition(base, extras) : base;
      return {
        nutrition,
        // The dish's own weight stops describing the entry once something with
        // a weight of its own is folded in, so it's dropped rather than left
        // standing for a plate it no longer covers — the same call
        // `combineFoodNutrition` makes about its own `servingGrams`.
        grams: extras.length > 0 ? null : helping.grams,
        quantity: helping.servingText,
      };
    }
    if (!picked.panel) return null;
    // Typed words with cookware picked: only a plain gram weight has a pot to
    // take off, so anything else is measured as typed and the pick is ignored.
    const reading = !usingFoodUnitPills && weighIn.picked.length > 0 ? plainGramsReading(amount) : null;
    if (reading !== null) {
      const net = weighIn.convert(reading);
      return net?.ok ? scalePanelToAmount(picked.panel, `${net.grams}g`, null, undefined, picked.label) : null;
    }
    return scalePanelToAmount(picked.panel, amount, null, undefined, picked.label);
  }, [usingFoodUnitPills, picked, amount, dishMeasure, recipes, items, itemProducts, varyingResolved, swaps, weighIn.convert, weighIn.picked.length]);


  // ==== alcohol: what the entry will say about it ====
  // The figures already on the entry (a scanned beer, a saved food) speak first
  // and need no answer. A food with none but a name that is plainly a drink
  // opens switched on with a usual count, and anything else opens switched off.
  // Once the person touches the row, their answer is the whole story.
  const panelAlcoholG = alcoholGramsOf(built?.nutrition);
  const suggestedDrinks = picked && panelAlcoholG === 0 ? suggestDrinksForName(picked.label) : null;
  const alcoholDrinks = alcohol !== null
    ? (alcohol.on ? alcohol.drinks : 0)
    : panelAlcoholG > 0 ? drinksFromGrams(panelAlcoholG, standardDrinkGrams) : (suggestedDrinks ?? 0);
  // The stated grams are kept exactly while the row is untouched, so a scanned
  // 13.9 g is not rounded to a drink and a tenth just by being looked at.
  const alcoholGrams = alcohol === null && panelAlcoholG > 0
    ? panelAlcoholG
    : gramsFromDrinks(alcoholDrinks, standardDrinkGrams);
  const alcoholStated = panelAlcoholG > 0;
  // The entry as it will be saved: the built figures with the row's answer in.
  const finalNutrition = built ? withAlcoholG(built.nutrition, alcoholGrams) : null;

  // What this entry would do to a Stay under limit, said before Log is tapped.
  // Read off the entry as it will be saved, so a drink the alcohol row just
  // answered moves an alcohol limit the moment the row does.
  const limitImpacts = useLimitImpact(finalNutrition?.amounts, at, { editing });

  // What's actually offered to weigh, which `weighableLine` decides rather
  // than the shape of the typed amount alone.
  //
  // The rule here used to be that the amount named a plain unit and hadn't
  // resolved, which sends somebody to the scale for a food a portion row
  // can't help: a per-serving panel with no serving weight wants the
  // *serving* weighed, and a table already listing small, medium and large is
  // refusing "1 medium" because the amount is ambiguous, which one more row
  // makes worse. `scalePanelToAmount` refuses on `panelMultiplier`, and that
  // helper re-runs the same refusal against the row it would write, so an
  // offer is one that actually settles the amount.
  //
  // `built` alone can't gate this any more: a per-100ml panel answers a
  // volume amount's calories from its own volume math with no weight
  // involved, so `built` comes back non-null while `built.grams` is still
  // null. That's still a gap `weighableLine` will offer to close.
  const weighable = useMemo(() => {
    if (!picked || picked.kind !== 'food' || !picked.panel || !amount.trim()) return null;
    // A weight that is only water's estimate (a volume of a per-100ml drink) is
    // still a gap a scale can close.
    if (built && built.grams !== null && !(picked.panel.basis === 'per100ml' && built.approximate)) return null;
    return weighableLine(amount, null, picked.panel, picked.label);
  }, [picked, built, amount]);

  /**
   * What the amount field means for a dish, said in the dish's own numbers.
   *
   * The weight line names what there is to measure against, since the plate
   * over the dish is the whole arithmetic, and adds what a serving comes to
   * when the dish also says how many it makes — the two answers are then
   * readable against each other rather than being two unrelated scales.
   */
  const dishWeightHint = useMemo(() => {
    if (!picked || picked.kind !== 'dish') return '';
    if (dishMeasure !== 'weight' || picked.cookedGrams === null) {
      return 'How many servings you ate.';
    }
    const per = servingGrams({
      total: {},
      perServing: null,
      servings: picked.dishServings,
      cookedGrams: picked.cookedGrams,
    });
    return `What was on your plate. The whole dish weighs ${picked.cookedGrams} g`
      + (per !== null ? `, so a serving is about ${per} g.` : '.');
  }, [picked, dishMeasure]);

  // The label at the right edge of a dish's amount field, so the field says
  // what it counts: "g" for a weighed plate, and for servings also how many
  // the recipe makes ("of 4 servings").
  const dishAmountSuffix = useMemo(() => {
    if (!picked || picked.kind !== 'dish') return null;
    if (dishMeasure === 'weight') return 'g';
    const makes = picked.dishServings;
    return makes !== null && makes > 0 ? `of ${makes} ${makes === 1 ? 'serving' : 'servings'}` : 'servings';
  }, [picked, dishMeasure]);

  const amountOperators = useAmountOperators();

  // What `amount` becomes for a typed number and unit. In grams with a plate
  // picked, the number is the scale's reading and the plate comes off; a reading
  // that comes to nothing leaves the amount blank, and the weigh-in row says why.
  const composeAmount = (numberText: string, unit: FoodUnitOption | undefined) => {
    if (unit?.key === 'g' && weighIn.picked.length > 0) {
      const net = weighIn.convert(numberText);
      return net?.ok ? composeFoodAmount(String(net.grams), unit) : '';
    }
    return composeFoodAmount(numberText, unit);
  };

  // Picking or dropping a plate re-measures the number already typed. Skipped
  // on arrival so a seeded or recalled amount is left as it was.
  const plateWeightG = weighIn.picked.reduce((sum, c) => sum + c.weightG, 0);
  const lastPlateWeightG = useRef(0);
  useEffect(() => {
    if (lastPlateWeightG.current === plateWeightG) return;
    lastPlateWeightG.current = plateWeightG;
    if (usingFoodUnitPills && amountUnit === 'g') {
      setAmount(composeAmount(amountNumber, foodUnitOptions.find(o => o.key === 'g')));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plateWeightG]);

  // A plate belongs to the food it was weighed under.
  useEffect(() => { weighIn.clear(); }, [picked, weighIn.clear]);

  // The weight field itself is shown as soon as a per-100ml food's unit pill
  // is picked — before an amount is even typed — so the option to save a
  // weight is never hidden behind typing something first. Only `weighable`
  // (which needs a typed, unresolved amount) decides whether Save can
  // actually be pressed. Scoped to the pill flow, same as `weighable`'s own
  // per-100ml volume case: a free-typed amount names no unit until it's
  // parsed, so there's nothing to head the field with in advance.
  const weighUnitLabel = picked?.kind === 'food' && picked.panel?.basis === 'per100ml'
    && foodUnitOptions.length > 0 && amountUnit !== 'other'
    ? foodUnitOptions.find(o => o.key === amountUnit)?.label ?? null
    : null;
  const showWeighField = !!weighUnitLabel && (!built || built.grams === null);

  const handleSaveWeighedPortion = () => {
    if (!picked || !picked.panel || !weighable) return;
    const grams = Number(weighGrams.trim().replace(',', '.'));
    if (!Number.isFinite(grams) || grams <= 0) { haptics.error(); return; }
    const updated = addCustomPortion(picked.panel, weighable.label, weighable.amount, grams);
    if (!updated) { haptics.error(); return; }
    // `panelItemId`, never `itemId` — see its note on the candidate. A food
    // filed against a row that already had figures is pointing at that row
    // while still carrying a database's own panel, and writing a portion back
    // onto it would replace figures nobody asked to replace.
    if (picked.productId) setProductNutrition(picked.productId, updated);
    else if (picked.panelItemId) setItemNutrition(picked.panelItemId, updated);
    else { haptics.error(); return; }
    setPicked({ ...picked, panel: updated });
    setWeighGrams('');
    haptics.success();
  };

  /** A piece weight saved on the food's own row; the amount starts on the pieces weighed. */
  const handleSavePieceWeight = (panel: FoodNutrition, count: number) => {
    if (!picked) return;
    if (picked.productId) setProductNutrition(picked.productId, panel);
    else if (picked.panelItemId) setItemNutrition(picked.panelItemId, panel);
    else { haptics.error(); return; }
    setPicked({ ...picked, panel });
    const unit = foodUnitOptionsFor(panel).find(o => o.key === PIECE_LABEL);
    if (!unit) return;
    setAmountUnit(unit.key);
    setAmountNumber(String(count));
    setAmount(composeAmount(String(count), unit));
  };

  /**
   * Whether the food on screen is one a database answered and the catalog has
   * never heard of.
   *
   * The one candidate with nowhere to go: every other row here came off a
   * `GroceryItem`, an `ItemProduct` or a `Recipe` and already knows what it is.
   * A database result is figures and a description, and without this it stayed
   * that way — the panel rode onto the entry and was gone, so eating the same
   * thing next week meant searching for it again, and the weigh-it offer below
   * had no row to write a portion to at all.
   */
  // ==== correcting the food's own nutrition facts ====
  /**
   * Whether the food's figures live on a row this sheet can write to: a box
   * (`productId`) or the catalog row that holds the panel (`panelItemId`, never
   * `itemId`, for the reason `handleSaveWeighedPortion` gives). A database food
   * nobody filed has no row, so its figures are the database's and not ours to
   * retype.
   */
  const factsEditable = picked?.kind === 'food' && !!picked.panel
    && (!!picked.productId || !!picked.panelItemId);

  /**
   * A mistyped label (16,000 mg of sodium for 160) lives on the catalog row and
   * was copied into every entry logged from it, so correcting only this entry
   * would leave the row wrong for the next scan. The panel is fixed at its
   * source and `picked` takes it, which re-measures the amount through `built`
   * exactly as a changed amount would; Save then revises the entry. Other
   * entries already logged from the row keep the figures they were written with.
   */
  const handleSaveFacts = (panel: FoodNutrition | null) => {
    setFactsOpen(false);
    // Clearing every figure would leave nothing to measure an amount against.
    if (!picked || !panel) return;
    if (picked.productId) setProductNutrition(picked.productId, panel);
    else if (picked.panelItemId) setItemNutrition(picked.panelItemId, panel);
    else return;
    setPicked({ ...picked, panel });
    haptics.success();
  };

  // ==== filing a database food into the grocery catalog ====
  const unfiled = !!picked && picked.fromDatabase && !!picked.panel && picked.itemId === null;

  /** What a just-filed food ended up as, for the line that says so. */
  const filedAs = useMemo(() => {
    if (!picked?.fromDatabase || !picked.itemId) return null;
    return items.find(i => i.id === picked.itemId)?.name ?? null;
  }, [picked, items]);

  /**
   * Filing a database food against a catalog row.
   *
   * **Two separable things happen here and the user decides the second one.**
   * The link is always written: this entry is that food, which is a fact about
   * the entry and costs the catalog nothing. Whether the row's own figures
   * become these figures is a different question, and `catalogPanelWrite` is
   * what says which of the three ways it can go. A row with no record takes
   * them with nothing to ask. A row that already states figures is asked
   * about, and **keeping what it has is offered first**, because the common
   * case is filing a database's "Milk, whole" against a Milk row somebody
   * transcribed off their own carton, and silently replacing that is the one
   * outcome this may not produce.
   */
  const fileInCatalog = (item: GroceryItem) => {
    if (!picked || !picked.panel) return;
    const panel = picked.panel;
    setCatalogPickOpen(false);
    const link = (panelItemId: string | null) => {
      setPicked(current => (current ? { ...current, itemId: item.id, panelItemId } : current));
      haptics.success();
    };
    const verdict = catalogPanelWrite(item.nutrition, panel);
    if (verdict === 'refuse') { haptics.error(); return; }
    if (verdict === 'write') {
      setItemNutrition(item.id, panel);
      link(item.id);
      return;
    }
    askKeepOrReplace(item, () => link(null), () => { setItemNutrition(item.id, panel); link(item.id); });
  };

  /**
   * The question for a catalog row that already states its own figures when
   * other figures are about to be filed against it. Keeping what it has is
   * offered first, for the reason `fileInCatalog` gives; filing a database
   * food and typing a label in by hand both ask it, in the same words.
   */
  const askKeepOrReplace = (item: GroceryItem, keep: () => void, replace: () => void) => {
    Alert.alert(
      `${item.name} already has figures`,
      `Keep the ones already on ${item.name}, or replace them with these? Either way this entry is filed as ${item.name}.`,
      [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        { text: 'Keep its own', onPress: keep },
        { text: 'Replace', style: 'destructive', onPress: replace },
      ],
    );
  };

  // ==== typing nutrition for a food nothing here has figures for ====
  /**
   * Opens the label form for what is typed in the search field, named the way
   * the catalog will name it ("2 lb margarine" files under "margarine", the
   * quantity left for the amount step).
   */
  const openTypedFacts = () => {
    const typed = query.trim();
    if (!typed) return;
    haptics.tap();
    Keyboard.dismiss();
    setTypedAskName(parseGroceryInput(typed).name.trim() || typed);
  };

  /**
   * Files the typed label on a catalog row (minting one off the shopping list
   * when the name is new, as `fileAsNewItem` does) and goes straight to the
   * amount step for it, so typing a food's nutrition is a step on the way to
   * logging it rather than a trip out and back. A name that already has
   * figures asks first, the same question a database food asks.
   */
  const saveTypedFacts = (panel: FoodNutrition | null) => {
    const subject = typedFacts;
    setTypedFacts(null);
    // Nothing typed is the same as Cancel.
    if (!subject || !panel) return;
    const item = ensureCatalogItem(subject.name);
    if (!item) { haptics.error(); return; }
    // A label with a brand or variant is one box, so the figures go on it and
    // not on the generic food. The first box filed also gives a food with no
    // figures something to log by name; later boxes never overwrite it.
    if (subject.brand || subject.variant) {
      const box = addProduct(item.id, { brand: subject.brand, variant: subject.variant }, { promote: false });
      if (!box) { haptics.error(); return; }
      setProductNutrition(box.id, panel);
      if (!item.nutrition) setItemNutrition(item.id, panel);
      haptics.success();
      choose({
        ...itemCandidate(item, panel),
        key: `p:${box.id}`,
        label: `${item.name}, ${describeProduct(box)}`,
        productId: box.id,
      });
      return;
    }
    const verdict = catalogPanelWrite(item.nutrition, panel);
    if (verdict === 'refuse') { haptics.error(); return; }
    const take = () => {
      setItemNutrition(item.id, panel);
      haptics.success();
      choose(itemCandidate(item, panel));
    };
    if (verdict === 'write') { take(); return; }
    askKeepOrReplace(item, () => choose(itemCandidate(item, item.nutrition ?? panel)), take);
  };

  /**
   * Filing it as a new catalog row, minting the row when there isn't one.
   *
   * **The name is asked for first, opening on the database's own** (#2914). A
   * database names a food the way a database does ("Chicken, broilers or
   * fryers, breast, meat only, cooked, roasted"), and filing used to make that
   * the row's name in the grocery catalog with no chance to shorten it, which
   * is then the name it is searched for and listed under from here on. Only
   * the catalog row takes the typed name: this entry keeps the description it
   * was found under, the same as filing it against "Something I already have"
   * does. Add stays off while the name is blank, the way the app's renames
   * treat a blank.
   */
  const fileAsNewItem = () => {
    if (!picked) return;
    const described = picked.label;
    setNamingItem({
      title: 'Add as a new item',
      initial: described,
      placeholder: 'Item name',
      hint: 'Name for this item in your grocery catalog. It isn’t added to your shopping list.',
      saveLabel: 'Add',
      // The database's own name is a fair answer as it stands.
      saveUnchanged: true,
      refusal: () => null,
      onSave: name => {
        // `ensureCatalogItem` rather than `addByName`, the same restraint
        // `FoodLogScreen`'s scan handler takes: eating something is not a
        // plan to buy it, so a row minted here arrives off the list.
        const item = ensureCatalogItem(name);
        if (!item) { haptics.error(); return; }
        fileInCatalog(item);
      },
    });
  };

  // ==== actions: saving, picking from the database, leaving ====
  /**
   * Writes a new entry, with the planned meal it probably answers. Shared by
   * Save and by logging an earlier helping again, so the two can't disagree
   * about which meal plan square a lunch fills. False when the store refused.
   */
  const logNew = (measurement: Omit<FoodLogDraft, 'mealPlanEntryId' | 'at'>): boolean => {
    // A picker hands the helping back and writes nothing.
    if (onPickFood) {
      onPickFood(itemFromPick(measurement));
      return true;
    }
    // A caller that already knows the planned meal (`LogMealEntrySheet`)
    // says so via the prop; a plain manual log
    // has none, so it gets one last chance at `plannedMealForLog` before
    // settling for null — see `matchMealPlanEntry`'s doc comment for why this
    // stays a guess rather than something the store attempts on every save.
    const resolvedMealPlanEntryId = mealPlanEntryId ?? plannedMealForLog(at, {
      slot: measurement.slot ?? null,
      recipeId: measurement.recipeId ?? null,
      names: [measurement.label, query],
    });
    const draft: FoodLogDraft = {
      ...measurement,
      mealPlanEntryId: resolvedMealPlanEntryId,
      at,
      ...holdOnLog(holdFromHealth, healthWriteEnabled),
    };
    const added = addEntry(draft);
    if (!added) {
      haptics.error();
      return false;
    }
    // Each food in a burst is its own decision, so the next starts held again.
    setHoldFromHealth(true);
    if (checkIn) {
      // Refused permission still logs the food; the alert says why no check-in will arrive.
      allowCheckInNotification().then(granted => {
        if (!granted) return;
        startCheckIn({
          sourceKind: 'food',
          sourceId: added.id,
          subject: measurement.label,
          about: checkInAbout,
          minutes: checkInMinutes ?? defaultWaitMinutes('food', measurement.label),
          from: at,
          dayKey: added.dayKey,
        });
      }).catch(() => {});
      setCheckIn(false);
      setCheckInAbout('');
      setCheckInMinutes(null);
    }
    // Eating a catalog product is a moment the person has certainly tried it:
    // ask how it was if it hasn't been rated (ProductRatingOffer).
    if (draft.productId) useGroceryStore.getState().offerProductRating(draft.productId);
    return true;
  };

  /**
   * What happens once a save has landed: close, or with "Add another" on,
   * stay for the next food.
   *
   * `chosenSlot` is deliberately left alone in a burst — a burst is usually
   * one meal's worth of things — and everything else resets the same way the
   * `visible` effect above seeds a fresh open. `refreshRecency` retakes the
   * snapshot `recency`'s own doc comment argues for, since this is the one
   * path where something did happen while the sheet stayed open.
   *
   * From the amount half, the search field doesn't exist yet to focus: `picked`
   * is still truthy, so the JSX is still on the amount-entry branch and
   * `searchFilter.inputRef` points at nothing. `pendingBurstFocus` hands the
   * actual `.focus()` to the effect above, which fires once the reset has
   * committed and the search field has mounted in its place. From the list
   * half (an earlier helping logged again) the field is already there, and
   * `seed` carries its focus across on its own.
   */
  /**
   * Logs a container, or a share of it, under its own name with the figures it
   * carries. Logging a helping is not finishing the container: that is its own
   * action, which now finds this entry and has nothing left to ask.
   */
  const logContainer = (l: Leftover, figures: ContainerFigures, factor = 1, share = '') => {
    haptics.success();
    Keyboard.dismiss();
    let nutrition = figures.nutrition;
    let grams = figures.grams;
    let quantity = figures.quantity;
    if (factor !== 1) {
      const amounts: Partial<Record<NutrientKey, number>> = {};
      for (const k of NUTRIENT_KEYS) {
        const v = nutrition.amounts[k];
        if (v !== undefined) amounts[k] = Math.round(v * factor * 10) / 10;
      }
      grams = grams === null ? null : Math.round(grams * factor);
      quantity = `${share} of the container`;
      const scaled = helpingNutrition(amounts, quantity, grams, nutrition.source);
      if (!scaled) return;
      nutrition = scaled;
    }
    const ok = logNew({
      label: l.title,
      quantity,
      grams,
      nutrition,
      slot: chosenSlot,
      recipeId: figures.source === 'recipe' ? l.recipeId : null,
    });
    if (ok) afterSave(l.title);
  };

  /** "How much?" for a container, since few people eat the whole thing. */
  const askContainerShare = (l: Leftover, figures: ContainerFigures) => {
    haptics.tap();
    Keyboard.dismiss();
    setShareAsk({ leftover: l, figures });
  };

  /**
   * A container with no figures yet. A recipe's goes to the recipe's own
   * servings step in this sheet; anything else gets the Estimate panel, already
   * describing it, and what it comes to is kept on the container afterwards.
   */
  const startContainerFigures = (l: Leftover) => {
    haptics.tap();
    Keyboard.dismiss();
    const dish = l.recipeId ? candidates.find(c => c.recipeId === l.recipeId) : undefined;
    if (dish) { choose(dish); return; }
    fridgeEstimateRef.current = { id: l.id, title: l.title };
    searchFilter.seed(l.title);
    setEstimateKey(k => k + 1);
    setEstimateOpen(true);
  };

  const afterSave = (label: string) => {
    haptics.success();
    if (burstMode) {
      setBurstAdded(prev => [...prev, label]);
      searchFilter.seed(initialQuery ?? '');
      if (picked) pendingBurstFocus.current = true;
      setPicked(null);
      setAlcohol(null);
      setAmount('');
      setAmountUnit(null);
      setAmountNumber('');
      setRecalledAmount(null);
      closeDatabase();
      setEstimateOpen(false);
      refreshRecency();
      return;
    }
    Keyboard.dismiss();
    onClose();
  };

  /**
   * A described meal saved for later instead of logged. Nothing went in the
   * log, so it skips `afterSave`'s "added" list; with "Add another" on it only
   * resets the field for the next food.
   */
  const afterQueue = () => {
    haptics.success();
    if (burstMode) {
      searchFilter.seed(initialQuery ?? '');
      closeDatabase();
      setEstimateOpen(false);
      return;
    }
    Keyboard.dismiss();
    onClose();
  };

  // A food logged from a sheet raised over this one (a scan, a saved meal). It is
  // the same save as one made here, so it takes the same path: stay open for
  // the next food with "Add another" on, and the caller closes this sheet only
  // when it returns false. Set on every render so the closure sees the current
  // `burstMode`.
  useImperativeHandle(ref, () => ({
    keepOpenAfterLog: (label: string) => {
      if (!burstMode) return false;
      afterSave(label);
      return true;
    },
  }));

  // An amount the person set that reads like a weight in the wrong unit is asked
  // about before it is logged. One filled in from last time, or an entry's own
  // amount left as it was, is not: neither is a slip made in this sheet.
  const handleSave = () => {
    if (picked?.kind === 'food' && picked.panel && built) {
      const typed = amount.trim();
      const untouched = typed === (recalledAmount ?? '') || (editing && typed === seededRef.current?.amount);
      const large = untouched ? null : largeAmountWarning(picked.panel, typed, picked.label);
      if (large) { confirmLargeAmount(large, commitSave); return; }
    }
    commitSave();
  };

  const commitSave = () => {
    if (!picked || !built) return;
    const answeredExtras = varyingResolved.filter(r => r.resolved).map(r => r.line.name);
    // A dish says how much in the words its helping already chose ("320 g",
    // "2 servings"); a food is recorded as the amount that was typed.
    const measured = built.quantity ?? amount.trim();
    const quantity = answeredExtras.length > 0
      ? `${measured}, plus ${answeredExtras.join(', ')}`
      : measured;
    const measurement = {
      label: picked.label,
      quantity,
      grams: built.grams,
      nutrition: finalNutrition ?? built.nutrition,
      // The database's own panel, kept on the entry while no catalog row holds
      // it, so the amount can be corrected later (see FoodLogEntry.sourcePanel).
      // Null for everything else, which on a correction also clears one that
      // no longer describes how the helping was measured: it was re-measured
      // against a row, or it is a different food now.
      sourcePanel: picked.fromDatabase && picked.panel ? panelToKeep(picked.panel, picked.itemId !== null) : null,
      slot: chosenSlot,
      recipeId: picked.recipeId,
      itemId: picked.itemId,
      productId: picked.productId,
    };
    if (editing) {
      // `reviseEntry` rather than `updateEntry`, because this reaches the
      // figures: the samples the entry already wrote to Health are retracted
      // and the corrected ones written in their place. The row keeps its id,
      // so its position in the day and the meal plan square it points back at
      // both survive the correction.
      reviseEntry(editing.id, measurement);
    } else if (!logNew(measurement)) {
      return;
    }
    // Written only once the entry is, so a refused log leaves the pantry as it
    // was. The same write the pantry review's three answers make.
    if (pantryAnswer && picked.itemId && !editing && !onPickFood) answerPantryReview(picked.itemId, pantryAnswer, { addToList: pantryAddToList, productId: picked.productId, anyProduct: pantryAnyProduct });
    afterSave(picked.label);
  };

  /**
   * An earlier helping of something linked to no row, logged again as it was
   * (#2914). The same figures under the same claim, and the panel it kept if
   * it kept one, the way `duplicateEntry` copies an entry; see
   * `recentUnlinkedHelpings` for why these are offered at all. It lands in the
   * meal the sheet's pills show, "Other" included.
   */
  const logHelpingAgain = (entry: FoodLogEntry) => {
    const again = helpingAgain(entry);
    const logged = logNew({
      ...again,
      slot: chosenSlot,
      recipeId: null,
      itemId: null,
      productId: null,
    });
    if (logged) afterSave(again.label);
  };

  /** An earlier helping logged at the weight typed in the search (`helpingAtTypedWeight`). */
  const logHelpingTyped = (entry: FoodLogEntry, helping: RecalledHelping) => {
    const logged = logNew({
      label: entry.label,
      quantity: helping.quantity,
      grams: helping.grams,
      nutrition: helping.nutrition,
      sourcePanel: helping.sourcePanel,
      slot: chosenSlot,
      recipeId: null,
      itemId: null,
      productId: null,
    });
    if (logged) afterSave(entry.label);
  };

  /** An estimated helping logged again at the amount the card chose, as a multiple of its whole. */
  const logHelpingAtAmount = (entry: FoodLogEntry, patch: EstimateAmountPatch, slot: MealSlot | null) => {
    const logged = logNew({
      label: entry.label,
      quantity: patch.quantity,
      grams: patch.grams,
      nutrition: patch.nutrition,
      sourcePanel: patch.sourcePanel,
      slot,
      recipeId: null,
      itemId: null,
      productId: null,
    });
    if (logged) afterSave(entry.label);
  };

  /**
   * The row body of an earlier helping: change the amount first, where the +
   * logs it as it was. An estimate opens "Change amount", the question its
   * figures can answer (a multiple of the whole it described). A database
   * food that kept its panel opens the ordinary amount form on that panel, at
   * the weight it was logged at, so it is re-measured rather than multiplied.
   * Anything else has no amount to change, so the row logs it as recorded.
   */
  const openHelping = (entry: FoodLogEntry) => {
    haptics.tap();
    // A weight typed in the search is the amount the step opens on, and what a
    // food that has no step logs.
    const typed = helpingAtTypedWeight(entry, query, new Date());
    if (wholeEstimate(entry)) {
      Keyboard.dismiss();
      setAmountHelpingFactor(typedEstimateFactor(entry, query));
      setAmountHelping(entry);
      return;
    }
    const panel = keptDatabasePanel(entry);
    if (!panel) { if (typed) logHelpingTyped(entry, typed); else logHelpingAgain(entry); return; }
    handleDbPick(panel, entry.label);
    const grams = foodUnitOptionsFor(panel).find(o => o.key === 'g');
    const typedGrams = descriptionClauses(query).length === 1 ? describedGrams(query) : null;
    const startGrams = typedGrams ? parseFloat(typedGrams) : entry.grams;
    if (grams && startGrams) {
      const number = String(startGrams);
      setAmountUnit('g');
      setAmountNumber(number);
      setAmount(composeFoodAmount(number, grams));
    }
  };

  // Nothing here has a `GroceryItem` or `ItemProduct` behind it, so there is
  // no row to attach the panel to — the candidate carries it directly, same
  // as a picked dish carries `servingPanel` rather than pointing at one.
  const handleDbPick = (nutrition: FoodNutrition, description: string) => {
    setAlcohol(null);
    setPicked(databaseCandidate(`db:${description}`, description, nutrition));
    setRecalledAmount(null);
    const options = foodUnitOptionsFor(nutrition);
    const serving = options.find(o => o.key === 'serving' && o.key === options[0]?.key);
    const start = serving ? composeFoodAmount('1', serving) : '';
    pickedAmountRef.current = start;
    setAmount(start);
    setAmountUnit(options[0]?.key ?? null);
    setAmountNumber(serving ? '1' : '');
  };

  // The dirty check and confirm behind both Cancel and "Open Settings" from
  // the nested NutritionSearchSheet — the latter needs to close this whole
  // sheet too (see that sheet's own onOpenSettings note), and shouldn't
  // silently drop a draft any more than Cancel does.
  const requestClose = (onClosed: () => void) => {
    // A correction opens with fields already filled, so "nothing typed yet"
    // is not what clean means for one: it is measured against what the entry
    // was seeded with instead. Otherwise every look at an entry would end in
    // a discard confirm.
    const seeded = seededRef.current;
    const answeredExtra = Object.values(varyingAmounts).some(v => v.trim());
    const dirty = seeded
      ? (picked?.key ?? null) !== seeded.key
        || amount.trim() !== seeded.amount
        || chosenSlot !== seeded.slot
        || answeredExtra
        || (!!editing && Math.abs(alcoholGrams - alcoholGramsOf(editing.nutrition)) > 0.05)
      : picked
        ? amount.trim() !== pickedAmountRef.current.trim() || answeredExtra || alcohol !== null
        : !!amount.trim() || estimateOpen || isDescriptionDraft(query);
    if (!dirty) { Keyboard.dismiss(); onClosed(); return; }
    // Only an entry that already existed has changes to name; a new one just hasn't been logged.
    const changed = seeded ? changedList([
      ['food', (picked?.key ?? null) !== seeded.key],
      ['amount', amount.trim() !== seeded.amount],
      ['meal', chosenSlot !== seeded.slot],
      ['extra answers', answeredExtra],
      ['alcohol', !!editing && Math.abs(alcoholGrams - alcoholGramsOf(editing.nutrition)) > 0.05],
    ]) : '';
    confirmDiscard(() => { Keyboard.dismiss(); onClosed(); }, { changed });
  };

  const handleCancel = () => requestClose(onClose);

  // The one door into the food database search, shared by the button under
  // the field and the empty state so a missing key is answered the same way
  // from both. It searches what is typed, inline: a network request, so only
  // on this tap, never as the field changes.
  const openFoodDatabase = () => {
    haptics.tap();
    Keyboard.dismiss();
    if (hasFdcKey) {
      const text = query.trim();
      if (!text) return;
      setDbOpen(true);
      setDbQuery(text);
      setDbShowAll(false);
      void db.run(text);
      return;
    }
    // The key row is shown only while lookups are on, so with them off this
    // lands on the switch that brings it back.
    const entryId = productLookupEnabled ? 'fdcApiKey' : 'productLookupEnabled';
    requestClose(() => { onClose(); navigateToFoodSearchSettings(navigation, entryId); });
  };

  // Shut, and anything in flight with it, so a late reply lands nowhere.
  function closeDatabase() {
    setDbOpen(false);
    setDbQuery('');
    setDbShowAll(false);
    db.reset();
  }

  const pickDatabaseFood = async (row: RankedFood) => {
    if (db.picking) return;
    haptics.tap();
    const found = await db.pick(row);
    if (!found) return;
    closeDatabase();
    handleDbPick(found.nutrition, found.description);
  };

  const openEstimate = () => {
    if (!query.trim()) return;
    haptics.tap();
    Keyboard.dismiss();
    // Already open: the panel brings its own Estimate row back once the field
    // differs from what it estimated, so a second tap has nothing to add.
    if (estimateOpen) return;
    setEstimateKey(k => k + 1);
    setEstimateOpen(true);
  };

  /**
   * The one camera ("Scan or photograph"). What it hands back is routed by the
   * mode it was in: a meal photo goes straight to the estimate panel, with
   * whatever is typed in the field beside it (the model proposes and nothing is
   * logged until the panel's Log); a package photo asks which food it is first;
   * a barcode goes to the scanner as its first row.
   */
  const [cameraOpen, setCameraOpen] = useState(false);
  // Asked every time, with the search field's text as Food: a typed name may
  // already have the brand in it, and only this sheet can say which part is which.
  const [labelAsk, setLabelAsk] = useState(false);
  // The photographed label the name is being asked for.
  const [labelPhoto, setLabelPhoto] = useState<RecipePhoto | null>(null);
  // Whatever the camera was left open on does not outlive this sheet.
  useEffect(() => {
    if (visible) return;
    setCameraOpen(false);
    setLabelAsk(false);
    setLabelPhoto(null);
  }, [visible]);
  const cameraModes = captureModes({ package: !!onScan && !!onPhotographLabel, meal: !!canEstimate });
  const openCamera = () => {
    haptics.tap();
    Keyboard.dismiss();
    setCameraOpen(true);
  };
  const handleCameraPhoto = (mode: CaptureMode, photo: RecipePhoto) => {
    setCameraOpen(false);
    if (mode === 'meal') {
      setEstimatePhoto(photo);
      setEstimateKey(k => k + 1);
      setEstimateOpen(true);
      return;
    }
    setLabelPhoto(photo);
    setLabelAsk(true);
  };
  const handleCameraCode = (gtin: string) => {
    setCameraOpen(false);
    onScan?.(gtin);
  };

  /**
   * The + on a food logged before: the same pick the row's body makes, then
   * the same Save the amount step's Add makes, at the amount it was last
   * logged in. Nothing is measured here, so a quick log can't disagree with
   * a typed one: `choose` sets the amount, `built` measures it, and the
   * effect below saves once both have committed. When the result needs
   * something only the amount step can ask (an amount-varies line, or an
   * amount the food can no longer measure), it stops on that step instead
   * of logging without it.
   */
  const quickLogKey = useRef<string | null>(null);
  const quickLog = (candidate: Candidate) => {
    haptics.tap();
    quickLogKey.current = candidate.key;
    choose(candidate);
  };
  useEffect(() => {
    const key = quickLogKey.current;
    if (!key || picked?.key !== key) return;
    quickLogKey.current = null;
    if (built && varyingLines.length === 0) handleSave();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked, built, varyingLines]);

  // ==== render. Everything below is JSX ====
  // Each section's rows are one card, rounded at its ends with a divider
  // between rows, rather than a separate card per row.
  const grouped = (index: number, count: number) => [index === 0 && styles.rowFirst, index === count - 1 && styles.rowLast];
  const divider = (index: number) => (index > 0 ? <View style={styles.rowDivider} pointerEvents="none" /> : null);
  const renderRow = (item: Candidate, index: number, count: number) => {
    const recalled = editing ? null : recallFor(item);
    // The plus logs the amount last time's helping had, so the row says it.
    const meta = factLines([recalled && describeRecalledAmount(recalled), item.detail]);
    const body = (
      <>
        <View style={styles.rowText}>
          <Text style={styles.rowTitle}>{item.label}</Text>
          <FactLines style={styles.rowMeta} numberOfLines={2} facts={meta} />
        </View>
        {!recalled && <Ionicons name="chevron-forward" size={iconSize.sm} color={colors.textTertiary} />}
      </>
    );
    if (!recalled) {
      return (
        <TouchableOpacity
          style={[styles.row, ...grouped(index, count)]}
          activeOpacity={interaction.activeOpacity}
          onPress={() => { haptics.tap(); choose(item); }}
          accessibilityRole="button"
          accessibilityLabel={`Log ${item.label}`}
        >
          {divider(index)}
          {body}
        </TouchableOpacity>
      );
    }
    // Laid out like an earlier helping's row: the body opens the amount, the
    // plus logs it at last time's amount.
    return (
      <View style={[styles.row, styles.helpingRow, ...grouped(index, count)]}>
        {divider(index)}
        <TouchableOpacity
          style={[styles.helpingBody, styles.quickBody]}
          activeOpacity={interaction.activeOpacity}
          onPress={() => { haptics.tap(); choose(item); }}
          accessibilityRole="button"
          accessibilityLabel={`Log ${item.label}`}
        >
          {body}
        </TouchableOpacity>
        <HoverTouchable
          style={styles.helpingAdd}
          activeOpacity={interaction.activeOpacity}
          onPress={() => quickLog(item)}
          accessibilityRole="button"
          accessibilityLabel={`Log ${item.label} again, ${describeRecalledAmount(recalled)}`}
        >
          <QuickAddGlyph icon="add" colors={colors} styles={styles} />
        </HoverTouchable>
      </View>
    );
  };

  // While searching, what matches the catalog comes first and the earlier
  // helpings follow it: someone typing "oat milk" wants the food, not the
  // three most recent estimates that happen to mention it. With nothing typed
  // they stay on top as quick recents.
  const helpingsAfterResults = query.trim().length > 0 && results.length > 0;
  const helpingsBlock = helpings.length > 0 ? (
    <View style={helpingsAfterResults ? styles.footerGap : undefined}>
      <Text style={[styles.label, styles.helpingsLabel]}>Recently logged</Text>
      {helpings.map((entry, index) => {
        // A weight typed in the search ("181g steamed") is the amount the + logs.
        const typed = helpingAtTypedWeight(entry, query, new Date());
        const typedGrams = describedGrams(query);
        const meta = describeFoodLogEntry(typed ? { ...entry, quantity: typed.quantity, nutrition: typed.nutrition } : entry);
        const unusedWeightNote = !typed && typedGrams && descriptionClauses(query).length === 1
          ? `Not ${typedGrams.replace(/g$/, ' g')}: this food has no recorded weight to measure it against.`
          : null;
        return (
          <View key={entry.id} style={[styles.row, styles.helpingRow, ...grouped(index, helpings.length)]}>
            {divider(index)}
            {/* The body opens the amount first, like a row below. */}
            <TouchableOpacity
              style={styles.helpingBody}
              activeOpacity={interaction.activeOpacity}
              onPress={() => openHelping(entry)}
              accessibilityRole="button"
              accessibilityLabel={`Change amount of ${entry.label}, ${meta.join(', ')}`}
            >
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>{entry.label}</Text>
                <FactRow style={styles.rowMeta} facts={meta} />
                {unusedWeightNote && <Text style={styles.rowMeta}>{unusedWeightNote}</Text>}
              </View>
            </TouchableOpacity>
            {/* The plus logs it as it was, or at the weight typed, at once. */}
            <HoverTouchable
              style={styles.helpingAdd}
              activeOpacity={interaction.activeOpacity}
              onPress={() => (typed ? logHelpingTyped(entry, typed) : logHelpingAgain(entry))}
              accessibilityRole="button"
              accessibilityLabel={`Log ${entry.label} again, ${meta.join(', ')}`}
            >
              <QuickAddGlyph icon="add" colors={colors} styles={styles} />
            </HoverTouchable>
          </View>
        );
      })}
      {!helpingsAfterResults && results.length > 0 && (
        <Text style={[styles.label, styles.listLabel]}>Foods and recipes</Text>
      )}
    </View>
  ) : null;

  // Above the foods, since a name someone saved a meal under is a name they
  // chose to look it up by. Rows laid out like an earlier helping's: the body
  // opens the meal for changes, the plus logs it as it was saved.
  const savedBlock = savedMatches.length > 0 ? (
    <View style={usual.length > 0 || (helpings.length > 0 && !helpingsAfterResults) ? styles.usualGap : undefined}>
      <Text style={[styles.label, styles.helpingsLabel]}>Saved meals</Text>
      {savedMatches.map((meal, index) => {
        const calories = savedMealCalories(meal.items);
        const meta = factLines([`${meal.items.length} ${meal.items.length === 1 ? 'item' : 'items'}`, calories !== null && `${calories} cal`]);
        return (
          <View key={meal.id} style={[styles.row, styles.helpingRow, ...grouped(index, savedMatches.length)]}>
            {divider(index)}
            <TouchableOpacity
              style={styles.helpingBody}
              activeOpacity={interaction.activeOpacity}
              onPress={() => { haptics.tap(); Keyboard.dismiss(); onPickSavedMeal?.(meal); }}
              accessibilityRole="button"
              accessibilityLabel={`Change ${meal.name} before logging, ${meta.join(', ')}`}
            >
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>{meal.name}</Text>
                <FactRow style={styles.rowMeta} facts={meta} />
              </View>
            </TouchableOpacity>
            <HoverTouchable
              style={styles.helpingAdd}
              activeOpacity={interaction.activeOpacity}
              onPress={() => {
                // A meal with an either/or has a question in it, which the review sheet asks.
                if (hasChoices(meal)) { haptics.tap(); Keyboard.dismiss(); onPickSavedMeal?.(meal); return; }
                haptics.success(); Keyboard.dismiss(); onLogSavedMeal?.(meal, chosenSlot);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Log ${meal.name} as saved, ${meta.join(', ')}`}
            >
              <QuickAddGlyph icon="add" colors={colors} styles={styles} />
            </HoverTouchable>
          </View>
        );
      })}
      {/* The helpings and usual blocks label the list when they are in the header; with neither, this does. */}
      {results.length > 0 && usual.length === 0 && helpings.length === 0 && fridge.length === 0 && (
        <Text style={[styles.label, styles.listLabel]}>Foods and recipes</Text>
      )}
    </View>
  ) : null;

  // What is in the fridge, above this meal's usual foods: a container is
  // something the person put there to be eaten. Rows laid out like a saved
  // meal's. The body and the plus both ask how much of it. A
  // container with no figures shows a sparkle instead, which starts the
  // estimate rather than logging a food nobody can count.
  const fridgeBlock = fridge.length > 0 ? (
    <View style={usual.length > 0 || (helpings.length > 0 && !helpingsAfterResults) || savedMatches.length > 0 ? styles.usualGap : undefined}>
      <Text style={[styles.label, styles.helpingsLabel]}>In your fridge</Text>
      {fridge.map((l, index) => {
        const figures = fridgeFigures.get(l.id) ?? null;
        const calories = figures?.nutrition.amounts.calorieKcal;
        const facts = [
          ...leftoverFacts(l),
          ...(calories !== undefined
            ? [`${Math.round(calories)} cal${figures?.nutrition.source === 'estimated' ? ' (estimate)' : ''}`]
            : []),
        ];
        const meta = facts.join(', ');
        return (
          <View key={l.id} style={[styles.row, styles.helpingRow, ...grouped(index, fridge.length)]}>
            {divider(index)}
            <TouchableOpacity
              style={styles.helpingBody}
              activeOpacity={interaction.activeOpacity}
              onPress={() => (figures ? askContainerShare(l, figures) : startContainerFigures(l))}
              accessibilityRole="button"
              accessibilityLabel={figures ? `Choose how much of ${l.title} to log, ${meta}` : `Find the nutrition of ${l.title}, ${meta}`}
            >
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>{l.title}</Text>
                <FactLines style={styles.rowMeta} facts={figures ? facts : [...facts, 'No nutrition yet']} />
              </View>
            </TouchableOpacity>
            <HoverTouchable
              style={styles.helpingAdd}
              activeOpacity={interaction.activeOpacity}
              onPress={() => (figures ? askContainerShare(l, figures) : startContainerFigures(l))}
              accessibilityRole="button"
              accessibilityLabel={figures ? `Choose how much of ${l.title} to log, ${meta}` : `Estimate the nutrition of ${l.title}`}
            >
              <QuickAddGlyph icon={figures ? 'add' : 'sparkles-outline'} colors={colors} styles={styles} />
            </HoverTouchable>
          </View>
        );
      })}
      {usual.length === 0 && helpings.length === 0 && results.length > 0 && (
        <Text style={[styles.label, styles.listLabel]}>Foods and recipes</Text>
      )}
    </View>
  ) : null;

  // Yesterday's helpings at this meal, logged again in one tap, each as it
  // was (its panel, amount and the row it came from), into the meal chosen
  // here. Each goes through `logNew`, so each finds its planned meal and its
  // Health write the way a single log does.
  const logYesterday = () => {
    if (!chosenSlot) return;
    Keyboard.dismiss();
    let logged = 0;
    for (const e of yesterday) {
      const ok = logNew({
        ...helpingAgain(e),
        slot: chosenSlot,
        recipeId: e.recipeId,
        itemId: e.itemId,
        productId: e.productId,
      });
      if (ok) logged += 1;
    }
    if (logged > 0) afterSave(`${MEAL_SLOT_LABELS[chosenSlot]} from yesterday`);
  };
  const yesterdayCalories = entriesCalories(yesterday);
  const yesterdayBlock = yesterday.length > 0 && chosenSlot ? (
    <View style={styles.usualGap}>
      <Text style={[styles.label, styles.helpingsLabel]}>Same as yesterday</Text>
      <View style={[styles.row, styles.yesterdayRow, ...grouped(0, 1)]}>
        <View style={styles.rowText}>
          <Text style={styles.rowTitle} numberOfLines={2}>{yesterday.map(e => e.label).join(', ')}</Text>
          <FactRow
            style={styles.rowMeta}
            facts={factLines([`${yesterday.length} ${yesterday.length === 1 ? 'item' : 'items'}`, yesterdayCalories !== null && `${yesterdayCalories} cal`])}
          />
        </View>
        <InlineAction
          label="Log all"
          onPress={() => { haptics.tap(); logYesterday(); }}
          accessibilityLabel={`Log yesterday’s ${MEAL_SLOT_LABELS[chosenSlot].toLowerCase()} again: ${yesterday.map(e => e.label).join(', ')}`}
        />
      </View>
    </View>
  ) : null;

  // This meal's usual foods, above the earlier helpings and the list. Rows
  // like the list's own, since that's what they are.
  const usualBlock = usual.length > 0 && chosenSlot ? (
    <View style={helpings.length > 0 ? styles.usualGap : undefined}>
      <Text style={[styles.label, styles.helpingsLabel]}>
        {`Your usual ${MEAL_SLOT_LABELS[chosenSlot].toLowerCase()}`}
      </Text>
      {usual.map((item, index) => <React.Fragment key={item.key}>{renderRow(item, index, usual.length)}</React.Fragment>)}
      {/* The helpings block labels the list when it is there; with none, this does. */}
      {helpings.length === 0 && results.length > 0 && (
        <Text style={[styles.label, styles.listLabel]}>Foods and recipes</Text>
      )}
    </View>
  ) : null;

  // What the two lookups answer, at the top of the list: the estimate
  // first, since it is about everything typed, then the database's matches.
  const dbRows = dbShowAll ? db.ranked : db.ranked.slice(0, DB_ROWS_SHOWN);
  const hasQuery = query.trim() !== '';
  // What the note says (and only names the offers that are on screen) is
  // `foodListEmptyNote`, so it is tested and can't drift from the buttons.
  const emptyListNote = foodListEmptyNote({
    unfiguredRecipes,
    anyLoggable: candidates.length > 0,
    hasHelpings: helpings.length > 0,
    query,
    hasFdcKey,
    canEstimate: !!canEstimate,
  });
  const dbStale = dbOpen && !!db.searchedFor && hasQuery && query.trim() !== db.searchedFor;
  // The way past the foods this app already has figures for, offered as the
  // first rows of the list once there is text to send. Always offered apart
  // from the estimate's own gate: the list only holds foods that already have
  // figures, and these are the way to one that doesn't. Each leaves while its
  // own results are open, which have their own way to search again.
  const offerDatabase = hasQuery && !dbOpen;
  // One tile for the camera, named for what it can be pointed at: a package
  // (barcode or label) when that is offered, else only the meal.
  const startTiles: { label: string; icon: React.ComponentProps<typeof Ionicons>['name']; onPress: () => void }[] = [];
  if (cameraModes.length > 0) {
    startTiles.push(cameraModes.includes('package')
      ? { label: 'Scan or photograph', icon: 'camera-outline', onPress: openCamera }
      : { label: 'Photograph your meal', icon: 'restaurant-outline', onPress: openCamera });
  }
  if (onSavedMeal) startTiles.push({ label: 'Log a saved meal', icon: 'bookmark-outline', onPress: () => { haptics.tap(); Keyboard.dismiss(); onSavedMeal(); } });
  const offerEstimate = hasQuery && !!canEstimate && !estimateOpen;
  // "Add nutrition" is always offered once there is text: the list holds only
  // foods that already have nutrition, and typing the label in is the one way
  // to a new food that needs neither a key nor a model. It has no results of
  // its own to leave, unlike the other two.
  const lookupOffers = hasQuery ? (
    <View style={styles.lookupOffers}>
      <InlineAction
        icon="create-outline"
        label="Add nutrition"
        onPress={openTypedFacts}
        style={styles.lookupOffer}
        accessibilityLabel={`Add the nutrition of ${query.trim()} from its label`}
      />
      {offerDatabase && (
        <InlineAction
          icon="search-outline"
          label={hasFdcKey ? 'Food database' : 'Database key'}
          onPress={openFoodDatabase}
          style={styles.lookupOffer}
          accessibilityLabel={hasFdcKey
            ? `Search a food database for ${query.trim()}`
            : 'Add a food database key in Settings'}
        />
      )}
      {offerEstimate && (
        <InlineAction
          icon="sparkles-outline"
          label="Estimate"
          onPress={openEstimate}
          style={styles.lookupOffer}
          accessibilityLabel={`Estimate the nutrition of ${query.trim()}`}
        />
      )}
    </View>
  ) : null;
  const lookupBlock = (estimateOpen || dbOpen) ? (
    <View style={styles.lookupBlock}>
      {estimateOpen && (
        <EstimatePanel
          key={estimateKey}
          description={query}
          onDescriptionChange={text => searchFilter.seed(text)}
          slot={chosenSlot}
          at={at}
          mealPlanEntryId={mealPlanEntryId ?? plannedMealForLog(at, { slot: chosenSlot, recipeId: null, names: [query] })}
          holdFromHealth={holdFromHealth}
          onHoldChange={setHoldFromHealth}
          onPickRecipe={recipeId => {
            // A recipe is logged in servings, which the panel doesn't ask, so
            // it hands the dish to this sheet's own amount step, already picked.
            const dish = candidates.find(c => c.recipeId === recipeId);
            setEstimateOpen(false);
            if (dish) choose(dish);
          }}
          onLogged={label => {
            setEstimateOpen(false);
            // The estimate was made for a container: keep it there, but only
            // when the description is still the container's own name, so a
            // "half of the curry" typed over it is not stored as the whole.
            const forContainer = fridgeEstimateRef.current;
            fridgeEstimateRef.current = null;
            if (forContainer && query.trim().toLowerCase() === forContainer.title.toLowerCase()) {
              const today = dayKeyOf(getCurrentDayStart());
              const written = recentEntries(today, today)
                .filter(e => e.nutrition.source === 'estimated')
                .sort((a, b) => b.atISO.localeCompare(a.atISO))[0];
              if (written) useLeftoverStore.getState().setLeftoverNutrition(forContainer.id, { ...written.nutrition, servingText: 'whole container' });
            }
            afterSave(label);
          }}
          onQueued={afterQueue}
          reviewing={reviewing && reviewId === reviewing.id ? reviewing : null}
          onDismiss={() => { setEstimateOpen(false); setReviewId(null); }}
          onLogAction={setEstimateLog}
          photo={estimatePhoto}
        />
      )}
      {dbOpen && (
        <View>
          <View style={styles.lookupHead}>
            <Text style={[styles.label, styles.lookupTitle]}>Food database</Text>
            {db.searching && <ActivityIndicator size="small" color={colors.textSecondary} />}
            <HoverTouchable
              style={styles.lookupClose}
              activeOpacity={interaction.activeOpacity}
              onPress={() => { haptics.tap(); closeDatabase(); }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close the food database results"
            >
              <Ionicons name="close" size={iconSize.sm} color={colors.textSecondary} />
            </HoverTouchable>
          </View>
          {!!db.error && (
            <View style={styles.lookupNote}>
              <Text style={styles.lookupNoteText}>{db.error}</Text>
              {!!db.errorSettingsEntryId && (
                <InlineAction
                  style={styles.openSettings}
                  label="Open Settings"
                  variant="neutral"
                  onPress={() => {
                    const entryId = db.errorSettingsEntryId;
                    if (!entryId) return;
                    haptics.tap();
                    requestClose(() => { onClose(); navigateToFoodSearchSettings(navigation, entryId); });
                  }}
                />
              )}
            </View>
          )}
          {db.searched && !db.searching && !db.error && db.ranked.length === 0 && (
            <Text style={[styles.lookupNoteText, styles.lookupNote]}>
              No matching foods. Try a plainer name, like “Onions, raw”. This database doesn’t list foods by brand.
            </Text>
          )}
          {db.searching && dbRows.length === 0 && (
            <Skeleton label="Searching">
              <GhostFoodRows
                rowStyles={styles}
                rows={DB_ROWS_SHOWN}
                joined={(index, count) => ({ style: grouped(index, count), divider: divider(index) })}
              />
            </Skeleton>
          )}
          {dbRows.map((row, index) => (
            <TouchableOpacity
              key={row.candidate.fdcId}
              style={[styles.row, ...grouped(index, dbRows.length)]}
              activeOpacity={interaction.activeOpacity}
              disabled={!!db.picking}
              onPress={() => void pickDatabaseFood(row)}
              accessibilityRole="button"
              accessibilityLabel={`Log ${row.candidate.description}, from a food database`}
            >
              {divider(index)}
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>{row.candidate.description}</Text>
                <FactRow style={styles.rowMeta} facts={factLines([row.candidate.category, `${row.candidate.reports.length} nutrients`])} />
              </View>
              {db.picking === row.candidate.fdcId
                ? <ActivityIndicator color={colors.textSecondary} />
                : <Ionicons name="chevron-forward" size={iconSize.sm} color={colors.textTertiary} />}
            </TouchableOpacity>
          ))}
          {!dbShowAll && db.ranked.length > DB_ROWS_SHOWN && (
            <InlineAction
              label={`Show ${db.ranked.length - DB_ROWS_SHOWN} more`}
              variant="neutral"
              onPress={() => { haptics.tap(); setDbShowAll(true); }}
            />
          )}
          {/* The field has moved on since this search, so the results are
              said to be for the old text and a search for the new one is a tap. */}
          {dbStale && (
            <InlineAction
              label="Search again"
              accessibilityLabel={`Search the food database for ${query.trim()}`}
              icon="search-outline"
              variant="neutral"
              onPress={openFoodDatabase}
              style={styles.lookupAgain}
            />
          )}
        </View>
      )}
    </View>
  ) : null;

  return (
    <SheetModal name="What did you eat?" visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={handleCancel}>
      <View style={styles.root}>
        <View style={styles.header}>
          <View style={styles.headerRow}>
            {picked && !editing
              ? <SheetHeaderButton label="Back" role="cancel" onPress={changeFood} minWidth={64} />
              : <SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={handleCancel} minWidth={64} />}
            {!picked && (
              <Text style={styles.headerTitle} numberOfLines={1}>
                {editing ? 'What was it?' : onPickFood ? 'Add a food' : 'What did you eat?'}
              </Text>
            )}
            {/* While the Estimate panel is open there is no picked food for Log
                to save, so it runs the same action as the pinned Log button. */}
            {!editing && !picked && estimateOpen && !!estimateLog
              ? <SheetHeaderButton label="Log" onPress={estimateLog.run} disabled={estimateLog.loading} minWidth={64} />
              : <SheetHeaderButton label={editing ? BUTTON_LABEL.save : onPickFood ? 'Add' : 'Log'} onPress={handleSave} disabled={!built} minWidth={64} />}
          </View>
        </View>

        {picked ? (
          // Scrolls, because this half can outgrow the sheet: the amount field
          // takes focus on arrival, so the keyboard is already up, and a dish
          // with a couple of "Anything else?" lines pushes the rows below it
          // out of reach. `useKeyboardInsetScroll` is what actually
          // keeps the focused field clear of the keyboard — its two siblings
          // use the same mechanism (`ScanPortionSheet`) or `LogMealPrompt`'s
          // `KeyboardAvoidingView`, which fits that sheet's centered-card
          // shape instead.
          <ScrollView
            ref={keyboardScroll.ref}
            style={styles.bodyScroll}
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
            {...keyboardScroll.props}
          >
            {/* The page's title rather than a line in the header: full width,
                and never truncated, so a long scanned product name reads whole. */}
            <Text style={styles.foodName}>{picked.label}</Text>
            {/* A picker hands the helping back to a meal that already has its own slot. */}
            {!onPickFood && <MealPickerRow value={chosenSlot} onChange={setChosenSlot} />}
            <Text style={[styles.label, styles.amountLabel]}>How much</Text>
            {/* Only for a dish that can answer both ways. A weighed dish with
                no servings count has nothing to switch to, and offering the
                switch would offer a question with no answer. */}
            {picked.kind === 'dish' && picked.cookedGrams !== null && !!picked.servingPanel && (
              <View style={styles.measureRow}>
                <SegmentedControl
                  options={DISH_MEASURE_OPTIONS}
                  value={dishMeasure}
                  onChange={next => { setDishMeasure(next); setAmount(next === 'weight' ? '' : '1'); weighIn.clear(); }}
                  label="How to measure it"
                />
              </View>
            )}
            {/* One card for the amount and what it comes to, so the figures
                read as the answer to the number typed above them. */}
            <View style={styles.amountCard}>
            {(() => {
              const selectedFoodUnit = usingFoodUnitPills ? foodUnitOptions.find(o => o.key === amountUnit) : undefined;
              return (
                <View style={styles.amountRow}>
                  <TextField
                    style={styles.amountInput}
                    value={usingFoodUnitPills ? amountNumber : amount}
                    onChangeText={text => {
                      if (usingFoodUnitPills) {
                        setAmountNumber(text);
                        setAmount(composeAmount(text, selectedFoodUnit));
                      } else {
                        setAmount(text);
                      }
                    }}
                    placeholder={
                      picked.kind === 'dish'
                        ? (dishMeasure === 'weight' ? 'e.g. 320 (grams)' : 'e.g. 1.5')
                        : usingFoodUnitPills
                          ? 'Amount'
                          : `e.g. ${picked.panel ? amountExample(picked.panel) : '100g'}`
                    }
                    placeholderTextColor={colors.textTertiary}
                    autoFocus
                    // Whatever the amount starts as (last time's, an amount typed
                    // with the food, one serving, a saved entry being corrected)
                    // is selected on arrival, so typing a different one replaces
                    // it rather than appending to it ("250" becoming "250200").
                    selectTextOnFocus
                    // A food's number takes a sum ("120 - 50"), typed with the
                    // + − × buttons on the bar above the pad.
                    keyboardType={
                      picked.kind === 'dish' || usingFoodUnitPills
                        ? 'decimal-pad' : 'default'
                    }
                    {...(usingFoodUnitPills ? amountOperators.fieldProps(
                      'amount',
                      () => amountNumber,
                      next => {
                        setAmountNumber(next);
                        setAmount(composeAmount(next, selectedFoodUnit));
                      },
                    ) : {})}
                    // The number pad has no return key, so without this there is no
                    // way off it — the same accessory the weigh field below already
                    // passes. Omitted for the free-text field, whose amount is
                    // typed words ("1 cup", "250 ml") on the ordinary keyboard.
                    inputAccessoryViewID={
                      picked.kind === 'dish' || usingFoodUnitPills
                        ? NUMBER_PAD_ACCESSORY_ID : undefined
                    }
                    accessibilityLabel={
                      picked.kind === 'dish' && dishMeasure === 'weight'
                        ? 'Weight on your plate in grams'
                        : 'How much you ate'
                    }
                  />
                  {/* The unit lives in the chip rather than a row of pills:
                      nearly every amount is a serving or grams, and the rest
                      (volumes, nutrient amounts, "Something else") are one tap
                      away in its menu. It stays beside the number once one is
                      typed, which is when a "servings" vs. "g" mix-up matters. */}
                  {!!dishAmountSuffix && (
                    <Text style={styles.servingsSuffix}>{dishAmountSuffix}</Text>
                  )}
                  {picked.kind === 'food' && foodUnitOptions.length > 0 && (
                    <UnitMenuChip
                      name="FoodLogEntrySheet unit menu"
                      options={foodUnitOptions}
                      selectedKey={amountUnit}
                      chipBackground={colors.bgTertiary}
                      onSelect={key => {
                        if (key === OTHER_UNIT_KEY) {
                          // The escape hatch for a unit this food's own panel
                          // doesn't state: swaps the number-only field back to
                          // free text, so a novel amount can still be typed and,
                          // if it names a unit the panel can't resolve, weighed
                          // in via `weighable`.
                          setAmountUnit(OTHER_UNIT_KEY);
                          setAmount('');
                          return;
                        }
                        const option = foodUnitOptions.find(o => o.key === key);
                        // A different unit keeps the amount the same amount (57 g
                        // is 1.8 servings) where the two can be weighed against
                        // each other, and the typed number where they can't.
                        const kept = picked.panel
                          ? convertAmountNumber(picked.panel, amountNumber, foodUnitOptions.find(o => o.key === amountUnit), option) ?? amountNumber
                          : amountNumber;
                        // Picking "serving" with nothing typed means one serving.
                        const number = key === 'serving' && !kept.trim() ? '1' : kept;
                        setAmountUnit(key);
                        setAmountNumber(number);
                        setAmount(composeAmount(number, option));
                      }}
                    />
                  )}
                </View>
              );
            })()}
            {!!built && (
              <LimitImpactLines
                impacts={limitImpacts}
                stats={[
                  {
                    value: built.nutrition.amounts.calorieKcal !== undefined
                      ? String(Math.round(built.nutrition.amounts.calorieKcal)) : '--',
                    label: 'cal',
                  },
                  ...(built.nutrition.amounts.proteinG !== undefined
                    ? [{ value: `${Math.round(built.nutrition.amounts.proteinG)} g`, label: 'protein' }] : []),
                  ...(built.grams !== null ? [{ value: `${built.grams} g`, label: 'weight' }] : []),
                ]}
                style={styles.amountFigures}
              />
            )}
            </View>
            {/* No Edit button of its own: "Edit nutrition facts" is the next row. */}
            {picked.kind === 'food' && (
              <PanelCheckNote
                panel={picked.panel}
                foodName={picked.label}
                onSave={factsEditable ? handleSaveFacts : undefined}
                style={styles.panelCheck}
              />
            )}
            {/* With the unit chip beside the number, how to type it needs no
                saying; what a serving is still does. The other hints say what
                the free-text field can take. */}
            {(() => {
              const hintText = picked.kind === 'dish'
                ? dishWeightHint
                : foodUnitOptions.length > 0 && amountUnit !== 'other'
                  ? (picked.panel ? servingMeaning(picked.panel) : null)
                  : picked.panel
                    ? `${amountHint(picked.panel)}${
                      picked.panel.basis === 'per100ml'
                        ? ' Type an amount by volume and you can weigh it once to add its weight.'
                        : ' Type an amount by volume or count and you can weigh it once to add its weight.'
                    }`
                    : 'A weight, like 100g.';
              if (!hintText && !factsEditable) return null;
              // Beside a serving's one short line; under the free-text field's
              // longer hints, which would be squeezed into a column beside it.
              const besideHint = picked.kind === 'food' && foodUnitOptions.length > 0 && amountUnit !== 'other';
              return (
                <View style={[styles.hintRow, !besideHint && styles.hintRowStacked]}>
                  {!!hintText && <Text style={[styles.hint, styles.hintRowText]}>{hintText}</Text>}
                  {factsEditable && (
                    <InlineAction
                      label="Edit nutrition facts"
                      icon="create-outline"
                      variant="neutral"
                      style={besideHint ? styles.hintRowAction : styles.factsStacked}
                      onPress={() => { haptics.tap(); Keyboard.dismiss(); setFactsOpen(true); }}
                    />
                  )}
                </View>
              );
            })()}

            {picked.kind === 'food' && picked.panel && (
              <PieceWeightRow
                key={picked.key}
                panel={picked.panel}
                savable={!!picked.productId || !!picked.panelItemId}
                onSave={handleSavePieceWeight}
                onFocusInput={keyboardScroll.focusInput}
              />
            )}

            {usingFoodUnitPills && amountUnit === 'g' && (
              <View style={styles.plateWeighIn}>
                <CookwareWeighIn weighIn={weighIn} scaleText={amountNumber} surface="page" noun="plate" />
              </View>
            )}

            {picked.kind === 'food' && !usingFoodUnitPills && (plainGramsReading(amount) !== null || weighIn.picked.length > 0) && (
              <View style={styles.plateWeighIn}>
                <CookwareWeighIn weighIn={weighIn} scaleText={plainGramsReading(amount) ?? ''} surface="page" noun="plate" />
              </View>
            )}

            {picked.kind === 'dish' && dishMeasure === 'weight' && (
              <View style={styles.plateWeighIn}>
                <CookwareWeighIn weighIn={weighIn} scaleText={amount} surface="page" noun="plate" />
              </View>
            )}

            {!!amount.trim() && !built && !(picked.kind === 'dish' && dishMeasure === 'weight' && weighIn.picked.length > 0 && weighIn.convert(amount)?.ok === false)
              && !(picked.kind === 'food' && !usingFoodUnitPills && weighIn.picked.length > 0 && plainGramsReading(amount) !== null && weighIn.convert(plainGramsReading(amount) ?? '')?.ok === false) && (
              <Text style={styles.error}>
                {picked.kind === 'dish'
                  ? (dishMeasure === 'weight'
                    ? `Enter what was on your plate, in grams, up to the ${picked.cookedGrams} g the whole dish weighs.`
                    : 'Enter how many servings you had.')
                  : `Can’t measure that amount of this food, so the figures would be a guess. ${
                    picked.panel ? amountHint(picked.panel) : 'Try a weight, or an amount it states a portion for.'
                  }`}
              </Text>
            )}

            {showWeighField && (
              <View style={styles.weighForm}>
                <View style={styles.weighHeader}>
                  <Ionicons name="scale-outline" size={14} color={colors.textSecondary} />
                  <Text style={styles.weighHeaderLabel}>{`Weight (${weighUnitLabel})`}</Text>
                </View>
                <View style={styles.weighRow}>
                  <TextField
                    style={styles.weighInput}
                    value={weighGrams}
                    onChangeText={setWeighGrams}
                    placeholder="e.g. 240"
                    placeholderTextColor={colors.textTertiary}
                    keyboardType="decimal-pad"
                    inputAccessoryViewID={NUMBER_PAD_ACCESSORY_ID}
                    // This field can be focused while the amount field's
                    // keyboard is already up, which is the one case
                    // `automaticallyAdjustKeyboardInsets` can't cover — see
                    // `useScrollFieldIntoView`'s doc comment. Without this
                    // the row can render entirely behind the keyboard with
                    // no way to reach it.
                    onFocus={e => {
                      if (typeof e.nativeEvent.target === 'number') {
                        keyboardScroll.focusInput(e.nativeEvent.target);
                      }
                    }}
                    accessibilityLabel={`Weight in grams, ${weighUnitLabel}`}
                  />
                  <Text style={styles.weighUnit}>g</Text>
                  <InlineAction
                    label={BUTTON_LABEL.save}
                    onPress={handleSaveWeighedPortion}
                    disabled={!weighable || !weighGrams.trim()}
                    haptic
                  />
                </View>
                <Text style={styles.weighHint}>
                  Weigh it and enter the total weight. The app remembers it.
                </Text>
              </View>
            )}

            {/* This label states no density of its own, so the weight behind
                a volume amount is approximated from water's — right for most
                drinks, off for anything syrupy or creamy. See
                `scalePanelToAmount`'s beverage fallback. */}
            {!!built?.approximate && (
              <Text style={styles.hint}>Approximate: no manufacturer serving data.</Text>
            )}


            {unfiled && (
              <>
                <Text style={[styles.label, styles.labelSpaced]}>Keep this food</Text>
                <Text style={styles.hint}>
                  Your grocery catalog doesn’t have this food yet, so the figures
                  are saved on this entry only. File it to pick it here next time
                  instead of searching.
                </Text>
                <View style={styles.fileRow}>
                  <InlineAction
                    label="Add as a new item"
                    icon="add"
                    onPress={() => { haptics.tap(); fileAsNewItem(); }}
                  />
                  <InlineAction
                    label={catalogPickOpen ? BUTTON_LABEL.cancel : 'Link to an existing item'}
                    icon="albums-outline"
                    variant="neutral"
                    onPress={() => { haptics.tap(); setCatalogPickOpen(o => !o); }}
                  />
                </View>
                {catalogPickOpen && (
                  <CatalogLinkPicker
                    items={items}
                    initialQuery={picked.label}
                    onPick={fileInCatalog}
                  />
                )}
              </>
            )}

            {/* Said once it has somewhere to live, so filing has a visible
                result rather than the buttons merely disappearing. */}
            {!!filedAs && (
              <Text style={styles.filedNote}>{`Filed in your catalog as ${filedAs}.`}</Text>
            )}

            {varyingLines.length > 0 && (
              <>
                <Text style={[styles.label, styles.labelSpaced]}>Also had</Text>
                <HelpText style={styles.hint}>
                  The recipe doesn’t say how much of these to use. Enter an amount
                  for anything you ate with this meal and it’s added to the totals above.
                </HelpText>
                {varyingResolved.map(({ line, typed, resolved, weighing }) => {
                  const options = varyingUnitOptions[line.id] ?? [];
                  const entry = varyingEntries[line.id];
                  const unitKey = entry?.unit ?? options[0]?.key ?? null;
                  // A food nothing is known about can't be measured at all, so
                  // the row asks for its figures instead of an amount.
                  if (!line.nutrition) {
                    return (
                      <View key={line.id} style={styles.varyingRow}>
                        <Text style={styles.varyingName} numberOfLines={1}>{line.name}</Text>
                        <Text style={styles.varyingAsk}>{`No nutrition info for ${line.name} yet.`}</Text>
                        <HelpText style={styles.hint}>
                          Search a food database, scan a label, or type the figures.
                        </HelpText>
                        <View style={styles.fileRow}>
                          <InlineAction
                            label="Add figures"
                            icon="add"
                            onPress={() => { haptics.tap(); setFiguresLineId(line.id); }}
                          />
                        </View>
                      </View>
                    );
                  }
                  return (
                    <View key={line.id} style={styles.varyingRow}>
                      <Text style={styles.varyingName} numberOfLines={1}>{line.name}</Text>
                      <View style={options.length > 0 ? [styles.inputRow, styles.varyingField] : undefined}>
                        <TextField
                          style={options.length > 0 ? styles.inputWithSuffix : styles.varyingInput}
                          value={entry?.number ?? ''}
                          onChangeText={text => setVaryingEntries(a => ({
                            ...a,
                            [line.id]: { number: text, unit: a[line.id]?.unit ?? null },
                          }))}
                          placeholder="Amount"
                          placeholderTextColor={colors.textTertiary}
                          keyboardType={options.length > 0 ? 'decimal-pad' : 'default'}
                          inputAccessoryViewID={options.length > 0 ? NUMBER_PAD_ACCESSORY_ID : undefined}
                          accessibilityLabel={`How much ${line.name} you had`}
                        />
                        {options.length > 0 && (
                          <ChoiceMenuChip
                            name="FoodLogEntrySheet extra unit menu"
                            groups={[{ options }]}
                            selectedKey={unitKey}
                            noun="Unit"
                            background={colors.bgQuaternary}
                            onSelect={key => setVaryingEntries(a => ({
                              ...a,
                              [line.id]: { number: a[line.id]?.number ?? '', unit: key },
                            }))}
                          />
                        )}
                      </View>
                      {!!weighing && (
                        <>
                          <Text style={styles.varyingAsk}>{`How many grams is 1 ${weighing.label}?`}</Text>
                          <HelpText style={styles.hint}>
                            {`Saved for ${line.item?.name ?? line.name}, so it’s used next time too.`}
                          </HelpText>
                          <View style={[styles.inputRow, styles.varyingField]}>
                            <TextField
                              style={styles.inputWithSuffix}
                              value={varyingWeighGrams[line.id] ?? ''}
                              onChangeText={text => setVaryingWeighGrams(w => ({ ...w, [line.id]: text }))}
                              placeholder="Grams"
                              placeholderTextColor={colors.textTertiary}
                              keyboardType="decimal-pad"
                              inputAccessoryViewID={NUMBER_PAD_ACCESSORY_ID}
                              accessibilityLabel={`Grams in 1 ${weighing.label} of ${line.name}`}
                            />
                            <Text style={styles.servingsSuffix}>g</Text>
                          </View>
                          <View style={styles.fileRow}>
                            <InlineAction
                              label={BUTTON_LABEL.save}
                              disabled={!(Number((varyingWeighGrams[line.id] ?? '').trim().replace(',', '.')) > 0)}
                              onPress={() => saveVaryingWeight(line, weighing)}
                            />
                          </View>
                        </>
                      )}
                      {!weighing && !!typed && !resolved && (
                        <Text style={styles.error}>Can’t measure that amount for this food.</Text>
                      )}
                    </View>
                  );
                })}
              </>
            )}

            {/* Only for a food that is a catalog row (a dish or a bare database
                food has no pantry entry to update), and not when correcting an
                entry that was logged already. */}
            {!!picked.itemId && !editing && !onPickFood && (
              <PantryAnswerField
                itemId={picked.itemId}
                value={pantryAnswer}
                onChange={setPantryAnswer}
                addToList={pantryAddToList}
                onAddToListChange={setPantryAddToList}
                productId={picked.productId}
                anyProduct={pantryAnyProduct}
                onAnyProductChange={setPantryAnyProduct}
                surface="page"
                style={styles.pantryField}
              />
            )}

            {/* The switches that change what happens around the entry, in one
                grouped card rather than three blocks each laid out its own way.
                Alcohol is on every entry, so it can be added to anything (a
                homemade sangria, a pour with no label); it opens already
                answered when the figures or the food's name say it is a drink,
                so the usual case needs no tap at all. A picker (`onPickFood`)
                saves a food for later with no day to count it on, so it has no
                use for any of them. */}
            {!onPickFood && (!!built || !editing) && (
              <>
                <Text style={[styles.label, styles.labelSpaced]}>More</Text>
                <View style={styles.moreCard}>
                  {!!built && (
                    <>
                      {!alcoholStated && (
                        <TouchableOpacity
                          style={styles.moreRow}
                          activeOpacity={interaction.activeOpacity}
                          onPress={() => {
                            haptics.tap();
                            const on = alcoholDrinks === 0;
                            setAlcohol({ on, drinks: on ? (suggestedDrinks ?? 1) : 0 });
                          }}
                          accessibilityRole="switch"
                          accessibilityState={{ checked: alcoholDrinks > 0 }}
                          accessibilityLabel="Contains alcohol"
                        >
                          <View style={styles.moreRowText}>
                            <Text style={styles.moreRowTitle}>Contains alcohol</Text>
                            <HelpText style={styles.moreRowHint}>Counts toward your daily drinks.</HelpText>
                          </View>
                          <Toggle value={alcoholDrinks > 0} />
                        </TouchableOpacity>
                      )}
                      {!alcoholStated && alcoholDrinks > 0 && (
                        <View style={[styles.moreRow, styles.moreRowDivided]}>
                          <View style={styles.moreRowText}>
                            <SegmentedControl<string | null>
                              options={DRINK_PRESETS.map(p => ({ value: p.key as string | null, label: p.label }))}
                              value={presetForDrinks(alcoholDrinks)}
                              onChange={key => {
                                const preset = DRINK_PRESETS.find(p => p.key === key);
                                if (preset) setAlcohol({ on: true, drinks: preset.drinks });
                              }}
                              columns={3}
                              label="Kind of drink"
                            />
                          </View>
                        </View>
                      )}
                      {(alcoholStated || alcoholDrinks > 0) && (
                        <View style={[styles.moreRow, !alcoholStated && styles.moreRowDivided]}>
                          <View style={styles.moreRowText}>
                            <Text style={styles.moreRowTitle}>Drinks</Text>
                            {alcoholStated && alcohol === null && (
                              <Text style={styles.moreRowHint}>From this food’s figures.</Text>
                            )}
                          </View>
                          <CountStepper
                            value={alcoholDrinks}
                            onChange={next => setAlcohol({ on: (next ?? 0) > 0, drinks: next ?? 0 })}
                            min={alcoholStated ? 0 : DRINK_STEP}
                            max={MAX_ENTRY_DRINKS}
                            step={DRINK_STEP}
                            places={1}
                            format={n => (n === 1 ? '1 drink' : `${n} drinks`)}
                            label="Drinks"
                            inline
                          />
                        </View>
                      )}
                      {/* Inside the card, under the rows it is about, so the
                          rows below it don't separate the two. */}
                      {alcoholGrams > 0 && (
                        <Text style={styles.alcoholNote}>
                          {describeAlcoholGrams(alcoholGrams)}.
                          {alcoholStated ? ' Changing it only changes this entry.' : ''}
                        </Text>
                      )}
                    </>
                  )}
                  {!editing && (
                    <View style={!!built && styles.moreRowDivided}>
                      <CheckInFields
                        inGroup
                        kind="food"
                        subject={picked.label}
                        enabled={checkIn}
                        onEnabledChange={setCheckIn}
                        minutes={checkInMinutes}
                        onMinutesChange={setCheckInMinutes}
                        about={checkInAbout}
                        onAboutChange={setCheckInAbout}
                      />
                    </View>
                  )}
                  {!editing && (
                    <HoldFromHealthRow value={holdFromHealth} onChange={setHoldFromHealth} style={styles.moreRowDivided} />
                  )}
                </View>
              </>
            )}
          </ScrollView>
        ) : (
          <>
            {/* A tap on the gaps around the search field and the chips puts the
                keyboard away; the controls inside handle their own taps. */}
            <Pressable onPress={Keyboard.dismiss} accessible={false}>
            <View style={styles.searchRow}>
              <Ionicons name="search" size={iconSize.sm} color={colors.textTertiary} style={{ marginTop: spacing.xsm }} />
              <TextField
                key={searchFilter.fieldKey}
                {...searchFilter.props}
                style={styles.searchInput}
                // A description is often a whole meal ("regular nacho fries and
                // 2 cinna bon bites"), so the field wraps and grows rather than
                // scrolling sideways. Return still puts the keyboard away.
                multiline
                submitBehavior="blurAndSubmit"
                placeholder={canEstimate ? 'A food, a recipe, or what you ate' : 'Search foods and recipes'}
                placeholderTextColor={colors.textTertiary}
                autoCorrect
                spellCheck
                // Typing a food is the usual way in, so a fresh add opens with
                // the keyboard up. Correcting an entry or reviewing a saved
                // estimate opens on something already filled in, not a blank
                // search.
                autoFocus={!editing && !reviewing}
              />
              <FieldClearButton
                query={searchFilter.query}
                onClear={searchFilter.clear}
                style={{ marginTop: spacing.xsm }}
              />
              {/* In the field rather than in a row of its own: a packet in hand
                  is most often reached for after a search has come up empty,
                  and this is where the eye already is. With nothing typed it
                  is the first tile below instead, so it is never offered twice. */}
              {cameraModes.length > 0 && hasQuery && (
                <PressableScale
                  style={styles.scanButton}
                  hitSlop={5}
                  onPress={openCamera}
                  accessibilityLabel="Scan or photograph"
                >
                  <Ionicons name="camera-outline" size={iconSize.sm} color={colors.accentText} />
                </PressableScale>
              )}
            </View>
            {/* The ways to start that need no text, as one row of tiles. They
                are only here while the field is empty: once something is typed
                the keyboard is up and the space under the field belongs to
                the list. The two ways past what this app has figures for are
                what the typed text can be sent to, and they appear then, as
                the first rows of the list (`lookupOffers`). */}
            {!hasQuery && startTiles.length > 0 && (
              <View style={styles.startRow}>
                {startTiles.map(t => (
                  <StartTile key={t.label} styles={styles} colors={colors} icon={t.icon} label={t.label} onPress={t.onPress} />
                ))}
              </View>
            )}
            {/* Under the field, not at the foot of the sheet: the keyboard is up
                nearly every time this half is open, and a bar at the foot sat
                behind it. */}
            {!!allowBurst && !editing && (
              <TouchableOpacity
                style={styles.burstRow}
                activeOpacity={interaction.activeOpacity}
                onPress={() => { haptics.tap(); setKeepOpenAfterFoodLog(!keepOpenAfterFoodLog); }}
                accessibilityRole="switch"
                accessibilityState={{ checked: keepOpenAfterFoodLog }}
                accessibilityLabel="Log several. Keep this open after each food"
              >
                <Text style={styles.burstLabel}>Log several</Text>
                {burstAdded.length > 0 && (
                  <Text style={styles.burstCount}>
                    {burstAdded.length} added
                  </Text>
                )}
                <Toggle value={keepOpenAfterFoodLog} />
              </TouchableOpacity>
            )}
            {!!onDeclineMeal && (
              <TouchableOpacity
                style={styles.declineMeal}
                activeOpacity={interaction.activeOpacity}
                onPress={() => { haptics.tap(); Keyboard.dismiss(); onDeclineMeal(); }}
                accessibilityRole="button"
                accessibilityLabel="Never ask about this meal"
              >
                <Text style={styles.declineMealText}>Never ask about this meal</Text>
              </TouchableOpacity>
            )}
            </Pressable>
            <FlatList
              ref={listScroll.ref}
              style={styles.list}
              contentContainerStyle={styles.listContent}
              data={results}
              keyExtractor={c => c.key}
              renderItem={({ item, index }) => renderRow(item, index, results.length)}
              keyboardShouldPersistTaps="handled"
              // Dragging the list (`listScroll.props`) is a way to put the
              // keyboard away from here: nothing else on this half is
              // tappable-to-dismiss, and a pageSheet has no outside to tap.
              {...listScroll.props}
              ListHeaderComponent={
                <>
                  {lookupOffers}
                  {/* The meal every + below files under. A picker hands the
                      food back to a meal that already has its own. */}
                  {!onPickFood && !editing && <MealPillRow value={chosenSlot} onChange={setChosenSlot} />}
                  {lookupBlock}
                  {yesterdayBlock}
                  {savedBlock}
                  {fridgeBlock}
                  {usualBlock}
                  {helpingsAfterResults ? null : helpingsBlock}
                </>
              }
              ListFooterComponent={helpingsAfterResults ? helpingsBlock : null}
              // Not under an open estimate or database section, or this meal's
              // usual foods: those are the
              // answer to "no matching food", and a full-height empty state
              // under them would say there was nothing while showing something.
              ListEmptyComponent={lookupBlock || usualBlock || savedBlock || fridgeBlock || yesterdayBlock ? null : (
                // A note at the top of the list rather than a centered empty
                // state: the keyboard is up nearly every time this shows, and
                // a state centered in what is left of the list was cut off by
                // it. The two lookups it points to are in the rows above.
                <EmptyNote icon="nutrition-outline">{emptyListNote}</EmptyNote>
              )}
            />
            {/* Hidden for a caller answering one specific food (a correction,
                a seeded dish, an already-known meal), same as this sheet's
                other one-off affordances above. At the foot of the sheet
                rather than among the ways to find a food, because it isn't
                one: it says what happens after a save. */}
            {estimateOpen && !!estimateLog && (
              <View style={[styles.estimateLogBar, glassSupported() && styles.estimateLogBarGlass, { marginBottom: keyboardHeight, paddingBottom: spacing.smd + (keyboardHeight > 0 ? 0 : bottomInset) }]}>
                <HoverTouchable
                  style={[styles.estimateLogButton, glassSupported() && styles.estimateLogButtonGlass, estimateLog.loading && styles.estimateLogOff]}
                  activeOpacity={interaction.activeOpacity}
                  disabled={estimateLog.loading}
                  onPress={estimateLog.run}
                  accessibilityRole="button"
                  accessibilityLabel={estimateLog.accessibilityLabel}
                >
                  <GlassLayer interactive tintColor={colors.accentFill} style={styles.estimateLogGlass} />
                  <Text style={styles.estimateLogText}>{estimateLog.label}</Text>
                </HoverTouchable>
              </View>
            )}
          </>
        )}
      </View>
      {/* Inside this Modal, not beside it: the card is raised from a sheet that
          is already presenting. */}
      <EstimateAmountSheet
        visible={amountHelping !== null}
        entry={amountHelping}
        saveLabel="Log"
        allowUnchanged
        openAtFactor={amountHelpingFactor}
        slot={chosenSlot}
        onSave={(patch, slot) => { if (amountHelping) logHelpingAtAmount(amountHelping, patch, slot); }}
        onClose={() => setAmountHelping(null)}
      />
      {/* Inside this Modal for the same reason: it is raised from a sheet that
          holds a typed amount. */}
      <NutritionPanelSheet
        visible={factsOpen}
        foodName={picked?.label ?? ''}
        nutrition={picked?.panel ?? null}
        onClose={() => setFactsOpen(false)}
        onSave={handleSaveFacts}
      />
      {/* Inside this Modal like the one above: the amounts typed here are
          held by this sheet and would be lost with it. */}
      <NutritionPanelSheet
        visible={figuresLine !== null}
        foodName={figuresLine?.name ?? ''}
        nutrition={null}
        onClose={() => setFiguresLineId(null)}
        onSave={next => { if (figuresLine) writeLinePanel(figuresLine, next); }}
      />
      {/* Inside this Modal for the same reason: the search it was typed from
          is held by this sheet and would be lost with it. */}
      <NutritionPanelSheet
        visible={typedFacts !== null}
        foodName={shownTypedFacts ? describeProductOfItem(shownTypedFacts, shownTypedFacts.name) ?? shownTypedFacts.name : ''}
        scopeNote={shownTypedFacts && !shownTypedFacts.brand && !shownTypedFacts.variant
          ? `Saved for any brand of ${shownTypedFacts.name}.`
          : undefined}
        nutrition={null}
        onClose={() => setTypedFacts(null)}
        onSave={saveTypedFacts}
      />
      <LabelSubjectSheet
        visible={typedAskName !== null}
        initialName={shownTypedAskName ?? ''}
        typed
        onNext={subject => setTypedFacts(subject)}
        onClose={() => setTypedAskName(null)}
      />
      {/* Inside this Modal, not beside it: it is raised from a sheet that is
          already presenting. */}
      <ContainerShareSheet
        visible={shareAsk !== null}
        title={shownShareAsk?.leftover.title ?? ''}
        totalGrams={shownShareAsk?.figures.grams ?? null}
        onPick={share => {
          if (!shownShareAsk) return;
          const { leftover, figures } = shownShareAsk;
          if (share.factor === 1) logContainer(leftover, figures);
          else logContainer(leftover, figures, share.factor, share.share);
        }}
        onClose={() => setShareAsk(null)}
      />
      {overlays?.(chosenSlot)}
      <NameSheet request={namingItem} onClose={() => setNamingItem(null)} />
      <FoodCameraSheet
        visible={visible && cameraOpen}
        modes={cameraModes}
        onClose={() => setCameraOpen(false)}
        onBarcode={onScan ? handleCameraCode : undefined}
        onPhoto={handleCameraPhoto}
      />
      <LabelSubjectSheet
        visible={labelAsk}
        initialName={query.trim()}
        onNext={subject => { onPhotographLabel?.({ ...subject, photo: labelPhoto }); setLabelPhoto(null); }}
        onClose={() => setLabelAsk(false)}
      />
      <NumberPadAccessory onOperator={amountOperators.onOperator} />
    </SheetModal>
  );
}

/** How many database matches show before "Show N more". */
const DB_ROWS_SHOWN = 4;

interface StartTileProps {
  styles: ReturnType<typeof makeStyles>;
  colors: Colors;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
}

/**
 * One of the ways to start that need no text (scan, photograph a label, a
 * saved meal): an equal share of its row, icon beside label.
 */
function StartTile({ styles, colors, icon, label, onPress }: StartTileProps) {
  return (
    <PressableScale style={styles.startTile} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={iconSize.md} color={colors.accentText} />
      <Text style={styles.startTileText} numberOfLines={2}>{label}</Text>
    </PressableScale>
  );
}

/**
 * The trailing button on a row that logs it in one tap (an earlier helping, a
 * saved meal, a container): a filled circle, so it reads as its own button
 * apart from the row it sits on.
 */
function QuickAddGlyph({ icon, colors, styles }: { icon: React.ComponentProps<typeof Ionicons>['name']; colors: Colors; styles: ReturnType<typeof makeStyles> }) {
  return (
    <View style={styles.quickAdd}>
      <Ionicons name={icon} size={icon === 'add' ? iconSize.md : iconSize.sm} color={colors.accentText} />
    </View>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    openSettings: { alignSelf: 'flex-end', marginTop: spacing.xs },
    root: { flex: 1, backgroundColor: colors.bg },
    header: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
      borderBottomWidth: border.hairline,
      borderBottomColor: colors.separator,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    headerTitle: {
      flex: 1,
      textAlign: 'center',
      color: colors.text,
      fontSize: font.md,
      fontWeight: fontWeight.semibold,
    },
    bodyScroll: { flex: 1 },
    body: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.xs },
    label: { ...fieldLabel(colors) },
    labelSpaced: { marginTop: spacing.lg },
    // The page's title on the amount step: the food, in full.
    foodName: { color: colors.text, fontSize: font.xl, fontWeight: fontWeight.semibold, marginTop: spacing.xs },
    // The body's gap is spacing.xs, so this is a block gap above and a label's
    // gap below.
    amountLabel: { marginTop: spacing.sm, marginBottom: spacing.xs },
    pantryField: { marginTop: spacing.lg },
    // The switches at the foot of the amount step, one row each.
    moreCard: { backgroundColor: colors.bgSecondary, borderRadius: radius.md, overflow: 'hidden', marginTop: spacing.xs },
    moreRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.smd, paddingHorizontal: spacing.md, paddingVertical: spacing.smd, minHeight: 48 },
    moreRowDivided: { borderTopWidth: border.hairline, borderTopColor: colors.separator },
    moreRowText: { flex: 1 },
    moreRowTitle: { fontSize: font.md, color: colors.text },
    moreRowHint: { fontSize: font.xs, color: colors.textSecondary, marginTop: spacing.xxs },
    alcoholNote: { fontSize: font.xs, color: colors.textSecondary, paddingHorizontal: spacing.md, paddingBottom: spacing.smd },
    // Margin on both sides: the label above has none of its own below it, and
    // the amount field below has only spacing.xs of its own.
    measureRow: { marginTop: spacing.sm, marginBottom: spacing.xs },
    // The amount and what it comes to, one card.
    amountCard: { backgroundColor: colors.bgSecondary, borderRadius: radius.md, overflow: 'hidden' },
    amountRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingLeft: spacing.md,
      paddingRight: spacing.sm,
      minHeight: 52,
    },
    amountInput: {
      flex: 1,
      paddingVertical: spacing.smd,
      color: colors.text,
      fontSize: font.xl,
      fontWeight: fontWeight.semibold,
    },
    // `LimitImpactLines` brings a card of its own; inside this one it is only
    // the lower half, under a divider.
    amountFigures: {
      backgroundColor: 'transparent',
      borderRadius: 0,
      borderTopWidth: border.hairline,
      borderTopColor: colors.separator,
    },
    // The hint under the card, with "Edit nutrition facts" beside it or under it.
    panelCheck: { marginTop: spacing.sm },
    hintRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xs },
    hintRowStacked: { flexDirection: 'column', alignItems: 'flex-start' },
    factsStacked: { alignSelf: 'flex-end', marginTop: spacing.xs },
    hintRowText: { flexShrink: 1, marginTop: 0 },
    hintRowAction: { marginLeft: 'auto' },
    inputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.md,
      paddingLeft: spacing.md,
      paddingRight: spacing.sm,
      gap: spacing.sm,
      marginTop: spacing.xs,
    },
    inputWithSuffix: {
      flex: 1,
      paddingVertical: spacing.sm,
      color: colors.text,
      fontSize: font.md,
    },
    servingsSuffix: { color: colors.textSecondary, fontSize: font.md },
    hint: { color: colors.textSecondary, fontSize: font.xs, lineHeight: 16, marginTop: spacing.xs },
    plateWeighIn: { marginTop: spacing.smd },
    error: { color: colors.redText, fontSize: font.sm, lineHeight: 18, marginTop: spacing.sm },
    // Wraps rather than truncating: the first pill carries the food's own name,
    // which can be a database description several words long.
    fileRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
    filedNote: { color: colors.textSecondary, fontSize: font.sm, marginTop: spacing.md },
    weighForm: {
      marginTop: spacing.sm,
      padding: spacing.sm,
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.md,
      gap: spacing.xs,
    },
    weighHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    weighHeaderLabel: { color: colors.text, fontSize: font.sm, fontWeight: fontWeight.medium },
    weighRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    weighInput: {
      flex: 1,
      color: colors.text,
      fontSize: font.md,
      backgroundColor: colors.bg,
      borderRadius: radius.sm,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
    },
    weighUnit: { color: colors.textSecondary, fontSize: font.sm },
    weighHint: { color: colors.textTertiary, fontSize: font.xs, lineHeight: 14 },
    // One card per ingredient, so the follow-up under a row (a weight to ask
    // for, figures to add) reads as part of that ingredient and not the next.
    varyingRow: {
      marginTop: spacing.smd,
      padding: spacing.smd,
      borderRadius: radius.md,
      backgroundColor: colors.bgSecondary,
    },
    // Fields inside that card step down a surface so they don't vanish into it.
    varyingField: { backgroundColor: colors.bgTertiary },
    varyingName: { color: colors.text, fontSize: font.sm, fontWeight: fontWeight.semibold, marginBottom: spacing.sm },
    varyingAsk: { color: colors.text, fontSize: font.sm, marginTop: spacing.smd },
    varyingInput: {
      color: colors.text,
      fontSize: font.md,
      backgroundColor: colors.bgTertiary,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    // TextSecondary rather than accent — a decline, not a link, the same
    // weighting LogMealPrompt's own secondary buttons carry.
    // Indented to the same gutter the field, the actions and the rows all sit
    // on — it had none of its own, so it hugged the screen edge — and given
    // the block gap below it rather than leaning on the list's own padding.
    declineMeal: {
      alignSelf: 'flex-start',
      marginHorizontal: spacing.md,
      marginBottom: spacing.md,
      paddingVertical: spacing.xs,
    },
    declineMealText: { color: colors.textSecondary, fontSize: font.sm },
    searchRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      marginHorizontal: spacing.md,
      marginTop: spacing.md,
      marginBottom: spacing.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.md,
    },
    // Two lines tall at rest, growing to about five. Min/max heights rather than
    // a fixed one so a larger system text size still fits its lines.
    searchInput: {
      flex: 1,
      color: colors.text,
      fontSize: font.md,
      padding: 0,
      minHeight: 52,
      maxHeight: 130,
      textAlignVertical: 'top',
      paddingTop: spacing.xsm,
    },
    // Under an open estimate: the button that logs it, a bar across the foot.
    estimateLogBar: {
      paddingHorizontal: spacing.md,
      paddingTop: spacing.smd,
      paddingBottom: spacing.smd,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.separator,
      backgroundColor: colors.bgSecondary,
    },
    estimateLogButton: {
      backgroundColor: colors.accentFill,
      borderRadius: radius.md,
      paddingVertical: spacing.md,
      alignItems: 'center',
    },
    // Glass: no strip behind the button, and the button is the capsule itself.
    estimateLogBarGlass: { backgroundColor: 'transparent', borderTopWidth: 0 },
    estimateLogButtonGlass: { backgroundColor: 'transparent', borderRadius: radius.full, paddingVertical: spacing.smd },
    estimateLogGlass: { borderRadius: radius.full },
    estimateLogOff: { opacity: interaction.activeOpacity * 0.6 },
    estimateLogText: { color: colors.onAccent, fontSize: font.md, fontWeight: fontWeight.semibold },
    // The "Log several" switch under the field and the tiles: a plain row on
    // the page rather than a card, so it doesn't read as one of the foods.
    burstRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginHorizontal: spacing.md,
      marginTop: -spacing.xs,
      marginBottom: spacing.smd,
      paddingHorizontal: spacing.xs,
    },
    burstLabel: { flex: 1, color: colors.text, fontSize: font.md },
    scanButton: {
      width: 34,
      height: 34,
      borderRadius: radius.sm,
      alignItems: 'center',
      justifyContent: 'center',
      // Taken back out of the field's own padding so it doesn't make the
      // field taller than it is without it.
      marginVertical: -spacing.xs,
      backgroundColor: colors.accentSubtle,
    },
    burstCount: {
      color: colors.textSecondary,
      fontSize: font.sm,
    },
    // The tiles under an empty field: one short row, so the list starts
    // higher. spacing.md below, as the field above keeps.
    startRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginHorizontal: spacing.md,
      marginBottom: spacing.md,
    },
    // minHeight, not height: a larger system text size wraps the label onto a
    // second line and the tile has to grow with it.
    startTile: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      minHeight: 44,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.sm,
      borderRadius: radius.md,
      backgroundColor: colors.bgSecondary,
    },
    startTileText: {
      flexShrink: 1,
      color: colors.text,
      fontSize: font.sm,
      fontWeight: fontWeight.semibold,
    },
    // Rows of the list, so the list's own gap (the row's marginBottom) is what
    // spaces them from what follows.
    // One row of two pills rather than a card each: they act on text already
    // in the field, so they needn't repeat it.
    lookupOffers: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.smd },
    lookupOffer: { flex: 1, justifyContent: 'center', minHeight: 36 },
    // The estimate and the database matches, above the list's own rows, with
    // a block gap between them and before what follows.
    lookupBlock: { gap: spacing.md, marginBottom: spacing.md },
    // Rows keep spacing.sm below themselves; this makes it a block gap before
    // the label that follows a block, which has none above it. Also used as
    // marginTop where a block follows the list's own rows (the footer).
    usualGap: { marginBottom: spacing.md },
    footerGap: { marginTop: spacing.md },
    lookupHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
    lookupTitle: { flex: 1 },
    lookupClose: { padding: spacing.xxs },
    lookupNote: { gap: spacing.sm, marginBottom: spacing.sm, alignItems: 'flex-start' },
    lookupNoteText: { color: colors.textSecondary, fontSize: font.sm, lineHeight: 18 },
    lookupAgain: { marginTop: spacing.xs, alignSelf: 'flex-end' },
    list: { flex: 1 },
    listContent: { flexGrow: 1, paddingHorizontal: spacing.md, paddingBottom: spacing.xl },
    // A row of a section's card; `grouped` rounds the first and last, and the
    // last keeps spacing.sm below it, the gap the labels and blocks count on.
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: colors.bgSecondary,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
    },
    rowFirst: { borderTopLeftRadius: radius.md, borderTopRightRadius: radius.md },
    rowLast: { borderBottomLeftRadius: radius.md, borderBottomRightRadius: radius.md, marginBottom: spacing.sm },
    // Inset to the text, the way an iOS grouped list divides its rows.
    rowDivider: {
      position: 'absolute',
      top: 0,
      left: spacing.md,
      right: 0,
      height: border.hairline,
      backgroundColor: colors.separator,
    },
    // Fixed: it holds a glyph, not text.
    quickAdd: {
      width: 30,
      height: 30,
      borderRadius: 15,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accentSubtle,
    },
    rowText: { flex: 1, gap: spacing.xxs },
    rowTitle: { color: colors.text, fontSize: font.md },
    rowMeta: { color: colors.textSecondary, fontSize: font.sm },
    // The section labels above and inside the list's own rows, which keep
    // spacing.sm between themselves; a label takes that below it and a block
    // gap above when it starts the second group.
    // The row's padding moves onto its two touch targets, so the body and the
    // plus each reach the card's edge instead of leaving a dead margin.
    helpingRow: { paddingHorizontal: 0, paddingVertical: 0, gap: 0, alignItems: 'stretch' },
    helpingBody: { flex: 1, justifyContent: 'center', paddingLeft: spacing.md, paddingVertical: spacing.md },
    helpingAdd: { justifyContent: 'center', paddingHorizontal: spacing.smd },
    yesterdayRow: { alignItems: 'center', gap: spacing.sm },
    quickBody: { flexDirection: 'row', alignItems: 'center' },
    helpingsLabel: { marginBottom: spacing.sm },
    listLabel: { marginTop: spacing.md, marginBottom: spacing.sm },
  });
}
