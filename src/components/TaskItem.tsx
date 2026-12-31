// A task row: checkbox, swipes, inline editing, the expanded panel. One
// component of ~2,450 lines, so grep a landmark rather than reading it start to
// finish:
//
//   ==== <name> ====        the section banners through the logic half
//   makeStyles              styles, at the bottom
//
// The row is rendered on several screens, and `duplicateRow` marks the pinned
// copy so two rows never claim one task id in the paint-select registry (see
// the Pinning note in CLAUDE.md).
import { isWandermentLink } from '../utils/wandermentSync';
import { countsUnits } from '../utils/streakUnits';
import { reopenWithExplanation } from '../utils/reopenTask';
import React, { createContext, useContext, useRef, useState, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Pressable,
  Animated,
  StyleSheet,
  Alert,
  Keyboard,
  Easing as AnimatedEasing,
  LayoutChangeEvent,
  type NativeSyntheticEvent,
  type TextLayoutEventData,
} from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  interpolate,
  Easing,
  Extrapolation,
  runOnJS,
} from 'react-native-reanimated';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CategoryName } from './CategoryMark';
import { format } from 'date-fns/format';
import { describePlaceReminder } from '../utils/placeReminders';
import { savedPlaceName, readSavedPlaces } from '../utils/savedPlaces';
import { TaskAttachmentStrip } from './TaskAttachmentStrip';
import { PinIcon } from './PinIcon';
import { LockedTaskRow } from './LockedTaskRow';
import { StrikeReveal } from './StrikeReveal';
import { CheckPop } from './CheckPop';
import { AnimatedNumber } from './AnimatedNumber';
import { useProjectLockStore } from '../store/useProjectLockStore';
import { isProjectLockedAway } from '../utils/projectLock';
import { CoinIcon } from './CoinIcon';
import type { Alarm, AlarmSoundFile, Task, GroceryItem, ItemSubLink, ItemProduct, Recipe, ChainItem, Experiment } from '../types';
import { MEAL_SLOT_ICONS, MEAL_SLOT_LABELS, TITLE_MAX_LENGTH } from '../types';
import { RootColors, useColors, useLiftedColors, LiftedColors } from '../theme/ThemeContext';
import { useTheme } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, lineHeight, border, iconSize, animation, interaction, checkboxRadius, listRow, priorityInk, type Colors, textScale } from '../theme';
import { AnimatedText } from '../theme/AppFont';
import { weatherWaitChipText } from '../utils/weatherWait';
import { slotInChipText } from '../utils/slotIn';
import { splitWeatherTitle } from '../utils/weatherTasks';
import { buildCompletion, completionSettings } from '../utils/taskCompletion';
import { NutrientTaskBar } from './NutrientTaskBar';
import { capitalize } from '../utils/capitalize';
import { describeDeadline, formatDeadlineLabel, isDeadlineTimePassed, formatScheduledDate, formatTaskDate, formatHHMM, formatWindowRemaining, getDeadlineCountdown, getEffectiveTaskDate, getTaskDayStart, getCurrentDayStart, liveStreakCount, getLogicalDayKey, dayKeyToDate, formatTimeOfDay, hoursUnlockLabel, getLogicalNow } from '../utils/dateUtils';
import { isNegativeTask, isFailedToday, slipsToday, slipAllowanceOf } from '../utils/negativeHabits';
import { negativeHoldNow, negativeHoldOffered } from '../utils/negativeHold';
import type { NegativeHold } from '../utils/negativeHabits';
import { dropsTimeOfDayOnMove, scheduleMoveUpdates } from '../utils/taskMoves';
import { confirmScheduleMove, confirmSegmentScope } from '../utils/scheduleMovePrompt';
import { describeReschedule } from '../utils/rescheduleLabel';
import { formatDuration, formatStopwatch } from '../utils/effort';
import { confirmSlip } from '../utils/slipConfirm';
import { penaltyChipLabel } from '../utils/penaltyShield';
import { leavePrepLine, openLeavePrep } from '../utils/leavePrep';
import { confirmLeaveWithOpenPrep } from '../utils/leavePrepConfirm';
import { scheduleCompletionTimer } from '../utils/notifications';
import { isTimedTask, timerRemaining, timerProgress, timerElapsed } from '../utils/timer';
import {
  describeHealthTarget, effectiveHealthTarget, followsRingGoal, hasHealthTarget, healthTargetProgress, healthTargetValue, isHealthTargetReady,
} from '../utils/healthTarget';
import { useHealthStore } from '../store/useHealthStore';
import { activeSegment, segmentPhase, segmentRemaining, timerSegments } from '../utils/timerSegments';
import { isStreakAtRecord } from '../utils/streakRecord';
import { isTaskWindowActive, isTaskExpired, effectiveWindowEnd, isRecurrenceNotYetDue, isMissableMealPlanTask, isTaskNew, isTaskVisible, isQuotaTask, isQuotaPartial, quotaRidesOutTheDay, isOnPaceQuota, quotaLeavesTodayAfterLog, quotaNextDueAt, formatQuotaNextDue, quotaFraction, quotaPaceFraction, quotaUnitsToPace, activeChainStepTitle, displayTitleFor, isTaskNotNeeded, isPinnedOnToday } from '../utils/visibilityUtils';
import { openTasksOf } from '../utils/openTasks';
import { taskById } from '../utils/taskRows';
import { asksOnCompletion, chainQuestionsLeft, deliverableKindFor, isTentativeAnswer, type DeliverableReasoning } from '../utils/deliverables';
import { offersMealLogOnCompletion } from '../utils/completionTap';
import { completionLogChips } from '../utils/completionLogChip';
import { TaskDoseSheet } from './TaskDoseSheet';
import { DoseStepper } from './DoseStepper';
import { ServingsStepper } from './ServingsStepper';
import { SavedMealChoiceChips } from './SavedMealChoiceChips';
import { singleChoiceGroup, type ChoicePicks } from '../utils/savedMealChoice';
import { useSavedMealsStore } from '../store/useSavedMealsStore';
import { describeTaskRecurrence } from '../utils/recurrenceLabels';
import { activeChainStep, chainPreview, isChainFinish, chainStepAdvancesInPlace, nextChainStep, chainStepsLeft } from '../utils/chain';
import { isAnsweredByRecord, recordLogUrl, recordMicUrl } from '../utils/recordTasks';
import { dictationSupported } from '../utils/speechSupport';
import { offerBlockStart } from '../utils/blockOfferAccept';
import { offersBlockStart } from '../utils/blockOfferTasks';
import { useRecordTaskReady } from '../hooks/useRecordTaskReady';
import { formatQuotaProgress } from '../utils/quotaUnit';
import { clampSupplyReorderAt, describeSupply, describeSupplyOnOrder, supplyUnitsOnOrder } from '../utils/supply';
import { followUpTaskRule, completionsUntilFollowUpTask, isSkippableFollowUp } from '../utils/followUpTask';
import { haptics } from '../utils/haptics';
import { openInAppUrl, linkIconFor, isDeloadUrl } from '../utils/deepLinks';
import { MealThawSheet, mealThawTargetsNow } from './MealThawSheet';
import { mealThawEntryId } from '../utils/mealThawTasks';
import { linkFor } from '../constants/linkApps';
import { parseHealthSourceId } from '../utils/healthRules';
import { pantryCheckItemId, pantryCheckLapse } from '../utils/pantryCheckTasks';
import { listedAnywhere } from '../utils/groceryLists';
import { pantryReviewDayKey } from '../utils/pantryReviewTasks';
import { buildPantryReviewDeck } from '../utils/pantryReview';
import { telUrl, smsUrl } from '../utils/phone';
import { type ReachOutKind } from '../utils/reachOutIntent';
import { mailtoUrl } from '../utils/email';
import { directionsUrl } from '../utils/maps';
import { openExternalUrl } from '../utils/openExternalUrl';
import { taskChatPrompt } from '../utils/askClaude';
import { discussWithClaude } from '../utils/discussWithClaude';
import { eventCoordinate } from '../utils/calendarSync';
import { SegmentedControl } from './SegmentedControl';
import { travelDisruptionNote, travelEventOf, travelPrefEventOf, travelModeFor, travelArrivalNote, travelLeaveAsap, travelChoices, describeTravelEstimate, travelRowEstimate, travelSourceEventId, travelSourceStart, travelWalkUnderFor, travelOriginForEvent, travelOriginLabel, type TravelChoice } from '../utils/travelTasks';
import { setTravelModeForEvent } from '../utils/travelModeWrite';
import { TravelModeSheet } from './TravelModeSheet';
import { TravelOriginSheet } from './TravelOriginSheet';
import { TravelArriveSheet } from './TravelArriveSheet';
import { openEventInSystemCalendar } from '../utils/calendarSync';
import { alertFailedWithSettings } from '../utils/permissionAlert';
import { isDemoModeActive } from '../utils/demoState';
import { useTransitStore } from '../store/useTransitStore';
import { travelEstimatesWanted } from '../store/useTravelTimeStore';
import { addDays } from 'date-fns/addDays';
import { useTravelTimeStore } from '../store/useTravelTimeStore';
import { confirmDeleteTask } from '../utils/confirmDeleteTask';
import { animateLayout } from '../utils/layoutAnimation';
import { nextMeasuredHeight } from '../utils/measuredHeight';
import { describePendingImport } from '../utils/remindersImport';
import { useShallow } from 'zustand/react/shallow';
import { useRowClock } from '../hooks/useRowClock';
import { rowFollowsClock } from '../utils/rowClock';
import { projectTasksOf, seriesTasksOf } from '../utils/projectTasks';
import { useReduceMotion } from '../utils/useReduceMotion';
import { useTaskStore, redoRestoringRows } from '../store/useTaskStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useWorkoutStore } from '../store/useWorkoutStore';
import { useStartWorkout } from '../hooks/useStartWorkout';
import { useRewardStore } from '../store/useRewardStore';
import { useUnlockStore } from '../store/useUnlockStore';
import { guardingReward } from '../utils/rewardGuard';
import { useMealPlanStore } from '../store/useMealPlanStore';
import { mealPlanNudgeDayKey } from '../utils/mealPlanNudge';
import { activeMealSlotStepId, mealSlotOf, parseMealSlotSource } from '../utils/mealSlotTasks';
import { calendarReviewEventsFor } from '../utils/calendarReviewTasks';
import { EventDetailsCount, EventDetailsPanel } from './EventDetailsPanel';
import { useEventTaskContext } from '../hooks/useEventTaskContext';
import { useOnCallSwapContext } from '../hooks/useOnCallSwapContext';
import { automationEntryIdFor, canPinTask, generatedSourceOf, isNoticeTask } from '../utils/generatedTasks';
import { useLeftoverStore } from '../store/useLeftoverStore';
import { OUT_OF_IT_UNTIL } from '../utils/grocerySuggest';
import { navigateToSettingsEntry } from '../navigation/openSettings';
import { useCalendarStore } from '../store/useCalendarStore';
import type { BusyEvent } from '../utils/calendarBusy';
import { useGroceryStore } from '../store/useGroceryStore';
import { useWaniKaniStore } from '../store/useWaniKaniStore';
import { isWaniKaniTaskReady } from '../utils/wanikaniTasks';
import { useFrankiStore } from '../store/useFrankiStore';
import { useRecordmendationsStore } from '../store/useRecordmendationsStore';
import { isRecordmendationsTaskReady, recordmendationsRowPills } from '../utils/recordmendationsTasks';
import { frankiRowMinutes, isFrankiTaskReady } from '../utils/frankiTasks';
import { useRecipeStore } from '../store/useRecipeStore';
import { recipeMap } from '../utils/recipeComponents';
import { standingSwapMap } from '../utils/standingSwaps';
import { mealShortfallEntryId, mealShortfallRows } from '../utils/mealShortfallTasks';
import { usePlanMeal } from '../hooks/usePlanMeal';
import { useSheetMount } from '../hooks/useSheetMount';
import { useAfterSheetDismiss } from '../hooks/useAfterSheetDismiss';
import { CompletionOptionsMenu } from './CompletionOptionsMenu';
import { skipLandsOn } from '../utils/taskSkip';
import { NegativeHoldMenu } from './NegativeHoldMenu';
import { PantryCheckSheet } from './PantryCheckSheet';
import { SwipeActionButtons } from './SwipeActionButtons';
import type { CardAnchor } from '../utils/cardAnchor';
import { RotationPickSheet } from './RotationPickSheet';
import { RotationChecklist } from './RotationChecklist';
import { RotationPills } from './RotationPills';
import { isRotationTask, plannedRotationItem, rotationCountAfterPick, rotationLastPickLabel, rotationMembers, rotationOverCommitted } from '../utils/rotation';
import {
  describeProjectQuiet,
  projectQuietDays,
  projectReviewProjectId,
} from '../utils/projectReviewTasks';
import { resolveBlocker, waitingCountFor } from '../utils/blockerRegistry';
import { liveBlockersOf } from '../utils/blocking';
import { isDriftingTask, hasQuotaProgress } from '../utils/postpone';
import { bountyCoinsFor, formatCoins, isBountyLive } from '../utils/rewards';
import { resolvePerson, peopleOn, groupMentionTokens, contactDetailsFor, peoplePageLinkFor } from '../utils/peopleRegistry';
import { mergeRanges } from '../utils/ranges';
import { displayNameOf, usePersonStore } from '../store/usePersonStore';
import { matchPersonMentions, parseTaskInput, parseCategoryAndTagsInput, describeSchedule, scheduleHint, type ParsedCategoryAndTags } from '../utils/parseTaskInput';
import { confirmLineSuggestion, linePendingFields, NO_LINE_PENDING } from '../utils/listLineParse';
import { categoryLabel } from '../utils/categoryLabel';
import { TitleSuggestionBanner } from './TitleSuggestionBanner';
import { HighlightedText } from './HighlightedText';
import { useCategoryStore } from '../store/useCategoryStore';
import { useProjectStore } from '../store/useProjectStore';
import { useTaskGroupStore } from '../store/useTaskGroupStore';
import { WhenPicker } from './WhenPicker';
import { TaskBreakdownSheet } from './TaskBreakdownSheet';
import { DeliverablePromptSheet } from './DeliverablePromptSheet';
import { MissionSheet, taskMissionProps } from './MissionSheet';
import { TomorrowAlarmSheet } from './TomorrowAlarmSheet';
import { ApplyTemplateSheet } from './ApplyTemplateSheet';
import { useTemplateStore } from '../store/useTemplateStore';
import { anchorsForRun, runTemplateLabel, templateLinkState } from '../utils/templateLink';
import { overdueLabel } from '../utils/overdueLabel';
import { useExperimentStore } from '../store/useExperimentStore';
import { experimentLinkState, experimentStartedMessage, startExperimentLabel, VIEW_EXPERIMENT_LABEL, MISSING_EXPERIMENT_LABEL } from '../utils/experimentLink';
import { startPlannedExperiment } from '../utils/experimentStart';
import { resetToExperiment, navigateToTabWithBack } from '../navigation/navigationRef';
import { useAlarmStore } from '../store/useAlarmStore';
import { morningAlarmFor, morningChipLabel, morningFacts } from '../utils/morningAlarm';
import { useSheetSubject } from '../hooks/useSheetSubject';
import { hasMission } from '../utils/missions';
import { RecipePickerSheet } from './RecipePickerSheet';
import { PressableScale } from './PressableScale';
import { usePaintSelectionRow } from './PaintSelection';
import { SelectionDot } from './SelectionDot';
import { SwipeableRow } from './SwipeableRow';
import { SortableList } from './SortableList';
import { StepMinutes } from './StepMinutes';
import { NumberPadAccessory } from './NumberPadAccessory';
import { SpotlightScrim, useSpotlightLinger } from './SpotlightOverlay';
import { DISCLOSURE_TIMING } from './AnimatedCollapsible';
import { ProgressBar } from './ProgressBar';
import { TextField } from './TextField';
import { useActionMenu } from '../hooks/useActionMenu';
import { BUTTON_LABEL } from '../copy/shared';
import { PointerView, pointerMenuItem, type PointerMenuItem } from './PointerView';
import { runningOnMac } from '../utils/runningOnMac';
import { RotatingChevron } from './RotatingChevron';
import { useRowCursorStore } from '../store/useRowCursorStore';
import * as Clipboard from 'expo-clipboard';
import { explainLockedDelete } from '../utils/lockedDelete';
import { HoverTouchable } from './HoverTouchable';
import { TravelTripRow } from './TravelTripRow';
import { TrainRouteCard } from './TrainRouteCard';

/**
 * This device's id for the event a "Leave for X" row was written for. The row
 * names the event by the calendar server's id where it could read one, which
 * the map pin and the per-event travel mode (both keyed by the local id) can't
 * use, so the event is looked up in the calendar window first.
 */
export function localTravelEventId(sourceId: string): string | null {
  const { travelEventPrefs, mergeDuplicateEvents, travelOffCalendars } = useSettingsStore.getState();
  return travelPrefEventOf(sourceId, useCalendarStore.getState().events, new Date(), travelEventPrefs, mergeDuplicateEvents, travelOffCalendars)?.id
    ?? travelSourceEventId(sourceId);
}

/** The glyph for each way of getting there on a "Leave for X" row's track. */
const TRAVEL_CHOICE_ICONS: Record<TravelChoice['mode'], string> = {
  walking: 'walk-outline',
  driving: 'car-outline',
  transit: 'bus-outline',
};

const CHECKBOX_SIZE = listRow.checkbox;
const SUBTASK_CHECKBOX_SIZE = 20;
// The circle's box is a hair larger than the circle on every side.
const CIRCLE_PAD = spacing.xxs;
// How far a stack's rows sit in from the page: its own icon and the gap after it.
export const STACK_INDENT = listRow.text - spacing.md;
// From the panel's own padding to under the title.
const PANEL_INSET = listRow.text - spacing.md;
// From the edge of what holds a row to the edge of its card while its task is open.
const LIFT_INSET = spacing.xsm;
// Peak scale of the completion circle's pop bounce (see circleScale below).
const CIRCLE_POP_SCALE = 1.35;
// The second, smaller pulse a routine's last step gets, carrying the heavy
// haptic that tells finishing a routine apart from finishing one more task.
const CHAIN_FINISH_PULSE_SCALE = 1.2;
// The beat the pop would have taken, held still under Reduce Motion so the
// tick has time to be seen before the row moves on.
const STILL_POP_MS = 250;
// A missed completion shakes its circle once, side to side: four legs of this
// length. The gold pop is left out for both neutral send-offs (missed and done
// by someone else), so the gold stays the look of the person's own completion.
const SHAKE_STEP_MS = 80;
type NeutralKind = 'missed' | 'byOther' | null;
const neutralKindOf = (outcome?: CompletionOutcome | null): NeutralKind =>
  outcome?.missed ? 'missed' : outcome?.byOther ? 'byOther' : null;
// Where the checkmark's own entrance starts. Deliberately not 0: the glyph is a
// rasterized font bitmap, so every fractional scale resamples it, and the
// frames down near 0 undersample a 12pt stroke badly enough to read as jagged.
// The entrance is carried by opacity instead, with the scale only travelling
// the last fifth — enough to feel like a pop, shallow enough that no frame is
// resampled far from 1:1.
const CHECK_GLYPH_START_SCALE = 0.8;
// How long the meter takes to run up to the brim on the unit that meets the
// target. Slower than a logged unit (duration.fast) — this rise is the payoff,
// and the pop that follows it waits this out.
const QUOTA_TOPPING_MS = animation.duration.normal;
// How long a daily-target row stays on Today after a logged unit put it back on
// pace. The point is the burst: four glasses of water drunk at once are four
// taps in one place, rather than one tap here and three more from Later once
// the row has gone. Every further tap pushes this out again, so the window is
// the gap between taps, not a budget for the whole burst.
//
// Kept short on purpose: a normal completion leaves about a second after the
// last tap (COMPLETION_HOLD_MS in useTaskStore), and the send-off adds about
// half a second of fade and collapse on top of this. 500 left the row feeling
// like it vanished the moment the tap met the quota, so it sits a little over
// that; a much longer linger reads as the target being stuck.
const QUOTA_LINGER_MS = 800;
// Stable reference for every row that isn't a calendarReview task, so
// subscribing to the calendar store below doesn't re-render rows it has
// nothing to say about — see the reviewProject/quietDays comment further down
// for the same shape.
const EMPTY_BUSY_EVENTS: BusyEvent[] = [];
// Same shape, for the mealShortfall row's own missing-count chip further
// down: every row that isn't one shares these stable references instead of
// subscribing to the live grocery/recipe arrays for nothing.
const EMPTY_GROCERY_ITEMS: GroceryItem[] = [];
const EMPTY_ITEM_SUBS: ItemSubLink[] = [];
// What a row that isn't a "Leave for" row selects in place of the three
// settings only those rows read, so a travel mode picked on one of them, a
// transit line added or an event rule edited re-renders the travel rows and
// not every row on the list. Same reason as the ones above.
type RowSettings = ReturnType<typeof useSettingsStore.getState>;
const NO_TRAVEL_PREFS: RowSettings['travelEventPrefs'] = {};
const NO_TRANSIT_LINES: RowSettings['transitLines'] = [];
const NO_EVENT_RULES: RowSettings['eventRules'] = [];
const NO_ALARMS: Alarm[] = [];
const NO_SOUNDS: AlarmSoundFile[] = [];
const NO_EXPERIMENTS: Experiment[] = [];
const EMPTY_RECIPES: Recipe[] = [];
const EMPTY_ITEM_PRODUCTS: ItemProduct[] = [];

/** What `completeTask` records instead of an ordinary completion, for a send-off that plays the same animation. */
type CompletionOutcome = { missed?: boolean; missChain?: boolean; byOther?: boolean; skipLogs?: boolean; wholeChain?: boolean };

interface Props {
  task: Task;
  // The row hands its own id back to these rather than the caller closing over
  // it. That lets a list pass one `useCallback` shared by every row instead of
  // a fresh arrow per row per render, which is what makes the memo below
  // actually hold (see the handlers in TodayScreen). Callers that don't need
  // the id can keep ignoring it — a zero-argument arrow still satisfies these.
  /** Returns true when the screen opened the task somewhere else (Today's editor pane), so the row has nothing to expand. */
  onPress: (id: string) => void | boolean;
  /**
   * What this row calls itself when it reports a *press* back, for the one
   * case where a task has more than one row on screen: Today's pinned block
   * shows a copy of each pinned task while the original stays in its category
   * section, and the two expand independently (see `expanded`, and TodayScreen's
   * `renderTaskRow`). Defaults to the task's own id, which is what every
   * single-row caller wants.
   *
   * It exists so the caller doesn't have to wrap `onPress` in an arrow to bind
   * the key — a fresh arrow per row per render defeats the memo below, which is
   * the whole reason these handlers take an id at all. Only the press is keyed
   * this way: edit, select and swipe-select act on the *task*, so they keep
   * handing back `task.id` and both rows mean the same thing by it.
   */
  rowKey?: string;
  onEdit?: (id: string) => void;
  expanded?: boolean;
  subtaskCount?: number;
  subtaskDoneCount?: number;
  subtasks?: Task[];
  drag?: () => void;
  isActive?: boolean;
  /**
   * One line where it fits: the title with its details beside it rather than
   * under it, and a tighter card. Today as a list on a Mac (`todayWideLayout:
   * 'list'`), where a pointer doesn't need a touch-sized row. An expanded row and
   * one being renamed are drawn in full.
   */
  compact?: boolean;
  selectionMode?: boolean;
  selected?: boolean;
  onSelect?: (id: string) => void;
  onSwipeSelect?: (id: string) => void;
  spotlightDisabled?: boolean;
  showCategory?: boolean;
  showProject?: boolean;
  showGroup?: boolean;
  /**
   * Shows when the task is scheduled, as a meta chip. For lists whose rows are
   * dated all over the place and have no section header saying so — a
   * project's own screen, where the rows are in the project's own order rather
   * than by date. Today's list needs nothing (every row is today) and Later's
   * rows sit under a date header already.
   *
   * A row with no date of its own renders no chip: "not scheduled" is the
   * default state of most of a project, and captioning it would put a chip on
   * nearly every row (the same call tripMarkerFor makes about silence).
   */
  showDate?: boolean;
  showActions?: boolean;
  /** Narrower than `showActions`: drops just the row's pin button, for lists where pinning (a Today concept) doesn't apply but the link and timer actions still do. */
  showPin?: boolean;
  /**
   * Marks this as a *second* row for a task that also renders somewhere else in
   * the same list — Today's pinned block, which shows a copy of each pinned
   * task while the original stays in its category section.
   *
   * All it does is keep the copy out of the paint-select registry, which is
   * keyed by task id: two rows registering the same id means the second
   * overwrites the first, and whichever unmounts first then evicts a row that
   * is still on screen. Exactly the hazard the drag overlay's floating copy
   * already opts out of. Everything else about the copy is a normal row — it
   * completes, swipes and selects like the original, because it *is* the
   * original task.
   */
  duplicateRow?: boolean;
  /** Extra left indent for a group's expanded children, so they read as nested under the group header rather than as ordinary top-level rows. */
  indented?: boolean;
  /** Briefly tints the row to draw the eye to it — a task that was just created, or one jumped to from the new-todos banner. */
  highlighted?: boolean;
  /** Its editor is the one open in the pane beside the list. Outlined rather than tinted, which has to stay opaque in a swipe row. */
  paneActive?: boolean;
  /**
   * A checklist line: checked off rather than scheduled. A tap opens
   * the line with its text ready to edit, the whole text shows while open,
   * and the panel trades the timer, the date and the subtask field for a
   * Delete. No reschedule swipe, since a checklist line has no date to move.
   */
  listRow?: boolean;
  /**
   * A list line's Return: the edit is saved and the host opens a new line
   * right under this one, the way Notes and Reminders do. Keep it stable (a
   * useCallback), or the memo on this row stops holding.
   */
  onSubmitLine?: (taskId: string) => void;
  /** Plays the same checkbox-tap complete animation as a real tap, then completes the task — used for a completion that happened in the Today widget so the user can watch it happen here too. */
  autoComplete?: boolean;
  /**
   * Takes the `autoComplete` request for this task, answering whether this row
   * is the one to play it. The first row to ask gets true and the request is
   * spent, so a row whose effects run again (the tab it's on hidden and shown,
   * the row remounted by an undo) or the pinned copy beside it doesn't complete
   * or log the task a second time. Without it, `autoComplete` alone decides.
   */
  claimAutoComplete?: (taskId: string) => boolean;
  /**
   * Fires true/false around a drag of the row's inline subtask list. The
   * enclosing list has to switch its own `scrollEnabled` off for the duration:
   * a native scroll view only stands down for a JS responder that is one of
   * its *ancestors*, and `SortableList`'s lives below it, so without this the
   * scroll claims the touch on the first finger move and the row is put
   * straight back down. Must be stable across renders (a `useState` setter is
   * ideal) or the memo below stops holding.
   */
  onSubtaskDragStateChange?: (dragging: boolean) => void;
  /** True where the list drops a row the moment it stops being visible — i.e. Today's own list, and only for rows it holds on visibility (a pinned row stays whether or not it's due). Logging a unit that puts a daily target back on pace does exactly that, so the row plays itself out before it goes instead of blinking away mid-tap. */
  hidesWhenOnPace?: boolean;
  /** Accept the schedule an Apple Reminders import parsed but hasn't applied (see Task.pendingImport). Omitted where the suggestion should only be readable — the chip renders either way, and is inert without these. */
  onApplyImport?: (id: string) => void;
  /** Drop that suggestion and leave the task as dictated. */
  onDismissImport?: (id: string) => void;
  /** Opens the task's project when its chip (showProject) is tapped. The chip renders inert without it. */
  onOpenProject?: (projectId: string) => void;
  /** Opens the task's category when its chip (showCategory) is tapped. Inert without it, like onOpenProject. Must keep its identity across renders, like every handler here. */
  onOpenCategory?: (category: string) => void;
}


/** Pill label for a "#word" match in a title being renamed: the category, the tag, or both. */
// One row's share of the connector that ties the subtasks to the task above
// them: a vertical line under the task's own checkbox (the panel's
// spacing.md plus the checkbox's 24pt-wide centre, less the row's padding, is
// x = 12) and a short branch across to the subtask's checkbox. Each row draws
// its own stretch, running the full height so the rows join up, and the last
// one stops at its branch. It sits in the row's left padding, so nothing
// positions outside the row's box (SortableList clips what does).
function SubtaskRail({ last, color }: { last: boolean; color: string }) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={{
        position: 'absolute',
        left: 11,
        width: border.md,
        top: 0,
        ...(last ? { height: '50%' } : { bottom: 0 }),
        backgroundColor: color,
      }} />
      <View style={{
        position: 'absolute',
        left: 11,
        width: spacing.xl - 11 - spacing.xs,
        top: '50%',
        height: border.md,
        backgroundColor: color,
      }} />
    </View>
  );
}

function filedOfferLabel(parsed: ParsedCategoryAndTags, categories: Parameters<typeof categoryLabel>[1]): string {
  const parts: string[] = [];
  if (parsed.category) parts.push(categoryLabel(parsed.category, categories));
  if (parsed.tags.length > 0) {
    parts.push(parsed.tags.length > 1 ? `${parsed.tags.length} tags` : `#${parsed.tags[0]}`);
  }
  return parts.join(' + ');
}

/**
 * Memoized: a task list re-renders its rows on every store mutation, and
 * without this each of those renders is O(all rows) rather than O(the rows
 * that actually changed) — most visible while paint-selecting, where a drag
 * down the column of selection dots mutates the selection on every frame.
 *
 * The shallow prop compare this relies on is only as good as its callers.
 * Every handler passed in has to be stable across renders (`useCallback`) and
 * `subtasks` has to keep its identity — see NO_SUBTASKS and the memoized
 * handlers in TodayScreen. A fresh `[]` or a fresh arrow per render defeats
 * the compare silently: the row still works, it just goes back to re-rendering
 * every time.
 */
// Whether a title plus its notes/deadline markers fit on the two lines the row
// gives a title, remembered by the text that decided it. A row that remounts
// (a list re-render, a tab return) starts from the last answer instead of
// from "fits", so a long title doesn't flash its markers inline for a frame
// before they move to the meta line again. The measurement still runs every
// time and overwrites this, so a changed width corrects it.
const markerFitCache = new Map<string, boolean>();
const NBSP = '\u00A0';

/**
 * Whether another row on the screen is spotlighted (expanded) and this one
 * should stand down, handed to the few views that react to it rather than
 * passed through TaskItemRow's props.
 *
 * The flag flips on every row of the list at once, on the tap that expands
 * one and again on the tap that closes it. As a prop it re-rendered every
 * TaskItemRow on screen both times (and neither list virtualizes), all of it
 * before the expand animation could start. Through this context, `TaskItem`
 * below takes the prop, TaskItemRow's memo holds, and only SpotlightGate and
 * the action buttons re-render. That holds only while nothing inside
 * TaskItemRow's own body reads the flag; a new reader goes through
 * `useContext(RowSpotlightDisabled)` in a small component of its own.
 */
const RowSpotlightDisabled = createContext(false);

function SpotlitSwipeActionButtons({ enabled, ...rest }: React.ComponentProps<typeof SwipeActionButtons>) {
  const spotlightDisabled = useContext(RowSpotlightDisabled);
  return <SwipeActionButtons enabled={enabled && !spotlightDisabled} {...rest} />;
}

/**
 * The swipe gesture, the Mac context menu and the dismiss-tap cover, which
 * are what a row has to switch off while another row is spotlighted. Every
 * caller ANDs spotlightDisabled with `!selectionMode`, so the two conditions
 * can't both need the cover at once: it only ever renders while selectionMode
 * is false.
 *
 * `children` (the row body) is an element built by TaskItemRow's last render,
 * so a re-render that comes only from the context reuses it as is and doesn't
 * descend into the row.
 */
function SpotlightGate({
  selectionMode,
  selectAction,
  whenAction,
  menuItems,
  onMenuSelect,
  onDismiss,
  children,
}: {
  selectionMode: boolean;
  selectAction: React.ComponentProps<typeof SwipeableRow>['selectAction'];
  whenAction: React.ComponentProps<typeof SwipeableRow>['whenAction'];
  menuItems: PointerMenuItem[] | undefined;
  onMenuSelect: (id: string) => void;
  onDismiss: () => void;
  children: React.ReactNode;
}) {
  const spotlightDisabled = useContext(RowSpotlightDisabled);
  return (
    <SwipeableRow
      enabled={!selectionMode && !spotlightDisabled}
      // The three actions and their conditions are decided once, at
      // `swipeWhen`, so the iPhone Mirroring menu offers the same set.
      selectAction={selectAction}
      whenAction={whenAction}
    >
      <PointerView menuItems={spotlightDisabled ? undefined : menuItems} onMenuSelect={onMenuSelect}>
        <View pointerEvents={spotlightDisabled ? 'none' : 'auto'}>
          {children}
        </View>
        {spotlightDisabled && (
          // While another task is spotlighted this row must not react
          // to touches itself — any tap on it just dismisses the spotlight.
          // Hidden from accessibility for the same reason SpotlightOverlay's
          // own scrim is: it covers a row that is still there and still
          // labelled underneath it.
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={onDismiss}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
        )}
      </PointerView>
    </SwipeableRow>
  );
}

const TaskItemRow = React.memo(function TaskItem({
  task,
  onPress,
  rowKey,
  onEdit,
  expanded = false,
  subtaskCount = 0,
  subtaskDoneCount = 0,
  subtasks = [],
  drag,
  isActive = false,
  compact = false,
  selectionMode = false,
  selected = false,
  onSelect,
  onSwipeSelect,
  showCategory = false,
  showProject = false,
  showGroup = false,
  showDate = false,
  showActions = true,
  showPin = true,
  duplicateRow = false,
  indented = false,
  highlighted = false,
  paneActive = false,
  listRow = false,
  onSubmitLine,
  autoComplete = false,
  claimAutoComplete,
  hidesWhenOnPace = false,
  onApplyImport,
  onDismissImport,
  onSubtaskDragStateChange,
  onOpenProject,
  onOpenCategory,
}: Props) {
  const actionMenu = useActionMenu();
  // What a press reports back: this row, not necessarily this task (see the
  // prop's note). Everything else about the row still speaks in task ids.
  const rowId = rowKey ?? task.id;
  // The keyboard's row cursor is on this task. Asked as a selector, so a key moving it re-renders the
  // row it left and the row it lands on and no other. A pinned copy never shows it: it is the same task.
  const cursorOn = useRowCursorStore(s => !duplicateRow && s.cursorId === task.id);
  const projectTitle = useProjectStore(s => task.projectId ? s.getProjectById(task.projectId)?.title ?? null : null);
  const groupTitle = useTaskGroupStore(s => task.groupId ? s.getGroupById(task.groupId)?.title ?? null : null);
  // The set's other dates still to come (see Task.seriesId), preformatted so
  // the selector returns a plain string — a fresh array here would re-render
  // every row on every store change. Subscribed rather than read once, so
  // finishing or adding a date updates the line.
  const otherSeriesDates = useTaskStore(s =>
    task.seriesId
      ? seriesTasksOf(openTasksOf(s.tasks), task.seriesId)
          .filter(t => t.id !== task.id && !t.completed && !t.archived && t.dueDate)
          .map(t => t.dueDate!)
          .sort()
          .map(iso => formatScheduledDate(iso))
          .join(', ')
      : ''
  );
  // Action functions are built once by the store and never replaced, so
  // reading them via getState() here is safe even though it skips the
  // subscription — there is no update to these references to miss, and
  // TaskItem is mounted once per row, not re-created per render.
  const {
    completeTask,
    beginCompletionAnimation,
    cancelCompletionAnimation,
    logQuotaUnit,
    unlogQuotaUnit,
    recordRotationPick,
    unlogRotationUnit,
    planRotationItem,
    logSlip,
    undoSlip,
    closeNegativeDay,
    reopenNegativeDay,
    startQuotaRun,
    holdQuotaOnToday,
    releaseQuotaHold,
    updateTask,
    setLastAction,
    markTaskSeen,
    markMissed,
    keepAndCharge,
    completeChain,
    skipNextRecurrence,
    togglePin,
    startTimer,
    stopTimer,
    discardTimer,
    pauseTimer,
    resetTimer,
    setMeasuredTime,
    toggleSubtask,
    deleteSubtask,
    reorderSubtasks,
    addSubtask,
    duplicateTask,
    deleteTask,
  } = useTaskStore.getState();
  // ==== the row's outward actions: link, call, text, contact, email ====
  // The task's own link (or chain step's), else the one named person's.
  const rowLink = linkFor(task) ?? contactDetailsFor(task).linkUrl;
  // The People page for whoever the task names. Its own button, so it is
  // always reachable and never displaces a link somebody chose.
  const peopleLink = peoplePageLinkFor(task);
  const [showMealThaw, setShowMealThaw] = useState(false);
  const mountMealThaw = useSheetMount(showMealThaw);
  const handleOpenLink = async (target: string | null = rowLink) => {
    const url = target;
    if (!url) return;
    haptics.tap();
    // A pantry check's own link answers in a card rather than leaving Today.
    // The item's sheet is still one tap further, from the Kitchen screen.
    if (pantryCheckId && url === rowLink) {
      setShowPantryCheck(true);
      return;
    }
    // A "Use up X" task answers in the same card ticking it raises
    // (UseUpResolveSheet) rather than leaving Today for the item's editor. An
    // item or container that is already out or gone has nothing to ask, so
    // that case still navigates.
    if (url === rowLink && !task.completed) {
      const useUpItemId = generatedSourceOf(task, 'groceryUseUp');
      const useUpItem = useUpItemId ? useGroceryStore.getState().itemById(useUpItemId) : null;
      if (useUpItem && useUpItem.onHandUntil !== OUT_OF_IT_UNTIL) {
        useGroceryStore.getState().setPendingUseUpItem(useUpItem.id);
        return;
      }
      const useUpLeftoverId = generatedSourceOf(task, 'leftoverUseUp');
      if (useUpLeftoverId && useLeftoverStore.getState().leftovers.some(l => l.id === useUpLeftoverId)) {
        useLeftoverStore.getState().setPendingUseUpLeftover(useUpLeftoverId);
        return;
      }
    }
    // A thaw task answers in a card too, when every frozen thing in the meal
    // is one it can thaw. Otherwise (a box, a meal gone or cooked, nothing
    // frozen any more) the link still opens the Pantry.
    if (url === rowLink && mealThawEntryId(task) && !task.completed) {
      if (mealThawTargetsNow(mealThawEntryId(task) as string)) {
        setShowMealThaw(true);
        return;
      }
    }
    // A link this app owns (dundundun://groceries) navigates in place. Going
    // out through Linking would come back to us anyway, but as an app-switch
    // round trip that flashes.
    if (openInAppUrl(url)) return;
    // No canOpenURL check (see openExternalUrl); a link nothing can open says so.
    await openExternalUrl(url, 'link');
  };
  // Sanitised here rather than at save time, so the row keeps showing the
  // number the way it was written (see utils/phone.ts). Null means the field
  // holds nothing a dialler could use, and the button doesn't render at all.
  // A hand-written "@name" task has no number of its own; the one person it
  // names supplies it (see contactDetailsFor).
  const contact = contactDetailsFor(task);
  const callUrl = telUrl(contact.phoneNumber);
  const textUrl = smsUrl(contact.phoneNumber);
  /**
   * Stamps the tap so `useReachOutPrompt` can offer it as history when the user
   * comes back — see `src/utils/reachOutIntent.ts` for why a tap is all the app
   * can know, and `docs/arch/people.md` for the rules around asking.
   *
   * **Only when the row names exactly one person.** A task carrying no
   * `personIds` has nobody to write a history entry against, and one naming
   * several ("Call the plumber and @Mom") holds a single number that belongs to
   * one of them with nothing to say which — resolve-or-shrug, the same as every
   * other reader of a person id here. Shrugging costs a prompt nobody gets;
   * guessing costs a wrong entry in somebody's history.
   *
   * Reached through `getState()` rather than a subscription on purpose: this
   * row is memoized and on Today every one of them is mounted, so a store
   * subscription for something only a tap ever reads would be paid on every
   * render of every row.
   */
  const stampReachOut = (kind: ReachOutKind) => {
    const named = peopleOn(task);
    if (named.length !== 1) return;
    usePersonStore.getState().notePendingReachOut(named[0].id, kind);
  };
  const handleCall = async () => {
    if (!callUrl) return;
    haptics.tap();
    stampReachOut('call');
    // tel: needs no LSApplicationQueriesSchemes entry, and on a device with no
    // phone (an iPad) openURL rejects, which the helper turns into an alert.
    await openExternalUrl(callUrl, 'call');
  };
  const handleText = async () => {
    if (!textUrl) return;
    haptics.tap();
    stampReachOut('text');
    await openExternalUrl(textUrl, 'message');
  };
  // Same sanitise-at-render, null-hides-the-button pattern as callUrl above.
  const emailUrl = mailtoUrl(contact.emailAddress);
  /**
   * Both actions live behind one button, so the choice moves to a prompt.
   * Titled with the number itself — it's the thing being acted on, and it's
   * the last chance to notice it's the wrong one before a call starts.
   */
  const handleContact = () => {
    if (!callUrl) return;
    haptics.tap();
    // Name the person when the number is theirs: one person named and no number
    // of the task's own overriding it, the same bar `contactDetailsFor` applies.
    const named = peopleOn(task);
    const who = named.length === 1 && !task.phoneNumber ? named[0].name : null;
    actionMenu.open({
      title: contact.phoneNumber ?? '',
      message: who ?? undefined,
      actions: [
        { key: 'call', label: 'Call', icon: 'call-outline', onPress: handleCall },
        ...(textUrl ? [{ key: 'message', label: 'Message', icon: 'chatbubble-outline', onPress: handleText } as const] : []),
      ],
    });
  };

  const handleEmail = async () => {
    if (!emailUrl) return;
    haptics.tap();
    stampReachOut('email');
    await openExternalUrl(emailUrl, 'email');
  };
  // Same sanitise-at-render, null-hides-the-button pattern as callUrl/emailUrl
  // above — see maps.ts for why an https: directions link needs no
  // canOpenURL check either, same as TodayEventsSheet's own openDirections.
  // The maps app is read at tap time rather than subscribed to, so a settings
  // change doesn't re-render every row on the list.
  const mapsUrl = directionsUrl(task.location);
  const handleDirections = async () => {
    if (!mapsUrl) return;
    haptics.tap();
    // A "Leave for X" row was written for one calendar event, so it can route
    // to that event's map pin when it has one; any other row searches the text.
    const sourceId = task.generatedKind === 'travel' ? task.generatedSourceId : null;
    const eventId = sourceId ? localTravelEventId(sourceId) : null;
    const coordinate = eventId ? await eventCoordinate(eventId) : null;
    const url = directionsUrl(task.location, useSettingsStore.getState().mapsApp, coordinate);
    if (!url) return;
    await openExternalUrl(url, 'directions');
  };
  // The spotlighted row stays bright while the rest of the screen dims, and
  // has to keep doing so until the mask has faded back out — dropping the
  // exemption the moment it collapses would flash a scrim over it at full
  // strength and fade *that* out instead.
  //
  // The linger alone isn't enough, because it runs the mask's clock (150ms) and
  // the collapse below runs its own (250ms): the scrim would mount back onto a
  // card that is still shrinking. That mount is what reads as a flash. A newly
  // mounted Animated.View takes its first frame from the *JS* value of the
  // screen's spotlight progress, and that value never moves — the fade is
  // `useNativeDriver: true`, and native-driven animations don't report frames
  // back to JS (see the comment in AnimatedValue.animate) — so the scrim paints
  // once at a stale 0 before the native node connects and overwrites it with
  // the real one. Staying exempt until this row's own collapse has settled puts
  // that mount somewhere both animations have finished, where every value
  // agrees and the extra layer is invisible.
  const [collapsing, setCollapsing] = useState(false);
  const wasExpandedRef = useRef(expanded);
  const isSpotlighted = useSpotlightLinger(expanded) || collapsing;
  const colors = useLiftedColors(isSpotlighted);
  const { shadows } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const reduceMotion = useReduceMotion();
  // ==== local state (expansion, completion animation, inline editing) ====
  const [showWhenPicker, setShowWhenPicker] = useState(false);
  const [showBreakdown, setShowBreakdown] = useState(false);
  // What the hidden measurer last reported for this title and its markers
  // (see `measuresMarkers`). Keyed so an answer about an old title never
  // applies to a new one.
  const [markerMeasure, setMarkerMeasure] = useState<{ key: string; fits: boolean } | null>(null);
  // The pin glyph flips on the tap, ahead of the store write: the write
  // re-renders the whole Today screen, and the glyph used to wait for that.
  // `pinWritesPending` counts taps whose write hasn't run, so a double tap
  // doesn't drop back to the stored value between its two writes.
  const [pinOverride, setPinOverride] = useState<boolean | null>(null);
  // A pin on a pinEachOccurrence row that isn't due yet is stored but unlit, and
  // there is nothing on this row to change until it is, so no button either.
  const pinLit = isPinnedOnToday(task);
  const pinWaiting = task.pinned && !pinLit;
  const pinWritesPending = useRef(0);
  // The same for a subtask's tick, by subtask id: the box and its title flip on
  // the tap and the write follows a frame later. The tick used to start only
  // after the write and the screen-wide render it causes.
  const [subtaskOverrides, setSubtaskOverrides] = useState<Record<string, boolean>>({});
  const subtaskWritesPending = useRef(0);
  // And for the selection dot while bulk selecting. The selection is the
  // screen's own state, so a tap re-rendered the whole screen before this
  // row's dot filled; here the dot fills first and the screen follows a frame
  // later. A drag down the dots still sets `selected` directly.
  const [selectedOverride, setSelectedOverride] = useState<boolean | null>(null);
  const selectTapsPending = useRef(0);
  const shownSelected = selectedOverride ?? selected;
  const selectFromRow = () => {
    if (!onSelect) return;
    setSelectedOverride(!shownSelected);
    selectTapsPending.current += 1;
    requestAnimationFrame(() => {
      onSelect(task.id);
      selectTapsPending.current -= 1;
      if (selectTapsPending.current === 0) setSelectedOverride(null);
    });
  };
  const [showDeliverablePrompt, setShowDeliverablePrompt] = useState(false);
  // The mission sheet (Task.mission). Once the mission is done, the ref
  // says so to every completeTask below, which refuses the task otherwise.
  const [showMission, setShowMission] = useState(false);
  const missionDoneRef = useRef(false);
  // A count is good for one completion: an undo, or the row moving on to
  // another task, needs the mission again.
  useEffect(() => {
    missionDoneRef.current = false;
  }, [task.id, task.completed]);
  // Tomorrow's alarm (Task.alarmLink, morningAlarm.ts): the card the row's
  // chip, its alarm button and its tick open. Settling it (keeping or changing
  // the alarm) is what the tick asks for, so the ref lets that one completion
  // through, the way missionDoneRef does for a mission.
  const [showAlarmCard, setShowAlarmCard] = useState(false);
  // The template this task runs (Task.templateId): a deleted one stays on the
  // row as "Template deleted" rather than hiding the button.
  const linkedTemplate = useTemplateStore(s => task.templateId ? s.templates.find(t => t.id === task.templateId) ?? null : null);
  const templateLink = templateLinkState(task, linkedTemplate ? [linkedTemplate] : []);
  const templateRunProject = useProjectStore(s => task.templateId && task.projectId ? s.getProjectById(task.projectId) : null);
  const [showTemplateRun, setShowTemplateRun] = useState(false);
  // The experiment this task starts (Task.experimentId): "Start <label>" while
  // it is planned, "View experiment" once begun, and a note when it is gone.
  const linkedExperiments = useExperimentStore(s => (task.experimentId ? s.experiments : NO_EXPERIMENTS));
  const experimentLink = experimentLinkState(task, linkedExperiments, getLogicalDayKey(getCurrentDayStart()));
  // Set while the check-off prompt's "Just check off" re-enters handleComplete.
  const experimentAskedRef = useRef(false);
  const alarmSettledRef = useRef(false);
  useEffect(() => {
    alarmSettledRef.current = false;
  }, [task.id, task.completed]);
  const alarmLink = task.alarmLink ?? null;
  const linkedAlarms = useAlarmStore(s => (alarmLink ? s.alarms : NO_ALARMS));
  const linkedSounds = useAlarmStore(s => (alarmLink ? s.sounds : NO_SOUNDS));
  // The row's plain settings, read in one subscription. Each was its own:
  // fifteen selectors run per row on every settings write and again on every
  // render of the row, with every row on Today and Later mounted. One
  // selector compared shallowly re-renders the row on exactly the same
  // changes. A setting only some rows read is selected on its own, gated on
  // the row's kind (see `travelEventPrefs` below), not added here.
  const {
    alarmDayReset,
    anthropicApiKey,
    penaltyShieldEnabled,
    travelDefaultMode,
    travelWalkUnder,
    travelCompareModes,
    travelOriginPlaceId,
    use24HourTime,
    transitAlertsOn,
    mirroringMode,
    weekStartsOn,
    mealLogPromptEnabled,
    postponeCheckThreshold,
    rewardsEnabled,
    workoutsEnabled,
  } = useSettingsStore(useShallow(s => ({
    alarmDayReset: s.dayResetTime,
    // The postpone prompt's "Break it up" opens the breakdown sheet: it drafts
    // the steps with a key and only takes typed ones without.
    anthropicApiKey: s.anthropicApiKey,
    penaltyShieldEnabled: s.penaltyShieldEnabled,
    travelDefaultMode: s.travelMode,
    travelWalkUnder: s.travelWalkUnderMinutes,
    travelCompareModes: s.travelCompareModes,
    travelOriginPlaceId: s.travelOriginPlaceId,
    use24HourTime: s.use24HourTime,
    transitAlertsOn: s.transitAlerts,
    // iPhone Mirroring: Return on the inline rename takes the title offer.
    mirroringMode: s.mirroringMode,
    weekStartsOn: s.weekStartsOn,
    mealLogPromptEnabled: s.mealLogPrompt,
    postponeCheckThreshold: s.postponeCheckThreshold,
    rewardsEnabled: s.rewardsEnabled,
    workoutsEnabled: s.workoutsEnabled,
  })));
  const morning = useMemo(
    () => (alarmLink && !task.completed ? morningAlarmFor(alarmLink, linkedAlarms, new Date(), alarmDayReset) : null),
    [alarmLink, linkedAlarms, alarmDayReset, task.completed],
  );
  // What the alarm is, under its chip, so the tick can confirm it as it reads.
  const morningDetails = useMemo(
    () => (morning ? morningFacts(morning, new Date(), at => formatTimeOfDay(at, use24HourTime), linkedSounds, weekStartsOn) : null),
    [morning, linkedSounds, use24HourTime, weekStartsOn],
  );
  const [showMealPicker, setShowMealPicker] = useState(false);
  const { offerPrepTasksForEach } = usePlanMeal();
  // A "Leave for X" row's trip estimate ("25 min by transit"). Every other row
  // selects null, so a travel estimate refresh re-renders only travel rows.
  const travelEventPrefs = useSettingsStore(s => (task.generatedKind === 'travel' ? s.travelEventPrefs : NO_TRAVEL_PREFS));
  const travelHeld = useTravelTimeStore(s => {
    if (task.generatedKind !== 'travel' || !task.generatedSourceId) return null;
    const eventId = localTravelEventId(task.generatedSourceId);
    if (!eventId) return null;
    return travelRowEstimate(
      task.generatedSourceId,
      task.location ?? '',
      s.estimates,
      travelModeFor(eventId, travelEventPrefs, travelDefaultMode),
      travelWalkUnderFor(eventId, travelEventPrefs, travelDefaultMode, travelWalkUnder),
    );
  });
  // Held estimates live in memory, so a launch starts with none until the first
  // read answers. A row that will get one keeps the space for it meanwhile.
  const travelEstimatesOn = useSettingsStore(s => travelEstimatesWanted(s));
  const travelPending = useTravelTimeStore(s => (
    travelEstimatesOn && !s.settled && task.generatedKind === 'travel' && !!task.generatedSourceId
      && localTravelEventId(task.generatedSourceId) !== null && !isDemoModeActive()
  )) && travelHeld === null;
  const travelNote = travelHeld ? describeTravelEstimate(travelHeld.minutes, travelHeld.mode) : null;
  // The other ways of getting there, when Compare ways to get there is on.
  const travelOptions = travelCompareModes ? travelChoices(travelHeld) : [];
  // Where the compared trips start from, named above the strip. Resolved the
  // way the estimate's own origin is, so the line matches the numbers.
  const travelOriginText = useMemo(() => {
    if (travelOptions.length === 0 || !task.generatedSourceId) return null;
    const eventId = localTravelEventId(task.generatedSourceId);
    if (!eventId) return null;
    return travelOriginLabel(travelOriginForEvent(eventId, travelEventPrefs, travelOriginPlaceId, readSavedPlaces()));
  }, [travelOptions.length, task.generatedSourceId, travelEventPrefs, travelOriginPlaceId]);
  const [showTravelPicker, setShowTravelPicker] = useState(false);
  const mountTravelPicker = useSheetMount(showTravelPicker);
  const [showArrivePicker, setShowArrivePicker] = useState(false);
  const mountArrivePicker = useSheetMount(showArrivePicker);
  const [showOriginPicker, setShowOriginPicker] = useState(false);
  const mountOriginPicker = useSheetMount(showOriginPicker);
  // With the modes compared, the row rests as title, leave time and arrival,
  // and the timeline, the modes, the origin and the buttons open under a
  // chevron. Session-only, the same as an expanded row.
  const travelFold = travelOptions.length > 0;
  const [travelOpen, setTravelOpen] = useState(false);
  // A tap on another way switches the event to it; a tap on the one in use (or
  // on the lone estimate) opens the full "Getting there" card, which is also
  // where the Settings default and "no leave-by task" are.
  const handleTravelChoice = (choice: TravelChoice) => {
    haptics.tap();
    const sourceId = task.generatedSourceId;
    const eventId = sourceId ? localTravelEventId(sourceId) : null;
    if (!sourceId || !eventId) return;
    if (choice.selected) { setShowTravelPicker(true); return; }
    setTravelModeForEvent(eventId, sourceId, choice.mode);
  };
  // `Date.now()` is fresh on every render, and a travel row renders on every
  // clock tick (`rowFollowsClock`), so this flips at the leave time on its own.
  // A completed row has left, so the clock no longer moves its plan.
  const travelNowMs = Date.now();
  const travelArrival = travelArrivalNote(task, travelHeld?.minutes ?? null, ms => formatTimeOfDay(new Date(ms), use24HourTime), travelNowMs, !task.completed);
  // Past the leave time with the row still open: "ASAP", and the arrival
  // above counts from now, as if the person left this minute.
  const travelAsap = !task.completed && travelLeaveAsap(task, travelNowMs);
  // The same row's disruption note ("G skipping stops; F delayed"), which is no
  // longer in its title. Worked out from the held MTA snapshot, so a refresh
  // re-renders only travel rows (every other row selects null).
  const transitLines = useSettingsStore(s => (task.generatedKind === 'travel' ? s.transitLines : NO_TRANSIT_LINES));
  const travelDisruption = useTransitStore(s => {
    if (task.generatedKind !== 'travel' || !transitAlertsOn) return null;
    return travelDisruptionNote(task, s.snapshot, transitLines, Date.now(), +addDays(getCurrentDayStart(), 1));
  });
  // What is still open before leaving, on a "Leave for" row only (the rule is
  // tied to leaving in Event rules). A string, so only a change to the line
  // re-renders the row.
  const eventRules = useSettingsStore(s => (task.generatedKind === 'travel' ? s.eventRules : NO_EVENT_RULES));
  const leavePrep = useTaskStore(s => (
    task.generatedKind === 'travel' ? leavePrepLine(openLeavePrep(task, openTasksOf(s.tasks), eventRules)) : null
  ));
  const travelSource = task.generatedKind === 'travel' ? task.generatedSourceId : null;
  const canOpenTravelEvent = !!travelSource && travelSourceEventId(travelSource) !== null && !isDemoModeActive();
  const handleOpenTravelEvent = async () => {
    if (!travelSource) return;
    haptics.tap();
    const event = travelEventOf(travelSource, useCalendarStore.getState().events);
    const id = event?.id ?? travelSourceEventId(travelSource);
    if (!id) return;
    // The occurrence's start picks the instance of a repeating event; the
    // calendar matches it exactly, so a miss retries with the event alone.
    const startMs = event ? Date.parse(event.start) : travelSourceStart(travelSource);
    const start = startMs !== null && Number.isFinite(startMs) ? new Date(startMs) : undefined;
    const opened = (await openEventInSystemCalendar(id, start))
      || (start !== undefined && (await openEventInSystemCalendar(id)));
    if (!opened) {
      alertFailedWithSettings(
        'Couldn’t open the event',
        'Open the Calendar app to see it. If calendar access is off, turn it on in Settings.',
      );
    }
  };
  const handleBreakUp = () => {
    setShowWhenPicker(false);
    setShowBreakdown(true);
  };
  // Elsewhere in the app a TaskItem only ever mounts for a task that's still
  // incomplete — completing it live is the only way `completing` becomes
  // true, so it's always paired with an in-flight animation. Calendar breaks
  // that assumption on purpose (a day's list has to show what was already
  // done that day), so this seeds true for a task handed in already
  // completed — otherwise the checkbox rendered an empty circle for a task
  // the store already has marked done. `completingRef` (below) stays false
  // in that case, which is what tells the tap handler apart: no animation is
  // in flight to cancel, so a tap has to reverse the real completion instead.
  const [completing, setCompleting] = useState(task.completed);
  // A completion that started from the daily-target meter rather than the
  // checkbox: the row keeps its meter for the animation instead of swapping in
  // a checkmark, and `toppedOut` marks the moment the fill reaches the brim.
  const [quotaCompleting, setQuotaCompleting] = useState(false);
  const [quotaToppedOut, setQuotaToppedOut] = useState(false);
  // The other way a daily target leaves Today: the logged unit didn't meet the
  // target, it just put the task back on pace, so the row is about to stop
  // being visible until the next unit falls due. Same send-off, minus the
  // green — nothing was finished. It plays when the tapping stops rather than
  // on the tap itself; `quotaSettled` is the window in between, where the row
  // is on borrowed time (it says when it's back) but still logs a tap.
  const [pacingOut, setPacingOut] = useState(false);
  const pacingOutRef = useRef(false);
  const [quotaSettled, setQuotaSettled] = useState(false);
  const quotaHeldRef = useRef(false);
  const quotaSendOffRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleEdit, setTitleEdit] = useState('');
  const [editingSubtaskId, setEditingSubtaskId] = useState<string | null>(null);
  const [subtaskTitleEdit, setSubtaskTitleEdit] = useState('');
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  // Correcting the time the stopwatch recorded. The draft is separate from the
  // stored value so an abandoned edit leaves it alone, and separate from the
  // open flag because clearing the field is a real state (null = nothing to
  // save yet), not a closed editor.
  const [editingTimed, setEditingTimed] = useState(false);
  const [timedDraft, setTimedDraft] = useState<number | null>(null);
  // Whether the row's chain summary is showing every step instead of just the
  // current/next truncated line — see chainStepPreview.
  const [chainStepsExpanded, setChainStepsExpanded] = useState(false);
  // Natural height of the expansion panel content, measured off-screen so the
  // expansion can animate to the real height instead of an arbitrary cap.
  // A shared value rather than state: only the UI-thread style below reads it,
  // and as state every row re-rendered once right after mounting just to
  // record it — a whole second render of every row a list mounts, which is
  // what a page of Later rows arriving mid-scroll paid for twice.
  const panelHeight = useSharedValue(0);
  // Drives the live-counting timer display. We only re-render on a 1s tick while
  // this task's timer is actually running, so idle rows never spin an interval.
  const [nowTick, setNowTick] = useState(() => Date.now());
  const timerRunning = task.timerStartedAt !== null;
  const completingRef = useRef(false);
  // Set when the app is completing this row for the person (see
  // useTaskStore.requestAutoComplete): the line saying why shows while it plays,
  // and the store is told so a ready step the completion spawns follows it.
  const autoCompletedRef = useRef(false);
  const [autoNote, setAutoNote] = useState<string | null>(null);
  const completeAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  // The answer the in-flight completion is carrying, if it was asked for one.
  // Held here rather than only in runCompletion's argument because the unmount
  // commit below has to pass the same value on — a completion salvaged without
  // its answer would tick the task off and drop what the user typed.
  const pendingDeliverableRef = useRef<string | null | undefined>(undefined);
  // The Why / Revisit if that came with it, held for the same reason.
  const pendingReasoningRef = useRef<DeliverableReasoning | undefined>(undefined);
  // Missed / done by someone else, when the in-flight send-off is one of those
  // rather than an ordinary completion. Held for the same reason as the answer
  // above: the unmount salvage must record the same outcome, not a real tick.
  const pendingOutcomeRef = useRef<CompletionOutcome | undefined>(undefined);
  // Which neutral send-off this row is playing, if any. A row that mounts already
  // completed (Calendar) reads its outcome off the task, the same way it seeds
  // `completing`. Read through sendOffKind, which only trusts it mid-completion.
  const [neutralKind, setNeutralKind] = useState<NeutralKind>(() =>
    task.completed ? neutralKindOf({ missed: !!task.missedAt, byOther: !!task.doneByOtherAt }) : null);
  const sendOffKind = completing ? neutralKind : null;
  // Set for the span of one completion that was confirmed through the
  // "log early" prompt below, so whichever runCompletion call eventually
  // fires it (the deliverable prompt and the completion-timer alert both
  // resolve well after handleComplete returns) still carries the override
  // through to completeTask. Cleared as soon as that completion runs.
  const logEarlyRef = useRef(false);
  // What the row previews itself as, mid-chain-completion — see
  // chainStepAdvancesInPlace and runCompletion. Null the rest of the time,
  // when chainStep/chainStepIndex/displayTitle read straight off `task`.
  const [inPlaceNextStep, setInPlaceNextStep] = useState<{ item: ChainItem; index: number } | null>(null);
  // Drives the title/badge crossfade for that same transition: 1 is at rest
  // (identical to no transform at all), and the sequence in runCompletion
  // takes it to 0 (fading the current step out) and back to 1 with a spring
  // that overshoots past it — the "gets slightly bigger" settle the new step
  // arrives with. Used directly as a transform scale rather than through an
  // interpolation, the same way circleScale below drives its own pop: the
  // overshoot only reads as a bounce if the raw spring value reaches the
  // transform.
  const chainStepAnim = useRef(new Animated.Value(1)).current;
  // Made once, like the three interpolations below. A new one on each render
  // is a new animated node, and a view styled with one has its animated props
  // rebuilt and reattached every time its row renders.
  const chainStepOpacity = useMemo(() => chainStepAnim.interpolate({
    inputRange: [0, 0.3, 1],
    outputRange: [0, 1, 1],
    extrapolate: 'clamp',
  }), [chainStepAnim]);
  const circleScale = useRef(new Animated.Value(1)).current;
  // The sideways shake a missed completion plays on the circle (see runCompletion).
  const circleShake = useRef(new Animated.Value(0)).current;
  // A row can mount already completed — Calendar keeps completed rows in its
  // day list, where every other screen filters them out before TaskItem ever
  // sees them (see the note on `completing` below). Starting the glyph's
  // scale at rest rather than 0 is what keeps the checkmark from mounting
  // invisible on those rows.
  const checkScale = useRef(new Animated.Value(task.completed ? 1 : 0)).current;
  // The spring below overshoots past 1 for the pop feel; both of these clamp it,
  // because the glyph is a rasterized bitmap and anything past 1 is that bitmap
  // being blown up rather than redrawn. See the glyph layer in the render.
  const checkGlyphOpacity = useMemo(() => checkScale.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  }), [checkScale]);
  const checkGlyphScale = useMemo(() => checkScale.interpolate({
    inputRange: [0, 1],
    outputRange: [CHECK_GLYPH_START_SCALE, 1],
    extrapolate: 'clamp',
  }), [checkScale]);
  // The gold inside the circle, grown out from its centre during the pop rather
  // than arriving in one frame. A child of the circle, so the pop scales it
  // with everything else; clamped so the snappy spring's overshoot can't bulge
  // it past the ring. Starts full on a row that mounts already completed, for
  // the same reason checkScale does.
  const fillScale = useRef(new Animated.Value(task.completed ? 1 : 0)).current;
  const fillScaleClamped = useMemo(() => fillScale.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  }), [fillScale]);
  // Set while an untick plays the completion backwards (restoreFromCompletion),
  // so the checkmark and the struck title stay mounted long enough to leave
  // instead of vanishing the frame `completing` goes false.
  const [unwinding, setUnwinding] = useState(false);
  // The streak this completion is about to record, shown on the row while it's
  // ticked and waiting to collapse. A completed recurring row leaves the list
  // and its successor mounts already showing the new number, so without this
  // the streak going up is never seen happening. Null the rest of the time.
  const [streakPreview, setStreakPreview] = useState<number | null>(null);
  const rowOpacity = useRef(new Animated.Value(1)).current;
  // The daily-target meter's level, 0–1. An Animated.Value rather than a height
  // computed straight from progressCount so a logged unit slides up instead of
  // jumping, and so the unit that meets the target can run the fill all the way
  // to the brim — that top-out is this row's completion animation, standing in
  // for the checkmark (see handleComplete).
  const quotaFill = useRef(new Animated.Value(quotaFraction(task))).current;
  // Washes the fill from accent to green over the last of that rise, so the
  // meter lands on the colour every other completion ends on.
  const quotaDone = useRef(new Animated.Value(0)).current;
  // Takes the whole row away — fade and height together — once the burst it
  // belongs to has settled, instead of sitting there for the rest of
  // completeTask's completionHoldIds window (see useTaskStore). The store says
  // *when* (completionCollapseIds), not this row: tap four tasks and all four
  // leave in one frame, rather than each leaving whenever that row's own
  // animation happened to finish, which staggered the list into a cascade in
  // tap order. Runs on the UI thread for the same reason the expand panel below
  // does: a JS-driven height change stutters once other rows have to re-layout
  // under it.
  const collapseProgress = useSharedValue(1);
  // 1 under Reduce Motion: the row fades and then closes in one frame, so the
  // rows below move up at once instead of sliding (see collapseStyle).
  const collapseFadeOnly = useSharedValue(0);
  const collapseStartedRef = useRef(false);
  // This row played its own completion animation and is waiting for the batch,
  // as opposed to one completed elsewhere (the bulk bar, a sheet, the editor):
  // those never played the tick, so they take the batch's collapse without the
  // wait (collapseAsTwin below). This one holds its slot — checked, still fully
  // visible — for as long as the tapping goes on, and stops taking touches while
  // it waits: the completion is committed by then, so the row's own tap handler
  // (handleUndoComplete) would uncheck something it can no longer take back.
  const [awaitingCollapse, setAwaitingCollapse] = useState(false);
  // A shared value for the same reason as panelHeight: only collapseStyle
  // reads it, so recording it needn't re-render the row.
  const rowHeight = useSharedValue<number | null>(null);
  // Remounts the collapse wrapper below, for a row that has to come back after
  // it already collapsed (see restoreFromCompletion). Putting collapseProgress
  // back to 1 is not enough on its own: above 1 the animated style stops
  // returning `height` and `opacity` at all, and Reanimated only ever applies
  // the keys an updater *does* return — so the zeroes committed on the
  // collapse's last frame stay on the native view, exactly the trap
  // AnimatedCollapsible's header describes. A freshly mounted view carries none
  // of it, and this path is rare enough to afford one.
  const [collapseGeneration, setCollapseGeneration] = useState(0);
  // Tints the row briefly so the user can tell which one is being pointed at.
  // Seeded at full strength for a row that mounts already flagged (a task that
  // was just created), so it can't paint one frame untinted before the effect
  // below runs; a row already on screen when the flag arrives (a jump from the
  // new-todos banner) is re-armed there.
  const highlightOpacity = useRef(new Animated.Value(highlighted && !reduceMotion ? 0.35 : 0)).current;
  // Reanimated (UI-thread) shared value drives the expand/collapse. The panel
  // animates `height`, which forces a re-layout of every row below it on each
  // frame — doing that from a JS-thread Animated.Value stutters once the list
  // is long and the JS thread is busy, which is what made the collapse read as
  // two discrete steps. Running it on the UI thread keeps it smooth regardless
  // of how many tasks sit below.
  const expansionProgress = useSharedValue(expanded ? 1 : 0);
  // Whether the expanded panel has been built yet: false until the row first
  // expands, true from then on (see `expandedPanel`). Set during render, so
  // the panel mounts in the same commit as the expansion it is for.
  const [panelMounted, setPanelMounted] = useState(expanded);
  if (expanded && !panelMounted) setPanelMounted(true);
  // The completion sequences below await animations before they ask the parent
  // to collapse this row, and `onPress` is a toggle. Reading `expanded` from
  // their closure would see the value at tap time: unfocus the row mid-send-off
  // and the stale `true` toggled it back open, leaving the spotlight dimmed over
  // a row that has left the list. Read the live value instead.
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;
  // Lets a paint-select drag find this row by its on-screen position. A no-op
  // on screens whose list isn't wrapped in a PaintSelectionProvider — and for
  // the floating copy of a row being dragged, which would otherwise take the
  // real row's registration with it when it unmounts. The pinned block's copy
  // is a live row on screen, so it registers under its own `rowId` (and selects
  // the task's id): left out, its dot could be neither tapped nor painted.
  const paintRowRef = usePaintSelectionRow(isActive ? null : task.id, duplicateRow ? rowId : task.id);
  const titleInputRef = useRef<TextInput>(null);
  const subtaskTitleInputRef = useRef<TextInput>(null);
  const newSubtaskInputRef = useRef<TextInput>(null);

  // ==== effects: the completion hold, collapse animation, and now-tick ====
  useEffect(() => {
    // Nothing to do while `expanded` is where it was last applied: the row
    // mounting (the shared value starts there) or its effects running again
    // because the tab it's on was hidden and shown. That used to start an
    // animation and a JS callback on every row each time Today came back.
    if (wasExpandedRef.current === expanded) return;
    // Only a row coming *down* from expanded has a collapse to wait out; a row
    // that merely mounted collapsed must keep drawing its scrim right away, or
    // it would sit undimmed under a mask that is already up.
    if (!expanded) setCollapsing(true);
    wasExpandedRef.current = expanded;
    // Timing rather than a spring: a spring is underdamped, so it overshoots
    // past 0 on collapse (clamped by the height interpolation), which reads as
    // a jitter at the end. The curve is the shared disclosure one (ease-out,
    // so the panel moves on the tap's own frame; see DISCLOSURE_TIMING).
    expansionProgress.value = withTiming(
      expanded ? 1 : 0,
      DISCLOSURE_TIMING,
      // `finished` is false when a re-tap interrupts this animation — the row is
      // expanding again, so it keeps the exemption and the next callback clears it.
      finished => {
        if (finished) runOnJS(setCollapsing)(false);
      },
    );
  }, [expanded]);

  // Height interpolates to the measured panel height; opacity fades only in the
  // first sliver next to the closed state, so the bulk of the motion is a clean
  // height change rather than a half-duration cross-fade overlapping the shrink
  // (the latter is what made collapse look like two separate phases).
  const expandedPanelStyle = useAnimatedStyle(() => ({
    height: interpolate(expansionProgress.value, [0, 1], [0, panelHeight.value], Extrapolation.CLAMP),
    opacity: interpolate(expansionProgress.value, [0, 0.2, 1], [0, 1, 1], Extrapolation.CLAMP),
  }));

  // Left at `{}` (auto height, untouched opacity) until a completion actually
  // starts collapsing the row — locking in `rowHeight` any earlier would clip
  // normal content changes (expanding notes, adding subtasks, etc).
  //
  // The fade lives here, with the height, rather than at the end of each tap's
  // own animation. Running it per tap is what kept the cascade visible after
  // the gaps themselves were batched: the row the user tapped first blinked out
  // on its own clock, the second a beat later, and by the time the batch closed
  // the gaps there was nothing left to see leaving. Opacity leads the height a
  // little so the row is gone before its last few points of height are, instead
  // of shrinking to a visible sliver.
  const collapseStyle = useAnimatedStyle(() => {
    if (collapseProgress.value >= 1) return {};
    const opacity = interpolate(collapseProgress.value, [0.3, 1], [0, 1], Extrapolation.CLAMP);
    const measured = rowHeight.value;
    if (measured === null) return { opacity };
    return {
      height: collapseFadeOnly.value
        ? (collapseProgress.value <= 0 ? 0 : measured)
        : interpolate(collapseProgress.value, [0, 1], [0, measured], Extrapolation.CLAMP),
      opacity,
      overflow: 'hidden' as const,
    };
  });

  const handleItemLayout = (e: LayoutChangeEvent) => {
    // Same guard as the panel's, and it matters more here: this is the whole
    // row, so it re-measures on every frame of its own panel animation.
    if (collapseStartedRef.current || !e.nativeEvent?.layout) return;
    // Read the height now, synchronously, and never from anything that runs
    // later: RN recycles the event object after the handler that received it
    // returns, so `e.nativeEvent` reads back null by then. A crash from exactly
    // that showed up in production when this was a functional setState, whose
    // updater React may call during a later render.
    const height = e.nativeEvent.layout.height;
    rowHeight.value = nextMeasuredHeight(rowHeight.value, height);
  };

  // The store flips this on for every row of a burst in the same commit, which
  // is what makes their gaps close together. A plain boolean, so a row only
  // re-renders when its *own* completion is the one being called in.
  const collapseSignal = useTaskStore(s => s.completionCollapseIds.includes(task.id));
  const heldForCompletion = useTaskStore(s => s.completionHoldIds.includes(task.id));
  // Only a row that was tapped plays the tick and waits (awaitingCollapse). Any
  // other held row never did: a pinned task's twin, and a task completed
  // somewhere else (the bulk bar, a stack's complete-all, a sheet, a meal marked
  // cooked, a target finishing). Left alone it sat unchanged for the rest of the
  // hold and then unmounted with no animation, so it simply vanished. Every held
  // row takes the signal, so all of them close in the same frame as the batch.
  const collapseAsTwin = heldForCompletion;
  useEffect(() => {
    if (!collapseSignal || !(awaitingCollapse || collapseAsTwin) || collapseStartedRef.current) return;
    setAwaitingCollapse(false);
    collapseStartedRef.current = true;
    collapseFadeOnly.value = reduceMotion ? 1 : 0;
    collapseProgress.value = withTiming(0, {
      duration: animation.duration.normal,
      easing: Easing.inOut(Easing.cubic),
    });
  }, [collapseSignal, awaitingCollapse, collapseAsTwin]);

  // The completion can be taken back while the row is still here — shake-to-undo
  // reaches it for the whole hold, and a Logbook/bulk uncomplete can land inside
  // it too. The row is staying, so it has to drop the completed look it was
  // holding rather than sit there checked and inert, and if the batch already
  // came for it, get its height and opacity back as well.
  //
  // Keyed on leaving the hold rather than on task.completed, which reads false
  // for a *held* completion too (withHeldCompletions masks it), and on the
  // transition rather than the bare value, so the effect can't fire on the frame
  // between setAwaitingCollapse and the hold this row is about to join.
  const wasHeldRef = useRef(false);
  useEffect(() => {
    const leftHold = wasHeldRef.current && !heldForCompletion;
    wasHeldRef.current = heldForCompletion;
    // collapseStartedRef as well as awaitingCollapse: the batch clears that flag
    // the moment it calls the collapse in, so for the rest of the hold — most of
    // it — the ref is the only thing still saying this row played a completion.
    // That later window is also the one where the row has already gone to zero,
    // which is the state an undo has to reach into and can't be left in: an
    // invisible zero-height row that nothing on screen accounts for. Under a
    // stack it reads as the stack expanding to nothing, since TaskGroupHeader's
    // tally counts the roster rather than what is rendered — "5/6" over a tray
    // holding nothing but its own padding.
    if (!leftHold || !(awaitingCollapse || collapseStartedRef.current)) return;
    // Read the row out of the store rather than trusting the prop: the ordinary
    // way to leave the hold is for it to expire, which leaves the task completed
    // and this row on its way out of the list. Restoring that one would flash it
    // back in for the frame before it unmounts.
    const current = taskById(useTaskStore.getState().tasks, task.id);
    if (!current || current.completed) return;
    restoreFromCompletion(current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heldForCompletion, awaitingCollapse]);

  // A row unmounted mid-animation (screen change, filter change, switching
  // sub-view) has to finish the completion on the way out, because the store
  // call is at the *end* of the animation and unmounting is what stops that
  // animation reaching it: RN detaches the row's Animated values as it goes,
  // which stops the sequence, and a stopped sequence runs its callback with
  // `finished: false` — the branch that returns without completing anything.
  // So a tap that had already popped its checkmark and fired its haptic was
  // silently thrown away if the user left before the beat was over, which is a
  // task the app said it had ticked off and hadn't.
  //
  // completeTask releases the row from the collapse batch itself (it does that
  // ahead of its own guards), so this covers what cancelCompletionAnimation was
  // here for as well — the other rows in the burst still get their collapse.
  // Neither ordering completes twice. The cleanup runs before the values
  // detach (React tears a subtree down parent-first), so `completingRef` is
  // still true here and the stop that follows reaches the callback's
  // `!finished` return; and a callback that landed first cleared the ref
  // itself, which is what this reads. `handleUndoComplete` clears it too, so a
  // cancelled completion is never resurrected on the way out.
  useEffect(() => () => {
    if (!completingRef.current) return;
    completingRef.current = false;
    const deliverableValue = pendingDeliverableRef.current;
    const deliverableReasoning = pendingReasoningRef.current;
    pendingDeliverableRef.current = undefined;
    pendingReasoningRef.current = undefined;
    const outcome = pendingOutcomeRef.current;
    pendingOutcomeRef.current = undefined;
    const savedMealPicks = savedMealPicksRef.current;
    savedMealPicksRef.current = undefined;
    if (outcome?.wholeChain) {
      completeChain(task.id);
      return;
    }
    completeTask(task.id, {
      ...(deliverableValue !== undefined ? { deliverableValue, deliverableReasoning } : {}),
      ...(autoCompletedRef.current ? { autoCompleted: true } : {}),
      ...(missionDoneRef.current ? { missionDone: true } : {}),
      ...(savedMealPicks ? { savedMealPicks } : {}),
      ...outcome,
    });
  }, []);

  useEffect(() => {
    if (isActive) {
      haptics.impactMedium();
    }
  }, [isActive]);

  useEffect(() => {
    if (!highlighted || reduceMotion) return;
    highlightOpacity.setValue(0.35);
    Animated.timing(highlightOpacity, {
      toValue: 0,
      duration: animation.duration.slow,
      delay: 350,
      useNativeDriver: true,
    }).start();
  }, [highlighted]);

  // Tick once a second only while this task's timer runs, so the elapsed clock
  // updates live without keeping an interval alive on every idle row.
  useEffect(() => {
    if (!timerRunning) return;
    setNowTick(Date.now());
    const interval = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [timerRunning, task.timerStartedAt]);

  const elapsedSeconds = timerRunning
    ? Math.max(0, (nowTick - new Date(task.timerStartedAt as string).getTime()) / 1000)
    : 0;

  // A negative habit has no checkbox at all — its box is a shield, and the tap
  // reports a slip rather than completing anything (see Task.polarity).
  //
  // Declared up here rather than beside the box treatments below because the
  // completion-shaped chips have to stand down for it too. `completeTask`
  // refuses a negative task outright, so every one of them describes something
  // that cannot happen: a countdown to a completion, a supply spent by one, a
  // chain step advanced by one, a question asked before one. Each `!isNegative`
  // below is a guard rather than a case, exactly as the one on isQuota is — the
  // editor and newTaskFromDraft won't let the two be set together, but a row
  // predating those guards can still arrive from a restored backup or a synced
  // row, and a chip nothing can ever change is worse than no chip.
  const isNegative = isNegativeTask(task);

  // Countdown state for timed tasks ("play violin for 15 minutes"). Everything
  // is recomputed from the stored fields against nowTick rather than counted
  // down in state, so a row that mounts after the app was backgrounded — or
  // killed — shows the truth rather than a stale number.
  //
  // `parentId` gates it because a subtask carries `timedMinutes` to mean its
  // stretch of its parent's run (see utils/timerSegments.ts), not a countdown
  // of its own — and a subtask does surface as a row of its own in Search,
  // where a second start button for the same session would be two timers on
  // one task.
  const timed = isTimedTask(task) && task.parentId === null && !isNegative;
  const remainingSeconds = timed ? timerRemaining(task, nowTick) : 0;
  const countdownProgress = timed ? timerProgress(task, nowTick) : 0;
  const timerReady = timed && remainingSeconds <= 0;
  // Part-way through but not running. The chip shows what's left rather than the
  // full target, so a task paused at 5 of 15 minutes doesn't read as untouched.
  const timerPaused = timed && !timerRunning && task.timerElapsedSeconds > 0;

  // A health target's readiness, derived against today's reading the same way
  // the countdown is derived against the clock — nothing is stored, so a row
  // that mounts after the app was killed shows the truth.
  //
  // The selector returns a *number or null* rather than the snapshot object, so
  // this subscription is nearly free: zustand compares with Object.is, a task
  // with no target answers null for ever and never re-renders, and one with a
  // target re-renders only when its own figure actually moves. Selecting
  // `s.today` instead would put every row on this list through a render on
  // every foreground refresh, which is exactly what the memo around this
  // component exists to prevent.
  const healthValue = useHealthStore(s => healthTargetValue(task, s.today, getLogicalDayKey(new Date())));
  // The goal is a number or null for the same reason: a task that follows its
  // Fitness goal re-renders when that goal moves, and no other row does.
  const healthGoal = useHealthStore(s => effectiveHealthTarget(task, s.today, getLogicalDayKey(new Date())));
  const healthTargeted = hasHealthTarget(task) && task.parentId === null;
  const healthState = { healthMetric: task.healthMetric, healthTarget: healthGoal };
  const healthReady = healthTargeted && isHealthTargetReady(healthState, healthValue);
  const healthLabel = healthTargeted ? describeHealthTarget(healthState, healthValue) : null;
  const healthIcon = followsRingGoal(task.healthMetric) ? 'fitness-outline' : 'footsteps-outline';

  // One day of the weekly meal-plan nudge (#1585): how many of that day's three
  // meals are planned, and whether that's all of them.
  //
  // `undefined` is a real third answer and is why this isn't `?? 0` — the count
  // is a snapshot of days something has asked about (see `plannedSlotCounts`),
  // so a nudge row rendered before the first refresh, or on a screen that
  // doesn't run one, has no number rather than a zero. Showing 0/3 there would
  // be the app claiming an empty week it hasn't looked at.
  const nudgeDayKey = mealPlanNudgeDayKey(task);
  const plannedMeals = useMealPlanStore(s =>
    nudgeDayKey ? s.plannedSlotCounts[nudgeDayKey] : undefined
  );
  // The denominator in "2/3 planned" — user-configurable (mealPlanNudgeSlots),
  // not the fixed three the feature shipped with. Selecting the length alone
  // keeps this cheap: it only re-renders a row when the chosen set's *size*
  // changes, not on every settings write.
  const mealPlanNudgeSlotCount = useSettingsStore(s => s.mealPlanNudgeSlots.length);
  // Ready is a nudge, not a gate: the day being fully planned is the app's
  // observation, and the tick box stays exactly as tappable at 0/3 as at 3/3
  // (see mealPlanNudge.ts on why nothing here completes a task by itself).
  const mealPlanReady =
    plannedMeals !== undefined && plannedMeals >= mealPlanNudgeSlotCount && !task.completed;

  // Three more generated-task readinesses, same "nudge, not a lock" treatment
  // as the ones above: the question this row asked has already been answered
  // by a flow elsewhere, and the row itself is still sitting here only
  // because the maintenance sweep that would otherwise clear it silently
  // (stalePantryCheckTasks, stalePantryReviewTasks) hasn't run yet.
  //
  // "Check if you still have X" — ready once the item's own probablyHave
  // question has an answer again (pantryCheckLapse back to null), the same
  // predicate stalePantryCheckTasks judges the row stale against.
  // Read with the boxes and the trolleys, as the store's stale pass reads it:
  // without them a row could show ready while that pass kept it, or the
  // reverse. One boolean out of the selector, so no other row re-renders.
  const pantryCheckId = pantryCheckItemId(task);
  const pantryCheckReady = useGroceryStore(s => {
    if (!pantryCheckId || task.completed) return false;
    const item = s.itemById(pantryCheckId);
    return !!item && pantryCheckLapse(item, new Date(), s.itemProducts, listedAnywhere(s.listEntries)) === null;
  });

  // "Review what's in the pantry" — ready once the deck it opens is empty,
  // the same predicate stalePantryReviewTasks judges the row stale against.
  // Gated behind isPantryReviewTask so every other row on Today keeps the
  // stable EMPTY_* references and re-renders no more often than it did.
  const isPantryReviewTask = pantryReviewDayKey(task) !== null;
  const pantryReviewItems = useGroceryStore(s => (isPantryReviewTask ? s.items : EMPTY_GROCERY_ITEMS));
  const pantryReviewItemProducts = useGroceryStore(s =>
    isPantryReviewTask ? s.itemProducts : EMPTY_ITEM_PRODUCTS
  );
  const pantryReviewReady = useMemo(
    () =>
      isPantryReviewTask &&
      !task.completed &&
      buildPantryReviewDeck(pantryReviewItems, new Date(), pantryReviewItemProducts).cards.length === 0,
    [isPantryReviewTask, task.completed, pantryReviewItems, pantryReviewItemProducts]
  );

  // "Keep today light" — ready once the day it named has actually been
  // lightened via DeloadSheet's "Lighten this day", not merely opened.
  // Gated on the row's own deload link (only a sleep-shortfall health rule
  // carries one) and its day key rather than on healthRuleIdOf's rule id, so
  // this reads no settings.healthRules the row wasn't already reading.
  const lastDeloadAppliedDayKey = useSettingsStore(s => (isDeloadUrl(task.linkUrl ?? '') ? s.lastDeloadAppliedDayKey : null));
  const deloadReady =
    isDeloadUrl(task.linkUrl ?? '') &&
    !task.completed &&
    parseHealthSourceId(task.generatedSourceId)?.dayKey === lastDeloadAppliedDayKey;

  // A WaniKani row: ready once the last read of the account has its queue
  // empty, or its day's lessons done. One boolean out of each selector, and
  // gated on the kind, so no other row re-renders when a read lands.
  const isWaniKaniTask = task.generatedKind === 'wanikani';
  const wanikaniLessonsPerDay = useSettingsStore(s => (isWaniKaniTask ? s.wanikaniLessonsPerDay : null));
  const wanikaniReady = useWaniKaniStore(s =>
    isWaniKaniTask &&
    !task.completed &&
    isWaniKaniTaskReady(task, s.snapshot, wanikaniLessonsPerDay, new Date(), useSettingsStore.getState().dayResetTime)
  );
  // A Franki row, the same way: ready once no cards are due, or a text was
  // read today.
  const isFrankiTask = task.generatedKind === 'franki';
  const frankiGoalMinutes = useSettingsStore(s => (isFrankiTask ? s.frankiGoalMinutes : null));
  const frankiCountReading = useSettingsStore(s => (isFrankiTask ? s.frankiCountReading : true));
  const frankiReady = useFrankiStore(s =>
    isFrankiTask &&
    !task.completed &&
    isFrankiTaskReady(task, s.snapshot, new Date(), useSettingsStore.getState().dayResetTime,
      { minutes: frankiGoalMinutes, countReading: frankiCountReading })
  );
  // A Recordmendations row, the same way: ready once the album is rated or
  // noted, or the pick is lined up.
  const isRecordmendationsTask = task.generatedKind === 'recordmendations';
  const recordmendationsReady = useRecordmendationsStore(s =>
    isRecordmendationsTask && !task.completed && isRecordmendationsTaskReady(task, s.snapshot)
  );
  // Who sent the album and which group, under a listen row. Strings out of the
  // selectors, so a read that changes nothing re-renders nothing.
  const recordmendationsFrom = useRecordmendationsStore(s =>
    isRecordmendationsTask && !task.completed ? recordmendationsRowPills(task, s.snapshot).from : null
  );
  const recordmendationsGroup = useRecordmendationsStore(s =>
    isRecordmendationsTask && !task.completed ? recordmendationsRowPills(task, s.snapshot).group : null
  );
  // "18 min studied today" under a Franki row, from the same read. A string
  // out of the selector, so a read that changes nothing re-renders nothing.
  const frankiMinutes = useFrankiStore(s =>
    isFrankiTask && !task.completed ? frankiRowMinutes(task, s.snapshot, new Date(), useSettingsStore.getState().dayResetTime, frankiCountReading) : null
  );

  // Which meal an auto-generated meal task is for (mealSlotOf, off the row's
  // own source id — no store read). Only its unanswered steps name the meal
  // themselves ("Choose lunch"); once the slot is answered the title is the
  // food, and a day's breakfast, lunch and dinner rows sit together under one
  // category with nothing between them saying which is which.
  const mealSlot = mealSlotOf(task);

  // Whether the row's current step is the slot's own "Choose <meal>" step —
  // always chainIndex 0 by construction (mealSlotChain puts it first), but
  // checked by step id rather than index so a task that isn't this
  // generator's at all reads as not-a-choose-step too.
  // Not when the row reads ready: the meal was already logged or cooked, so
  // the tap is the tick the green ring offers (see completionTapFor).
  const mealSlotChooseSource =
    !task.generatedReadyAt && activeMealSlotStepId(task)?.endsWith('-choose')
      ? parseMealSlotSource(task.generatedSourceId)
      : null;

  // Each of this row's four sheets is mounted on first use and kept, rather
  // than mounted only while open — a row nobody opens one on still pays
  // nothing (see useSheetMount, which is where the reason that mattered is
  // written down), and one that has been opened closes through `visible` like
  // every other sheet instead of being torn down mid-dismissal.
  const whenPickerOpen = !selectionMode && showWhenPicker;
  const mountWhenPicker = useSheetMount(whenPickerOpen);
  // Moving a task usually takes this row off the list it is on, and the picker
  // lives inside the row. The change is held until the picker has dismissed, or
  // the row (and the picker's Modal with it) is torn out mid-dismiss and iOS
  // leaves a dim layer over the screen.
  const { hold: holdUntilWhenPickerGone, onDismiss: onWhenPickerDismiss } = useAfterSheetDismiss();
  const mountBreakdown = useSheetMount(showBreakdown);
  const mountDeliverablePrompt = useSheetMount(showDeliverablePrompt);
  const mountMission = useSheetMount(showMission);
  const [showDoseSheet, setShowDoseSheet] = useState(false);
  const mountDoseSheet = useSheetMount(showDoseSheet);
  const mountAlarmCard = useSheetMount(showAlarmCard);
  const mountTemplateRun = useSheetMount(showTemplateRun);
  // Held, so a mission removed from the task while its sheet is up closes the
  // sheet through `visible` rather than taking it out of the tree.
  const missionSheet = useSheetSubject(mountMission ? taskMissionProps(task) : null);
  const mealPickerOpen = showMealPicker && mealSlotChooseSource !== null;
  const mountMealPicker = useSheetMount(mealPickerOpen);
  // Held for the same reason as the mission's: planning a meal answers the
  // slot's "Choose" step, which makes `mealSlotChooseSource` null, and gating
  // the sheet on the live value took it out of the tree while it was presented.
  const mealPickerSource = useSheetSubject(mealSlotChooseSource);
  const [showRotationPick, setShowRotationPick] = useState(false);
  const mountRotationPick = useSheetMount(showRotationPick);
  // Long-pressing the checkbox of a repeating task: skip, mark missed, or
  // "someone else did it". The anchor is where the finger is, so the card
  // opens above it when the row is low on screen (cardAnchorPlacement).
  const [completionMenuAnchor, setCompletionMenuAnchor] = useState<CardAnchor | null>(null);
  const [showCompletionMenu, setShowCompletionMenu] = useState(false);
  const mountCompletionMenu = useSheetMount(showCompletionMenu);
  // Long-pressing an avoid-task's box: count today now, log a slip, or take one
  // back. `negativeMenuHold` is what the day allowed when the press landed.
  const [negativeMenuAnchor, setNegativeMenuAnchor] = useState<CardAnchor | null>(null);
  const [negativeMenuHold, setNegativeMenuHold] = useState<NegativeHold>('close');
  const [showNegativeMenu, setShowNegativeMenu] = useState(false);
  const mountNegativeMenu = useSheetMount(showNegativeMenu);
  // "Check if you still have X": the row's link button asks right here instead
  // of navigating to the item's sheet (see handleOpenLink).
  const [showPantryCheck, setShowPantryCheck] = useState(false);
  const mountPantryCheck = useSheetMount(showPantryCheck);
  // One reading per render rather than one per helper, so the chip, the
  // over-commitment test and the sheet can't land on different sides of a
  // dayResetTime boundary within the same frame.
  const rotationDayStart = getCurrentDayStart();

  // A quiet project's review task: how long the project has actually been
  // silent, which is what the banner this replaced showed beside each name.
  //
  // Both selectors return a primitive or one row, so every non-review task —
  // which is all of them, nearly always — pays one null check and re-renders
  // no more often than it did. The task-list pass runs only for the handful of
  // rows that are review tasks (three at most, see MAX_PROJECT_REVIEW_TASKS),
  // and only its *result* is subscribed to, so a task changing elsewhere in
  // the list doesn't re-render this row unless the day count itself moved.
  const reviewProjectId = projectReviewProjectId(task);
  // The review task's checkbox opens its own link (the pull sheet), so that
  // link's button would be a second control for one action.
  const reviewOpensLink = !!reviewProjectId && !!rowLink;
  // A mood, journal, dream or weigh-in task: until its entry exists the checkbox
  // opens the sheet instead of completing; once it does the row is ready and the
  // tick completes it (see recordTasks.ts).
  const recordReady = useRecordTaskReady(task);
  const recordLog = isAnsweredByRecord(task) && !recordReady ? recordLogUrl(task) : null;
  // A journal or dream task also offers a microphone that opens its sheet
  // already listening. Only until the entry exists, and only on a phone that can
  // recognize speech on its own, so there is never a button that can only fail.
  const recordMic = recordLog && dictationSupported() ? recordMicUrl(task) : null;
  const reviewProject = useProjectStore(s =>
    reviewProjectId ? s.projects.find(p => p.id === reviewProjectId) ?? null : null
  );
  const quietDays = useTaskStore(s =>
    reviewProjectId
      ? projectQuietDays(reviewProject, projectTasksOf(s.tasks, reviewProjectId))
      : null
  );

  // The "Review tomorrow's calendar" task's own answer: the day it names,
  // read back off whatever the calendar store currently has, so the row can
  // show what's actually on it instead of being a bare checkbox pointing at
  // nothing. Same gate as reviewProject above — only the one live
  // calendarReview task (see calendarReviewTasks.ts) ever gets a real array
  // back, so every other row's subscription is a stable empty reference and
  // re-renders no more often than it did.
  const calendarReviewRawEvents = useCalendarStore(s =>
    task.generatedKind === 'calendarReview' ? s.events : EMPTY_BUSY_EVENTS
  );
  const calendarReviewReturnEvents = useCalendarStore(s =>
    task.generatedKind === 'calendarReview' ? s.vacationReturnEvents : EMPTY_BUSY_EVENTS
  );
  const calendarReviewEvents = useMemo(
    () => (task.generatedKind === 'calendarReview'
      ? calendarReviewEventsFor(task, calendarReviewRawEvents, calendarReviewReturnEvents)
      : EMPTY_BUSY_EVENTS),
    [task, calendarReviewRawEvents, calendarReviewReturnEvents]
  );

  // The calendar event a rule-written task ("Prep for interview") came from,
  // so the row says what it is about. Null for every other row.
  const eventTaskContext = useEventTaskContext(task);
  const onCallSwap = useOnCallSwapContext(task);

  // A notice rather than a piece of work: something the app is telling you,
  // with a tick box on it. Which kinds are one, and why the rest aren't, is
  // in `GeneratedKindSpec.notice` — here it only decides what the row offers.
  // Everything it drops is task management (reschedule, duplicate, pin, Edit,
  // renaming, adding subtasks); the checkbox, the meta chips and the link
  // button (the sparkles one, back to its automation) are untouched, because
  // those are how a notice is read and answered.
  const notice = isNoticeTask(task);

  // The row's swipe actions, decided once so SwipeableRow and the iPhone
  // Mirroring buttons (SwipeActionButtons) offer exactly the same ones.
  // No reschedule on a notice: there's nothing a later date would mean for
  // it, and the button that opens the same picker is gone from its panel for
  // that reason. A checklist line has no date to move. No select unless the
  // screen can actually bulk-select: a list without a bulk bar (Demo, say)
  // would otherwise offer an action whose handler is a no-op.
  const swipeWhen = notice || listRow ? undefined : {
    onAction: () => setShowWhenPicker(true),
    accessibilityLabel: `Reschedule ${task.title}`,
  };
  const swipeSelect = onSwipeSelect ? {
    onSelect: () => onSwipeSelect(task.id),
    accessibilityLabel: `Select ${task.title}`,
  } : undefined;

  // ==== a phrase found in the title being renamed ====
  // The same offer the task editor makes: "pay rent tmrw #home" renamed in the
  // open row shows a pill to move the date or filing out of the title, and
  // nothing is applied until it is tapped (a phrase like "on Friday" can be a
  // real title). Read off the stores at the moment it is needed rather than
  // subscribed to, since every row in a list mounts this and only one is being
  // renamed.
  //
  // Tapping the pill blurs the field first, which saves the rename and ends
  // edit mode, so the pill can't depend on `isEditingTitle`: `renameOffer`
  // holds the saved title the offer was found in until the row collapses, the
  // title changes again, or the offer is applied or dismissed.
  const [renameOffer, setRenameOffer] = useState<string | null>(null);
  const [dismissedOffer, setDismissedOffer] = useState<string | null>(null);
  // Set when the pill is applied, so the blur that follows doesn't save the raw
  // text over the cleaned title.
  const skipTitleSaveRef = useRef(false);
  const offerSource = isEditingTitle ? titleEdit : renameOffer === task.title ? task.title : null;
  const titleOffer = useMemo(() => {
    if (!expanded || notice || !offerSource || !offerSource.trim()) return null;
    const dayReset = useSettingsStore.getState().dayResetTime;
    const schedule = parseTaskInput(offerSource, getLogicalNow(dayReset), new Date(), dayReset);
    if (schedule) {
      return { kind: 'schedule' as const, parsed: schedule, key: `schedule|${schedule.matchStart}|${schedule.matchedText}` };
    }
    const filed = parseCategoryAndTagsInput(
      offerSource,
      useCategoryStore.getState().categories.map(c => c.name),
      useTaskStore.getState().allTags(),
    );
    if (filed) return { kind: 'filed' as const, parsed: filed, key: `filed|${filed.matchStart}|${filed.matchEnd}` };
    return null;
  }, [expanded, notice, offerSource]);
  const activeTitleOffer = titleOffer && titleOffer.key !== dismissedOffer ? titleOffer : null;

  // The section exists only for a task that has subtasks. An empty one used to
  // show an "Add subtask" button, which cost a full row of height in every
  // expanded task for a feature most tasks never use; the first subtask is
  // added from the editor. A notice or list line that somehow has subtasks
  // still lists them: hiding a row somebody put there would be losing it.
  const showSubtaskSection = subtasks.length > 0;
  // Sections in the expanded panel each draw a border above themselves. A task
  // with no subtasks drops that section, so the first thing below it must not
  // draw a border above nothing. One boolean rather than a running count because the
  // sections a notice can actually reach are its notes and its own inline
  // block: no notice kind is timed, recurring, chained or in a series. A
  // notice kind that grew any of those would need this to become a count.
  const hasFollowUpRows = !!task.followUpTaskSourceTitle || followUpTaskRule(task) !== null;
  // The task's own notes, then the active chain step's note under them: a
  // step's note is about the step in hand, so it goes when the step does.
  const stepNote = activeChainStep(task)?.notes?.trim() ?? '';
  const shownNotes = stepNote ? (task.notes ? `${task.notes}\n\n${stepNote}` : stepNote) : task.notes;
  const panelSectionAbove = showSubtaskSection || shownNotes.length > 0 || hasFollowUpRows;
  // What's left in a notice's panel once task management is gone: its notes,
  // any subtasks it already had, and the kind's own inline block. With none of
  // those the panel is empty, so the row doesn't expand at all rather than
  // animating open onto nothing (the meal-plan nudge, whose detail is the Meal
  // Plan screen its link button opens).
  // Every notice is a generated row, so its panel always holds the link back to
  // its automation (`automationLinkButton`), which is why none is empty now.
  const noticeHasPanel =
    shownNotes.length > 0 || subtasks.length > 0 || task.generatedKind != null;
  const expandable = !notice || noticeHasPanel;

  // Back to where the app was told to write this: the generator's row on
  // Automations, or its rule list. Shared by the action row and a notice's
  // panel, which drops the rest of that row. `null`: Automations is a tab
  // screen, which openSettingsTarget reaches through navigateToTab and so
  // needs no navigation object.
  const automationLinkButton = task.generatedKind && !task.completed ? (
    <PressableScale
      style={styles.iconActionBtn}
      onPress={async () => {
        haptics.tap();
        navigateToSettingsEntry(null, automationEntryIdFor(task.generatedKind!));
      }}
      hitSlop={8}
      accessibilityLabel={`Open automation settings for ${task.title}`}
    >
      <Ionicons name="sparkles-outline" size={iconSize.sm} color={colors.textSecondary} />
    </PressableScale>
  ) : null;

  // A "Shop for Tue ragù" row's own answer: how many lines are still to buy,
  // right now — never stored on the task, since the number moves as the
  // list and the plan do (see mealShortfallTasks.ts). Same gate shape as
  // reviewProjectId/quietDays above: every row that isn't a shortfall task
  // shares the stable EMPTY_* references, so it re-renders no more often
  // than it did.
  const shortfallEntryId = mealShortfallEntryId(task);
  const shortfallEntry = useMealPlanStore(s =>
    shortfallEntryId ? s.entries.find(e => e.id === shortfallEntryId) ?? null : null
  );
  const shortfallGroceryItems = useGroceryStore(s => (shortfallEntry ? s.items : EMPTY_GROCERY_ITEMS));
  const shortfallItemSubs = useGroceryStore(s => (shortfallEntry ? s.itemSubs : EMPTY_ITEM_SUBS));
  const shortfallItemProducts = useGroceryStore(s => (shortfallEntry ? s.itemProducts : EMPTY_ITEM_PRODUCTS));
  const shortfallRecipes = useRecipeStore(s => (shortfallEntry ? s.recipes : EMPTY_RECIPES));
  const shortfallRows = useMemo(() => {
    if (!shortfallEntry) return null;
    return mealShortfallRows(
      shortfallEntry,
      recipeMap(shortfallRecipes),
      shortfallGroceryItems,
      shortfallItemSubs,
      standingSwapMap(shortfallItemSubs, shortfallGroceryItems),
      new Date(),
      // The boxes, which the sweep that wrote this row reads too — or the chip
      // would count a frozen packet the task itself no longer asks for.
      shortfallItemProducts
    );
  }, [shortfallEntry, shortfallRecipes, shortfallGroceryItems, shortfallItemSubs, shortfallItemProducts]);
  // No chip rather than "0 to buy" — a shortfall task can outlive its own
  // reason by up to one sweep (the item got bought some other way, the
  // meal's ingredients changed), and naming a shortfall of zero would be
  // the app stating something false. Covers both null ("not shoppable any
  // more" — cooked, unlinked, deleted recipe) and an empty row list.
  const missingCount = shortfallRows && shortfallRows.length > 0 ? shortfallRows.length : null;
  // Same "nudge, not a lock" treatment as pantryCheckReady/pantryReviewReady/
  // deloadReady just below: everything on the list got bought, so the row is
  // still sitting here only because the sweep that clears it (see
  // staleMealShortfallTasks) hasn't run yet. Ready once the row resolves to a
  // real, still-imminent meal with nothing left to buy.
  const mealShortfallReady = shortfallRows !== null && shortfallRows.length === 0 && !task.completed;
  // A generated task whose reason was satisfied (the water was drunk, the item
  // restocked): a sweep marked the row rather than deleting or ticking it, so
  // the tick, and its coins, are still the person's. See Task.generatedReadyAt.
  const generatedReady = !!task.generatedReadyAt && !task.completed;

  // The stretches the subtasks split the countdown into, and which one the
  // clock is in. Empty for a timed task nobody apportioned, which is what keeps
  // every existing one rendering exactly as before.
  const segments = useMemo(
    () => (timed ? timerSegments(subtasks) : []),
    [timed, subtasks],
  );
  const timerElapsedNow = segments.length > 0 ? timerElapsed(task, nowTick) : 0;
  const liveSegment = segments.length > 0 ? activeSegment(segments, timerElapsedNow) : null;

  // Announce the finish once per run while the row is on screen. The scheduled
  // notification covers the backgrounded case; this is just the in-app nudge.
  const announcedReadyRef = useRef(false);
  useEffect(() => {
    if (!timed || task.completed) return;
    if (remainingSeconds > 0) {
      announcedReadyRef.current = false;
      return;
    }
    if (announcedReadyRef.current) return;
    announcedReadyRef.current = true;
    // Only celebrate a finish we actually watched happen — not every mount of
    // a row whose timer ran out at some point in the past.
    if (timerRunning) haptics.timerDone();
  }, [timed, timerRunning, remainingSeconds > 0, task.completed]);

  // ==== timer controls ====
  const handleTimerToggle = () => {
    // Pausing is a tap, not success: nothing has finished. Neither haptic is
    // awaited, so the timer moves on the same frame as the buzz.
    if (timerRunning) {
      haptics.tap();
      // A countdown pauses (banking its progress) rather than finishing and
      // logging — that only happens when the task is completed.
      if (timed) pauseTimer(task.id);
      else stopTimer(task.id);
    } else {
      haptics.impactMedium();
      startTimer(task.id);
    }
  };

  const handleResetTimer = () => {
    haptics.warning();
    resetTimer(task.id);
  };

  // No confirm: discardTimer puts an undo on the bar that restarts the clock
  // from where it was.
  const handleDiscardTimer = () => {
    haptics.warning();
    discardTimer(task.id);
  };

  // Save and dismiss keyboard whenever the task collapses while title is being edited
  useEffect(() => {
    if (!expanded && isEditingTitle) {
      const trimmed = titleEdit.trim();
      if (trimmed && trimmed !== task.title && !skipTitleSaveRef.current) {
        updateTask(task.id, { title: trimmed });
      }
      setIsEditingTitle(false);
      Keyboard.dismiss();
    }
    // The offer is for the open row only; reopening it starts clean.
    if (!expanded) {
      setRenameOffer(null);
      setDismissedOffer(null);
    }
  }, [expanded, isEditingTitle]);

  // A time correction is abandoned by collapsing, not saved — unlike the title
  // above, which is a field you were already committed to editing. Reopening
  // the row shows the stored number again rather than a stale draft.
  useEffect(() => {
    if (!expanded && editingTimed) setEditingTimed(false);
  }, [expanded, editingTimed]);

  // Everything below this line that consults the wall clock — the window
  // state, the deadline countdown and its colour, the "N left" text in the
  // expanded panel, the relative due-date label — is computed during render
  // and so is only as fresh as the last render. This row is memoized, which
  // means a passing minute is not by itself a reason for it to re-render;
  // subscribing to the shared heartbeat makes it one: the re-render *is* the
  // effect (see nowTick.ts). Only a row whose task carries something timed
  // follows every tick (`rowFollowsClock`); the rest render again when the day
  // changes, which is all a bare date's wording depends on.
  const categoryHasHours = useCategoryStore(s => {
    const category = task.category ? s.getCategoryByName(task.category) : null;
    return !!(category?.scheduleDays && category.scheduleStart && category.scheduleEnd);
  });
  useRowClock(rowFollowsClock(task, alarmDayReset, categoryHasHours), alarmDayReset);

  const windowActive = isTaskWindowActive(task);
  const windowExpired = isTaskExpired(task);
  // Not task.windowEnd: a window that runs into the small hours has no closing
  // time on this day, so there's no countdown to show (see effectiveWindowEnd).
  const windowEnd = effectiveWindowEnd(task);
  const deadlineDays = task.deadline ? getDeadlineCountdown(task.deadline) : null;
  // A reminder is the one place this row otherwise names no clock time at
  // all — dueDate is placement (a day, occasionally a segment), never an
  // hour, so without this a task reminded at 5pm and one reminded at 9am
  // read identically. Independent of showDate/scheduledIso on purpose: a
  // reminder is its own fact about the task, the same way a deadline badge
  // renders regardless of whether the scheduled chip is showing.
  const reminderTimeLabel = task.reminderTime ? formatTimeOfDay(new Date(task.reminderTime)) : null;
  // On a "Leave for X" row the reminder is the leave time itself, so the chip
  // says so: a bell with a bare time read as "a notification at 4:55", not
  // "leave at 4:55", and only the arrival line below it was labelled.
  const isTravelRow = task.generatedKind === 'travel';
  // The same fact for a reminder at a place: where, and arriving or leaving.
  const placeReminderLabel = task.reminderPlaceId
    ? describePlaceReminder(task.reminderPlaceOn, savedPlaceName(task.reminderPlaceId) ?? 'a saved place')
    : null;
  // A deadline with a time of day is late from that minute, not from midnight.
  const deadlineClosed = deadlineDays !== null && (
    deadlineDays < 0 || isDeadlineTimePassed(task.deadline!, task.deadlineTime)
  );
  const deadlineLabel = task.deadline ? formatDeadlineLabel(task.deadline, task.deadlineTime) : '';
  // Past its day the label is "3d overdue", which "was" doesn't fit.
  const spokenDeadline = `deadline ${deadlineClosed && deadlineDays! >= 0 ? 'was ' : ''}${deadlineLabel}`;
  const deadlineColor =
    deadlineDays === null ? colors.textSecondary
    : deadlineClosed ? colors.redText
    : deadlineDays <= 2 ? colors.orangeText
    : colors.textSecondary;
  const isNew = isTaskNew(task);

  const handleContentPress = () => {
    if (isNew) markTaskSeen(task.id);
    if (selectionMode) { selectFromRow(); return; }
    // A notice whose panel would be empty has nothing to open — see
    // `expandable`. Marking it seen above still counts: it was read.
    if (!expandable) return;
    // A screen that opens the task somewhere else (Today's editor pane) says so, and the
    // row has nothing to expand or start editing in place.
    if (onPress(rowId) === true) return;
    // A list line opens with its text ready to edit: fixing a typo in a line
    // is the common want, and it used to take a second tap on a title nothing
    // said was tappable. Opening a line that's already open closes it instead.
    if (listRow && !expanded && !notice) {
      setTitleEdit(task.title);
      setIsEditingTitle(true);
    }
  };
  // A recurring task showing early in Later (its day hasn't arrived yet)
  // can't be completed ahead of schedule — see isRecurrenceNotYetDue.
  const recurrenceNotYetDue = isRecurrenceNotYetDue(task);
  // Why this row's checkbox refuses a tap — an error haptic and nothing
  // happening — so everything that just needs "can this be ticked" asks this.
  // No longer true for 'hours': see hoursLoggable below, which is the one
  // exception that still lets the tap through.
  const completionLocked = recurrenceNotYetDue;
  // An "every N hours" task's own tap still works while completionLocked —
  // it asks to confirm logging early instead of refusing (see handleComplete)
  // — so the checkbox needs to look tappable rather than blank. Without this
  // the circle below fell to circleLocked (no border at all, see its own
  // comment), which for every other locked recurrence correctly draws
  // nothing there to tap; for this one type it was hiding the only
  // affordance the early-log feature has.
  const hoursLoggable = completionLocked && task.recurrenceType === 'hours';

  // A decision task asks for a value on the way out (see Task.deliverableKind),
  // so its box carries a "?" instead of sitting empty — the tap is about to
  // open a sheet rather than just tick, and the control that behaves
  // differently is where that belongs. Never while it's completing or locked:
  // those states own the glyph, and both outrank "this one will ask".
  //
  // Not on a negative task: the shield and this are drawn as siblings in the
  // same 20pt circle, so the two would stack — and the question would never be
  // asked anyway, since the tap reports a slip and completeTask refuses.
  const asksOnComplete = asksOnCompletion(task) && !task.completed && !isNegative;

  // Completing this ticks it normally, but a "what did you eat?" prompt
  // follows right after — the meal-slot chain's own "Eat" step, or a
  // mealLogNudge task about a meal from a previous day. See
  // offersMealLogOnCompletion's own doc comment for why this gets its own
  // glyph rather than joining asksOnComplete's "?": that one means the tap
  // doesn't complete anything until it's answered, and this one always does.
  const offersMealLog = offersMealLogOnCompletion(task, mealLogPromptEnabled);
  // A row ticked live stays on screen for the completion hold, but the store
  // has already marked it completed, and `completionLogChips` returns nothing
  // for a completed task. The stepper vanished under the finger while the row
  // stayed, so the next tap in a run landed on whatever moved up. Keep the chips
  // drawn (inert, see `disabled` below) for the hold. A task handed in already
  // completed (Calendar) never showed them, hence the mount-time check.
  const mountedCompleted = useRef(task.completed);
  const holdLogChips = completing && task.completed && !mountedCompleted.current;
  const logChips = completionLogChips(holdLogChips ? { ...task, completed: false } : task, mealLogPromptEnabled);
  const savedMeal = useSavedMealsStore(st =>
    task.logSavedMealId ? st.meals.find(m => m.id === task.logSavedMealId) ?? null : null);
  const savedMealName = savedMeal?.name ?? 'saved meal';
  // A saved meal with one either/or asks which food was had on the row itself:
  // each option is a chip, and tapping one completes the task with that pick.
  // Two or more questions go to the manual offer the tick falls back to.
  const mealChoice = useMemo(
    () => (savedMeal && !task.completed ? singleChoiceGroup(savedMeal) : null),
    [savedMeal, task.completed],
  );
  const savedMealPicksRef = useRef<ChoicePicks | undefined>(undefined);

  const slipped = isNegative && isFailedToday(task, getCurrentDayStart());
  const slipsLoggedToday = isNegative ? slipsToday(task, getCurrentDayStart()) : 0;
  const negativeHoldAvailable = isNegative && negativeHoldOffered(task, getCurrentDayStart());

  // A quota task is logged a unit at a time rather than ticked off once, so
  // its circle becomes a fill meter and a tap logs one glass/rep/page instead
  // of completing — except the last one, which completes for real.
  // `!isNegative` is a guard rather than a case: the editor won't let the two be
  // set together (see applyKind), but a template, an import or a synced row can
  // still arrive carrying both, and a meter drawn under the shield would be a
  // count nothing can ever log against.
  const isQuota = isQuotaTask(task) && !task.completed && !isNegative;
  // Only a cadence has a run to start: a plain "8 glasses" target paces across
  // the day whether or not you announce yourself to it, and there'd be nothing
  // for the tap to change. Withdrawn once the run is under way, since starting
  // it twice would move the start a second time and drop the count again.
  const canStartQuotaRun =
    isQuota && task.quotaIntervalMinutes !== null && task.quotaStartedAt === null && !task.archived;
  // A rotation is a quota whose units have names (see utils/rotation.ts), so
  // it keeps the whole meter — fill, pace mark, count chip — and differs only
  // in that a tap has to ask which member. `isQuota` already excludes a
  // completed or negative row, so this inherits both guards.
  const isRotation = isQuota && isRotationTask(task);
  const rotationTight = isRotation && rotationOverCommitted(task, rotationDayStart, weekStartsOn);
  const rotationLast = isRotation
    ? rotationLastPickLabel(task, rotationDayStart, weekStartsOn)
    : null;
  // What today was planned as, if anything. The row's tap logs it directly
  // instead of asking, and the chip opens the picker for the other answer.
  const rotationPlanned = isRotation ? plannedRotationItem(task, rotationDayStart) : null;
  // A daily target closed out short of its count (rollover, or an explicit
  // miss) is still `completed`, but a plain checkmark would read as the same
  // full finish an on-target row gets — same distinction Logbook's row draws
  // (isQuotaPartial). Only ever true for a row that mounted already completed:
  // a live completion always forces progressCount up to target (see
  // completeTask), so this can't turn true mid-animation on this row.
  const quotaPartial = isQuotaPartial(task);
  // The completion send-off holds the store back until the row is gone, so the
  // count is read forward for the length of the animation — otherwise the chip
  // still says 7/8 while the meter runs up to the brim. A logged unit needs no
  // such reading: it lands in the store on the tap.
  const quotaLogged = quotaCompleting ? task.targetCount! : task.progressCount;
  const quotaProgress = isQuota
    ? formatQuotaProgress(quotaLogged, task.targetCount!, task.targetUnit)
    : '';
  // The supply chip: "3 filters left", or "Out of filters" once it's spent.
  //
  // Read straight off the row rather than projected — the run-out *date* lives
  // in the editor, where there's room for a sentence, and a second date on a
  // line that already carries the scheduled one would be two dates competing to
  // be the row's answer to "when". The count is the number that changes on the
  // tap you just made.
  const supplyLabel = isNegative ? null : describeSupply(task);
  // The follow-up task rule this task is running, and how many completions are
  // left before it fires — read straight off the row's own tally rather than
  // recomputed, same as the supply count above. Only worth showing once a
  // title makes the rule live (see followUpTaskRule).
  const followUpRule = followUpTaskRule(task);
  const followUpCompletionsLeft = followUpRule
    ? completionsUntilFollowUpTask(task.followUpTaskTally, followUpRule.everyN)
    : null;
  // Tinted once the supply is at or under its own threshold, which is the same
  // moment the app starts asking for more — so the chip and the reorder task
  // can't disagree about whether this is low.
  const supplyLow = task.supplyCount !== null
    && task.supplyCount <= clampSupplyReorderAt(task.supplyReorderAt);
  const supplyOut = task.supplyCount === 0;
  // What has been ordered and not yet arrived. A tap asks whether it came, since
  // the count only rises once someone says so (receiveSupplyOrder).
  const onOrderLabel = isNegative ? null : describeSupplyOnOrder(task);
  const confirmArrived = () => {
    const ordered = supplyUnitsOnOrder(task);
    Alert.alert(
      'Did your order arrive?',
      `${describeSupplyOnOrder(task)}. If it did, ${ordered} will be added to what you have.`,
      [
        { text: 'Not yet', style: 'cancel' },
        { text: 'It arrived', onPress: () => useTaskStore.getState().receiveSupplyOrder(task.id) },
      ],
    );
  };
  // When the next unit falls due. Shown for as long as the row is on borrowed
  // time on Today (quotaSettled), and *always* once the task has actually
  // dropped into on-pace/hidden territory (isOnPaceQuota) — that's the same
  // row rendered in Later's Today section, where a partial target ("5/12
  // cups") would otherwise say nothing about when it comes back. Each tap
  // moves it later, being one more logged.
  // When the next unit falls due, as "Next at …" beside the count. A weekly
  // target's next unit is usually days away rather than hours, and a bare
  // "next at 14:30" on one reads as *today* at 14:30 — the one thing it isn't.
  // So a due instant on another day is named by its day instead; one that
  // really is later today still gets the clock time, which is the more useful
  // of the two whenever it's true.
  // Carries its own preposition, because the two formats want different ones:
  // "next at 14:30" but "next Thu". Reading the day out as "next at Thu" is the
  // giveaway that a clock-shaped label is being asked to do a calendar's job.
  const quotaReturnAt = quotaSettled || isOnPaceQuota(task)
    ? formatQuotaNextDue(quotaNextDueAt(task))
    : '';
  // A completion that came from the meter keeps it — the fill topping out *is*
  // that row's animation. Bulk selection doesn't take it away either: the row
  // says what it always said, and the selection lives on its own control at the
  // trailing edge (see SelectionDot).
  const showQuotaMeter = isQuota && (!completing || quotaCompleting);
  // The meter itself (the fill, its pace mark, the accent ring) is withheld
  // while the task isn't due yet — that's the same "not due" lock a plain
  // recurring task gets, and a grey pace mark plus an accent ring drawn right
  // behind the lock's own repeat glyph read as visual noise rather than as a
  // meter, since there's nothing to log yet anyway (see completionLocked).
  const quotaMeterVisible = showQuotaMeter && !recurrenceNotYetDue;
  // The pace mark: a line on the gauge at "expected by now," so the gap above
  // the fill is legible as "how far behind" without reading a number. Hidden
  // once the last unit is tapped (quotaCompleting) — that read is already
  // stale, and the fill is about to rise past it anyway.
  const showPaceMark = quotaMeterVisible && !quotaCompleting && quotaUnitsToPace(task) > 0;
  const quotaPaceLevel = showPaceMark ? quotaPaceFraction(task) : 0;
  // Shown but no longer a meter to tap: once the run-up starts, the control
  // does what a completing row's checkbox does — undo. Nor while selecting,
  // where every tap on the row means "pick this one".
  const meterInteractive = showQuotaMeter && !completing && !pacingOut && !selectionMode;
  // The long-press menu is for a task that can be closed out right now. A
  // negative habit keeps its own long press; one that isn't due yet has nothing
  // to close (completionLocked). A target's menu also carries "Take one off",
  // which used to be the whole of its long press. Skip is offered when there
  // is a next date to move to, or another will be added (isSkippableFollowUp).
  const completionMenuOffered =
    !selectionMode && !isNegative && !completing && (!showQuotaMeter || meterInteractive) &&
    !completionLocked;
  const completionMenuRepeats = task.recurrenceType !== 'none';
  const skipRemoves = isSkippableFollowUp(task);
  // Missed is open to a one-off task too: it closes with no successor. A
  // meal-plan task is the exception until its own day has come.
  const canMiss = !isNegative && (task.generatedKind !== 'mealSlot' || isMissableMealPlanTask(task));
  const openCompletionMenu = (e: { nativeEvent: { pageX: number; pageY: number } }) => {
    haptics.impactMedium();
    setCompletionMenuAnchor({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });
    setShowCompletionMenu(true);
  };
  // The same collapse the panel's own Skip and Missed buttons do: the row
  // leaves the list, and nothing else clears an expanded row's spotlight.
  const afterCompletionMenuChoice = () => {
    if (expandedRef.current) onPress(rowId);
  };

  // Opt-in per task (TaskEditor → "Show streak on row"). Shown at zero too, so
  // a habit whose streak just broke doesn't silently lose a chip — the row
  // keeps its height and reads as "back to nothing" rather than "untracked".
  // A negative habit qualifies without a recurrence rule: it applies to every
  // day by being what it is, so there is nothing for it to repeat *on*, and its
  // run of clean days is the only feedback the row has to give.
  const showStreakChip = task.showStreak && (task.recurrenceType !== 'none' || isNegative);
  // Whether the run standing right now has beaten every run before it. False
  // for a first-ever streak however long — see isStreakAtRecord.
  //
  // Deliberately not gated on showStreakChip: the expanded panel's own streak
  // badge shows whether or not the collapsed row opted into the chip, and it
  // takes the same colour.
  const shownStreak = liveStreakCount(task, useTaskStore.getState().tasks);
  const chipStreak = streakPreview ?? shownStreak;
  // Pops whenever the number on the chip goes up: the completion preview
  // above, or a negative habit's day ticking over while it's on screen.
  const streakChipScale = useRef(new Animated.Value(1)).current;
  const lastChipStreak = useRef(chipStreak);
  useEffect(() => {
    const before = lastChipStreak.current;
    lastChipStreak.current = chipStreak;
    if (chipStreak <= before || reduceMotion) return;
    streakChipScale.setValue(1);
    Animated.sequence([
      Animated.spring(streakChipScale, { toValue: 1.2, ...animation.spring.snappy, useNativeDriver: true }),
      Animated.spring(streakChipScale, { toValue: 1, ...animation.spring.snappy, useNativeDriver: true }),
    ]).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chipStreak]);
  const atRecord = isStreakAtRecord({ streakCount: shownStreak, priorBestStreak: task.priorBestStreak });
  // Orange for a run, red once it is the longest this task has had. Red is the
  // app's destructive colour elsewhere (out of stock, an expired window), so
  // it is only ever reached here alongside a flame and a rising count, where
  // nothing about it reads as a warning.
  const streakColor = atRecord ? colors.redText : colors.orangeText;
  // A Stay under or Aim for task is a reading of the food log, not something to
  // tick: no checkbox, one line (`NutrientTaskBar`) in place of the title, and
  // the flame rides that line instead of the meta row.
  const nutrientRow = task.generatedKind === 'limitWarning' || task.generatedKind === 'goalTarget';

  // Both read through the blocker index rather than scanning the task list, so
  // a long list stays O(1) per row. The selector still runs on every store
  // change, but returns a primitive, so an unchanged count doesn't re-render.
  const waitingCount = useTaskStore(() => waitingCountFor(task.id));
  const blockerTitle = useTaskStore(() => {
    // Only blockers still open: one that's done or filed away no longer holds
    // this task, so naming it would dim a row that's free. With several, the
    // first still open is named and the rest are counted.
    const live = liveBlockersOf(task, resolveBlocker);
    if (live.length === 0) return undefined;
    // displayTitleFor, not .title — a chained blocker is named by its active
    // step everywhere else, and this chip shouldn't be the one surface that
    // disagrees.
    const first = displayTitleFor(live[0]);
    return live.length > 1 ? `${first} +${live.length - 1}` : first;
  });

  // The blocker the chip names, so tapping it can open that task. A string, so
  // an unchanged blocker doesn't re-render the row.
  const blockerId = useTaskStore(() => {
    const live = liveBlockersOf(task, resolveBlocker);
    return live.length > 0 ? live[0].id : undefined;
  });

  // Resolved through the registry rather than the store's array, the same way
  // the blocker above is: a person who has been deleted or archived has already
  // freed this task (canWaitOn), so the chip goes with the wait.
  const waitingPersonName = useTaskStore(() => {
    if (!task.waitingOnPersonId) return undefined;
    const person = resolvePerson(task.waitingOnPersonId);
    return person && !person.archived ? displayNameOf(person) : undefined;
  });

  // On a branch that wasn't taken (Task.answerGate): never going to be done.
  // Only a project's page and Search still list one, and the row says why.
  const notNeeded = useTaskStore(() => isTaskNotNeeded(task));

  // Waiting on another task or on a person: the title drops to the secondary
  // grey, so a list holding a few of these (a project's page, the Stuck
  // screen) reads which rows can be picked up now without scanning each row's
  // chips. The chip still says what it waits on.
  const heldBackDim = !task.completed && (!!blockerTitle || !!waitingPersonName || notNeeded);
  // The strike sweeps on and off, except under Reduce Motion, and except when a
  // chain step swaps for the next one in place: that new title isn't the one
  // that was done, so it has nothing to unstrike.
  const titleStrikeAnimates = !reduceMotion && inPlaceNextStep === null;

  // A task that has been put off enough times to count as drifting — the
  // same rule StuckScreen's own Drift section is built on. Shown here too, on
  // the row itself: a task pushed six times reads as an ordinary row on Today
  // with nothing marking that history, and StuckScreen is a place you have to
  // go looking for it.
  // A target with a unit already logged this period is being worked on, so the
  // chip would contradict the meter beside it. Display only: the count itself
  // is untouched, so the bounty, banner and Stuck screen still see the history.
  const isDrifting = isDriftingTask(task, postponeCheckThreshold) && !hasQuotaProgress(task);
  // What a live bounty would pay right now (utils/rewards.ts), shown so the
  // reason to do it today sits on the row you'd otherwise push.
  const bountyCoins = rewardsEnabled && isBountyLive(task) ? bountyCoinsFor(task) : 0;
  // The reward an avoid habit's slip claims (Reward.guardsTaskId), named on the
  // row so the shield's tap isn't a surprise. A string, so the row only
  // re-renders when it changes.
  const rewardGuardTitle = useRewardStore(s =>
    rewardsEnabled && isNegative ? guardingReward(s.rewards, task.id)?.title ?? null : null);
  // An unlock the habit is linked to says so the same way: a slip on it asks
  // first while the unlock is open (see slipConfirm.ts).
  const unlockTitle = useUnlockStore(s =>
    rewardsEnabled && isNegative ? s.unlocks.find(u => u.guardsTaskId === task.id)?.title ?? null : null);
  const guardTitle = rewardGuardTitle ?? unlockTitle;
  // The routine "Workout" in the expanded panel opens (Task.workoutRoutineId),
  // or the program whose next routine it starts (Task.workoutProgramId), when
  // the area is on and the link still leads somewhere: a deleted routine, or a
  // program deleted or with nothing in its rotation, offers nothing. A boolean,
  // so the row re-renders only when it flips.
  const hasWorkout = useWorkoutStore(s => workoutsEnabled && (
    task.workoutProgramId
      ? s.programs.some(p => p.id === task.workoutProgramId && p.rotation.some(id => s.routines.some(r => r.id === id)))
      : !!task.workoutRoutineId && s.routines.some(r => r.id === task.workoutRoutineId)));
  const startWorkout = useStartWorkout();

  const activeChainItem =
    !task.completed && !isNegative && task.chainEnabled && task.chainItems.length > 0
      ? task.chainItems[task.chainIndex % task.chainItems.length]
      : null;
  // A multi-step chain drives the row's title (collapsed and expanded alike,
  // plus its accessibility label — see displayTitleFor) with a compact
  // step-count badge beside it, instead of a second subtitle line, so the
  // row stays the same height as the others.
  //
  // Gated on !task.completed: a completed row still carries the chain fields
  // its last live step had (completeTask never clears them off the row it
  // finished), so without the gate a completed chain step kept showing its
  // old "N/M" position for as long as the row was on screen — most visibly
  // during the completion hold, right when the row is meant to read as done.
  //
  // `inPlaceNextStep` overrides all of this while a chain-step completion is
  // animating itself onto the successor's look (see runCompletion) — the real
  // `task` is still the step that was just ticked (completeTask hasn't run
  // yet), but the row is already previewing what it's about to become.
  const chainStep = inPlaceNextStep
    ? inPlaceNextStep.item
    : (activeChainItem && task.chainItems.length > 1 ? activeChainItem : null);
  const chainStepIndex = inPlaceNextStep
    ? inPlaceNextStep.index
    : (task.chainItems.length > 0 ? task.chainIndex % task.chainItems.length : 0);
  const chainPosition = chainStep ? `${chainStepIndex + 1}/${task.chainItems.length}` : '';
  // Its own title on a negative task rather than the step's: a chain step can
  // never be advanced past, so displayTitleFor would otherwise replace the row's
  // title with step one for ever.
  const fullDisplayTitle = inPlaceNextStep
    ? inPlaceNextStep.item.title
    : (isNegative ? null : activeChainStepTitle(task)) ?? task.title;
  // A weather task's "(rain 2pm to 3pm)" is a footnote to the rule's own
  // words, so it sits on its own line under the title rather than in it.
  const weatherSplit = task.generatedKind === 'weather' ? splitWeatherTitle(fullDisplayTitle) : null;
  const displayTitle = weatherSplit ? weatherSplit.head : fullDisplayTitle;
  const weatherNote = weatherSplit?.note ?? null;
  // Computed once and reused by the expandable step list (#1237) and the row's
  // step-forward/back controls (#786) — same reasoning as chainStepIndex above.
  const chainStepPreview = chainStep ? chainPreview(task) : null;
  // Whether the expanded panel has any of its one-line fact rows, which share
  // a single divider (see the block in the render).
  const hasFactRows =
    task.recurrenceType !== 'none' ||
    otherSeriesDates !== '' ||
    chainStepPreview !== null ||
    task.generatedKind === 'calendarReview' ||
    task.generatedKind === 'eventDetails' ||
    timed ||
    healthTargeted ||
    task.actualMinutes != null;
  // task.title is the chain's own name (what the editor's name field actually
  // edits — see handleTitleTap's comment above), distinct from the active
  // step's title the row displays. Nothing else on the row ever showed it, so
  // surface it in the chain summary whenever it says something the current
  // step doesn't already say.
  const chainName =
    chainStepPreview && task.title !== chainStepPreview.currentTitle ? task.title : null;
  // "@Kelsey" stays literal in the title rather than being lifted into a
  // separate field (see matchPersonMentions' doc comment), so this is a purely
  // visual pass: find that span in the displayed text and tint it. Matched
  // only against `peopleOn(task)` — the people the task actually names — not
  // the whole roster, so a stray "@word" that isn't one of this task's own
  // personIds is never relit as though it were.
  const titleMentionRanges: [number, number][] = useMemo(
    () => mergeRanges(matchPersonMentions(displayTitle, peopleOn(task), groupMentionTokens(task.personIds))
      .map((m): [number, number] => [m.start, m.end])),
    [displayTitle, task.personIds]
  );

  // ==== the notes and attachment markers that trail the title ====
  // They sit inside the title's own Text, so they follow its last word
  // wherever that wraps. Two edges that follows from:
  //  - The last word and the first marker are joined by a no-break space, or
  //    a marker could land alone at the start of line two.
  //  - The title clamps at two lines with a tail ellipsis, which would cut the
  //    markers off first. So a hidden copy of the title with its markers is
  //    measured (`measuresMarkers`); when that needs a third line, the markers
  //    move to the meta row instead.
  // The deadline is never one of them: it leads the line under the title, where
  // it is the one thing on a row said in words and color.
  const hasNotes = shownNotes.length > 0;
  // Photos and files kept with the task (`Task.attachments`).
  const hasAttachments = (task.attachments ?? []).length > 0;
  const hasTitleMarkers = !nutrientRow && (hasNotes || hasAttachments);
  // A list line is never clamped, so its markers always fit; an edited title
  // has none.
  const measuresMarkers = hasTitleMarkers && !listRow && !isEditingTitle;
  const markerKey = `${displayTitle}\u0000${hasNotes ? 1 : 0}\u0000${hasAttachments ? 1 : 0}`;
  const markersFit = !measuresMarkers
    ? true
    : markerMeasure?.key === markerKey
      ? markerMeasure.fits
      : (markerFitCache.get(markerKey) ?? true);
  const markersOnMeta = hasTitleMarkers && !markersFit;
  const markerNodes = hasTitleMarkers ? (
    <>
      {hasNotes && (
        <>
          {NBSP}
          <Ionicons name="document-text-outline" size={14} color={colors.textSecondary} />
        </>
      )}
      {hasAttachments && (
        <>
          {NBSP}
          <Ionicons name="attach" size={14} color={colors.textSecondary} />
        </>
      )}
    </>
  ) : null;
  const handleMarkerLayout = (e: NativeSyntheticEvent<TextLayoutEventData>) => {
    const fits = e.nativeEvent.lines.length <= 2;
    const cached = markerFitCache.get(markerKey);
    if (markerFitCache.size > 500) markerFitCache.clear();
    markerFitCache.set(markerKey, fits);
    setMarkerMeasure((m) => {
      const recorded = m && m.key === markerKey ? m.fits : null;
      if (recorded === fits) return m;
      // "They fit" is also what a row with nothing recorded shows, so the
      // first measure saying so has nothing to change. Recording it anyway
      // rendered every row with a note or an attachment a second
      // time on each mount of the list.
      if (recorded === null && fits && cached !== false) return m;
      return { key: markerKey, fits };
    });
  };
  // The content touchable's label replaces its children's, so the markers
  // have to be said here or a screen reader never hears them.
  const markerA11y = [
    hasNotes ? 'has notes' : null,
    hasAttachments ? 'has attachments' : null,
    deadlineDays !== null ? spokenDeadline : null,
  ].filter(Boolean).join(', ');

  // The stamp outlives the date it explains — that's what lets the drip read a
  // cleared one as "not today" (see Task.autoScheduledAt) — so the chip asks
  // for both. A stamp with no date is a refusal, not a provenance note, and a
  // completed row is history: neither has anything left to explain.
  const autoScheduled = task.autoScheduledAt !== null && task.dueDate !== null && !task.completed;

  // The row's own date, for a list that doesn't say so anywhere else (see
  // showDate). getEffectiveTaskDate is the same "which of the two dates is the
  // one that matters" rule the expanded row's date button reads, so the chip
  // and the button can't name different days. A deferred date is a different
  // fact from a due one — the task isn't there yet — so it takes the eye-off
  // glyph and says so out loud to a screen reader.
  const scheduledIso = showDate ? getEffectiveTaskDate(task) : null;
  const scheduledHidden = scheduledIso !== null && scheduledIso === task.deferUntil && scheduledIso !== task.dueDate;

  // A row still open from an earlier day says so. Lists that show the date
  // (showDate) already name it, so this is for Today's own rows.
  const lateLabel = showDate ? null : overdueLabel(task, useSettingsStore.getState().dayResetTime, new Date());

  // A one-off waiting for a kind of day says so, because the date beside it is
  // only where the forecast currently puts it (see Task.weatherWait).
  const weatherWaitText = weatherWaitChipText(task, getLogicalDayKey(new Date()));
  const slotInText = slotInChipText(task, getLogicalDayKey(new Date()));
  // A string or null, for the reason the health selectors above return a
  // number: a row with no meter answers null for ever and never re-renders on
  // a reading, and one with a meter only when its own sentence changes.

  // An "every N hours" task has no calendar grid — the row's own recurrence
  // caption just says the interval ("Every 8 hours"), never the clock time it
  // actually lands on, which is exactly the affordance requested (#comment on
  // the Sep 22 screenshot). Shown both in the expanded recurrence caption
  // below and, so it doesn't take a tap to see, in the collapsed row's own
  // meta chip alongside the other "when" facts.
  const hoursUnlockTime = hoursUnlockLabel(task);

  // Self-gating: only an Apple Reminders import ever sets pendingImport, and it
  // clears the moment the suggestion is taken or dropped — so nothing else has
  // to decide whether this row is the kind that shows one.
  const importSuggestion = useMemo(
    () => describePendingImport(task.pendingImport, getLogicalNow(alarmDayReset)),
    [task.pendingImport, alarmDayReset]
  );

  const handleApplyImport = () => {
    haptics.success();
    // The task is about to gain a date or a repeat, which is exactly what stops
    // it satisfying isInboxTask — so this row is leaving the list it's in.
    animateLayout();
    onApplyImport?.(task.id);
  };

  const handleDismissImport = () => {
    haptics.tap();
    // The row stays put and only loses its chip, but that still changes its
    // height, so the rows below it should slide rather than jump.
    animateLayout();
    onDismissImport?.(task.id);
  };

  /**
   * The completion itself, once there's nothing left to ask.
   *
   * `deliverableValue` is threaded through rather than written first because
   * the store's completion is what stamps it onto the row, and a separate
   * write would leave a window where the task is answered but not done.
   */
  const runCompletion = async (deliverableValue?: string | null, deliverableReasoning?: DeliverableReasoning, outcome?: CompletionOutcome) => {
    if (completingRef.current || pacingOutRef.current) return;
    // A "Maybe" leaves the task open (see completeTask), so it skips the
    // send-off: the row fading out would say it had gone when it hasn't.
    if (deliverableKindFor(task) === 'choice' && isTentativeAnswer(deliverableValue)) {
      haptics.tap();
      completeTask(task.id, { deliverableValue, deliverableReasoning });
      return;
    }
    // Read and cleared here rather than taken as an argument: the deliverable
    // prompt and the completion-timer alert both call this well after
    // handleComplete set it, with no way to hand it back down through their
    // own callbacks.
    const logEarly = logEarlyRef.current;
    logEarlyRef.current = false;
    if (isNew) markTaskSeen(task.id);
    // A quota row completes through its meter — the last unit tops the fill
    // out to the brim first, since that's what the row has been doing all
    // along — but it still ends on the same checkmark every other completion
    // does; see the delayed checkScale spring below. Any completion of a row
    // that's currently showing a meter takes this path, the widget's included.
    // Not for a missed or someone-else's one: the meter topping out to the brim
    // would say the target was met, which is the opposite of both.
    const viaMeter = isQuota && !outcome;
    // Set when this completion will spawn its successor immediately and the
    // row can preview it in place, rather than collapsing and waiting for a
    // separate row to slide in below — see chainStepAdvancesInPlace. Mutually
    // exclusive with viaMeter in practice (a chain step isn't a daily target),
    // but guarded anyway rather than assumed.
    // A missed or someone-else's step has no answer to place the next step
    // from, so it never previews in place: it takes the ordinary hold.
    const chainNextItem = !viaMeter && !outcome && chainStepAdvancesInPlace(task) ? nextChainStep(task) : null;
    // The unit that meets the target can land inside a linger window (log the
    // seventh, then the eighth). The completion owns the row from here, so the
    // send-off queued behind that seventh unit must not fire over it — the hold
    // itself is given back at the end, once completeTask has taken over.
    if (quotaSendOffRef.current) {
      clearTimeout(quotaSendOffRef.current);
      quotaSendOffRef.current = null;
    }
    completingRef.current = true;
    pendingDeliverableRef.current = deliverableValue;
    pendingReasoningRef.current = deliverableReasoning;
    pendingOutcomeRef.current = outcome;
    const kind = neutralKindOf(outcome);
    setNeutralKind(kind);
    // Told up front, not at the end: the batched collapse holds for a row that
    // is still animating, so tapping the next task keeps the previous one's gap
    // open even though it finished a moment ago.
    beginCompletionAnimation(task.id);
    // Not awaited: the native call is already on its way the moment this line
    // runs, and waiting for its promise held the pop back by a bridge round
    // trip, so the buzz landed a beat ahead of the thing it was about.
    //
    // A routine's last step is haptics.chainFinish split across the animation:
    // the success here, and its heavy pulse on the second ring pulse below,
    // so the extra buzz lands on something you can see.
    const finishing = !kind && isChainFinish(task);
    if (kind === 'missed') haptics.warning();
    else if (kind === 'byOther') haptics.impactMedium();
    else haptics.success();
    setCompleting(true);
    // Asked of the same function completeTask records it with, so the number
    // that rolls in is the number that gets stored.
    // Not for a missed or someone-else's one: the preview would roll in the
    // number a real completion makes, and neither of those makes it.
    if (showStreakChip && !nutrientRow && !outcome) {
      const state = useTaskStore.getState();
      const built = buildCompletion(task, undefined, {
        ...completionSettings(),
        now: new Date(),
        allTasks: state.tasks,
        subtasks: state.subtasksOf(task.id),
      });
      if (built && built.completed.streakCount !== shownStreak) setStreakPreview(built.completed.streakCount);
    }
    setQuotaCompleting(viaMeter);
    // Checkmark springs in while the circle pops, then the row fades to
    // invisible but keeps its place in the list — completeTask holds it
    // there (see useTaskStore's completionHoldIds) so completing several
    // tasks in a row doesn't reflow the list after every tap. The row only
    // collapses once the whole burst has landed, alongside every other row in
    // it (completionCollapseIds). The task isn't actually marked complete in
    // the store until this sequence finishes, so a tap during the window
    // (handleUndoComplete) can cancel it outright.
    if (viaMeter) {
      // Runs alongside the sequence below rather than inside it, because the
      // ring can only go green once the fill has covered it — and a mid-
      // sequence animation has no callback of its own to hang that on. The
      // sequence waits the same span out with a matching delay.
      Animated.parallel([
        Animated.timing(quotaFill, { toValue: 1, duration: QUOTA_TOPPING_MS, useNativeDriver: false }),
        // Held back so most of the rise is still the meter's own colour and the
        // green arrives with the brim — washing it in from the start just makes
        // the level look muddy on the way up.
        Animated.timing(quotaDone, { toValue: 1, duration: QUOTA_TOPPING_MS * 0.45, delay: QUOTA_TOPPING_MS * 0.55, useNativeDriver: false }),
      ]).start(({ finished }) => {
        if (finished) setQuotaToppedOut(true);
      });
    }
    // The checkmark itself always plays, on every completion — a target that
    // reaches its count is a completion like any other and should look like
    // one. For a meter row it's delayed until the fill has finished rising,
    // so it pops in at the same moment the circle does (see the sequence
    // below, which delays its own pop by the same span) rather than
    // appearing on top of a still-rising level.
    checkScale.setValue(0);
    // Reduce Motion keeps the fade and drops the bounce: the glyph's scale is
    // held at 1 in the render, and the opacity eases in without overshooting.
    (reduceMotion
      ? Animated.timing(checkScale, {
        toValue: 1,
        delay: viaMeter ? QUOTA_TOPPING_MS : 0,
        duration: animation.duration.fast,
        useNativeDriver: true,
      })
      : Animated.spring(checkScale, {
        toValue: 1,
        delay: viaMeter ? QUOTA_TOPPING_MS : 0,
        ...animation.spring.bouncy,
        useNativeDriver: true,
      })
    ).start();
    // The gold grows out from the centre inside the pop. A meter row has its
    // own fill, already risen to the brim by the time the circle pops.
    if (!viaMeter && !kind) {
      fillScale.stopAnimation();
      if (reduceMotion) {
        fillScale.setValue(1);
      } else {
        fillScale.setValue(0);
        Animated.spring(fillScale, { toValue: 1, ...animation.spring.snappy, useNativeDriver: true }).start();
      }
    }
    // A missed circle shakes instead of popping, and holds for the shake. A
    // done-by-someone-else circle just holds, its plain ring and glyph are the
    // whole send-off.
    const shakes = kind === 'missed' && !reduceMotion;
    // Out and back on timed curves, not springs. The completion is saved when
    // this sequence reports done, and a spring reports done only once it has
    // fully settled, some 300ms after it has stopped visibly moving: two of
    // them in a row held every tick back by most of a second with nothing on
    // screen to show for it.
    const circlePulse = (peak: number) => [
      Animated.timing(circleScale, { toValue: peak, duration: animation.duration.fast, easing: AnimatedEasing.out(AnimatedEasing.cubic), useNativeDriver: true }),
      Animated.timing(circleScale, { toValue: 1, duration: animation.duration.fast, easing: AnimatedEasing.inOut(AnimatedEasing.cubic), useNativeDriver: true }),
    ];
    if (shakes) {
      circleShake.setValue(0);
      Animated.sequence([-3, 3, -2, 0].map(toValue =>
        Animated.timing(circleShake, { toValue, duration: SHAKE_STEP_MS, useNativeDriver: true }),
      )).start();
    }
    const pop = Animated.sequence([
      ...(viaMeter ? [Animated.delay(QUOTA_TOPPING_MS)] : []),
      ...(kind || reduceMotion
        ? [Animated.delay(shakes ? SHAKE_STEP_MS * 4 : STILL_POP_MS)]
        : circlePulse(CIRCLE_POP_SCALE)),
    ]);
    // Split from the pop so the routine's heavy pulse can start exactly when the
    // second ring pulse does, rather than on a guessed delay.
    const settle = () => Animated.sequence([
      // The routine's second pulse gets a beat after it. An ordinary completion
      // is saved as soon as its pop lands: the row holds its checked look until
      // the batch closes up, so nothing is waiting to be read here.
      ...(finishing && !reduceMotion ? [...circlePulse(CHAIN_FINISH_PULSE_SCALE), Animated.delay(120)] : [Animated.delay(0)]),
    ]);
    completeAnimRef.current = pop;
    pop.start(({ finished: popped }) => {
      if (!popped) { completeAnimRef.current = null; return; }
      if (finishing) haptics.impactHeavy();
      const sequence = settle();
      completeAnimRef.current = sequence;
      sequence.start(({ finished }) => {
        completeAnimRef.current = null;
        if (!finished) return;
        if (chainNextItem) {
          // The row previews its own successor instead of collapsing — see
          // chainStepAdvancesInPlace's doc comment and runChainStepTransition
          // below. completingRef stays true for the whole preview (guards
          // against a re-tap the same way the ordinary hold does) and only
          // clears once that function actually calls completeTask.
          void runChainStepTransition(chainNextItem, deliverableValue, logEarly);
          return;
        }
        completingRef.current = false;
        pendingDeliverableRef.current = undefined;
        pendingReasoningRef.current = undefined;
        pendingOutcomeRef.current = undefined;
        // Leaves the row checked and fully visible, holding its slot: the send-off
        // is the batched collapse (see the collapseSignal effect above), which
        // fades and closes every row of the burst at once. The completed look has
        // to be held for that whole wait — dropping it here would show a green
        // tick flicking back to an empty circle on a row that is on its way out,
        // since the store masks a held completion as incomplete (see
        // withHeldCompletions) and the row would render as ordinary work again.
        setAwaitingCollapse(true);
        const savedMealPicks = savedMealPicksRef.current;
        savedMealPicksRef.current = undefined;
        if (outcome?.wholeChain) {
          completeChain(task.id);
        } else {
          completeTask(task.id, {
            ...(deliverableValue !== undefined ? { deliverableValue, deliverableReasoning } : {}),
            ...(logEarly ? { logEarly: true } : {}),
            ...(autoCompletedRef.current ? { autoCompleted: true } : {}),
            ...(missionDoneRef.current ? { missionDone: true } : {}),
            ...(savedMealPicks ? { savedMealPicks } : {}),
            ...outcome,
          });
        }
        endQuotaHold();
        // The row leaves the list via the batched collapse above rather than an
        // onPress, so the parent's expanded-row state is never told to clear —
        // collapse it ourselves or the spotlight overlay is stuck dimmed with
        // no row left to spotlight (same fix as markMissed/skipNextRecurrence).
        if (expandedRef.current) onPress(rowId);
      });
    });
  };

  /**
   * The in-place half of a chain step's completion — everything runCompletion
   * hands off to once it knows chainNextItem is real. Runs entirely off local
   * animated state, ahead of the store: the row fades its current step out,
   * swaps to the next one with the same bounce a fresh completion pops in
   * with, and resets its checkbox to unstarted — all before completeTask ever
   * runs. By the time it does, this row already looks exactly like the
   * successor it's about to become, so the real swap (this task marked
   * completed and filtered out, the new one taking its place) lands with
   * nothing left to animate.
   *
   * completingRef stays true for the whole thing, same as the ordinary path
   * keeps it true through its hold — a re-tap mid-preview is a no-op via
   * handleComplete's own guard, and the unmount cleanup effect still finishes
   * the completion (without this treatment) if the row goes away early.
   */
  const runChainStepTransition = async (
    nextItem: ChainItem,
    deliverableValue: string | null | undefined,
    logEarly: boolean,
  ) => {
    // Same brief hold on the finished step's checkmark the ordinary path
    // gives it before the row starts moving on.
    await new Promise(resolve => setTimeout(resolve, 180));
    await new Promise<void>(resolve => {
      Animated.timing(chainStepAnim, { toValue: 0, duration: 140, useNativeDriver: true }).start(() => resolve());
    });
    // The swap: title and badge start reading as the next step, and the
    // checkbox goes back to unstarted. `task` itself hasn't changed — this is
    // local state standing in for it until completeTask below catches up.
    setInPlaceNextStep({ item: nextItem, index: chainStepIndex + 1 });
    setCompleting(false);
    setQuotaCompleting(false);
    setStreakPreview(null);
    checkScale.setValue(0);
    fillScale.setValue(0);
    // A small ring pulse on the checkbox marks the reset rather than the box
    // just emptying. Not under Reduce Motion, which also brings the next step
    // in with a plain fade below rather than the overshooting spring.
    if (!reduceMotion) {
      Animated.sequence([
        Animated.spring(circleScale, { toValue: 1.15, ...animation.spring.snappy, useNativeDriver: true }),
        Animated.spring(circleScale, { toValue: 1, ...animation.spring.snappy, useNativeDriver: true }),
      ]).start();
    }
    // The spring itself overshoots past 1 — that overshoot, applied directly
    // as the title/badge's own scale, is the "gets slightly bigger" settle.
    // The save waits a fixed span rather than for the spring to report done,
    // which it does only after settling, well after the eye has it as arrived.
    (reduceMotion
      ? Animated.timing(chainStepAnim, { toValue: 1, duration: animation.duration.fast, useNativeDriver: true })
      : Animated.spring(chainStepAnim, { toValue: 1, ...animation.spring.bouncy, useNativeDriver: true })
    ).start();
    await new Promise(resolve => setTimeout(resolve, reduceMotion ? animation.duration.fast : animation.duration.slow));
    completingRef.current = false;
    const deliverableReasoning = pendingReasoningRef.current;
    pendingDeliverableRef.current = undefined;
    pendingReasoningRef.current = undefined;
    completeTask(task.id, {
      ...(deliverableValue !== undefined ? { deliverableValue, deliverableReasoning } : {}),
      ...(logEarly ? { logEarly: true } : {}),
      ...(autoCompletedRef.current ? { autoCompleted: true } : {}),
      ...(missionDoneRef.current ? { missionDone: true } : {}),
      chainStepInPlace: true,
    });
    endQuotaHold();
    if (expandedRef.current) onPress(rowId);
  };

  // The app is completing this task because something the person just did
  // satisfied it (a mood saved, water logged). It plays the same completion a
  // tap does, with the reason under the title, so the row leaves the way any
  // other does and says why. Claimed from the store first: a row nobody claims
  // (off screen) is completed by the store itself, and a pinned task's twin
  // that loses the claim does nothing.
  const autoReason = useTaskStore(s => s.autoComplete[task.id] ?? null);
  useEffect(() => {
    if (autoReason === null || task.completed) return;
    const reason = useTaskStore.getState().claimAutoComplete(task.id);
    if (reason === null) return;
    if (completingRef.current || pacingOutRef.current) {
      // Already being completed by hand: that completion is the one that counts.
      return;
    }
    autoCompletedRef.current = true;
    setAutoNote(reason);
    void runCompletion();
  }, [autoReason]);

  // ==== completing, quota taps, and their undos ====

  // The negative-polarity counterpart to handleComplete: this tap reports the
  // thing the task exists to avoid. Nothing animates out, because the row is
  // staying — the feedback is the shield going red and the streak chip losing
  // its run, both of which are already on screen. A long press takes it back
  // (handleSlipUndo), the same affordance a logged quota unit has.
  const handleSlip = async () => {
    haptics.warning();
    confirmSlip(task, penaltyShieldEnabled, getCurrentDayStart(), () => logSlip(task.id), useRewardStore.getState().slipGuardFor(task, getCurrentDayStart()));
  };

  // A long press on an avoid-task opens the menu of what today allows
  // (negativeHoldNow), anchored where the finger is like the completion menu.
  const handleNegativeHold = (e: { nativeEvent: { pageX: number; pageY: number } }) => {
    const hold = negativeHoldNow(task, getCurrentDayStart());
    if (!hold) return;
    haptics.impactMedium();
    setNegativeMenuHold(hold);
    setNegativeMenuAnchor({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });
    setShowNegativeMenu(true);
  };

  // Mark missed with the completion's own send-off. A row that can't be missed
  // yet (it's showing in Later ahead of its day) keeps going through markMissed,
  // which degrades that to a silent roll forward with nothing to animate.
  const handleMiss = (wholeChain?: boolean) => {
    if (recurrenceNotYetDue || completingRef.current || pacingOutRef.current) {
      markMissed(task.id, wholeChain ? { wholeChain: true } : undefined);
      if (expandedRef.current) onPress(rowId);
      return;
    }
    void runCompletion(undefined, undefined, { missed: true, ...(wholeChain ? { missChain: true } : {}) });
  };

  const handleSomeoneElse = () => {
    void runCompletion(undefined, undefined, { byOther: true });
  };

  // An ordinary completion that writes nothing to the medication or food log.
  const handleCompleteWithoutLogging = () => {
    void runCompletion(undefined, undefined, { skipLogs: true });
  };

  // Every step left in the run, through the row's own send-off. The steps'
  // questions can't be asked for rows that don't exist yet, so completing them
  // unanswered is chosen here rather than assumed.
  const handleCompleteChain = () => {
    const questions = chainQuestionsLeft(task);
    const run = () => void runCompletion(undefined, undefined, { wholeChain: true });
    if (questions === 0) {
      run();
      return;
    }
    Alert.alert(
      questions === 1 ? '1 step asks a question' : `${questions} steps ask a question`,
      questions === 1
        ? 'Completing the whole chain leaves it unanswered.'
        : 'Completing the whole chain leaves them unanswered.',
      [
        { text: 'Complete without answering', onPress: run },
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
      ],
    );
  };

  const handleTemplateLink = () => {
    haptics.tap();
    if (templateLink.kind === 'ready') {
      setShowTemplateRun(true);
      return;
    }
    Alert.alert(
      'Template deleted',
      'The template this task runs was deleted, so there is nothing to run. Remove the link, or open the task to pick another template.',
      [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        { text: 'Open task', onPress: () => onEdit?.(task.id) },
        { text: 'Remove link', style: 'destructive', onPress: () => updateTask(task.id, { templateId: null }) },
      ],
    );
  };

  // Tapping Start (or answering the check-off prompt with "Start it") begins
  // the experiment today and checks this task off. The other tasks that start
  // it are checked off by `startPlannedExperiment`; this row runs its own
  // completion, with its own animation.
  const startLinkedExperiment = async () => {
    const started = startPlannedExperiment(task.experimentId!, { exceptTaskId: task.id });
    if (!started) {
      Alert.alert(
        'Couldn’t start the experiment',
        'It may have been started or deleted on another phone. Open Experiments to check.',
        [
          { text: BUTTON_LABEL.cancel, style: 'cancel' },
          { text: 'Open Experiments', onPress: () => navigateToTabWithBack('Experiments') },
        ],
      );
      return;
    }
    setAutoNote(experimentStartedMessage(started));
    experimentAskedRef.current = true;
    try { await handleComplete(); } finally { experimentAskedRef.current = false; }
  };

  const handleExperimentLink = () => {
    haptics.tap();
    if (experimentLink.kind === 'start') {
      void startLinkedExperiment();
      return;
    }
    if (experimentLink.kind === 'view') {
      resetToExperiment(experimentLink.experiment.id);
      return;
    }
    Alert.alert(
      MISSING_EXPERIMENT_LABEL,
      'The experiment this task starts was deleted, or it is not on this phone (experiments only sync with the health logs). Remove the link, or open the task to keep it.',
      [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        { text: 'Open task', onPress: () => onEdit?.(task.id) },
        { text: 'Remove link', style: 'destructive', onPress: () => updateTask(task.id, { experimentId: null }) },
      ],
    );
  };

  const handleComplete = async () => {
    if (completingRef.current || pacingOutRef.current) return;
    if (completionLocked) {
      // An "every N hours" task (medication, most often) has no calendar grid
      // to knock off schedule — the next dose is always measured from the
      // moment it's actually logged (see taskCompletion.ts's nextDeferUntil),
      // so logging one early costs nothing a fixed-day recurrence would lose.
      // Every other recurring type keeps the plain refusal: completing those
      // early really would generate the next occurrence off today instead of
      // the task's own day.
      if (task.recurrenceType !== 'hours') {
        haptics.error();
        return;
      }
      haptics.tap();
      const minutesEarly = task.deferUntil
        ? Math.max(1, Math.round((new Date(task.deferUntil).getTime() - Date.now()) / 60000))
        : task.recurrenceInterval * 60;
      const confirmed = await new Promise<boolean>(resolve => {
        Alert.alert(
          'Log early?',
          `“${displayTitleFor(task)}” isn’t due for another ${formatDuration(minutesEarly)}.`,
          [
            { text: BUTTON_LABEL.cancel, style: 'cancel', onPress: () => resolve(false) },
            { text: 'Log now', onPress: () => resolve(true) },
          ],
          { cancelable: true, onDismiss: () => resolve(false) },
        );
      });
      if (!confirmed) return;
      logEarlyRef.current = true;
    }
    // "Choose lunch" isn't answered by ticking it — it's answered by putting
    // something in the slot. Picking a meal here rewrites this same row into
    // "Make X"/"Eat X" (see mealSlotDrift), so nothing is completed at all;
    // the tap opens the picker instead of running the ordinary completion.
    if (mealSlotChooseSource) {
      haptics.tap();
      setShowMealPicker(true);
      return;
    }
    // A quiet project's review task isn't answered by ticking it either —
    // completing it that way used to count as a full, silent "reviewed" with
    // nothing actually pulled (see docs/arch/generated-tasks.md). The tap
    // opens the same pull sheet the task's own link button does, which now
    // carries its own Skip for "I looked, there's nothing to bring in".
    if (reviewProjectId) {
      haptics.tap();
      handleOpenLink();
      return;
    }
    // A block offer is paid for a block that ran, so the tap offers to start
    // one. Once the block has run the row reads ready and this falls through to
    // the ordinary completion.
    if (offersBlockStart(task)) {
      await offerBlockStart(task);
      return;
    }
    // A mood, journal, dream or weigh-in task is answered by the entry it asks
    // for. Ticking it before there is one would say it was done when nothing
    // was recorded, so the tap opens the sheet until the row is ready.
    if (recordLog) {
      haptics.tap();
      handleOpenLink(recordLog);
      return;
    }
    // The question comes before the animation, not after it: the row has to
    // still be there to cancel back to. Answering (or explicitly skipping)
    // then runs the ordinary completion, so nothing downstream — the hold, the
    // batched collapse, the recurrence — learns about deliverables at all.
    // The mission comes before everything else the tick asks, question
    // included: the counter is what checks the task off, and once it has
    // counted it calls back in here to carry on from this point.
    // Tomorrow's alarm is checked before the task is: the tick opens the
    // card, and keeping or changing the alarm there comes back through here.
    // A plain check-off never starts the experiment silently: the start day is
    // what its comparison hangs on, so starting is asked, not assumed.
    if (experimentLink.kind === 'start' && !experimentAskedRef.current) {
      haptics.tap();
      Alert.alert(
        'Also start the experiment?',
        `“${experimentLink.experiment.label}” has not started. Starting it begins the comparison today.`,
        [
          { text: BUTTON_LABEL.cancel, style: 'cancel' },
          {
            text: 'Just check off',
            onPress: () => {
              experimentAskedRef.current = true;
              void handleComplete().finally(() => { experimentAskedRef.current = false; });
            },
          },
          { text: 'Start it', onPress: () => { void startLinkedExperiment(); } },
        ],
      );
      return;
    }
    // An alarm already rings tomorrow: its details are on the row, so the tick
    // confirms them. The card opens only to set one. Read the store now, not
    // the row's memo, which doesn't move when the clock passes a ring.
    const alarmRings = alarmLink !== null
      && morningAlarmFor(alarmLink, useAlarmStore.getState().alarms, new Date(), alarmDayReset).ring !== null;
    if (alarmLink && !alarmRings && !task.alarmLinkLeavesOpen && !task.completed && !alarmSettledRef.current) {
      haptics.tap();
      setShowAlarmCard(true);
      return;
    }
    if (hasMission(task) && !task.completed && !missionDoneRef.current) {
      haptics.tap();
      setShowMission(true);
      return;
    }
    if (asksOnComplete) {
      haptics.tap();
      setShowDeliverablePrompt(true);
      return;
    }
    // A completion timer is asked about, not assumed — same "ask before it's
    // scheduled" rule the deliverable prompt above follows, for a task that
    // opted into a reminder a fixed span after completion (see
    // Task.completionTimerMinutes and docs/arch for the iron-pill case this
    // shipped for). The row still completes immediately either way; only the
    // reminder is conditional.
    if (task.completionTimerMinutes) {
      haptics.tap();
      Alert.alert(
        'Set a reminder?',
        `Remind you about “${displayTitleFor(task)}” in ${formatDuration(task.completionTimerMinutes)}?`,
        [
          { text: 'No thanks', style: 'cancel', onPress: () => runCompletion() },
          {
            text: 'Set reminder',
            onPress: () => {
              scheduleCompletionTimer(task);
              // Gives the Live Activity (see src/utils/liveActivity.ts) a
              // start time to render a live countdown from, alongside the
              // notification scheduled above.
              useTaskStore.getState().startCompletionTimer(task.id);
              runCompletion();
            },
          },
        ],
      );
      return;
    }
    // A "Leave for" row with its prep still open asks first; Go back leaves it
    // exactly as it was.
    if (!(await confirmLeaveWithOpenPrep(task, useTaskStore.getState().tasks, useSettingsStore.getState().eventRules))) return;
    await runCompletion();
  };

  // Every change to the count — a tap here, the long-press undo, the shake
  // undo, a fresh occurrence at zero — slides the fill to its new level from
  // this one place, so nothing has to remember to animate it. The completion
  // run-up owns the value while it's playing and is left alone.
  //
  // Keyed on what it last ran for, so effects re-running with nothing changed
  // (the tab hidden and shown again, or the row mounting with the fill already
  // at its level) start no JS-driven animation on every quota row.
  const quotaFillRanFor = useRef(`${isQuota}|${task.progressCount}|${task.targetCount}|${reduceMotion}`);
  useEffect(() => {
    const ranFor = `${isQuota}|${task.progressCount}|${task.targetCount}|${reduceMotion}`;
    if (quotaFillRanFor.current === ranFor) return;
    quotaFillRanFor.current = ranFor;
    if (!isQuota || completingRef.current || pacingOutRef.current) return;
    const level = quotaFraction(task);
    if (reduceMotion) { quotaFill.setValue(level); return; }
    Animated.timing(quotaFill, {
      toValue: level,
      duration: animation.duration.fast,
      useNativeDriver: false,
    }).start();
  }, [isQuota, task.progressCount, task.targetCount, reduceMotion]);

  // One tap on the meter logs one unit. The unit that reaches the target runs
  // the normal completion path instead, so the last glass of the day gets the
  // same pop-hold-and-fade every other completion gets — with the fill running
  // up to the brim in place of the checkmark (and the store hands off to
  // completeTask for the recurrence/streak bookkeeping).
  const handleQuotaTap = async () => {
    if (completingRef.current || pacingOutRef.current) return;
    if (completionLocked) {
      haptics.error();
      return;
    }
    // The kinds that ride the day out skip the auto-complete at target:
    // logging past it just keeps incrementing progressCount like any unit
    // below target, and a sweep completes the task later (see
    // sweepOvershootQuotas and sweepFinishedQuotaRuns in useTaskStore.ts).
    // Kept in step with logQuotaUnit's own guard through the shared
    // predicate — the two used to say this separately, and the store's copy
    // was the one that had lost half of it.
    if (!quotaRidesOutTheDay(task) && task.progressCount + 1 >= task.targetCount!) {
      handleComplete();
      return;
    }
    if (isNew) markTaskSeen(task.id);
    haptics.impactLight();
    circleScale.setValue(1);
    if (!reduceMotion) {
      Animated.sequence([
        Animated.spring(circleScale, { toValue: 1.25, ...animation.spring.snappy, useNativeDriver: true }),
        Animated.spring(circleScale, { toValue: 1, ...animation.spring.snappy, useNativeDriver: true }),
      ]).start();
    }
    // Most units leave the row where it is (it was already behind pace, and one
    // unit didn't catch it up), and those are just the pop — the effect above
    // slides the fill as the count lands.
    //
    // This one puts the task back on pace, so Today is done with it. Letting it
    // go on this tap is what capped a burst at one unit: four glasses drunk at
    // once meant logging one here and the other three from Later, because the
    // row was gone before the second tap. So the store is asked to keep it
    // (holdQuotaOnToday), the chip says when it's due back, and the send-off
    // waits for the tapping to stop — every further tap pushes it out again.
    if (hidesWhenOnPace && (quotaHeldRef.current || quotaLeavesTodayAfterLog(task))) {
      if (!quotaHeldRef.current) {
        quotaHeldRef.current = true;
        setQuotaSettled(true);
        // Before the log, so the row is pinned by the time the pace gate closes
        // on it and it never drops out of visibleTasks between the two.
        holdQuotaOnToday(task.id);
      }
      scheduleQuotaSendOff();
    }
    logQuotaUnit(task.id);
  };

  // A rotation's tap opens the picker instead of logging. Everything the quota
  // tap does — the pop, the hold, the send-off — happens on the way back, once
  // a member has been named; see handleRotationPick.
  const handleRotationTap = async () => {
    if (completingRef.current || pacingOutRef.current) return;
    if (completionLocked) {
      haptics.error();
      return;
    }
    if (isNew) markTaskSeen(task.id);
    if (rotationPlanned) {
      // Today already has an answer; one tap records it. A different one is
      // the chip's job, and the undo bar covers a tap that was wrong.
      await handleRotationPick(rotationPlanned.id);
      return;
    }
    haptics.tap();
    setShowRotationPick(true);
  };

  // A pill on the row is the picker's shortcut: the same guards as the tap
  // above, then the pick itself, with no sheet in between.
  const handleRotationPillTap = async (itemId: string) => {
    if (completingRef.current || pacingOutRef.current) return;
    if (completionLocked) {
      haptics.error();
      return;
    }
    if (isNew) markTaskSeen(task.id);
    await handleRotationPick(itemId);
  };

  // A member that names a workout starts it from its pill. Same guards as the
  // pill's other tap; finishing the session is what logs the member.
  const handleRotationWorkout = async (itemId: string) => {
    if (completingRef.current || pacingOutRef.current) return;
    if (completionLocked) {
      haptics.error();
      return;
    }
    const member = task.rotationItems.find(i => i.id === itemId);
    if (!member) return;
    if (isNew) markTaskSeen(task.id);
    startWorkout(member.workoutProgramId
      ? { programId: member.workoutProgramId, taskId: task.id, perWorkout: true }
      : { routineId: member.workoutRoutineId, taskId: task.id, perWorkout: true });
  };

  const handleRotationPick = async (itemId: string) => {
    setShowRotationPick(false);
    if (completingRef.current || pacingOutRef.current) return;
    // Recorded before anything animates, so the pick is in the ledger whichever
    // branch runs — and so the closing one closes over a complete week rather
    // than over four fifths of it.
    // A pick that closes the week puts the row at target, which takes it off
    // Today the instant the store updates, a beat before the completion's own
    // hold exists: the row vanished, came back, then played the send-off. So
    // the hold goes on first and completeTask gives it back.
    const countAfter = rotationCountAfterPick(task, itemId, new Date(), rotationDayStart, weekStartsOn);
    if (countAfter !== null && countAfter >= task.targetCount!) {
      quotaHeldRef.current = true;
      holdQuotaOnToday(task.id);
    }
    const covered = recordRotationPick(task.id, itemId);
    if (covered) {
      // The set is covered, so this is a completion: hand off to the same path
      // the last unit of a quota takes, meter topping out and all. The store's
      // own logRotationUnit would complete too, which is why the row calls the
      // recorder rather than it.
      handleComplete();
      return;
    }
    haptics.impactLight();
    circleScale.setValue(1);
    if (!reduceMotion) {
      Animated.sequence([
        Animated.spring(circleScale, { toValue: 1.25, ...animation.spring.snappy, useNativeDriver: true }),
        Animated.spring(circleScale, { toValue: 1, ...animation.spring.snappy, useNativeDriver: true }),
      ]).start();
    }
    // The same linger a quota unit gets, and the reason the user asked for it:
    // a pick that puts the row back on pace would otherwise take it off Today
    // before a second podcast could be logged. Holding it means the second tap
    // is right there, and the send-off waits for the tapping to stop.
    if (hidesWhenOnPace && (quotaHeldRef.current || quotaLeavesTodayAfterLog(task))) {
      if (!quotaHeldRef.current) {
        quotaHeldRef.current = true;
        setQuotaSettled(true);
        holdQuotaOnToday(task.id);
      }
      scheduleQuotaSendOff();
    }
    setLastAction({
      label: 'Logged',
      undo: () => unlogRotationUnit(task.id),
      redo: () => useTaskStore.getState().logRotationUnit(task.id, itemId),
    });
  };

  // Pushed out by every tap; when it finally lapses the row plays the beats a
  // completion gets — hold, fade, collapse — minus the green, because nothing
  // was finished.
  const scheduleQuotaSendOff = () => {
    if (quotaSendOffRef.current) clearTimeout(quotaSendOffRef.current);
    quotaSendOffRef.current = setTimeout(() => runQuotaSendOff(), QUOTA_LINGER_MS);
  };

  // Giving the hold back is what actually takes the row off Today, so nothing
  // else may call it while the send-off is still playing.
  const endQuotaHold = () => {
    if (quotaSendOffRef.current) {
      clearTimeout(quotaSendOffRef.current);
      quotaSendOffRef.current = null;
    }
    if (!quotaHeldRef.current) return;
    quotaHeldRef.current = false;
    setQuotaSettled(false);
    releaseQuotaHold(task.id);
  };

  const runQuotaSendOff = () => {
    quotaSendOffRef.current = null;
    // Read through the store rather than the render's `task`: the whole point
    // of the window is that the count changed during it. A row that's due again
    // by now — the long-press undo took a unit back, or enough of the day
    // passed that the next one fell due — isn't going anywhere, so it just
    // gives the hold back and stays put instead of fading in place.
    const current = taskById(useTaskStore.getState().tasks, task.id);
    if (!current || current.completed || isTaskVisible(current)) {
      endQuotaHold();
      return;
    }
    pacingOutRef.current = true;
    setPacingOut(true);
    Animated.sequence([
      Animated.delay(90),
      Animated.timing(rowOpacity, { toValue: 0, duration: 180, useNativeDriver: true }),
    ]).start(({ finished }) => {
      if (!finished) return;
      collapseStartedRef.current = true;
      collapseFadeOnly.value = reduceMotion ? 1 : 0;
      collapseProgress.value = withTiming(
        0,
        { duration: animation.duration.normal, easing: Easing.inOut(Easing.cubic) },
        done => {
          if (done) runOnJS(finishPacingOut)();
        },
      );
    });
  };

  // Releases the hold, then puts the row back on the next frame in case it's
  // still here — releasing only removes it if it's still on pace, and the check
  // above ran a beat earlier. The restore is a no-op when the row does leave
  // (it's unmounted by then); without it, that one row would sit invisible and
  // zero-height until the screen remounted.
  const finishPacingOut = () => {
    endQuotaHold();
    requestAnimationFrame(() => {
      pacingOutRef.current = false;
      setPacingOut(false);
      rowOpacity.setValue(1);
      // Same reason the completion recovery remounts: this collapse committed a
      // height, and winding collapseProgress back doesn't take it off again.
      if (collapseStartedRef.current) setCollapseGeneration(g => g + 1);
      collapseStartedRef.current = false;
      collapseProgress.value = 1;
    });
  };

  // The long-press undo takes a unit back off, which puts the task behind pace
  // and makes it Today's again — so the row isn't leaving any more. Drop the
  // hold on the spot rather than letting the chip keep promising to be back at
  // a time that has stopped meaning anything until the timer catches up.
  useEffect(() => {
    if (!quotaHeldRef.current || pacingOutRef.current || completingRef.current) return;
    if (isTaskVisible(task)) endQuotaHold();
  }, [task]);

  // A row that goes away mid-window — screen change, filter, a bulk action —
  // has to hand the hold back itself, since the release it was going to get is
  // wired to an animation that will never run now.
  useEffect(() => () => {
    if (quotaSendOffRef.current) clearTimeout(quotaSendOffRef.current);
    if (quotaHeldRef.current) useTaskStore.getState().releaseQuotaHold(task.id);
  }, [task.id]);

  // "Take one off" in the long-press menu, for the mis-tap — the shake-to-undo
  // path covers it too, but the meter is tapped often enough to want a local
  // undo. The menu is the confirmation: a long press is easy to do by accident,
  // but choosing a row in the card is not.
  const handleQuotaUndo = () => {
    if (task.progressCount === 0) return;
    // A rotation's count and its ledger have to move together — decrementing
    // through the quota path would leave the ledger holding a pick the count
    // no longer knows about, and "the count is how many distinct members the
    // ledger holds" is the invariant everything downstream reads.
    if (isRotation) unlogRotationUnit(task.id);
    else unlogQuotaUnit(task.id);
  };

  // Widget checkbox taps queue a completion and open the app (see
  // useWidgetCompletionStore) rather than completing the task directly, so
  // that when Today mounts with this task still incomplete, the user sees
  // the same pop-checkmark-and-fade animation a real tap gets instead of the
  // row just silently vanishing.
  //
  // **A tap made somewhere else is this row's own tap, so it dispatches the way
  // the checkbox's onPress does** (rotation → pick, target → one unit, else
  // complete), never straight to handleComplete. The widget and a Live Activity
  // both arrive here, and a handleComplete shortcut finishes a daily target's
  // every remaining unit on one tap. The same split in the paths that can't
  // reach a row goes through completionTapFor (TodayScreen's widget drain,
  // widgetQuietTaps.ts).
  useEffect(() => {
    if (!autoComplete) return;
    if (claimAutoComplete && !claimAutoComplete(task.id)) return;
    if (isRotation) handleRotationTap();
    else if (showQuotaMeter) handleQuotaTap();
    else handleComplete();
  }, [autoComplete]);

  // Takes back the beats handleComplete played, and nothing else — no store
  // calls — so both the in-flight cancel below and the after-the-fact recovery
  // above can put the row back the same way.
  const restoreFromCompletion = (current: Task) => {
    completeAnimRef.current?.stop();
    completeAnimRef.current = null;
    completingRef.current = false;
    pendingDeliverableRef.current = undefined;
    pendingReasoningRef.current = undefined;
    pendingOutcomeRef.current = undefined;
    // Played backwards (the check fades, the gold drains back to the centre,
    // the strike leaves) unless the row already collapsed, in which case it's
    // remounting below and there's nothing on screen to unwind.
    const remounting = collapseStartedRef.current;
    checkScale.stopAnimation();
    fillScale.stopAnimation();
    if (remounting || reduceMotion) {
      checkScale.setValue(0);
      fillScale.setValue(0);
    } else {
      setUnwinding(true);
      Animated.parallel([
        Animated.timing(checkScale, { toValue: 0, duration: animation.duration.fast, useNativeDriver: true }),
        Animated.timing(fillScale, { toValue: 0, duration: animation.duration.fast, useNativeDriver: true }),
      ]).start(() => setUnwinding(false));
    }
    circleScale.setValue(1);
    circleShake.stopAnimation();
    circleShake.setValue(0);
    rowOpacity.setValue(1);
    // setValue stops the run-up mid-rise, so the meter drops back to the level
    // the store still has it at — the last unit was never logged.
    quotaFill.setValue(quotaFraction(current));
    quotaDone.setValue(0);
    setQuotaCompleting(false);
    setQuotaToppedOut(false);
    setCompleting(false);
    setStreakPreview(null);
    setAwaitingCollapse(false);
    autoCompletedRef.current = false;
    setAutoNote(null);
    // Only when a collapse actually committed a height and an opacity —
    // cancelling in flight (the path below), or an undo that beats the batch to
    // the row, never gets that far and shouldn't pay for a remount. The remount
    // is animated, so the row opens back up and fades in rather than snapping
    // in at full height.
    if (remounting) {
      animateLayout();
      setCollapseGeneration(g => g + 1);
    }
    collapseStartedRef.current = false;
    collapseProgress.value = 1;
  };

  const handleUndoComplete = async () => {
    // Stopped before the await, not inside restoreFromCompletion: the
    // sequence's own callback is otherwise free to land during it and complete
    // the task after all.
    completeAnimRef.current?.stop();
    completeAnimRef.current = null;
    completingRef.current = false;
    pendingDeliverableRef.current = undefined;
    pendingReasoningRef.current = undefined;
    pendingOutcomeRef.current = undefined;
    // Nothing was completed, so the batch shouldn't keep waiting on this row.
    cancelCompletionAnimation(task.id);
    haptics.tap();
    restoreFromCompletion(task);
  };

  // The counterpart for a row that mounted already completed (or whose
  // completion animation already handed off to the store — see the
  // `completingRef` check at the tap site): there's no local animation left
  // to cancel, so the only way back is the real store undo, the same one
  // Logbook's checkbox uses.
  const handleUncompletePersisted = () => {
    haptics.tap();
    reopenWithExplanation(task.id);
  };

  // ==== inline title and subtask editing ====
  const handleTitleTap = () => {
    if (selectionMode) { selectFromRow(); return; }
    setTitleEdit(task.title);
    skipTitleSaveRef.current = false;
    setIsEditingTitle(true);
  };

  const saveTitle = () => {
    setIsEditingTitle(false);
    if (skipTitleSaveRef.current) return;
    const trimmed = titleEdit.trim();
    if (trimmed && trimmed !== task.title) {
      updateTask(task.id, { title: trimmed });
      setRenameOffer(trimmed);
    }
  };

  const applyTitleOffer = () => {
    if (!activeTitleOffer) return;
    haptics.success();
    animateLayout();
    skipTitleSaveRef.current = true;
    if (activeTitleOffer.kind === 'schedule') {
      // The same fields a confirmed list line sets, including a "remind me …
      // at 4pm" reminder and the further dates of "on the 10th and the 15th".
      const { text, pending } = confirmLineSuggestion(
        { kind: 'schedule', parsed: activeTitleOffer.parsed },
        NO_LINE_PENDING,
        useSettingsStore.getState().dayResetTime,
      );
      const { draft, seriesDates } = linePendingFields(pending);
      updateTask(task.id, { ...draft, title: text.trim() });
      if (seriesDates) useTaskStore.getState().applyTaskDates(task.id, seriesDates);
    } else {
      const { category, tags, cleanTitle } = activeTitleOffer.parsed;
      updateTask(task.id, {
        title: cleanTitle.trim(),
        ...(category ? { category } : {}),
        ...(tags.length > 0 ? { tags: [...new Set([...task.tags, ...tags])] } : {}),
      });
    }
    setIsEditingTitle(false);
    setRenameOffer(null);
    Keyboard.dismiss();
  };

  const dismissTitleOffer = () => {
    if (!activeTitleOffer) return;
    haptics.tap();
    animateLayout();
    setDismissedOffer(activeTitleOffer.key);
  };

  const handleSubtaskTitleTap = (sub: Task) => {
    setSubtaskTitleEdit(sub.title);
    setEditingSubtaskId(sub.id);
  };

  const saveSubtaskTitle = (sub: Task) => {
    setEditingSubtaskId(null);
    const trimmed = subtaskTitleEdit.trim();
    if (trimmed && trimmed !== sub.title) {
      updateTask(sub.id, { title: trimmed });
    }
  };

  // Enter on a subtask you're renaming saves it and hands focus straight to
  // the always-visible "Add subtask" field, so a run of edits down the list
  // can end in adding one more without an extra tap to get there.
  const saveSubtaskTitleAndFocusAdd = (sub: Task) => {
    saveSubtaskTitle(sub);
    newSubtaskInputRef.current?.focus();
  };

  // Mirrors the editor's own always-visible "Add subtask" field — appends,
  // clears, and leaves the keyboard up so a burst of entries doesn't drop it
  // between taps. Fires from both submit and blur, so a title typed then
  // dismissed without pressing return isn't lost; the trimmed-empty guard
  // makes the inevitable double-fire (submit blurs the field too) a no-op.
  const commitNewSubtask = () => {
    const trimmed = newSubtaskTitle.trim();
    setNewSubtaskTitle('');
    if (!trimmed) return;
    // The new subtask fades in and the field below moves down to make room,
    // rather than both jumping.
    animateLayout();
    addSubtask(task.id, trimmed);
  };

  // Whether the meta row has anything to show besides the deadline and the notes
  // marker. The notes icon alone is a bare glyph, so it never takes a line
  // of its own (see `notesStayInTitle`).
  const penaltyLabel = penaltyChipLabel(task, penaltyShieldEnabled);
  const fromWanderment = isWandermentLink(task.linkUrl);
  const hasOtherMeta = (task.generatedKind != null && !nutrientRow) || logChips.length > 0 || mealChoice !== null || penaltyLabel !== null || morning !== null || isQuota || supplyLabel !== null || timed || healthLabel !== null || mealSlot !== null || plannedMeals !== undefined || quietDays !== null || missingCount !== null || eventTaskContext !== null || onCallSwap !== null || windowActive || windowExpired || (showStreakChip && !nutrientRow) || isDrifting || bountyCoins > 0 || guardTitle !== null || waitingCount > 0 || !!blockerTitle || notNeeded || !!waitingPersonName || autoScheduled || scheduledIso !== null || lateLabel !== null || weatherWaitText !== null || slotInText !== null || reminderTimeLabel !== null || (travelNote !== null && travelOptions.length === 0) || frankiMinutes !== null || recordmendationsFrom !== null || recordmendationsGroup !== null || travelDisruption !== null || leavePrep !== null || hoursUnlockTime !== null || !!task.followUpTaskSourceTitle || (showGroup && groupTitle) || !!chainName || (showProject && projectTitle) || (showCategory && task.category) || subtaskCount > 0 || task.generatedKind === 'calendarReview' || task.generatedKind === 'eventDetails' || placeReminderLabel !== null || fromWanderment;
  // A task the app wrote by itself says so in words on its row. Only a small
  // sparkle inside the expanded panel did, so a "Review tomorrow's calendar"
  // looked hand-made. Not on the nutrient rows, which are a different shape.
  const showAuto = task.generatedKind != null && !nutrientRow;
  const hasDeadline = deadlineDays !== null && !nutrientRow;
  // The comparison strip runs the full width of the card under the row's
  // content, not inside the narrow content column beside the action buttons.
  const showTravelStrip = travelFold && travelOpen;
  // The open card draws leave and arrive as a timeline, so the two chips above it step aside.
  const travelTimeline = travelFold && travelOpen && travelArrival !== null && reminderTimeLabel !== null;
  const notesStayInTitle = markersOnMeta && (hasNotes || hasAttachments) && !hasOtherMeta && !hasDeadline;

  // On the row itself, closed or open, everywhere pinning applies (the owner's
  // choice, 29 December 2026, over the open row only and over stacks only,
  // which both saved title width and read as pinning having gone).
  const canShowPin = showActions && showPin && canPinTask(task) && !pinWaiting;
  const pinShown = pinOverride ?? pinLit;
  const handlePinPress = () => {
    haptics.tap();
    setPinOverride(!(pinOverride ?? pinLit));
    pinWritesPending.current += 1;
    // A frame later, so the glyph commits and paints before the
    // screen-wide render the write causes. animateLayout goes with the
    // write, since it applies to the next layout pass and would
    // otherwise be spent on the glyph's own commit.
    requestAnimationFrame(() => {
      animateLayout();
      togglePin(task.id);
      pinWritesPending.current -= 1;
      if (pinWritesPending.current === 0) setPinOverride(null);
    });
  };
  const pinButton = (
    <HoverTouchable
      activeOpacity={interaction.activeOpacity}
      onPress={handlePinPress}
      hitSlop={8}
      style={styles.mapBtn}
      accessibilityRole="button"
      accessibilityState={{ selected: pinShown }}
      accessibilityLabel={pinShown ? `Unpin ${task.title}` : `Pin ${task.title}`}
    >
      <PinIcon
        filled={pinShown}
        size={iconSize.md}
        color={pinShown ? colors.orangeText : colors.textSecondary}
      />
    </HoverTouchable>
  );

  // The calendar and directions buttons.
  const trailingActions = (
    <>
    {!selectionMode && showActions && canOpenTravelEvent && (
      <HoverTouchable
        activeOpacity={interaction.activeOpacity}
        onPress={handleOpenTravelEvent}
        hitSlop={8}
        style={styles.mapBtn}
        accessibilityRole="button"
        accessibilityLabel={`Open the calendar event for ${task.title}`}
      >
        <Ionicons name="calendar-outline" size={iconSize.md} color={colors.text} />
      </HoverTouchable>
    )}

    {!selectionMode && showActions && mapsUrl && (
      <HoverTouchable
        activeOpacity={interaction.activeOpacity}
        onPress={handleDirections}
        hitSlop={8}
        style={styles.mapBtn}
        accessibilityRole="button"
        accessibilityLabel={`Get directions to ${task.location} for ${task.title}`}
      >
        <Ionicons name="navigate-outline" size={iconSize.md} color={colors.text} />
      </HoverTouchable>
    )}

    </>
  );

  // ==== the title and the line under it ====
  // Named so the compact row (`compact`, Today as a list on a Mac) can set the
  // two side by side; everywhere else the line sits under the title as always.
  // The line is one line there and gives way to the title, which wraps.
  const compactLine = compact && !expanded && !nutrientRow && !isEditingTitle;
  const titleBlock = nutrientRow ? (
    <NutrientTaskBar task={task} streak={showStreakChip ? shownStreak : null} streakColor={streakColor} done={completing} />
  ) : isEditingTitle ? (
    <TextField
      ref={titleInputRef}
      style={styles.titleInput}
      value={titleEdit}
      onChangeText={setTitleEdit}
      onBlur={saveTitle}
      onSubmitEditing={() => {
        // In iPhone Mirroring, Return takes the pill on show rather
        // than saving the raw text, so a hardware keyboard needn't reach
        // for the pointer. Taking it saves the cleaned title too.
        if (mirroringMode && activeTitleOffer) applyTitleOffer();
        else saveTitle();
        if (listRow) onSubmitLine?.(task.id);
      }}
      returnKeyType={listRow && onSubmitLine ? 'next' : 'done'}
      maxLength={TITLE_MAX_LENGTH}
      blurOnSubmit
      autoFocus
      // A list line can be a long question for the doctor, and a
      // one-line field scrolls it out of sight while it's edited.
      multiline={listRow}
    />
  ) : (
    <View style={styles.titleRow}>
      {isNew && <View style={styles.newDot} />}
      {expanded && !notice ? (
        // Only tappable for edit when already expanded — avoids intercepting expand taps.
        // A notice is never renameable: its title is the question the
        // generator asks, and the next sweep writes the same one again.
        // Editing always edits the task's own title, not the chain step's
        // (handleTitleTap/saveTitle), even though the displayed text here
        // is the step's while one is active — matching the collapsed row.
        <TouchableOpacity style={styles.titleFlex} onPress={handleTitleTap} activeOpacity={interaction.activeOpacity} hitSlop={8}>
          {/* Same crossfade wrapper as the collapsed row below — see
              chainStepOpacity/chainStepAnim's own comment. A no-op the
              rest of the time: chainStepAnim rests at 1. */}
          <Animated.View style={{ opacity: chainStepOpacity, transform: reduceMotion ? [] : [{ scale: chainStepAnim }] }}>
            <StrikeReveal
              struck={completing}
              animate={titleStrikeAnimates}
              struckCopy={
                <HighlightedText
                  text={displayTitle}
                  ranges={titleMentionRanges}
                  style={[styles.title, styles.titleDone]}
                  highlightStyle={[styles.titleMention, styles.titleDone]}
                  numberOfLines={listRow ? undefined : 2}
                  trailing={markersFit || notesStayInTitle ? markerNodes : null}
                />
              }
            >
              <HighlightedText
                text={displayTitle}
                ranges={titleMentionRanges}
                style={[styles.title, heldBackDim && styles.titleHeldBack]}
                highlightStyle={styles.titleMention}
                // Open, a list line shows all of itself: the editor was
                // otherwise the only place a long question could be read.
                numberOfLines={listRow ? undefined : 2}
                trailing={markersFit || notesStayInTitle ? markerNodes : null}
              />
            </StrikeReveal>
          </Animated.View>
        </TouchableOpacity>
      ) : (
        <Animated.View style={[styles.titleFlex, { opacity: chainStepOpacity, transform: reduceMotion ? [] : [{ scale: chainStepAnim }] }]}>
          {/* Struck through as it's checked off: see StrikeReveal. The
              copy is the same title with the same props, so it lies
              exactly over the original. */}
          <StrikeReveal
            struck={completing}
            animate={titleStrikeAnimates}
            struckCopy={
              <HighlightedText
                text={displayTitle}
                ranges={titleMentionRanges}
                style={[styles.title, styles.titleDone]}
                highlightStyle={[styles.titleMention, styles.titleDone]}
                numberOfLines={2}
                ellipsizeMode="tail"
                trailing={markersFit || notesStayInTitle ? markerNodes : null}
              />
            }
          >
            <HighlightedText
              text={displayTitle}
              ranges={titleMentionRanges}
              style={[styles.title, heldBackDim && styles.titleHeldBack]}
              highlightStyle={styles.titleMention}
              numberOfLines={2}
              ellipsizeMode="tail"
              trailing={markersFit || notesStayInTitle ? markerNodes : null}
            />
          </StrikeReveal>
        </Animated.View>
      )}
    </View>
  );

  const metaBlock = (markersOnMeta || hasOtherMeta || hasDeadline) ? (
    <View style={[styles.metaRow, compactLine && styles.metaRowCompact]}>
      {/* First on the line: it is what the line is read for. */}
      {hasDeadline && (
        <Text
          style={[styles.deadlineLabel, { color: deadlineColor }]}
          numberOfLines={1}
          accessibilityLabel={capitalize(spokenDeadline)}
        >
          {describeDeadline(task.deadline!, task.deadlineTime)}
        </Text>
      )}
      {showAuto && (
        <View style={styles.metaChip} accessible accessibilityLabel="Added automatically">
          <Ionicons name="sparkles-outline" size={iconSize.xs} color={colors.textSecondary} />
          <Text style={styles.scheduledLabel} numberOfLines={1}>Auto</Text>
        </View>
      )}
      {fromWanderment && (
        <View style={styles.metaChip} accessible accessibilityLabel="From Wanderment">
          <Ionicons name="open-outline" size={iconSize.xs} color={colors.textSecondary} />
          <Text style={styles.scheduledLabel} numberOfLines={1}>Wanderment</Text>
        </View>
      )}
      {morning && (
        <PressableScale
          style={[styles.alarmChip, !morning.ring && styles.alarmChipNone]}
          onPress={() => { haptics.tap(); setShowAlarmCard(true); }}
          disabled={selectionMode}
          accessibilityLabel={morning.ring
            ? `Tomorrow’s alarm, ${morningChipLabel(morning, at => formatTimeOfDay(at, use24HourTime))}, ${morningDetails?.countdown ?? ''}`
            : `${morningChipLabel(morning, at => formatTimeOfDay(at, use24HourTime))}. Set one`}
        >
          <Ionicons name="alarm-outline" size={iconSize.xs} color={morning.ring ? colors.accentText : colors.warningText} />
          <Text style={[styles.alarmChipText, !morning.ring && styles.alarmChipTextNone]} numberOfLines={1}>
            {morningChipLabel(morning, at => formatTimeOfDay(at, use24HourTime))}
          </Text>
          {morningDetails && (
            <Text style={styles.alarmChipCountdown} numberOfLines={1}>{morningDetails.countdown}</Text>
          )}
        </PressableScale>
      )}
      {/* One chip per fact, so each wraps as a whole unit instead of the
          row breaking mid-phrase (CLAUDE.md, "One fact per line"). */}
      {morningDetails && (
        <View style={styles.metaChip} accessibilityLabel={`Repeats: ${morningDetails.repeat}`}>
          <Ionicons name="repeat" size={iconSize.xs} color={colors.textSecondary} />
          <Text style={styles.subtaskBadgeText} numberOfLines={1}>{morningDetails.repeat}</Text>
        </View>
      )}
      {morningDetails?.usualTime && (
        <View style={styles.metaChip} accessibilityLabel={`Usually ${morningDetails.usualTime}`}>
          <Ionicons name="time-outline" size={iconSize.xs} color={colors.textSecondary} />
          <Text style={styles.subtaskBadgeText} numberOfLines={1}>Usually {morningDetails.usualTime}</Text>
        </View>
      )}
      {morningDetails?.mission && (
        <View style={styles.metaChip} accessibilityLabel={`Mission: ${morningDetails.mission}`}>
          <Ionicons name="barbell-outline" size={iconSize.xs} color={colors.textSecondary} />
          <Text style={styles.subtaskBadgeText} numberOfLines={1}>{morningDetails.mission}</Text>
        </View>
      )}
      {morningDetails?.sound && (
        <View style={styles.metaChip} accessibilityLabel={`Sound: ${morningDetails.sound}`}>
          <Ionicons name="volume-high-outline" size={iconSize.xs} color={colors.textSecondary} />
          <Text style={styles.subtaskBadgeText} numberOfLines={1}>{morningDetails.sound}</Text>
        </View>
      )}
      {markersOnMeta && hasNotes && !notesStayInTitle && (
        <View style={styles.metaChip} accessibilityLabel="Has notes">
          <Ionicons name="document-text-outline" size={iconSize.xs} color={colors.textSecondary} />
        </View>
      )}
      {markersOnMeta && hasAttachments && !notesStayInTitle && (
        <View style={styles.metaChip} accessibilityLabel="Has attachments">
          <Ionicons name="attach" size={iconSize.xs} color={colors.textSecondary} />
        </View>
      )}
      {showCategory && task.category && (
        onOpenCategory ? (
          <PressableScale
            style={styles.metaChip}
            onPress={() => onOpenCategory(task.category!)}
            accessibilityLabel={`Open category ${task.category}`}
          >
            <Text style={styles.categoryLabel} numberOfLines={1}>
              <CategoryName name={task.category} />
            </Text>
          </PressableScale>
        ) : (
          <View style={styles.metaChip}>
            <Text style={styles.categoryLabel} numberOfLines={1}>
              <CategoryName name={task.category} />
            </Text>
          </View>
        )
      )}
      {showProject && projectTitle && (
        onOpenProject ? (
          <PressableScale
            style={styles.metaChip}
            onPress={() => onOpenProject(task.projectId!)}
            accessibilityLabel={`Open project ${projectTitle}`}
          >
            <Ionicons name="briefcase-outline" size={iconSize.xs} color={colors.textSecondary} />
            <Text style={styles.projectLabel} numberOfLines={1}>{projectTitle}</Text>
          </PressableScale>
        ) : (
          <View style={styles.metaChip}>
            <Ionicons name="briefcase-outline" size={iconSize.xs} color={colors.textSecondary} />
            <Text style={styles.projectLabel} numberOfLines={1}>{projectTitle}</Text>
          </View>
        )
      )}
      {showGroup && groupTitle && (
        <View style={styles.metaChip}>
          <Ionicons name="layers-outline" size={iconSize.xs} color={colors.textSecondary} />
          <Text style={styles.groupLabel} numberOfLines={1}>{groupTitle}</Text>
        </View>
      )}
      {/* The chain's own name. The row's title is the current step, so
          without this the task you typed ("Write Sam a postcard") only
          showed up once the row was expanded. */}
      {!!chainName && (
        <View style={styles.metaChip} accessibilityLabel={`Chain: ${chainName}`}>
          <Ionicons name="git-commit-outline" size={iconSize.xs} color={colors.textSecondary} />
          <Text style={styles.projectLabel} numberOfLines={1}>{chainName}</Text>
        </View>
      )}
      {isQuota && (
        <View style={styles.metaChip}>
          <Ionicons name="speedometer-outline" size={iconSize.xs} color={colors.accent} />
          {/* The count rolls as a unit lands. */}
          <AnimatedNumber
            text={quotaProgress}
            value={quotaLogged}
            style={[styles.quotaLabel, rotationTight && styles.rotationTight]}
          />
        </View>
      )}
      {isQuota && !!quotaReturnAt && (
        <Text style={styles.quotaLabel} numberOfLines={1}>{`Next ${quotaReturnAt}`}</Text>
      )}
      {rotationPlanned !== null && (
        <HoverTouchable
          style={styles.metaChip}
          activeOpacity={interaction.activeOpacity}
          onPress={() => setShowRotationPick(true)}
          accessibilityRole="button"
          accessibilityLabel={`Planned for today: ${rotationPlanned.title}. Open to change it.`}
        >
          <Ionicons name="flag" size={iconSize.xs} color={colors.accent} />
          <Text style={styles.quotaLabel} numberOfLines={1}>Today: {rotationPlanned.title}</Text>
        </HoverTouchable>
      )}
      {rotationLast !== null && (
        // Its own chip, so a long member name truncates itself rather
        // than the count beside it, and so it still shows once the set
        // is covered.
        <View style={styles.metaChip}>
          <Text style={styles.quotaLabel} numberOfLines={1}>{rotationLast}</Text>
        </View>
      )}
      {subtaskCount > 0 && (
        <View
          style={styles.metaChip}
          accessibilityLabel={`${subtaskDoneCount} of ${subtaskCount} subtasks done`}
        >
          <Ionicons name="list-outline" size={iconSize.xs} color={colors.textSecondary} />
          <AnimatedNumber text={`${subtaskDoneCount}/${subtaskCount}`} value={subtaskDoneCount} style={styles.subtaskBadgeText} />
        </View>
      )}
      {task.generatedKind === 'calendarReview' && (
        // The row's only sign that it opens: the panel holds the events
        // themselves, and a bare checkbox gives no hint of that. Shown
        // at zero too, since the panel still carries "Sync now".
        <View
          style={styles.metaChip}
          accessibilityLabel={`${calendarReviewEvents.length === 0 ? 'No events' : `${calendarReviewEvents.length} ${calendarReviewEvents.length === 1 ? 'event' : 'events'}`}, tap to expand`}
        >
          <Ionicons name="calendar-outline" size={iconSize.xs} color={colors.textSecondary} />
          <Text style={styles.subtaskBadgeText} numberOfLines={1}>
            {calendarReviewEvents.length === 0
              ? 'No events'
              : `${calendarReviewEvents.length} ${calendarReviewEvents.length === 1 ? 'event' : 'events'}`}
          </Text>
          <RotatingChevron open={expanded} size={iconSize.xs} color={colors.textSecondary} />
        </View>
      )}
      {task.generatedKind === 'eventDetails' && (
        // calendarReview's chip, for its reason: the panel is the task.
        <View style={styles.metaChip} accessibilityLabel="Events to add details to, tap to expand">
          <Ionicons name="calendar-outline" size={iconSize.xs} color={colors.textSecondary} />
          <EventDetailsCount style={styles.subtaskBadgeText} />
          <RotatingChevron open={expanded} size={iconSize.xs} color={colors.textSecondary} />
        </View>
      )}
      {supplyLabel !== null && (
        <View
          style={styles.metaChip}
          accessibilityLabel={supplyLabel}
        >
          <Ionicons
            name={supplyOut ? 'cube' : 'cube-outline'}
            size={iconSize.xs}
            color={supplyOut ? colors.red : supplyLow ? colors.orangeText : colors.textSecondary}
          />
          <Text
            style={[
              styles.supplyLabel,
              supplyLow && styles.supplyLabelLow,
              supplyOut && styles.supplyLabelOut,
            ]}
            numberOfLines={1}
          >
            {supplyLabel}
          </Text>
        </View>
      )}
      {onOrderLabel !== null && (
        <TouchableOpacity
          style={styles.metaChip}
          activeOpacity={interaction.activeOpacity}
          onPress={confirmArrived}
          accessibilityRole="button"
          accessibilityLabel={`${onOrderLabel}. Tap to mark as arrived`}
        >
          <Ionicons name="cube-outline" size={iconSize.xs} color={colors.textSecondary} />
          <Text style={styles.subtaskBadgeText} numberOfLines={1}>{onOrderLabel}</Text>
        </TouchableOpacity>
      )}
      {penaltyLabel !== null && (
        <View style={styles.metaChip} accessibilityLabel={penaltyLabel}>
          <Ionicons name="lock-closed-outline" size={iconSize.xs} color={colors.textSecondary} />
          <Text style={styles.subtaskBadgeText} numberOfLines={1}>{penaltyLabel}</Text>
        </View>
      )}
      {timed && (
        <View
          style={styles.metaChip}
          accessibilityLabel={
            timerReady
              ? (isQuota ? 'Timer done, ready to log' : 'Timer done, ready to complete')
              : timerRunning
                ? `${formatStopwatch(remainingSeconds)} left${liveSegment ? `, on ${liveSegment.title}` : ''}`
                : timerPaused
                  ? `Timer paused, ${formatStopwatch(remainingSeconds)} left${liveSegment ? `, on ${liveSegment.title}` : ''}`
                  : `Timed, ${formatDuration(task.timedMinutes!)}${liveSegment ? `, starting with ${liveSegment.title}` : ''}`
          }
        >
          <Ionicons
            name={timerReady ? 'checkmark-circle' : timerPaused ? 'pause' : timerRunning ? 'timer' : 'timer-outline'}
            size={iconSize.xs}
            color={timerReady ? colors.green : timerRunning ? colors.accent : colors.textSecondary}
          />
          <Text
            style={[
              styles.countdownLabel,
              timerReady && styles.countdownLabelReady,
              !timerReady && timerRunning && styles.countdownLabelRunning,
            ]}
            numberOfLines={1}
          >
            {timerReady
              ? 'Ready'
              : timerRunning || timerPaused
                ? formatStopwatch(remainingSeconds)
                : formatDuration(task.timedMinutes!)}
          </Text>
          {/* Which stretch of the run you're on. It's on the collapsed row
              rather than only in the panel below because that's the whole
              use for apportioning one — knowing to move on to the new
              piece is no help if it takes a tap to find out. */}
          {liveSegment && !timerReady && (
            <Text style={styles.countdownSegment} numberOfLines={1}>
              {liveSegment.title}
            </Text>
          )}
        </View>
      )}
      {/* A health target's progress, read from Apple Health. Green at the
          target is the same "ready" the timer's chip uses, and it means
          the same thing: you can tick this now, not that anything has
          been ticked. Absent entirely when there is no reading — a
          "0 / 8,000" would be the figure somebody who refused the read
          would see, and it would be this app telling them they had
          walked nowhere. */}
      {healthLabel !== null && (
        <View
          style={styles.metaChip}
          accessibilityLabel={healthReady
            ? `${healthLabel}, target reached, ready to complete`
            : healthLabel}
        >
          <Ionicons
            name={healthReady ? 'checkmark-circle' : healthIcon}
            size={iconSize.xs}
            color={healthReady ? colors.green : colors.textSecondary}
          />
          <Text
            style={[styles.countdownLabel, healthReady && styles.countdownLabelReady]}
            numberOfLines={1}
          >
            {healthLabel}
          </Text>
        </View>
      )}
      {/* One day of the weekly meal-plan nudge: how much of that day is
          planned. Sits with the other counters rather than replacing the
          title, because the day itself is the title and this is its
          state. Green at 3/3 is the same "ready" the timer's chip uses. */}
      {plannedMeals !== undefined && (
        <View
          style={styles.metaChip}
          accessibilityLabel={
            mealPlanReady
              ? `All ${mealPlanNudgeSlotCount} meals planned, ready to complete`
              : `${plannedMeals} of ${mealPlanNudgeSlotCount} meals planned`
          }
        >
          <Ionicons
            name={mealPlanReady ? 'checkmark-circle' : 'restaurant-outline'}
            size={iconSize.xs}
            color={mealPlanReady ? colors.green : colors.textSecondary}
          />
          <Text
            style={[styles.plannedMealsLabel, mealPlanReady && styles.plannedMealsLabelReady]}
            numberOfLines={1}
          >
            {plannedMeals}/{mealPlanNudgeSlotCount} planned
          </Text>
        </View>
      )}
      {/* Order of the meta line: what the task is (category, project,
          target, parts) first, then when and what it waits on, then the
          app's own offers, then stats about its history (streak, slips,
          bounty) last. */}
      {lateLabel !== null && (
        <View style={styles.metaChip} accessibilityLabel={lateLabel}>
          <Ionicons name="refresh-outline" size={iconSize.xs} color={colors.orangeText} />
          <Text style={styles.lateLabel} numberOfLines={1}>{lateLabel}</Text>
        </View>
      )}
      {scheduledIso !== null && (
        <View
          style={styles.metaChip}
          accessibilityLabel={
            scheduledHidden
              ? `Hidden until ${formatScheduledDate(scheduledIso)}`
              : `Scheduled for ${formatScheduledDate(scheduledIso)}`
          }
        >
          <Ionicons
            name={scheduledHidden ? 'eye-off-outline' : 'calendar-outline'}
            size={iconSize.xs}
            color={colors.textSecondary}
          />
          <Text style={styles.scheduledLabel} numberOfLines={1}>
            {formatScheduledDate(scheduledIso)}
          </Text>
        </View>
      )}
      {weatherWaitText !== null && (
        <View style={styles.metaChip} accessibilityLabel={weatherWaitText}>
          <Ionicons name="partly-sunny-outline" size={iconSize.xs} color={colors.textSecondary} />
          <Text style={styles.scheduledLabel} numberOfLines={1}>
            {weatherWaitText}
          </Text>
        </View>
      )}
      {slotInText !== null && (
        <View style={styles.metaChip} accessibilityLabel={slotInText}>
          <Ionicons name="hourglass-outline" size={iconSize.xs} color={colors.textSecondary} />
          <Text style={styles.scheduledLabel} numberOfLines={1}>
            {slotInText}
          </Text>
        </View>
      )}
      {/* An "every N hours" task's own placement — see hoursUnlockTime's
          comment above. Shown regardless of showDate, the same as the
          reminder chip below: that flag is about a calendar date, and
          this task has none to gate on. */}
      {hoursUnlockTime !== null && (
        <View
          style={styles.metaChip}
          accessibilityLabel={`Comes up again at ${hoursUnlockTime}`}
        >
          <Ionicons name="time-outline" size={iconSize.xs} color={colors.textSecondary} />
          <Text style={styles.scheduledLabel} numberOfLines={1}>
            {hoursUnlockTime}
          </Text>
        </View>
      )}
      {/* The hour a reminder actually fires at — see reminderTimeLabel's
          own comment on why this exists regardless of the scheduled
          chip above. */}
      {reminderTimeLabel !== null && !travelTimeline && travelArrival === null && (
        <View
          style={styles.metaChip}
          accessibilityLabel={travelAsap ? 'Leave as soon as possible' : isTravelRow ? `Leave at ${reminderTimeLabel}` : `Reminder at ${reminderTimeLabel}`}
        >
          <Ionicons name={isTravelRow ? 'walk-outline' : 'notifications-outline'} size={iconSize.xs} color={travelAsap ? colors.warningText : colors.textSecondary} />
          <Text style={isTravelRow ? [styles.leaveTimeLabel, travelAsap && styles.leaveAsapLabel] : styles.scheduledLabel} numberOfLines={1}>
            {travelAsap ? 'Leave ASAP' : isTravelRow ? `Leave at ${reminderTimeLabel}` : reminderTimeLabel}
          </Text>
        </View>
      )}
      {/* When leaving at the reminder gets you there. Always on its own
          line under the reminder chip, so it can't run into the row's
          buttons whatever the width; with the start time, in the warning
          colour, when the arrival is after the start. */}
      {travelArrival !== null && !travelTimeline && reminderTimeLabel !== null && (
        <TravelTripRow
          leave={travelAsap ? 'ASAP' : reminderTimeLabel}
          leaveAsap={travelAsap}
          arriveAt={travelArrival.arriveAt}
          arriveLate={travelArrival.late}
          startsAt={travelArrival.startsAt}
          started={travelArrival.started}
          disabled={selectionMode}
          onPressArrive={() => { haptics.tap(); setShowArrivePicker(true); }}
        />
      )}
      {placeReminderLabel !== null && (
        <View style={styles.metaChip} accessibilityLabel={`Reminder when ${placeReminderLabel.toLowerCase()}`}>
          <Ionicons name="location-outline" size={iconSize.xs} color={colors.textSecondary} />
          <Text style={styles.scheduledLabel} numberOfLines={1}>{placeReminderLabel}</Text>
        </View>
      )}
      {travelPending && (
        <View style={styles.metaChip} accessibilityLabel="Checking travel time">
          <Ionicons name="navigate-outline" size={iconSize.xs} color={colors.textTertiary} />
          <Text style={[styles.scheduledLabel, { color: colors.textTertiary }]} numberOfLines={1}>
            Checking travel time
          </Text>
        </View>
      )}
      {frankiMinutes !== null && (
        <View style={styles.metaChip} accessibilityLabel={frankiMinutes}>
          <Ionicons name="time-outline" size={iconSize.xs} color={colors.textSecondary} />
          <Text style={styles.scheduledLabel} numberOfLines={1}>
            {frankiMinutes}
          </Text>
        </View>
      )}
      {recordmendationsFrom !== null && (
        <View style={styles.recordmendationsPill} accessibilityLabel={`From ${recordmendationsFrom}`}>
          <Text style={styles.recordmendationsPillText} numberOfLines={1}>From {recordmendationsFrom}</Text>
        </View>
      )}
      {recordmendationsGroup !== null && (
        <View style={[styles.recordmendationsPill, styles.recordmendationsPillQuiet]} accessibilityLabel={`Group ${recordmendationsGroup}`}>
          <Text style={[styles.recordmendationsPillText, styles.recordmendationsPillTextQuiet]} numberOfLines={1}>{recordmendationsGroup}</Text>
        </View>
      )}
      {travelNote !== null && travelOptions.length === 0 && (
        <HoverTouchable
          style={styles.metaChip}
          disabled={selectionMode}
          onPress={() => { haptics.tap(); setShowTravelPicker(true); }}
          hitSlop={8}
          activeOpacity={interaction.activeOpacity}
          accessibilityRole="button"
          accessibilityLabel={`Travel time ${travelNote}`}
          accessibilityHint="Choose how you get there"
        >
          <Ionicons name="navigate-outline" size={iconSize.xs} color={colors.textSecondary} />
          <Text style={styles.scheduledLabel} numberOfLines={1}>
            {travelNote}
          </Text>
        </HoverTouchable>
      )}
      {/* The prep tasks that have to be done before walking out. Same
          line-of-its-own treatment as the notice below, in the plain
          meta colour: it is a to-do, not a warning. */}
      {leavePrep !== null && (
        <View style={styles.metaChip} accessibilityLabel={leavePrep}>
          <Ionicons name="alert-circle-outline" size={iconSize.xs} color={colors.textSecondary} />
          <Text style={styles.scheduledLabel} numberOfLines={2}>
            {leavePrep}
          </Text>
        </View>
      )}
      {/* What the MTA says about this trip. On its own line (basis 100%)
          and in the warning colour, so it reads as a notice rather than as
          one more fact beside the time. */}
      {travelDisruption !== null && (
        <View style={[styles.metaChip, styles.travelDisruptionChip, styles.travelAlertChip]} accessibilityLabel={`Transit alert: ${travelDisruption}`}>
          <View style={styles.travelAlertIcon}>
            <Ionicons name="warning-outline" size={iconSize.xs} color={colors.warningText} />
          </View>
          <Text style={[styles.travelDisruptionLabel, styles.travelAlertLabel]} numberOfLines={2}>
            {travelDisruption}
          </Text>
        </View>
      )}
      {/* Which meal this row is. Sits at the front with the scheduled
          chip rather than back with the counters, because it places the
          task in the day the way that one does — three of these rows
          share a category, a shape and (once each is planned) a title
          that only names food. The glyph is the slot's own, the same one
          the Settings row that switches the meal on wears. */}
      {/* What ticking this row records (a dose, a meal), so a row that
          logs something is told apart from one that doesn't. */}
      {logChips.map(chip => chip.servings !== undefined ? (
        <ServingsStepper
          key={chip.kind}
          servings={chip.servings}
          meal={savedMealName}
          disabled={holdLogChips}
          onChange={servings => updateTask(task.id, { logSavedMealServings: servings })}
        />
      ) : chip.stepper ? (
        <DoseStepper
          key={chip.kind}
          amount={chip.stepper.amount}
          unit={chip.stepper.unit}
          step={chip.stepper.step}
          medication={task.medicationName ?? 'medication'}
          disabled={holdLogChips}
          onChange={amount => updateTask(task.id, { medicationAmount: amount })}
          onOpenSheet={() => setShowDoseSheet(true)}
        />
      ) : (
        <HoverTouchable
          key={chip.kind}
          style={styles.logsChip}
          disabled={!chip.editable || holdLogChips}
          onPress={() => { haptics.tap(); setShowDoseSheet(true); }}
          activeOpacity={interaction.activeOpacity}
          accessibilityRole={chip.editable ? 'button' : undefined}
          accessibilityLabel={chip.editable ? `${chip.text}. Change the amount` : chip.text}
        >
          <Ionicons
            name={chip.kind === 'dose' ? 'medkit-outline' : 'restaurant-outline'}
            size={iconSize.xs}
            color={colors.accentText}
          />
          <Text style={styles.logsChipLabel} numberOfLines={1}>
            {chip.text}
          </Text>
          {chip.editable && <Ionicons name="chevron-down" size={iconSize.xs} color={colors.accentText} />}
        </HoverTouchable>
      ))}
      {mealChoice && savedMeal && (
        <SavedMealChoiceChips
          meal={savedMeal}
          group={mealChoice}
          disabled={holdLogChips || completing}
          onPick={index => {
            // The pick rides on the same completion a tick runs, so the row
            // leaves the way any other does. Set before it starts, since the
            // completion reads it when the send-off finishes.
            savedMealPicksRef.current = { [mealChoice.key]: index };
            // A tap that didn't start a completion (the task has to be answered
            // or unlocked first) must not leave its pick for a later checkbox tap.
            void handleComplete().finally(() => {
              if (!completingRef.current) savedMealPicksRef.current = undefined;
            });
          }}
        />
      )}
      {mealSlot !== null && (
        <View style={styles.metaChip}>
          <Ionicons
            name={MEAL_SLOT_ICONS[mealSlot] as keyof typeof Ionicons.glyphMap}
            size={iconSize.xs}
            color={colors.textSecondary}
          />
          <Text style={styles.mealSlotLabel} numberOfLines={1}>
            {MEAL_SLOT_LABELS[mealSlot]}
          </Text>
        </View>
      )}
      {windowActive && windowEnd && (
        <View style={styles.metaChip}>
          <Ionicons name="time" size={iconSize.xs} color={colors.red} />
          <Text style={styles.windowLabel} numberOfLines={1}>
            {formatWindowRemaining(windowEnd)}
          </Text>
        </View>
      )}
      {!windowActive && windowExpired && (
        <View style={styles.metaChip}>
          <Ionicons name="time-outline" size={iconSize.xs} color={colors.textSecondary} />
          <Text style={styles.windowLabelExpired} numberOfLines={1}>
            Expired at {formatHHMM(windowEnd ?? task.windowEnd!)}
          </Text>
        </View>
      )}
      {/* What this task is holding back — the only place the queue is
          visible from a list, since the waiters themselves are hidden. */}
      {waitingCount > 0 && (
        <View
          style={styles.metaChip}
          accessibilityLabel={`${waitingCount} ${waitingCount === 1 ? 'task is' : 'tasks are'} waiting on this`}
        >
          <Ionicons name="hourglass-outline" size={iconSize.xs} color={colors.textSecondary} />
          <Text style={styles.blockingLabel} numberOfLines={1}>
            {waitingCount} waiting
          </Text>
        </View>
      )}
      {/* The other side of the same relationship. Only reachable where a
          blocked task is still listed — Search, and a project's own screen. */}
      {notNeeded && (
        <View style={styles.metaChip} accessibilityLabel="Not needed: another answer was picked">
          <Ionicons name="remove-circle-outline" size={iconSize.xs} color={colors.textSecondary} />
          <Text style={styles.blockingLabel} numberOfLines={1}>
            Not needed
          </Text>
        </View>
      )}
      {!!blockerTitle && (onEdit && blockerId ? (
        // Opens the blocker so what this task is waiting on is one tap
        // away, rather than something to go and find in the list.
        <HoverTouchable
          style={[styles.metaChip, styles.waitingChip]}
          onPress={() => {
            haptics.tap();
            onEdit(blockerId);
          }}
          activeOpacity={interaction.activeOpacity}
          accessibilityRole="button"
          accessibilityLabel={`Waiting on ${blockerTitle}. Double tap to open it.`}
        >
          <Ionicons name="hourglass" size={iconSize.xs} color={colors.warningText} />
          <Text style={styles.waitingLabel} numberOfLines={1}>
            After {blockerTitle}
          </Text>
        </HoverTouchable>
      ) : (
        <View style={[styles.metaChip, styles.waitingChip]} accessibilityLabel={`Waiting on ${blockerTitle}`}>
          <Ionicons name="hourglass" size={iconSize.xs} color={colors.warningText} />
          <Text style={styles.waitingLabel} numberOfLines={1}>
            After {blockerTitle}
          </Text>
        </View>
      ))}
      {/* Tappable where the blocker chip above isn't, and that asymmetry
          is the point (#2087): a task waiting on a task frees itself when
          the blocker is ticked off, where nobody completes a person. This
          chip is the way out, so it has to be here on the row and not
          only in the editor. */}
      {!!waitingPersonName && (
        <HoverTouchable
          style={[styles.metaChip, styles.waitingChip]}
          onPress={() => {
            haptics.tap();
            animateLayout();
            // One tap on a small chip is easy to make by accident, and
            // it drops the wait's start and follow-up day with it.
            const snapshot = { ...task };
            updateTask(task.id, { waitingOnPersonId: null });
            setLastAction({
              label: 'Stopped waiting',
              undo: () => updateTask(snapshot.id, snapshot),
              redo: redoRestoringRows([task.id]),
            });
          }}
          activeOpacity={interaction.activeOpacity}
          accessibilityRole="button"
          accessibilityLabel={`Waiting on ${waitingPersonName}. Double tap to stop waiting.`}
        >
          <Ionicons name="hourglass" size={iconSize.xs} color={colors.warningText} />
          <Text style={styles.waitingLabel} numberOfLines={1}>
            Waiting on {waitingPersonName}
          </Text>
          {/* The same glyph the Waiting screen releases a row with,
              rather than a new bordered-chip treatment: without it this
              is pixel-identical to the blocker chip beside it, which is
              not a button, and the one way out of a wait nothing else
              ends would be undiscoverable. */}
          <Ionicons name="close" size={iconSize.xs} color={colors.warningText} />
        </HoverTouchable>
      )}
      {/* How long this project has been silent — the one thing the
          quiet-projects banner said that the row's own title doesn't.
          Filled rather than a bare chip, which makes it the one thing in
          the meta line with a shape: these rows are the app's own offers
          sitting among tasks the user wrote, and at tertiary weight they
          read as one more attribute and got skipped — the same finding
          that made "Scheduled for you" the one accent chip here.
          Deliberately not a "Review" badge before the title, which would
          restate the title's own first word, and would have to take that
          word *out* of it — leaving the row reading "Kitchen renovation"
          on the widget, in Search and in the Logbook, none of which
          render a meta line. This says the same thing with the fact the
          row already had. */}
      {quietDays !== null && (
        <View style={[styles.metaChip, styles.quietChip]}>
          <Ionicons name="hourglass-outline" size={iconSize.xs} color={colors.accent} />
          <Text style={styles.quietLabel} numberOfLines={1}>
            {describeProjectQuiet(quietDays)}
          </Text>
        </View>
      )}
      {/* A "Shop for Tue ragù" row's own size — one missing onion and a
          twelve-line curry otherwise read identically. Filled the same
          way the quiet-project chip is, per that chip's own finding
          that tertiary weight here reads as one more attribute rather
          than the app's own offer. Plain and literal per CLAUDE.md:
          a count, not a figure of speech. */}
      {/* Which calendar event a rule wrote this row for. The title is the
          rule's own words ("Prep for interview"), so without this the row
          appears with no hint of what asked for it. Filled like the two
          chips above, for their finding that a plain chip reads as one
          more attribute rather than the app's own offer. */}
      {eventTaskContext !== null && (
        <View style={[styles.metaChip, styles.quietChip]}>
          <Ionicons name="calendar-outline" size={iconSize.xs} color={colors.accent} />
          <Text style={styles.quietLabel} numberOfLines={1}>
            {eventTaskContext}
          </Text>
        </View>
      )}
      {/* When the event an on-call swap task is about is, or, in the warning
          colour, that it no longer clashes: the swap was arranged or the
          event moved. The row stays for the person to tick off, since the
          app never removes a task they may have acted on. */}
      {onCallSwap !== null && (onCallSwap.stale ? (
        <View style={[styles.metaChip, styles.travelDisruptionChip]} accessibilityLabel={onCallSwap.label}>
          <Ionicons name="alert-circle-outline" size={iconSize.xs} color={colors.warningText} />
          <Text style={styles.travelDisruptionLabel} numberOfLines={1}>
            {onCallSwap.label}
          </Text>
        </View>
      ) : (
        <View style={[styles.metaChip, styles.quietChip]}>
          <Ionicons name="swap-horizontal-outline" size={iconSize.xs} color={colors.accent} />
          <Text style={styles.quietLabel} numberOfLines={1}>
            {onCallSwap.label}
          </Text>
        </View>
      ))}
      {missingCount !== null && (
        <View style={[styles.metaChip, styles.quietChip]}>
          <Ionicons name="cart-outline" size={iconSize.xs} color={colors.accent} />
          <Text style={styles.quietLabel} numberOfLines={1}>
            {missingCount} to buy
          </Text>
        </View>
      )}
      {/* The app dated this one, not the user (see Task.autoScheduledAt).
          Its own chip rather than a variant of the project chip beside
          it: that one answers "which project", this one answers "who put
          this on my day", and folding them together made a row that had
          been filed under a project by hand look auto-scheduled too.
          Same icon as the project's "Keep it moving" toggle, so the row
          points at the setting that caused it. */}
      {autoScheduled && (
        <View
          style={styles.metaChip}
          accessibilityLabel={
            projectTitle
              ? `Scheduled automatically because ${projectTitle} had gone quiet`
              : 'Scheduled automatically because this project had gone quiet'
          }
        >
          <Ionicons name="play-forward-outline" size={iconSize.xs} color={colors.accent} />
          <Text style={styles.autoScheduledLabel} numberOfLines={1}>Scheduled automatically</Text>
        </View>
      )}
      {showStreakChip && !nutrientRow && (
        <Animated.View
          style={[styles.metaChip, styles.streakChip, { transform: [{ scale: streakChipScale }] }]}
          accessibilityLabel={
            // Same number, different thing counted: a negative habit's run
            // is days it survived, not times it was done.
            isNegative
              ? shownStreak > 0
                ? `${shownStreak} clean ${shownStreak === 1 ? 'day' : 'days'}${atRecord ? ', the longest this task has had' : ''}`
                : 'No clean days yet'
            : countsUnits(task)
              ? `Done ${shownStreak} ${shownStreak === 1 ? 'time' : 'times'}`
            : atRecord
              ? `${shownStreak} day streak, the longest this task has had`
              : shownStreak > 0
                ? `${shownStreak} day streak`
                : 'No streak yet'
          }
        >
          <Ionicons
            name={chipStreak > 0 ? 'flame' : 'flame-outline'}
            size={iconSize.xs}
            color={chipStreak > 0 ? streakColor : colors.textSecondary}
          />
          <AnimatedNumber
            text={String(chipStreak)}
            value={chipStreak}
            style={[
              styles.streakChipText,
              chipStreak > 0 && styles.streakChipTextActive,
              atRecord && { color: streakColor },
            ]}
          />
        </Animated.View>
      )}
      {slipsLoggedToday > 0 && !nutrientRow && (
        // Without this the second tap of the day changes nothing on the
        // row: the shield is already red and the streak is already 0, so
        // frequency logging ("how many, not whether") would be invisible
        // at exactly the point it starts being the thing being recorded.
        <View style={styles.metaChip}>
          <Text style={styles.slipLabel} numberOfLines={1}>
            {slipAllowanceOf(task) > 0
              ? `${slipsLoggedToday} of ${slipAllowanceOf(task)} allowed slip${slipAllowanceOf(task) === 1 ? '' : 's'} today`
              : `${slipsLoggedToday} slip${slipsLoggedToday === 1 ? '' : 's'} today`}
          </Text>
        </View>
      )}
      {/* Same wording StuckScreen's own drift row uses ("Moved N times"),
          so a task doesn't get a second way of saying the same thing. */}
      {isDrifting && (
        <View
          style={styles.metaChip}
          accessibilityLabel={`Moved ${task.postponeCount} times`}
        >
          <Ionicons name="repeat-outline" size={iconSize.xs} color={colors.textSecondary} />
          <Text style={styles.blockingLabel} numberOfLines={1}>
            Moved {task.postponeCount}×
          </Text>
        </View>
      )}
      {guardTitle !== null && (
        <View style={styles.metaChip} accessibilityLabel={`Linked to ${rewardGuardTitle !== null ? 'the reward' : 'the unlock'} ${guardTitle}`}>
          <CoinIcon size={iconSize.xs} color={colors.textSecondary} />
          <Text style={styles.blockingLabel} numberOfLines={1}>
            Linked to {guardTitle}
          </Text>
        </View>
      )}
      {bountyCoins > 0 && (
        <View
          style={styles.metaChip}
          accessibilityLabel={`Bounty, ${formatCoins(bountyCoins)} extra when done`}
        >
          <CoinIcon size={iconSize.xs} color={colors.textSecondary} />
          <Text style={styles.blockingLabel} numberOfLines={1}>
            +{bountyCoins} bounty
          </Text>
        </View>
      )}
    </View>
  ) : null;

  const rowBody = (
    <View style={[styles.row, compactLine && styles.rowCompact, showTravelStrip && styles.rowWrap, isActive && styles.rowActive]}>
      {!nutrientRow && (
      <HoverTouchable
        activeOpacity={interaction.activeOpacity}
        onPress={
          selectionMode ? selectFromRow
          : isNegative ? handleSlip
          : completing ? (completingRef.current ? handleUndoComplete : handleUncompletePersisted)
          // Ahead of the meter for the reason completionTapFor puts 'pick'
          // ahead of 'log-unit': a rotation is a quota, so the meter branch
          // would log an anonymous unit against a set whose point is names.
          : (isRotation && !completing) ? handleRotationTap
          : showQuotaMeter ? handleQuotaTap
          : handleComplete
        }
        onLongPress={
          isNegative ? (negativeHoldAvailable ? handleNegativeHold : undefined)
          : completionMenuOffered ? openCompletionMenu
          : undefined
        }
        delayLongPress={interaction.delayLongPress}
        // The circle is 20pt in a 24pt box, so it needs most of this to reach a
        // 44pt target. Left covers the whole leading gutter out to the card edge
        // (marginLeft is spacing.md, and the row clips hit-testing at its own
        // bounds, so more than 16 is wasted); right covers the flex gap to the
        // content column — which only works because `content` below drops its own
        // left slop. It's the later sibling, so hit-testing reaches it first and
        // whatever it claims on this side is taken out of the checkbox.
        hitSlop={{ top: 12, bottom: 12, left: spacing.md, right: 12 }}
        style={styles.circleWrapper}
        // A meter isn't binary, so it's a button rather than a checkbox — until
        // it tops out, at which point the row is completing and the control is
        // the same "tap to undo" every other completing row offers.
        accessibilityRole={meterInteractive || (isNegative && !selectionMode) ? 'button' : 'checkbox'}
        accessibilityState={
          meterInteractive || (isNegative && !selectionMode)
            ? { disabled: completionLocked && !hoursLoggable }
            : {
                checked: selectionMode ? shownSelected : completing,
                disabled: !selectionMode && completionLocked && !hoursLoggable,
              }
        }
        accessibilityLabel={
          selectionMode
            ? (shownSelected ? `Deselect ${task.title}` : `Select ${task.title}`)
            : isNegative
              ? slipped
                ? `${task.title}, broken today, log another`
                : `${task.title}, clean today, log a slip`
            : recurrenceNotYetDue
              ? hoursLoggable
                ? `${task.title}, not due yet, double tap to log early`
                : `${task.title}, not due yet`
              : completing
                ? `Undo complete ${task.title}`
                : meterInteractive
                  ? `Log one of ${task.targetCount}${task.targetUnit ? ` ${task.targetUnit}` : ''}, ${quotaProgress} done, ${task.title}`
                  : timerReady
                    ? `${task.title}, timer done, complete`
                    : healthReady
                      ? `${task.title}, health target reached, complete`
                    : mealPlanReady
                      ? `${task.title}, all ${mealPlanNudgeSlotCount} meals planned, complete`
                    : pantryCheckReady || pantryReviewReady || deloadReady || mealShortfallReady || wanikaniReady || frankiReady || recordmendationsReady
                      ? `${task.title}, ready, complete`
                    : mealSlotChooseSource
                      ? `${task.title}, pick a meal`
                    : reviewProjectId
                      ? `${task.title}, opens the project review`
                    : offersBlockStart(task)
                      ? `${task.title}, starts the block`
                    : recordLog
                      ? `${task.title}, opens the entry sheet`
                    : recordReady
                      ? `${task.title}, entry saved, complete`
                    : asksOnComplete
                      ? `Complete ${task.title}, asks for an answer`
                    : offersMealLog
                      ? `Complete ${task.title}, offers to log it`
                      // e2e/maestro/ taps a row's checkbox by this label.
                      : `Complete ${task.title}`
        }
        accessibilityHint={
          isNegative
            ? (negativeHoldAvailable ? 'Double tap and hold for more options' : undefined)
            // The completion menu (Skip, Mark missed, Done by someone else)
            // has no visible sign it's there, so say so to VoiceOver at least.
            : completionMenuOffered ? 'Double tap and hold for other ways to finish' : undefined
        }
      >
        {/* While selecting, the circle is dimmed (circleSelecting) and a tap on
            it picks the row rather than completing it. It stays an empty ring
            and never fills for a picked row, so a row that's been picked for a
            bulk edit doesn't read as ticked off; the selection state lives on
            SelectionDot at the row's other end. The dim is what says "not a
            checkbox right now": it used to look live, and taps meant to
            complete a task silently selected it instead. */}
        <Animated.View style={[
          styles.circle,
          // Priority is the outline's own color. Everything below says something
          // about the box's state, and wins it back.
          task.priority > 0 && { borderColor: priorityInk(task.priority, colors) },
          completing && !quotaCompleting && !quotaPartial && !sendOffKind && styles.circleCompleting,
          sendOffKind === 'byOther' && styles.circleHandedOff,
          completionLocked && !hoursLoggable && styles.circleLocked,
          // Waiting on another task: a faded, dashed ring, so the row reads as
          // not ready before its chips are read. Display only; the tap is unchanged.
          !!blockerTitle && !task.completed && !completing && styles.circleWaiting,
          selectionMode && styles.circleSelecting,
          // Ready is a nudge, not a lock — the checkbox stays tappable either way.
          // The meal-plan nudge's full day borrows the same treatment on purpose:
          // green already means done-or-ready on this row, and a second colour
          // for a second kind of "you can tick this now" would be teaching the
          // reader two vocabularies for one idea. hoursLoggable earns the same
          // treatment for the same reason — its tap is a request too, just one
          // that confirms first.
          !completing &&
            !completionLocked &&
            (timerReady ||
              recordReady ||
              mealPlanReady ||
              healthReady ||
              pantryCheckReady ||
              pantryReviewReady ||
              deloadReady ||
              mealShortfallReady ||
              generatedReady ||
              wanikaniReady ||
              frankiReady ||
              recordmendationsReady) &&
            styles.circleReady,
          !completing && hoursLoggable && styles.circleReady,
          (quotaMeterVisible || quotaPartial) && styles.circleQuota,
          // Last of the state styles, so a broken day wins the box outright:
          // it's the one thing on this row that has just gone wrong.
          slipped && styles.circleSlipped,
          // The ring can only follow the fill once the fill has reached it —
          // swapped rather than animated because this node's transform is on
          // the native driver, and a JS-driven colour on the same node throws.
          quotaToppedOut && styles.circleQuotaDone,
          { transform: [{ scale: circleScale }, { translateX: circleShake }] },
        ]}>
          {/* The gold, grown from the centre (fillScale). It reaches out under
              the ring by a border's width each side, so the ring covers its
              edge and no sliver of the row shows between the two. Not on a
              meter row, where the meter is the fill. */}
          {!quotaCompleting && !quotaPartial && !sendOffKind && (
            <Animated.View
              style={[styles.circleFill, { transform: [{ scale: fillScaleClamped }] }]}
              pointerEvents="none"
            />
          )}
          {quotaMeterVisible && (
            <Animated.View
              style={[
                styles.quotaFill,
                {
                  height: quotaFill.interpolate({
                    inputRange: [0, 1],
                    outputRange: ['0%', '100%'],
                    extrapolate: 'clamp',
                  }),
                  backgroundColor: quotaDone.interpolate({
                    inputRange: [0, 1],
                    outputRange: [colors.accent, colors.done],
                  }),
                },
              ]}
              pointerEvents="none"
            />
          )}
          {/* quotaFill's bottom edge sits at the padding box, not the border
              box (see its own comment), which leaves the border-width strip
              at the very bottom to the border ring. The ring's inner edge
              curves at the corners, the fill's edge doesn't, and the mismatch
              between them is a sliver of the row's own background peeking
              through right where the two corners meet. This cap is a fixed,
              unanimated patch over just that strip — sized off the height
              animation itself so it's absent until the fill actually reaches
              the bottom — rather than extending quotaFill's own bottom, which
              would reopen the top hairline the sibling comment already
              explains. */}
          {quotaMeterVisible && (
            <Animated.View
              style={[
                styles.quotaFillCap,
                {
                  opacity: quotaFill.interpolate({
                    inputRange: [0, 0.01, 1],
                    outputRange: [0, 1, 1],
                    extrapolate: 'clamp',
                  }),
                  backgroundColor: quotaDone.interpolate({
                    inputRange: [0, 1],
                    outputRange: [colors.accent, colors.done],
                  }),
                },
              ]}
              pointerEvents="none"
            />
          )}
          {showPaceMark && (
            <View
              style={[styles.quotaPaceMark, { bottom: `${quotaPaceLevel * 100}%` }]}
              pointerEvents="none"
            />
          )}
          {/* Same partial-fill treatment as Logbook/Search's rows, painted at
              rest rather than animated — this is a row that mounted already
              completed (Calendar's day list), not a live meter run. */}
          {!showQuotaMeter && quotaPartial && (
            <>
              <View
                style={[styles.quotaFill, { height: `${Math.round(quotaFraction(task) * 100)}%`, backgroundColor: colors.accent }]}
                pointerEvents="none"
              />
              <View style={[styles.quotaFillCap, { backgroundColor: colors.accent }]} pointerEvents="none" />
            </>
          )}
        </Animated.View>

        {/* The circle's glyphs, deliberately a *sibling* of the circle rather
            than a child of it. Every one of them is a rasterized font bitmap,
            and a native-driven `scale` transform on an ancestor blows that
            bitmap up instead of redrawing the glyph — so anything living inside
            the circle is resampled by the pop (circleScale, up to
            CIRCLE_POP_SCALE, and 1.25 again on a logged quota unit). A
            counter-scale cancelling the pop on the glyph's own node was the
            first attempt and wasn't enough: on a meter row the circle also
            carries `overflow: hidden` (styles.circleQuota), which makes it a
            clipped compositing group, so its whole subtree is rendered into a
            20pt buffer *first* and the pop then scales that buffer — the glyph
            comes out the right size but rasterized at 20/1.35 pt. Out here
            nothing scales the glyph but its own transform, which never exceeds
            1. It's still painted over the quota fill: it's the later sibling,
            and it's absolutely positioned so it centres on the circle rather
            than being laid out beside it. */}
        <View pointerEvents="none" style={styles.circleGlyphLayer}>
          {(completing || unwinding) && !quotaPartial && (
            // The entrance spring (animation.spring.bouncy) overshoots past 1,
            // so both of these clamp — see checkGlyphOpacity/checkGlyphScale.
            // Opacity does the appearing and the scale only travels the last
            // fifth, because a deep scale-up from 0 spends its first frames
            // resampling the 12pt bitmap far from 1:1, which is the jagged look
            // this is fixing.
            <Animated.View style={{
              opacity: checkGlyphOpacity,
              transform: reduceMotion ? [] : [{ scale: checkGlyphScale }],
            }}>
              {/* A missed one gets a grey cross and a done-by-someone-else one a
                  plain person, neither in the gold ink of the person's own tick.
                  Read off neutralKind rather than sendOffKind so the glyph is still
                  the right one while an undo fades it out. */}
              <Ionicons
                name={neutralKind === 'missed' ? 'close' : neutralKind === 'byOther' ? 'person-outline' : 'checkmark-sharp'}
                size={18}
                color={neutralKind === 'missed' ? colors.textSecondary : neutralKind === 'byOther' ? colors.text : colors.onDone}
              />
            </Animated.View>
          )}
          {isNegative && (
            // xs like the lock and the "?": a shield is tall rather than wide,
            // so sm crowds a 20pt circle the way the repeat glyph doesn't.
            <Ionicons
              name={slipped ? 'shield' : 'shield-checkmark'}
              size={iconSize.xs}
              color={slipped ? colors.onFill : colors.textSecondary}
            />
          )}
          {!completing && !isNegative && recurrenceNotYetDue && (
            <Ionicons name="repeat" size={iconSize.sm} color={colors.textSecondary} />
          )}
          {!completing && !completionLocked && (asksOnComplete || reviewProjectId || recordLog) && !reviewOpensLink && !mealSlotChooseSource && (
            // xs like the lock, not sm like the repeat: a "?" is tall where
            // the repeat glyph is wide and short, so the same nominal size
            // fills far more of a 20pt box and reads as crowded. Shared with
            // asksOnComplete: both mean "this tap asks something before it
            // completes anything," which is exactly what happens here too —
            // a review task's tap opens the pull sheet instead of completing.
            <Ionicons name="help" size={iconSize.xs} color={colors.textSecondary} />
          )}
          {!completing && !completionLocked && mealSlotChooseSource && (
            // "Choose lunch" opens the meal picker in place, so the box says
            // it is about a meal rather than asking a question.
            <Ionicons name="restaurant-outline" size={iconSize.xs} color={colors.accentText} />
          )}
          {!completing && !completionLocked && reviewOpensLink && (
            // A project review's tap opens the pull sheet its link button
            // opens, so the box wears that link's glyph and the button below
            // steps aside, the same as a record task's box.
            <Ionicons name={linkIconFor(rowLink) as never} size={iconSize.xs} color={colors.accentText} />
          )}
          {!completing && !completionLocked && offersMealLog && (
            // A different glyph from "?" on purpose — see
            // offersMealLogOnCompletion's doc comment. "restaurant" is the
            // icon every other meal/food-log entry point in the app already
            // uses (GroceryScreen, FoodLogScreen, RecipesScreen, …).
            <Ionicons name="restaurant" size={iconSize.xs} color={colors.textSecondary} />
          )}
        </View>
      </HoverTouchable>
      )}

      <TouchableOpacity
        style={[styles.content, nutrientRow && styles.contentNoLeading]}
        onPress={handleContentPress}
        onLongPress={drag}
        delayLongPress={interaction.delayLongPress}
        activeOpacity={interaction.activeOpacity}
        // Content only hugs its text height, leaving the row's own vertical
        // padding and the trailing flex gap untappable — this slop extends the
        // hit target out to cover that dead space so the whole card row
        // responds, not just the text itself. Deliberately 0 on the left: the
        // gap on that side belongs to the checkbox, and any slop here silently
        // wins it back (later sibling, so hit-testing reaches this first).
        hitSlop={{ top: 14, bottom: 14, left: 0, right: 10 }}
        accessibilityRole={selectionMode ? 'checkbox' : 'button'}
        // A row that doesn't expand says neither of the two things an
        // expandable one says — no `expanded` state and no hint offering a
        // gesture that does nothing.
        accessibilityState={
          selectionMode ? { checked: shownSelected } : expandable ? { expanded } : {}
        }
        accessibilityLabel={markerA11y ? `${displayTitle}, ${markerA11y}` : displayTitle}
      >
        {measuresMarkers && (
          // Lays the title out with its markers at the width the real one gets,
          // only to count lines. Absolute and invisible, so it takes no space.
          <View
            pointerEvents="none"
            style={[styles.markerMeasure, isNew && styles.markerMeasureNew]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <HighlightedText
              text={displayTitle}
              ranges={titleMentionRanges}
              style={styles.title}
              highlightStyle={styles.titleMention}
              trailing={markerNodes}
              onTextLayout={handleMarkerLayout}
            />
          </View>
        )}
        {compactLine ? (
          <View style={styles.compactLine}>
            <View style={styles.compactTitle}>{titleBlock}</View>
            {metaBlock !== null && <View style={styles.compactMeta}>{metaBlock}</View>}
          </View>
        ) : titleBlock}
        {weatherNote !== null && !nutrientRow && !isEditingTitle && (
          <Text style={[styles.scheduledLabel, styles.weatherNote]} numberOfLines={1}>{weatherNote}</Text>
        )}
        {templateLink.kind !== 'none' && !selectionMode && showActions && !nutrientRow && !isEditingTitle && (
          <TouchableOpacity
            onPress={handleTemplateLink}
            activeOpacity={interaction.activeOpacity}
            hitSlop={8}
            style={[styles.templateRun, templateLink.kind === 'missing' && styles.templateRunMissing]}
            accessibilityRole="button"
            accessibilityLabel={templateLink.kind === 'ready' ? `${runTemplateLabel(templateLink.template)} for ${task.title}` : `Template deleted for ${task.title}`}
          >
            <Ionicons
              name={templateLink.kind === 'ready' ? 'documents-outline' : 'alert-circle-outline'}
              size={iconSize.xs}
              color={templateLink.kind === 'ready' ? colors.accent : colors.redText}
            />
            <Text
              style={[styles.templateRunText, { color: templateLink.kind === 'ready' ? colors.accent : colors.redText }]}
              numberOfLines={1}
            >
              {templateLink.kind === 'ready' ? runTemplateLabel(templateLink.template) : 'Template deleted'}
            </Text>
          </TouchableOpacity>
        )}
        {experimentLink.kind !== 'none' && !selectionMode && showActions && !nutrientRow && !isEditingTitle && (
          <TouchableOpacity
            onPress={handleExperimentLink}
            activeOpacity={interaction.activeOpacity}
            hitSlop={8}
            style={[styles.templateRun, experimentLink.kind !== 'start' && styles.templateRunMissing]}
            accessibilityRole="button"
            accessibilityLabel={`${experimentLink.kind === 'start' ? startExperimentLabel(experimentLink.experiment) : experimentLink.kind === 'view' ? VIEW_EXPERIMENT_LABEL : MISSING_EXPERIMENT_LABEL} for ${task.title}`}
          >
            <Ionicons
              name={experimentLink.kind === 'start' ? 'flask-outline' : experimentLink.kind === 'view' ? 'eye-outline' : 'alert-circle-outline'}
              size={iconSize.xs}
              color={experimentLink.kind === 'start' ? colors.accent : experimentLink.kind === 'view' ? colors.textSecondary : colors.redText}
            />
            <Text
              style={[styles.templateRunText, { color: experimentLink.kind === 'start' ? colors.accent : experimentLink.kind === 'view' ? colors.textSecondary : colors.redText }]}
              numberOfLines={1}
            >
              {experimentLink.kind === 'start' ? startExperimentLabel(experimentLink.experiment) : experimentLink.kind === 'view' ? VIEW_EXPERIMENT_LABEL : MISSING_EXPERIMENT_LABEL}
            </Text>
          </TouchableOpacity>
        )}
        {autoNote !== null && completing && !nutrientRow && (
          <Animated.View style={[styles.autoNote, { opacity: checkScale }]} accessibilityLiveRegion="polite">
            <Ionicons name="checkmark-circle" size={iconSize.xs} color={colors.textSecondary} />
            <Text style={styles.autoNoteText} numberOfLines={1}>{autoNote}</Text>
          </Animated.View>
        )}
        {activeTitleOffer && (
          <TitleSuggestionBanner
            icon={
              activeTitleOffer.kind === 'filed'
                ? (activeTitleOffer.parsed.category ? 'pricetag-outline' : 'pricetags-outline')
                : activeTitleOffer.parsed.schedule.recurrenceType !== 'none'
                  ? 'repeat'
                  : activeTitleOffer.parsed.schedule.deadline ? 'flag-outline' : 'calendar-outline'
            }
            label={
              activeTitleOffer.kind === 'filed'
                ? filedOfferLabel(activeTitleOffer.parsed, useCategoryStore.getState().categories)
                : describeSchedule(activeTitleOffer.parsed.schedule, getLogicalNow(useSettingsStore.getState().dayResetTime))
            }
            hint={activeTitleOffer.kind === 'filed' ? null : scheduleHint(activeTitleOffer.parsed.schedule)}
            style={{ marginTop: spacing.xsm }}
            onApply={applyTitleOffer}
            onDismiss={dismissTitleOffer}
            dismissLabel={activeTitleOffer.kind === 'filed' ? 'Hide suggestion' : 'Not a date'}
          />
        )}
        {!compactLine && metaBlock}
        {isRotation && (
          <RotationPills
            task={task}
            onPick={handleRotationPillTap}
            onStartWorkout={handleRotationWorkout}
            disabled={selectionMode || completing}
          />
        )}
        {/* What an Apple Reminders import read off the reminder but hasn't
            applied. It's an offer, not a state: the row is still bare
            underneath, which is the only reason the task is sitting in the
            Inbox to be looked at rather than already filed onto Today.

            Deliberately the same bargain quick add's parse tooltip strikes —
            here is what I think you meant, tap to take it — because it is the
            same act, and the phrase came from the same parser. Hidden while
            selecting: a bulk selection is about the rows, and a stray tap on
            an inline control mid-drag would schedule something. */}
        {!selectionMode && importSuggestion && (
          <View style={styles.importRow}>
            <PressableScale
              style={styles.importChip}
              onPress={handleApplyImport}
              accessibilityLabel={`Set ${importSuggestion} for ${displayTitle}`}
              accessibilityHint="Applies what the reminder said and files this task"
            >
              <Ionicons name="sparkles-outline" size={iconSize.xs} color={colors.accent} />
              {/* No "tap to set" hint beside this, deliberately. The two
                  together overflow a 390pt row on any real recurrence label
                  ("Every Mon, Wed & Fri with a reminder"), and what gets truncated
                  is the schedule — the one thing the user has to be able to
                  read before agreeing to it. The tinted pill and the × next to
                  it already read as an offer with two answers; the wording
                  lives in accessibilityHint, where it costs no width. */}
              <Text style={styles.importChipText} numberOfLines={1}>{importSuggestion}</Text>
            </PressableScale>
            <PressableScale
              style={styles.importDismiss}
              onPress={handleDismissImport}
              hitSlop={8}
              accessibilityLabel={`Dismiss the suggested ${importSuggestion} for ${displayTitle}`}
            >
              <Ionicons name="close" size={iconSize.xs} color={colors.textSecondary} />
            </PressableScale>
          </View>
        )}
        {/* On a Mac the select and reschedule buttons float over the end of the
            title while the pointer is on the row, rather than holding 64pt of
            it for good (the trailing copy below draws nothing there). */}
        {showActions && (
          <SpotlitSwipeActionButtons
            placement="titleEnd"
            enabled={!selectionMode}
            whenAction={swipeWhen}
            selectAction={swipeSelect}
            dragHandle={drag}
          />
        )}
      </TouchableOpacity>

      {/* A sibling of the trailing action buttons, not of the title text it
          used to sit inline with — `content`'s title/meta column is centered
          as a block against the whole row, so a badge anchored to just the
          title's own line (the top of that block, when a meta row sits below
          it) drifted above the row's actual vertical centre, out of line with
          the pin/link buttons on the same row. This is a plain View here for
          the same reason it was one there: informational, not a control. */}
      {chainStep && (
        <View
          style={styles.chainBadge}
          accessibilityLabel={chainName ? `Step ${chainPosition} of “${chainName}”` : `Chain step ${chainPosition}`}
        >
          <Ionicons name="git-commit" size={iconSize.xs} color={colors.accent} />
          <AnimatedText style={[styles.chainBadgeText, { opacity: chainStepOpacity, transform: [{ scale: chainStepAnim }] }]}>
            {chainPosition}
          </AnimatedText>
        </View>
      )}

      {/* Starting the countdown is the whole point of a timed task, so the
          control sits on the row rather than only inside the expanded panel —
          the chip in the meta line reports the time, this starts and pauses it.
          It's gone once the countdown has run out: there is nothing left to run
          and the next tap is the checkbox. Reset/discard stay in the panel;
          they're the rarer, more destructive half. */}
      {!selectionMode && showActions && timed && !completing && !task.completed && !(timerReady && !timerRunning) && (
        <HoverTouchable
          onPress={handleTimerToggle}
          hitSlop={8}
          style={[styles.rowTimerBtn, timerRunning && styles.rowTimerBtnRunning]}
          activeOpacity={interaction.activeOpacity}
          accessibilityRole="button"
          accessibilityLabel={
            timerRunning ? `Pause timer for ${task.title}` : `Start timer for ${task.title}`
          }
          accessibilityValue={{ text: formatStopwatch(remainingSeconds) }}
        >
          <Ionicons
            name={timerRunning ? 'pause' : 'play'}
            size={iconSize.sm}
            // The play triangle's bounding box is wider than its ink, so it
            // reads left-of-centre in a circle without this.
            style={!timerRunning && styles.rowTimerGlyphPlay}
            color={timerRunning ? colors.onAccent : colors.accent}
          />
        </HoverTouchable>
      )}

      {!selectionMode && showActions && recordMic && !completing && (
        <HoverTouchable
          onPress={() => handleOpenLink(recordMic)}
          hitSlop={8}
          style={styles.rowTimerBtn}
          activeOpacity={interaction.activeOpacity}
          accessibilityRole="button"
          accessibilityLabel={`Say your ${task.generatedKind === 'dreamLog' ? 'dream' : 'journal entry'} out loud`}
        >
          <Ionicons name="mic" size={iconSize.sm} color={colors.accent} />
        </HoverTouchable>
      )}

      {!selectionMode && showActions && peopleLink && (
        <HoverTouchable
          activeOpacity={interaction.activeOpacity}
          onPress={() => handleOpenLink(peopleLink)}
          hitSlop={8}
          style={styles.linkBtn}
          accessibilityRole="button"
          accessibilityLabel={`Open people page for ${task.title}`}
        >
          <Ionicons name={linkIconFor(peopleLink) as never} size={iconSize.md} color={colors.text} />
        </HoverTouchable>
      )}

      {!selectionMode && showActions && rowLink && rowLink !== peopleLink && !reviewOpensLink && (
        <HoverTouchable
          activeOpacity={interaction.activeOpacity}
          onPress={() => handleOpenLink()}
          hitSlop={8}
          style={styles.linkBtn}
          accessibilityRole="button"
          accessibilityLabel={`Open link for ${task.title}`}
        >
          <Ionicons name={linkIconFor(rowLink!) as never} size={iconSize.md} color={colors.text} />
        </HoverTouchable>
      )}

      {/* One button for both, because they're one fact about the task — a
          number you can reach someone on — and the row was spending two of its
          few action slots on the same phone number. Which of call or text you
          want is a per-tap decision, so it's asked per tap. */}
      {!selectionMode && showActions && callUrl && (
        <HoverTouchable
          activeOpacity={interaction.activeOpacity}
          onPress={handleContact}
          hitSlop={8}
          style={styles.callBtn}
          accessibilityRole="button"
          accessibilityLabel={`Call or text ${contact.phoneNumber} for ${task.title}`}
        >
          {/* Accent, not the iOS phone-app green: in this row green already
              means done (the checkbox) or ready (the timer), and the link and
              timer buttons beside it are what "a control on this row" looks
              like here. The handset glyph is what separates it from the link. */}
          <Ionicons name="call" size={iconSize.md} color={colors.text} />
        </HoverTouchable>
      )}

      {!selectionMode && showActions && emailUrl && (
        <HoverTouchable
          activeOpacity={interaction.activeOpacity}
          onPress={handleEmail}
          hitSlop={8}
          style={styles.emailBtn}
          accessibilityRole="button"
          accessibilityLabel={`Email ${contact.emailAddress} for ${task.title}`}
        >
          <Ionicons name="mail" size={iconSize.md} color={colors.text} />
        </HoverTouchable>
      )}

      {travelFold ? (
        !selectionMode && showActions && (
          <HoverTouchable
            activeOpacity={interaction.activeOpacity}
            onPress={() => { haptics.tap(); animateLayout(); setTravelOpen(open => !open); }}
            hitSlop={8}
            style={styles.travelFoldBtn}
            accessibilityRole="button"
            accessibilityState={{ expanded: travelOpen }}
            accessibilityLabel={travelOpen ? `Hide ways to get there for ${task.title}` : `Show ways to get there for ${task.title}`}
          >
            <RotatingChevron open={travelOpen} size={iconSize.sm} color={colors.textSecondary} />
          </HoverTouchable>
        )
      ) : travelPending && travelCompareModes ? (
        // Holds the chevron's place while the estimates load, so the row
        // doesn't swap its action buttons for it when they arrive.
        !selectionMode && showActions && (
          <View
            style={[styles.travelFoldBtn, { opacity: 0.4 }]}
            pointerEvents="none"
            accessibilityLabel="Checking travel time"
          >
            <RotatingChevron open={false} size={iconSize.sm} color={colors.textSecondary} />
          </View>
        )
      ) : trailingActions}

      {!selectionMode && canShowPin && pinButton}

      {showActions && (
        <SpotlitSwipeActionButtons
          overlayOnHover
          enabled={!selectionMode}
          whenAction={swipeWhen}
          selectAction={swipeSelect}
        />
      )}

      {/* Takes the slot the row's action buttons vacate on entering selection
          mode, so nothing else has to move aside for it — and it mounts and
          unmounts in the same commit they do, which is what gives it its fade
          (animateLayout in enterSelectionMode/exitSelection). */}
      {selectionMode && (
        <View style={styles.lineBox}>
          <SelectionDot selected={shownSelected} onPress={selectFromRow} />
        </View>
      )}

      {/* Every way of getting there as one track, so the shortest is
          visible before leaving. The chosen one is raised; the others
          switch the event to them, and a tap on the chosen one opens the
          "Getting there" card. One control rather than a pill each. It is
          the row's last child so `rowWrap` puts it on a line of its own,
          the full width of the card under the checkbox, title and buttons. */}
      {travelFold && travelOpen && (
        <View style={styles.travelStrip} pointerEvents={selectionMode ? 'none' : 'auto'}>
          {travelTimeline && travelArrival !== null && (
            <>
              <View style={styles.travelTimeline}>
                <View style={styles.travelTimelineEnd}>
                  <Text style={[styles.travelTimelineTime, travelAsap && styles.leaveAsapLabel]}>{travelAsap ? 'ASAP' : reminderTimeLabel}</Text>
                  <Text style={styles.travelTimelineCaption}>Leave</Text>
                </View>
                <View style={styles.travelTimelineTrack}>
                  <View style={styles.travelTimelineLine} />
                  {(() => {
                    const inUse = travelOptions.find(c => c.selected);
                    return inUse ? (
                      <View style={styles.travelTimelineMode} accessibilityLabel={`${inUse.label}, ${inUse.duration}`}>
                        <Ionicons name={TRAVEL_CHOICE_ICONS[inUse.mode] as keyof typeof Ionicons.glyphMap} size={iconSize.sm} color={colors.accentText} />
                        <Text style={styles.travelTimelineCaption}>{inUse.duration}</Text>
                      </View>
                    ) : null;
                  })()}
                  <View style={styles.travelTimelineLine} />
                </View>
                <View style={[styles.travelTimelineEnd, styles.travelTimelineEndRight]}>
                  <Text style={styles.travelTimelineTime}>{travelArrival.arriveAt}</Text>
                  <Text style={styles.travelTimelineCaption}>Arrive</Text>
                </View>
              </View>
              {/* Which train the transit time is for. Only while transit is the way in use: the route is
                  the subway's, so it would contradict a car or a walk. */}
              {travelHeld?.mode === 'transit' && travelHeld.train && <TrainRouteCard route={travelHeld.train} />}
              <HoverTouchable
                style={[styles.travelStartsStrip, travelArrival.late && styles.travelStartsStripLate]}
                disabled={selectionMode}
                onPress={() => { haptics.tap(); setShowArrivePicker(true); }}
                hitSlop={8}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="button"
                accessibilityLabel={travelArrival.text}
                accessibilityHint="Choose how early to arrive"
              >
                <Ionicons name="flag-outline" size={iconSize.xs} color={travelArrival.late ? colors.warningText : colors.textSecondary} />
                <Text style={travelArrival.late ? styles.travelDisruptionLabel : styles.scheduledLabel} numberOfLines={2}>
                  {travelArrival.late
                    ? `${travelArrival.started ? 'Started' : 'Starts'} ${travelArrival.startsAt}. You would be ${travelArrival.lateMinutes} min late.`
                    : `${travelArrival.started ? 'Started' : 'Starts'} ${travelArrival.startsAt}`}
                </Text>
                <Ionicons name="chevron-forward" size={iconSize.xs} color={colors.textTertiary} />
              </HoverTouchable>
            </>
          )}
          <SegmentedControl
            label="Way of getting there"
            value={travelOptions.find(c => c.selected)?.mode ?? null}
            options={travelOptions.map(choice => ({
              value: choice.mode,
              label: choice.duration,
              icon: TRAVEL_CHOICE_ICONS[choice.mode],
              accessibilityLabel: `${choice.label}${choice.fastest ? ', fastest' : ''}${choice.selected ? ', in use' : ''}`,
            }))}
            onChange={mode => {
              const choice = travelOptions.find(c => c.mode === mode);
              if (choice) handleTravelChoice(choice);
            }}
            onDeselect={() => {
              const choice = travelOptions.find(c => c.selected);
              if (choice) handleTravelChoice(choice);
            }}
          />
          <View style={styles.travelFooter}>
            {travelOriginText !== null && (
              <HoverTouchable
                activeOpacity={interaction.activeOpacity}
                onPress={() => { haptics.tap(); setShowOriginPicker(true); }}
                hitSlop={8}
                style={styles.travelOriginBtn}
                accessibilityRole="button"
                accessibilityLabel={`${travelOriginText.replace(/:$/, '')}. Change where the trip starts`}
              >
                <Text style={styles.travelOriginLabel}>{travelOriginText.replace(/:$/, '')}</Text>
                <Ionicons name="chevron-forward" size={iconSize.xs} color={colors.textSecondary} />
              </HoverTouchable>
            )}
            <View style={styles.travelFooterActions}>{trailingActions}</View>
          </View>
        </View>
      )}
    </View>
  );

  const expandedPanel = (
    <Reanimated.View style={[expandedPanelStyle, styles.expandedPanelClip]}>
      {/* Absolutely positioned so it always lays out at natural height for
          measurement, independent of the animated clipping height above.
          Top-anchored: the growing card uncovers the content in place, and
          cardClip keeps the slice edge's corners rounded.

          Built the first time the row expands and kept from then on, rather
          than for every row: it is most of a row's views (the subtask list,
          the add field, the action buttons), and neither list virtualizes, so
          every collapsed row on Today and Later used to carry a full panel
          nobody had opened, through every mount, render and tab return. The
          first expand measures it a frame in, while the eased height is
          still near zero. */}
      {panelMounted && (
      <View
        style={styles.panelMeasure}
        // Guarded like AnimatedCollapsible's: this feeds the animated height
        // above it, so an accepted measurement re-runs that style on the UI
        // thread — and a pixel-grid rounding difference is not a content
        // change. Unguarded, an expanded row inside a stack re-applied its
        // height on every layout pass of the section animating around it.
        onLayout={e => {
          if (!e.nativeEvent?.layout) return;
          // See handleItemLayout above: read now, close over the number, not `e`.
          const height = e.nativeEvent.layout.height;
          panelHeight.value = nextMeasuredHeight(panelHeight.value, height);
        }}
      >
      <View style={styles.expandedPanel}>
        {!selectionMode && (
          <>
            {/* The name behind the truncation worry: a source task's title
                has no length limit, so the collapsed row's meta chip stays
                icon-only (see the notes chip's own note on that trade) and
                the full sentence lives here instead, where it can wrap freely
                rather than clipping mid-word next to a date or category chip. */}
            {!!task.followUpTaskSourceTitle && (
              <View style={[styles.calendarReviewEventRow, styles.followUpTaskSourceRow]}>
                <Ionicons name="sparkles" size={12} color={colors.textSecondary} style={styles.followUpTaskSourceIcon} />
                <Text style={[styles.expandMeta, styles.followUpTaskSourceText]}>
                  Follow-up task, added when “{task.followUpTaskSourceTitle}” was completed
                </Text>
              </View>
            )}

            {/* The other direction: this task carries its own follow-up rule.
                Reads the tally straight off the row (followUpCompletionsLeft),
                same number the editor's stepper is building toward, so a
                pre-existing task with the rule already running says where it
                stands without opening the editor to find out. */}
            {followUpRule !== null && followUpCompletionsLeft !== null && (
              <View style={[styles.calendarReviewEventRow, styles.followUpTaskSourceRow]}>
                <Ionicons name="sparkles-outline" size={12} color={colors.textSecondary} style={styles.followUpTaskSourceIcon} />
                <Text style={[styles.expandMeta, styles.followUpTaskSourceText]}>
                  {followUpCompletionsLeft} more {followUpCompletionsLeft === 1 ? 'completion' : 'completions'} until “{followUpRule.title}” is added
                </Text>
              </View>
            )}

            {/* Read-only on purpose: these are options, not subtasks, and
                ticking one here would be the bypass the whole feature exists
                to close. Shared with the Logbook's week sheet. */}
            {isRotation && (
              <View style={[
                styles.sectionEnd,
                hasFollowUpRows && styles.sectionDivider,
              ]}>
                <RotationChecklist task={task} />
              </View>
            )}

            {/* Only while the task has subtasks (see showSubtaskSection). The
                "Add subtask" field below is the last row of the list, so a
                task with none shows no section at all. */}
            {showSubtaskSection && (
            <View style={[
              styles.subtaskSection,
              // First thing in the panel: reach up over its top padding so
              // the rail starts at the task's own row instead of floating
              // below it. Anything above it (a follow-up line, a rotation
              // checklist) takes the divider instead.
              hasFollowUpRows || isRotation ? styles.sectionDivider : styles.subtaskSectionFirst,
            ]}>
              {subtasks.length > 0 && (
                <SortableList
                  onDragStateChange={onSubtaskDragStateChange}
                  data={subtasks}
                  onReorder={(newData) => reorderSubtasks(task.id, newData.map(s => s.id))}
                  renderItem={(sub, i, drag) => {
                    // This subtask's stretch of the countdown, if it was given
                    // one. The clock decides how it reads — the tick box beside
                    // it stays a separate answer to a separate question.
                    const segment = segments.find(s => s.id === sub.id) ?? null;
                    const phase = segment ? segmentPhase(segment, timerElapsedNow) : null;
                    const subDone = subtaskOverrides[sub.id] ?? sub.completed;
                    return (
                    // The add-subtask row pinned below the list is always the
                    // true last row, except on a notice, which has none.
                    <View style={styles.subtaskRow}>
                      <SubtaskRail last={!!notice && i === subtasks.length - 1} color={colors.separator} />
                      <HoverTouchable
                        activeOpacity={interaction.activeOpacity}
                        // A check is the small-check haptic (a grocery row's
                        // too); unchecking is a tap.
                        onPress={() => {
                          if (subDone) haptics.tap();
                          else haptics.impactLight();
                          setSubtaskOverrides(prev => ({ ...prev, [sub.id]: !subDone }));
                          subtaskWritesPending.current += 1;
                          // A frame later, so the tick commits and starts before
                          // the screen-wide render the write causes (as the pin does).
                          requestAnimationFrame(() => {
                            toggleSubtask(sub.id);
                            subtaskWritesPending.current -= 1;
                            if (subtaskWritesPending.current === 0) setSubtaskOverrides({});
                          });
                        }}
                        // Same split as the row checkbox above — the gap to the
                        // title is this box's, so the title wrapper runs at 0 on
                        // its left. Vertical stays at 8: the subtask row is only
                        // ~32pt tall and hit-testing clips at its bounds.
                        hitSlop={{ top: 8, bottom: 8, left: 12, right: 12 }}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: subDone }}
                        accessibilityLabel={sub.title}
                      >
                        <CheckPop checked={subDone} style={styles.subtaskCheck} checkedStyle={styles.subtaskCheckDone}>
                          <Ionicons name="checkmark" size={8} color={colors.doneMark} />
                        </CheckPop>
                      </HoverTouchable>
                      {editingSubtaskId === sub.id ? (
                        <TextField
                          ref={subtaskTitleInputRef}
                          style={styles.subtaskTitleInput}
                          value={subtaskTitleEdit}
                          onChangeText={setSubtaskTitleEdit}
                          onBlur={() => saveSubtaskTitle(sub)}
                          onSubmitEditing={() => saveSubtaskTitleAndFocusAdd(sub)}
                          returnKeyType="next"
                          maxLength={TITLE_MAX_LENGTH}
                          blurOnSubmit={false}
                          autoFocus
                        />
                      ) : (
                        <TouchableOpacity
                          style={styles.subtaskTitleWrapper}
                          onPress={() => handleSubtaskTitleTap(sub)}
                          onLongPress={drag}
                          delayLongPress={interaction.delayLongPress}
                          activeOpacity={interaction.activeOpacity}
                          hitSlop={{ top: 8, bottom: 8, left: 0, right: 8 }}
                        >
                          <Text style={[
                            styles.subtaskTitle,
                            subDone && styles.subtaskTitleDone,
                          ]} numberOfLines={2}>
                            {sub.title}
                          </Text>
                        </TouchableOpacity>
                      )}
                      {segment && (
                        <Text
                          style={[
                            styles.subtaskSegment,
                            phase === 'active' && styles.subtaskSegmentActive,
                            phase === 'done' && styles.subtaskSegmentDone,
                          ]}
                          numberOfLines={1}
                          accessibilityLabel={
                            phase === 'active'
                              ? `${formatStopwatch(segmentRemaining(segment, timerElapsedNow))} left of ${formatDuration(segment.minutes)}`
                              : phase === 'done'
                                ? `${formatDuration(segment.minutes)}, timer past this`
                                : `${formatDuration(segment.minutes)} of the timer`
                          }
                        >
                          {phase === 'active'
                            ? formatStopwatch(segmentRemaining(segment, timerElapsedNow))
                            : formatDuration(segment.minutes)}
                        </Text>
                      )}
                      <HoverTouchable
                        activeOpacity={interaction.activeOpacity}
                        onPress={() => {
                          haptics.tap();
                          deleteSubtask(sub.id);
                        }}
                        hitSlop={8}
                        style={styles.subtaskDeleteBtn}
                        accessibilityRole="button"
                        accessibilityLabel={`Delete ${sub.title}`}
                      >
                        <Ionicons name="close" size={14} color={colors.textSecondary} />
                      </HoverTouchable>
                    </View>
                    );
                  }}
                />
              )}
              {/* Always here on an ordinary task, mirroring the editor's own
                  always-visible field — adding a subtask from the row
                  shouldn't need a trip into the full editor (see
                  commitNewSubtask). A notice offers no subtasks at all. */}
              {!notice && (
              <View style={styles.subtaskRow}>
                <SubtaskRail last color={colors.separator} />
                <Ionicons name="add" size={SUBTASK_CHECKBOX_SIZE} color={colors.accentText} />
                <TextField
                  ref={newSubtaskInputRef}
                  style={styles.subtaskTitleInput}
                  value={newSubtaskTitle}
                  onChangeText={setNewSubtaskTitle}
                  placeholder="Add subtask"
                  placeholderTextColor={colors.textTertiary}
                  maxLength={TITLE_MAX_LENGTH}
                  returnKeyType="done"
                  blurOnSubmit={false}
                  onSubmitEditing={commitNewSubtask}
                  onBlur={commitNewSubtask}
                />
              </View>
              )}
            </View>
            )}

            {/* Under the subtasks, not above them: with the notes between,
                the rail drawn from the task's row down to its subtasks
                started at a paragraph rather than at the task. */}
            {shownNotes.length > 0 && (
              <View style={[
                styles.sectionEnd,
                (showSubtaskSection || isRotation || hasFollowUpRows) && styles.sectionDivider,
              ]}>
                <Text style={styles.expandNotes} selectable>{shownNotes}</Text>
              </View>
            )}

            {/* Photos and files, under the notes they usually go with. Read
                only here: they are added and removed in the editor. */}
            {(task.attachments ?? []).length > 0 && (
              <View style={[
                styles.sectionEnd,
                (shownNotes.length === 0 && (showSubtaskSection || isRotation || hasFollowUpRows)) && styles.sectionDivider,
              ]}>
                <View style={styles.expandAttachments}>
                  <TaskAttachmentStrip attachments={task.attachments ?? []} title={task.title} size={52} />
                </View>
              </View>
            )}

            {/* The one-line facts about the task (repeat, series, chain,
                countdown, time spent) read as one block under one divider.
                Each row used to draw its own, which stacked four hairlines on
                a recurring timed task and made the panel look ruled. */}
            {hasFactRows && (
            <View style={[styles.factRows, panelSectionAbove && styles.sectionDivider]}>
              {task.recurrenceType !== 'none' && (
                <View style={styles.recurrenceRow}>
                  <Ionicons name="repeat" size={12} color={colors.textSecondary} />
                  <Text style={styles.expandMeta}>{describeTaskRecurrence(task)}</Text>
                  {hoursUnlockTime && (
                    <Text style={[styles.expandMeta, styles.nextFact]}>Unlocks {hoursUnlockTime}</Text>
                  )}
                  {shownStreak > 0 && (
                    <View style={[styles.streakBadge, styles.nextFact]}>
                      <Ionicons name="flame" size={12} color={streakColor} />
                      <Text style={styles.expandMeta}>{shownStreak}</Text>
                    </View>
                  )}
                </View>
              )}

              {otherSeriesDates !== '' && (
                <View style={styles.recurrenceRow}>
                  <Ionicons name="calendar-number-outline" size={12} color={colors.textSecondary} />
                  <Text style={styles.expandMeta}>Also on {otherSeriesDates}</Text>
                </View>
              )}

              {chainStepPreview && (
                <TouchableOpacity
                  style={styles.recurrenceRow}
                  onPress={() => { haptics.tap(); animateLayout(); setChainStepsExpanded(v => !v); }}
                  activeOpacity={interaction.activeOpacity}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: chainStepsExpanded }}
                  accessibilityLabel={
                    chainStepsExpanded
                      ? `Collapse the ${chainStepPreview.total}-step chain${chainName ? ` “${chainName}”` : ''}`
                      : `Show all ${chainStepPreview.total} steps of the chain${chainName ? ` “${chainName}”` : ''}, currently on ${chainStepPreview.currentTitle}`
                  }
                >
                  <Ionicons name="git-commit" size={12} color={colors.textSecondary} />
                  {chainStepsExpanded ? (
                    <Text style={styles.expandMeta}>
                      {chainName || 'Chain'}: {chainStepPreview.total} steps
                    </Text>
                  ) : (
                    <Text style={styles.expandMeta} numberOfLines={1}>
                      {chainName || 'Chain'} {chainStepPreview.currentIdx + 1}/{chainStepPreview.total}:{' '}
                      <Text style={styles.expandMetaActive}>On: {chainStepPreview.currentTitle}</Text>
                      {chainStepPreview.nextTitle ? ` → Next: ${chainStepPreview.nextTitle}` : ''}
                    </Text>
                  )}
                  <View style={styles.chainExpandSpacer} />
                  <RotatingChevron open={chainStepsExpanded} size={12} color={colors.textSecondary} />
                </TouchableOpacity>
              )}

              {chainStepsExpanded && chainStepPreview && (
                <View style={styles.chainStepsList}>
                  {task.chainItems.map((item, i) => {
                    const isDone = i < chainStepIndex;
                    const isCurrent = i === chainStepIndex;
                    return (
                      <View key={item.id} style={styles.chainStepListRow}>
                        <View style={[
                          styles.chainStepListDot,
                          isDone && styles.chainStepListDotDone,
                          isCurrent && styles.chainStepListDotActive,
                        ]}>
                          {isDone ? (
                            <Ionicons name="checkmark" size={9} color={colors.doneMark} />
                          ) : (
                            <Text maxFontSizeMultiplier={textScale.fixed} style={[
                              styles.chainStepListDotText,
                              isCurrent && styles.chainStepListDotTextActive,
                            ]}>
                              {i + 1}
                            </Text>
                          )}
                        </View>
                        <Text style={[
                          styles.chainStepListTitle,
                          isDone && styles.chainStepListTitleDone,
                          isCurrent && styles.chainStepListTitleActive,
                        ]} numberOfLines={2}>
                          {item.title}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              )}

              {/* The task's own answer, read live off the calendar store — see
                  the calendarReviewEvents comment above. This is the whole of a
                  review task's panel now (the subtask section and the action row
                  are both gone on a notice), which is why the divider asks
                  whether anything is actually above it. */}
              {task.generatedKind === 'calendarReview' && (
                <View style={styles.expandSection}>
                  {calendarReviewEvents.length > 0 ? (
                    calendarReviewEvents.map(event => (
                      <View key={event.id} style={styles.calendarReviewEventRow}>
                        <Ionicons name="calendar-outline" size={12} color={colors.textSecondary} />
                        <Text style={styles.expandMeta}>
                          {event.allDay ? 'All day' : formatTimeOfDay(new Date(event.start))}
                        </Text>
                        <Text style={[styles.expandMeta, styles.nextFact, styles.calendarReviewEventTitle]} numberOfLines={1}>
                          {event.title || 'Event'}
                        </Text>
                      </View>
                    ))
                  ) : (
                    <Text style={styles.expandMeta}>No events found</Text>
                  )}
                  {/* Forces a fresh read off the device calendar right from the
                      review task, rather than only whatever's already sitting
                      in the store — see useCalendarStore's own refresh(). */}
                  <TouchableOpacity
                    activeOpacity={interaction.activeOpacity}
                    onPress={() => { haptics.tap(); useCalendarStore.getState().refresh(); }}
                    style={styles.calendarReviewSyncRow}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Sync calendar now"
                  >
                    <Ionicons name="refresh-outline" size={12} color={colors.accent} />
                    <Text style={[styles.expandMeta, { color: colors.accent }]}>Sync now</Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* The events with a person or place to add, each answered in
                  place. A component of its own (EventDetailsPanel.tsx) so the
                  calendar and people reads mount only on this one row. */}
              {task.generatedKind === 'eventDetails' && <EventDetailsPanel taskId={task.id} />}

              {timed && (
                <View style={styles.countdownRow}>
                  <View style={styles.countdownHeader}>
                    <Ionicons
                      name={timerReady ? 'checkmark-circle' : 'timer-outline'}
                      size={12}
                      color={timerReady ? colors.green : colors.textSecondary}
                    />
                    <Text style={styles.expandMeta}>
                      {timerReady
                        ? `${isQuota ? 'Ready to log' : 'Ready to complete'}: ${formatDuration(task.timedMinutes!)} done`
                        : `${formatStopwatch(remainingSeconds)} left of ${formatDuration(task.timedMinutes!)}`}
                    </Text>
                  </View>
                  {/* An empty track before the timer has run only repeats
                      the line above, and drew one more rule across the panel. */}
                  {(timerRunning || task.timerElapsedSeconds > 0) && (
                    <ProgressBar progress={countdownProgress} height={4} accessibilityLabel="Countdown" />
                  )}
                </View>
              )}

              {/* The same shape for a health target, and deliberately so: it is
                  the same idea (a number the row is waiting on) and a second
                  treatment would be two vocabularies for one thing. What differs
                  is the "no reading" state, which the timer cannot have — the
                  bar draws empty and the line says nothing was recorded rather
                  than reporting a zero somebody might have walked. */}
              {healthTargeted && (
                <View style={styles.countdownRow}>
                  <View style={styles.countdownHeader}>
                    <Ionicons
                      name={healthReady ? 'checkmark-circle' : healthIcon}
                      size={12}
                      color={healthReady ? colors.green : colors.textSecondary}
                    />
                    <Text style={styles.expandMeta}>
                      {healthLabel === null
                        ? 'Nothing recorded in Apple Health for today yet'
                        : healthReady
                          ? `Ready to complete: ${healthLabel}`
                          : healthLabel}
                    </Text>
                  </View>
                  <ProgressBar progress={healthTargetProgress(healthState, healthValue)} height={4} accessibilityLabel="Health target" />
                </View>
              )}

              {/* The stopwatch and a focus session's Done tap are the only
                  writers of `actualMinutes`, so this readout is also the only
                  place a mistimed run can be put right — stop it ten minutes
                  late and the number is wrong for good otherwise, estimate
                  included (`applyMeasuredTime`). Editing in place rather than
                  back in the editor because this is where you are when you
                  notice. */}
              {task.actualMinutes != null && (
                <View style={styles.recurrenceRow}>
                  <Ionicons name="timer-outline" size={12} color={colors.textSecondary} />
                  {editingTimed ? (
                    <>
                      <Text style={styles.expandMeta}>Timed:</Text>
                      <StepMinutes
                        value={timedDraft}
                        label={task.title}
                        what="Time spent"
                        onChange={setTimedDraft}
                      />
                      <TouchableOpacity
                        onPress={() => {
                          if (timedDraft == null) return;
                          haptics.tap();
                          setMeasuredTime(task.id, timedDraft);
                          setEditingTimed(false);
                        }}
                        disabled={timedDraft == null}
                        hitSlop={8}
                        activeOpacity={interaction.activeOpacity}
                        accessibilityRole="button"
                        accessibilityLabel={`Save time spent on ${task.title}`}
                      >
                        <Text style={[
                          styles.timedEditAction,
                          timedDraft == null && styles.timedEditActionDisabled,
                        ]}>
                          {BUTTON_LABEL.save}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => { haptics.tap(); setEditingTimed(false); }}
                        hitSlop={8}
                        activeOpacity={interaction.activeOpacity}
                        accessibilityRole="button"
                        accessibilityLabel={`Cancel editing time spent on ${task.title}`}
                      >
                        <Text style={styles.timedEditCancel}>{BUTTON_LABEL.cancel}</Text>
                      </TouchableOpacity>
                      {/* StepMinutes above asks for this bar by nativeID, and a
                          row is the one place that ask had nothing answering it
                          — the task and template editors mount their own, but a
                          row edits inline on whichever screen it's on. Mounted
                          here rather than on those five screens so it can't be
                          missed off a sixth, and gated on editingTimed because
                          that's exactly when the field exists. */}
                      <NumberPadAccessory />
                    </>
                  ) : (
                    <TouchableOpacity
                      onPress={() => {
                        haptics.tap();
                        setTimedDraft(task.actualMinutes);
                        setEditingTimed(true);
                      }}
                      hitSlop={8}
                      activeOpacity={interaction.activeOpacity}
                      accessibilityRole="button"
                      accessibilityLabel={`Time spent on ${task.title}: ${formatDuration(task.actualMinutes)}. Tap to correct.`}
                    >
                      <Text style={styles.expandMeta}>
                        Timed: {formatDuration(task.actualMinutes)}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
            </View>
            )}

            {/* Every control in here is task management — the reschedule
                chip, duplicate, Edit, and the timer/skip/chain buttons on the
                left — so a notice drops the row rather than emptying it out
                (see `notice`). Nothing a notice kind has reaches the left half
                anyway: none of them is timed, a quota, recurring or chained. */}
            {onEdit && !notice && (
              // No divider: the buttons read as controls without a rule
              // over them, and the section above's own bottom gap sets them
              // off the content.
              <View style={styles.editSection}>
                <View style={styles.editSectionLeft}>
                  {/* The workout this task is for. Finishing it in workout
                      mode completes this occurrence; the checkbox completes
                      it without one, as ever. */}
                  {showActions && hasWorkout && !task.completed && (
                    <PressableScale
                      style={styles.workoutBtn}
                      onPress={() => startWorkout(task.workoutProgramId
                        ? { programId: task.workoutProgramId, taskId: task.id }
                        : { routineId: task.workoutRoutineId, taskId: task.id })}
                      hitSlop={8}
                      accessibilityLabel={`Start the workout for ${task.title}`}
                    >
                      <Ionicons name="play" size={iconSize.xs} color={colors.accentText} />
                      <Text style={styles.workoutBtnText}>Workout</Text>
                    </PressableScale>
                  )}
                  {showActions && timed && (
                    <View style={styles.timerRunningGroup}>
                      <HoverTouchable
                        onPress={handleTimerToggle}
                        hitSlop={8}
                        style={[styles.timerPill, timerReady && styles.timerPillReady]}
                        activeOpacity={interaction.activeOpacity}
                        accessibilityRole="button"
                        accessibilityLabel={
                          timerRunning ? `Pause timer for ${task.title}` : `Start timer for ${task.title}`
                        }
                        accessibilityValue={{ text: formatStopwatch(remainingSeconds) }}
                      >
                        <Ionicons
                          name={timerRunning ? 'pause' : 'play'}
                          size={10}
                          color={timerReady ? colors.onFill : colors.onAccent}
                        />
                        <Text style={[styles.timerPillText, timerReady && styles.timerPillTextReady]}>
                          {formatStopwatch(remainingSeconds)}
                        </Text>
                      </HoverTouchable>
                      {(timerRunning || task.timerElapsedSeconds > 0) && (
                        <HoverTouchable
                          onPress={handleResetTimer}
                          hitSlop={8}
                          activeOpacity={interaction.activeOpacity}
                          accessibilityRole="button"
                          accessibilityLabel={`Reset timer for ${task.title}`}
                        >
                          <Ionicons name="trash-outline" size={iconSize.xs} color={colors.textSecondary} />
                        </HoverTouchable>
                      )}
                    </View>
                  )}
                  {showActions && !timed && !listRow && (
                    timerRunning ? (
                    <View style={styles.timerRunningGroup}>
                      <HoverTouchable
                        onPress={handleTimerToggle}
                        hitSlop={8}
                        style={styles.timerPill}
                        activeOpacity={interaction.activeOpacity}
                        accessibilityRole="button"
                        accessibilityLabel={`Stop timer for ${task.title}`}
                        accessibilityValue={{ text: formatStopwatch(elapsedSeconds) }}
                      >
                        <Ionicons name="stop" size={10} color={colors.onAccent} />
                        <Text style={styles.timerPillText}>{formatStopwatch(elapsedSeconds)}</Text>
                      </HoverTouchable>
                      <HoverTouchable
                        onPress={handleDiscardTimer}
                        hitSlop={8}
                        activeOpacity={interaction.activeOpacity}
                        accessibilityRole="button"
                        accessibilityLabel={`Discard timer for ${task.title}`}
                      >
                        <Ionicons name="trash-outline" size={iconSize.xs} color={colors.textSecondary} />
                      </HoverTouchable>
                    </View>
                    ) : (
                    <PressableScale
                      style={styles.iconActionBtn}
                      onPress={handleTimerToggle}
                      hitSlop={8}
                      accessibilityLabel={`Start timer for ${task.title}`}
                    >
                      <Ionicons name="timer-outline" size={iconSize.sm} color={colors.textSecondary} />
                    </PressableScale>
                    )
                  )}
                  {/* A run whose window is a default rather than a
                      commitment: tapping this begins today's from now, so a
                      day that starts at 10:30 gets its cadence from 10:30
                      instead of counting the hours you weren't at your desk
                      as ones you fell behind in. Only offered while the run
                      hasn't been started and hasn't already been caught up —
                      once either is true there is nothing left to move. */}
                  {showActions && canStartQuotaRun && (
                    <PressableScale
                      style={styles.iconActionBtn}
                      onPress={async () => {
                        haptics.impactLight();
                        startQuotaRun(task.id);
                      }}
                      hitSlop={8}
                      accessibilityLabel={`Start today’s run of ${task.title} now`}
                    >
                      <Ionicons name="play-circle-outline" size={iconSize.sm} color={colors.textSecondary} />
                    </PressableScale>
                  )}
                  {/* Mark missed, Skip, ending a chain, and moving between its
                      steps live in the long-press menu on the checkbox
                      (CompletionOptionsMenu), not here: nine buttons in a
                      panel read as noise, and the menu already held the first
                      two. Where that menu isn't offered (a repeat not yet
                      due, a negative habit) the two that still apply stay
                      here. */}
                  {!completionMenuOffered && canMiss && (
                    <PressableScale
                      style={styles.iconActionBtn}
                      onPress={async () => {
                        haptics.impactMedium();
                        handleMiss();
                      }}
                      hitSlop={8}
                      accessibilityLabel={
                        recurrenceNotYetDue
                          ? `Skip this repeat of ${task.title}`
                          : task.recurrenceType === 'none'
                            ? `Mark ${task.title} missed`
                            : `Mark ${task.title} missed and move on to its next repeat`
                      }
                    >
                      <Ionicons name="close-circle-outline" size={iconSize.sm} color={colors.textSecondary} />
                    </PressableScale>
                  )}
                  {/* Opens that same menu from a button, since a long-press
                      nothing on screen mentions was the only other way to
                      reach Skip, Mark missed and Someone else did it. */}
                  {showActions && completionMenuOffered && (
                    <PressableScale
                      style={styles.iconActionBtn}
                      onPress={openCompletionMenu}
                      hitSlop={8}
                      accessibilityLabel={`More options for ${task.title}`}
                    >
                      <Ionicons name="ellipsis-horizontal" size={iconSize.sm} color={colors.textSecondary} />
                    </PressableScale>
                  )}
                </View>
                <View style={styles.editSectionRight}>
                  {listRow ? (
                    // Delete in place of Set date on a list line: a line has
                    // no date to set, and deleting one otherwise took the bulk
                    // bar or the editor. Not on a swipe (see SwipeableRow),
                    // and deleteTask raises the Undo bar.
                    <PressableScale
                      style={styles.iconActionBtn}
                      onPress={() => {
                        haptics.tap();
                        // The line fades and the ones below close up, where
                        // they used to jump.
                        animateLayout();
                        if (!deleteTask(task.id)) explainLockedDelete();
                      }}
                      hitSlop={8}
                      accessibilityLabel={`Delete ${task.title}`}
                    >
                      <Ionicons name="trash-outline" size={iconSize.sm} color={colors.red} />
                    </PressableScale>
                  ) : (
                  <HoverTouchable
                    style={[styles.editBtn, !task.dueDate && styles.editBtnIconOnly]}
                    onPress={() => setShowWhenPicker(true)}
                    activeOpacity={interaction.activeOpacity}
                    accessibilityLabel={task.dueDate ? `Change date, currently ${formatTaskDate(task)}` : 'Set date'}
                  >
                    <Ionicons
                      name="calendar-outline"
                      size={iconSize.sm}
                      color={task.dueDate ? colors.accent : colors.textSecondary}
                    />
                    {task.dueDate && (
                      <Text style={styles.editBtnText}>{formatTaskDate(task)}</Text>
                    )}
                  </HoverTouchable>
                  )}
                  {!completionMenuOffered && (
                    <PressableScale
                      style={styles.iconActionBtn}
                      onPress={async () => {
                        haptics.tap();
                        duplicateTask(task.id);
                      }}
                      hitSlop={8}
                      accessibilityLabel={`Duplicate ${task.title}`}
                    >
                      <Ionicons name="duplicate-outline" size={iconSize.sm} color={colors.textSecondary} />
                    </PressableScale>
                  )}
                  {/* Only where it fits: a row with the "..." menu is already at the
                      width of the panel, so it gets this there instead. */}
                  {!completionMenuOffered && (
                    <PressableScale
                      style={styles.iconActionBtn}
                      onPress={() => {
                        haptics.tap();
                        completionActions.onDiscuss();
                      }}
                      hitSlop={8}
                      accessibilityLabel={`Discuss ${task.title} with Claude`}
                    >
                      <Ionicons name="chatbubble-ellipses-outline" size={iconSize.sm} color={colors.textSecondary} />
                    </PressableScale>
                  )}
                  {/* A list line already has its trash in the date's place.
                      Every other row asks what its kind needs asked first
                      (missed instead, this date or all), the same questions
                      the editor's Delete asks. */}
                  {!listRow && (
                    <PressableScale
                      style={styles.iconActionBtn}
                      onPress={() => {
                        haptics.tap();
                        confirmDeleteTask(task);
                      }}
                      hitSlop={8}
                      accessibilityLabel={`Delete ${task.title}`}
                    >
                      <Ionicons name="trash-outline" size={iconSize.sm} color={colors.red} />
                    </PressableScale>
                  )}
                  {/* Back to where the app was told to write this: the
                      generator's row on Automations, or its rule list. In the
                      panel rather than on the collapsed row, whose width is the
                      title's and its own link's. */}
                  {automationLinkButton}
                  <PressableScale
                    style={[styles.iconActionBtn, styles.iconActionBtnAccent]}
                    onPress={() => onEdit(task.id)}
                    hitSlop={8}
                    accessibilityLabel={`Edit ${task.title}`}
                  >
                    <Ionicons name="create-outline" size={iconSize.sm} color={colors.accent} />
                  </PressableScale>
                </View>
              </View>
            )}

            {/* A notice drops the action row above, but its way back to the
                automation that wrote it stays. */}
            {notice && automationLinkButton && (
              <View style={styles.editSection}>
                <View style={styles.editSectionRight}>{automationLinkButton}</View>
              </View>
            )}
          </>
        )}
      </View>
      </View>
      )}
    </Reanimated.View>
  );

  // ==== the ways to close a task without ticking it ====
  // One list, read by the checkbox's hold menu and by the right-click menu below. They were each
  // working out what a task is offered, and a Mac has no hold to open the first, so the second
  // listed none of it: a repeating task offered Skip, Mark missed and the rest to a finger and
  // nothing to a pointer. Which of these exist, and what each does, is decided here only.
  // Worked out only once the menu has been opened, since it runs the whole skip computation.
  const chainStepsRemain = !!chainStep && chainStepIndex < task.chainItems.length - 1;
  const stepsOnSchedule = completionMenuRepeats && task.chainStepOnSchedule;
  const skipChainOffered = chainStepsRemain && completionMenuRepeats;
  const skipLandsOnIso = mountCompletionMenu && completionMenuRepeats
    ? skipLandsOn(task, useSettingsStore.getState().dayResetTime, { wholeChain: skipChainOffered })
    : null;
  // Asked only once the hold menu has been opened, so rows don't each scan the coin ledger.
  const keepCoins = mountCompletionMenu && canMiss ? useTaskStore.getState().keepChargeFor(task.id) : null;
  const completionActions = {
    nextDateLabel: skipLandsOnIso ? formatScheduledDate(skipLandsOnIso) : undefined,
    // Mid-chain, skipping one step is "Skip to the next step" unless each step has its own date.
    onSkip: completionMenuRepeats ? (skipChainOffered && !stepsOnSchedule ? undefined : () => { skipNextRecurrence(task.id); afterCompletionMenuChoice(); })
      : skipRemoves ? () => {
        animateLayout();
        if (!deleteTask(task.id, { asSkip: true })) explainLockedDelete();
      }
      : undefined,
    skipRemoves,
    onSkipChain: skipChainOffered
      ? () => { skipNextRecurrence(task.id, { wholeChain: true }); afterCompletionMenuChoice(); }
      : undefined,
    missMovesToStep: chainStepsRemain && !stepsOnSchedule,
    onMiss: canMiss ? () => handleMiss() : undefined,
    keepCoins,
    onKeepCharge: keepCoins ? () => { keepAndCharge(task.id); afterCompletionMenuChoice(); } : undefined,
    onSomeoneElse: isAnsweredByRecord(task) ? undefined : handleSomeoneElse,
    // Offered only where the tick would log something, which the row's chips already say.
    onCompleteWithoutLogging: logChips.length > 0 && !isQuota && !isAnsweredByRecord(task)
      ? handleCompleteWithoutLogging
      : undefined,
    takeOffCount: meterInteractive && task.progressCount > 0 ? task.progressCount : undefined,
    onTakeOff: handleQuotaUndo,
    // Not for a task something else has to answer first: a mission, a record, a
    // day that hasn't come.
    onCompleteChain: chainStepsLeft(task) > 0 && canMiss && !recurrenceNotYetDue &&
      !isQuota && !hasMission(task) && !isAnsweredByRecord(task)
      ? handleCompleteChain
      : undefined,
    chainStepsAfter: chainStepsLeft(task),
    onNextStep: chainStepsRemain
      ? () => updateTask(task.id, { chainIndex: chainStepIndex + 1 })
      : undefined,
    onPrevStep: chainStep && chainStepIndex > 0
      ? () => updateTask(task.id, { chainIndex: chainStepIndex - 1 })
      : undefined,
    onEndChain: canMiss && chainStepsRemain &&
      (task.recurrenceType !== 'none' || isMissableMealPlanTask(task))
      ? () => handleMiss(true)
      : undefined,
    onDuplicate: () => duplicateTask(task.id),
    onDiscuss: () => { discussWithClaude(taskChatPrompt(task)); },
  };

  // ==== the right-click menu (Mac) ====
  // What the row already offers, gathered where a Mac user looks for it: the
  // pencil, the checkbox, the reschedule and select swipes, the pin button and
  // the panel's trash, each under the condition that shows it on the row. Nothing new,
  // and nothing while bulk selecting (the row is a selection target then).
  // Built only on a Mac, the one place PointerView shows it.
  const contextMenuItems: PointerMenuItem[] | undefined = !runningOnMac() || selectionMode ? undefined : [
    ...(onEdit && !notice ? [pointerMenuItem('edit', 'Edit', 'pencil')] : []),
    ...(!task.completed && !completing && !isNegative && !isRotation
      ? [pointerMenuItem('complete', 'Complete', 'checkmark.circle')]
      : []),
    ...(swipeWhen ? [pointerMenuItem('when', 'Reschedule…', 'calendar')] : []),
    ...(showActions && showPin && canPinTask(task) && !pinWaiting
      ? [pinLit ? pointerMenuItem('pin', 'Unpin', 'pin.slash') : pointerMenuItem('pin', 'Pin', 'pin')]
      : []),
    ...(swipeSelect ? [pointerMenuItem('select', 'Select', 'checklist')] : []),
    // The checkbox's hold menu, for the rows it is offered on (`completionMenuOffered`): a hold is
    // the only way to it, and a pointer has none.
    ...(completionMenuOffered && !task.completed
      ? [
          ...(completionActions.takeOffCount ? [pointerMenuItem('takeOff', 'Take One Off', 'minus.circle')] : []),
          ...(completionActions.onSkip ? [pointerMenuItem('skip', 'Skip This Time', 'forward.end')] : []),
          ...(completionActions.onSkipChain ? [pointerMenuItem('skipChain', 'Skip Entire Chain', 'forward.end')] : []),
          ...(completionActions.onKeepCharge ? [pointerMenuItem('keep', 'Didn’t Do It, Keep It', 'exclamationmark.circle')] : []),
          ...(completionActions.onMiss ? [pointerMenuItem('miss', 'Mark Missed', 'xmark.circle')] : []),
          ...(completionActions.onCompleteWithoutLogging ? [pointerMenuItem('completeWithoutLogging', 'Complete Without Logging', 'checkmark.circle.badge.xmark')] : []),
          ...(completionActions.onCompleteChain ? [pointerMenuItem('completeChain', 'Complete Entire Chain', 'checkmark.circle.fill')] : []),
          ...(completionActions.onSomeoneElse ? [pointerMenuItem('someoneElse', 'Someone Else Did It', 'person.2')] : []),
          ...(completionActions.onNextStep ? [pointerMenuItem('nextStep', 'Skip to the Next Step', 'forward')] : []),
          ...(completionActions.onPrevStep ? [pointerMenuItem('prevStep', 'Back a Step', 'backward')] : []),
          ...(completionActions.onEndChain ? [pointerMenuItem('endChain', 'Mark Missed and End the Chain', 'stop.circle')] : []),
        ]
      : []),
    // A notice is the app talking, not a task of the person's, so there is nothing to copy or duplicate.
    ...(!notice
      ? [
          pointerMenuItem('duplicate', 'Duplicate', 'plus.square.on.square'),
          pointerMenuItem('discuss', 'Discuss with Claude', 'bubble.left.and.bubble.right'),
          // Titles are drawn as plain text, which can't be selected, so this is the way to copy one.
          pointerMenuItem('copyTitle', 'Copy Title', 'doc.on.doc'),
        ]
      : []),
    // The expanded panel's trash, asking what it asks: a list line goes at
    // once (the Undo bar brings it back), anything else confirms first.
    pointerMenuItem('delete', listRow ? BUTTON_LABEL.delete : `${BUTTON_LABEL.delete}…`, 'trash', true),
  ];
  const handleContextMenu = (id: string) => {
    switch (id) {
      case 'edit': onEdit?.(task.id); return;
      // The checkbox's own dispatch for the rows offered it: a target logs one
      // unit, anything else completes.
      case 'complete': if (showQuotaMeter) handleQuotaTap(); else void handleComplete(); return;
      case 'when': swipeWhen?.onAction(); return;
      case 'pin': animateLayout(); togglePin(task.id); return;
      case 'select': swipeSelect?.onSelect(); return;
      case 'takeOff': completionActions.onTakeOff(); return;
      case 'skip': completionActions.onSkip?.(); return;
      case 'skipChain': completionActions.onSkipChain?.(); return;
      case 'miss': completionActions.onMiss?.(); return;
      case 'keep': completionActions.onKeepCharge?.(); return;
      case 'completeWithoutLogging': completionActions.onCompleteWithoutLogging?.(); return;
      case 'completeChain': completionActions.onCompleteChain?.(); return;
      case 'someoneElse': completionActions.onSomeoneElse?.(); return;
      case 'nextStep': completionActions.onNextStep?.(); return;
      case 'prevStep': completionActions.onPrevStep?.(); return;
      case 'endChain': completionActions.onEndChain?.(); return;
      case 'duplicate': completionActions.onDuplicate(); return;
      case 'discuss': completionActions.onDiscuss(); return;
      case 'copyTitle': void Clipboard.setStringAsync(displayTitle).catch(() => {}); return;
      case 'delete':
        if (listRow) { animateLayout(); if (!deleteTask(task.id)) explainLockedDelete(); } else confirmDeleteTask(task);
        return;
    }
  };

  // ==== render. Everything below is JSX ====
  return (
    <>
      <Reanimated.View
        // Changes only to force a fresh view when a collapsed row has to come
        // back — see collapseGeneration.
        key={collapseGeneration}
        style={collapseStyle}
        onLayout={handleItemLayout}
        // Checked and holding its slot open for the rest of the burst. The
        // completion is committed by now, so the row's own tap handler would
        // uncheck something it can no longer take back (handleUndoComplete only
        // stands down the animation) — it stops taking touches instead, and
        // shake-to-undo remains the way back.
        pointerEvents={awaitingCollapse ? 'none' : 'auto'}
      >
        <Animated.View
          // The card itself, not the collapse wrapper above it — its frame is
          // exactly the band a finger painting down the list should hit, with
          // the inter-row margins left out.
          ref={paintRowRef}
          style={{ opacity: isActive ? 1 : rowOpacity }}
          // Screens collapse the spotlight on any touch in the list area;
          // touches inside the expanded card must not bubble up to that.
          onTouchEnd={expanded ? e => e.stopPropagation() : undefined}
        >
          {/* Dims what is round the row's own box: a stack's gutter, and the edges
              of the card an opened row is lifted off. The row is painted over the rest. */}
          {(indented || isSpotlighted) && <SpotlightScrim />}
          {/* The row's box. While its task is open it is a card of its own, inset
              from the one it sits on. */}
          <View
            style={[
              !indented && !isSpotlighted && styles.itemWrapper,
              indented && !isSpotlighted && styles.itemWrapperIndented,
              isSpotlighted && [styles.itemWrapper, styles.itemWrapperLifted, shadows.card],
              isActive && [shadows.card, styles.itemWrapperActive],
              paneActive && styles.itemWrapperPaneActive,
              // Dashed, so a row the cursor is on reads as different from the one open in the pane.
              cursorOn && !paneActive && styles.itemWrapperCursor,
            ]}
          >
          {/* Rounds the lifted card. The row under it keeps its full width, pulled
              out past these edges, so its checkbox and title stay where they were. */}
          <View style={isSpotlighted && styles.liftedClip}>
          <LiftedColors on={isSpotlighted}>
          {/* Clips the row + panel together as one card. Because this view is
              never shorter than the row, its corner radius never clamps, so
              the card silhouette stays rounded at every animation frame.
              (Separate from itemWrapper: overflow hidden there would clip the
              card shadow on iOS.) */}
          <View style={[styles.rowClip, isSpotlighted && (indented ? styles.liftedRowIndented : styles.liftedRow)]}>
          {/* The row is wrapped bare, with no corner radius of its own. It
              slides sideways over the swipe panels, so its leading and
              trailing edges are *interior seams* against a panel whenever one
              is open — not card corners. This wrapper used to carry radius.md
              + overflow:hidden, which rounded them regardless, and the whole
              of the defer button's ragged look came from that: the revealed
              panel met the card across a 12pt notch, and the priority bar
              riding that edge was clipped to a lens that read as a spike torn
              out of the panel rather than as an urgency marker. On a 48pt row
              the notch ate half the bar's height. The same clip pinched the
              bar to nothing where an expanded row meets its panel, breaking
              the strip the two halves are meant to form. cardClip above
              rounds the card at the one place its corners are real.
              SwipeableRow's own clip defaulted to the same radius and kept
              that break alive after this wrapper gave its up; it's
              overflow-only now, and its radius comes from `style`. */}
          {/* SwipeableRow stays mounted regardless of selectionMode or
              spotlightDisabled — toggling between it and a plain
              View/Pressable here used to remount rowBody (a different
              element type at this tree position), which read as the whole
              row flashing when any other task got tapped, and — worse, for
              selectionMode specifically — unmounted the panel mid-close-
              animation at the exact moment its own select action just fired,
              which is what read as the swipe panel freezing instead of
              sliding shut. Disabling the gesture and overlaying a dismiss-tap
              Pressable keeps the same tree shape across both toggles.
              No select panel unless the screen can actually bulk-select: a
              list without a bulk bar (Demo, say) would otherwise reveal an
              accent panel whose handler is a no-op.
              spotlightDisabled itself is read inside SpotlightGate, not here:
              see RowSpotlightDisabled for why. */}
          <SpotlightGate
            selectionMode={selectionMode}
            selectAction={swipeSelect}
            whenAction={swipeWhen}
            menuItems={contextMenuItems}
            onMenuSelect={handleContextMenu}
            onDismiss={() => onPress(rowId)}
          >
            {rowBody}
          </SpotlightGate>
          {expandedPanel}
          {/* A scrim drawn on top of the row rather than fading the row's own
              opacity — fading the whole card washes out low-contrast text
              (e.g. category labels) far less than high-contrast text, since
              both just blend toward the same light background in light mode.
              A flat scrim darkens every pixel underneath by the same amount
              regardless of its original color. The spotlighted card is the one
              row that skips it. */}
          {!isSpotlighted && <SpotlightScrim />}
          {highlighted && !reduceMotion && (
            <Animated.View
              style={[styles.highlightScrim, { opacity: highlightOpacity }]}
              pointerEvents="none"
            />
          )}
          </View>
          </LiftedColors>
          </View>
          </View>
        </Animated.View>
      </Reanimated.View>

      {/* A sheet isn't on the card its row is on (`SectionCardRow`), so it takes the theme's own colors back. */}
      <RootColors>
      {/* Mounted on first open rather than always. `Modal` renders nothing
          when it isn't visible, so this costs no extra work on the way in —
          but an unopened WhenPicker still ran its hooks, and one of them
          subscribes to the whole task list for the Suggest button. A
          screenful of rows meant a screenful of those re-rendering on every
          store write. It stays mounted afterwards so it can close through
          `visible`; see useSheetMount. */}
      {mountCompletionMenu && (
        <CompletionOptionsMenu
          visible={showCompletionMenu}
          anchor={completionMenuAnchor}
          onClose={() => setShowCompletionMenu(false)}
          {...completionActions}
        />
      )}
      {mountNegativeMenu && (
        <NegativeHoldMenu
          visible={showNegativeMenu}
          anchor={negativeMenuAnchor}
          hold={negativeMenuHold}
          onClose={() => setShowNegativeMenu(false)}
          onCount={() => closeNegativeDay(task.id)}
          onReopen={() => reopenNegativeDay(task.id)}
          onSlip={() => confirmSlip(task, penaltyShieldEnabled, getCurrentDayStart(), () => logSlip(task.id), useRewardStore.getState().slipGuardFor(task, getCurrentDayStart()))}
          onUndoSlip={() => undoSlip(task.id)}
        />
      )}
      {mountTravelPicker && (
        <TravelModeSheet
          visible={showTravelPicker}
          eventId={task.generatedSourceId ? localTravelEventId(task.generatedSourceId) : null}
          sourceId={task.generatedSourceId ?? null}
          onClose={() => setShowTravelPicker(false)}
        />
      )}
      {mountOriginPicker && (
        <TravelOriginSheet
          visible={showOriginPicker}
          eventId={task.generatedSourceId ? localTravelEventId(task.generatedSourceId) : null}
          onClose={() => setShowOriginPicker(false)}
        />
      )}
      {mountArrivePicker && (
        <TravelArriveSheet
          visible={showArrivePicker}
          eventId={task.generatedSourceId ? localTravelEventId(task.generatedSourceId) : null}
          sourceId={task.generatedSourceId ?? null}
          onClose={() => setShowArrivePicker(false)}
        />
      )}
      {mountPantryCheck && pantryCheckId && (
        <PantryCheckSheet
          visible={showPantryCheck}
          itemId={pantryCheckId}
          onClose={() => setShowPantryCheck(false)}
        />
      )}
      {mountMealThaw && mealThawEntryId(task) && (
        <MealThawSheet
          visible={showMealThaw}
          entryId={mealThawEntryId(task) as string}
          onClose={() => setShowMealThaw(false)}
        />
      )}
      {mountWhenPicker && (
        <WhenPicker
          visible={whenPickerOpen}
          // Rescheduling moves a task forward; a past day isn't a place to move it.
          allowPast={false}
          // The effective date, not the stored one: a pushed recurring task
          // keeps its dueDate as the grid's anchor (see onConfirm), so opening
          // the picker on that would highlight the day it repeats on rather
          // than the day it's currently sitting on.
          value={(() => { const d = getEffectiveTaskDate(task); return d ? new Date(d) : null; })()}
          timeSegments={task.timeSegments}
          // The row's reschedule is the main way a task gets pushed, so this is
          // the picker the postpone check most needs to be on.
          postponeTaskId={task.id}
          resetTimeOfDayOnMove={dropsTimeOfDayOnMove(task)}
          onBreakUp={handleBreakUp}
          taskTitle={task.title}
          taskNotes={task.notes}
          taskEffort={task.effort}
          taskEstimatedMinutes={task.estimatedMinutes}
          onConfirm={(date, segs, release) => confirmScheduleMove([task], date, restartSchedule => confirmSegmentScope([task], segs, segmentScope => {
            setShowWhenPicker(false);
            holdUntilWhenPickerGone(() => {
            const snapshot = { ...task };
            // A recurring task's dueDate is the anchor its whole future grid is
            // measured from, and a series member's was hand-picked out of a set
            // — so moving one occurrence must not rebase the rest. Without
            // this, dragging one Tuesday occurrence to Thursday quietly made it
            // a Thursday task for ever.
            //
            // **The two directions need different mechanisms, and that isn't an
            // asymmetry to tidy away (#1953).** A push *later* must also hide
            // the task until then, or the one you moved to Saturday still sits
            // on Today — which is exactly what `deferUntil` is, a floor laid
            // over a stored date that survives underneath it. A pull *earlier*
            // must do the opposite and surface the task, and there is no
            // "un-hide" to pair with the hide: the only way a task shows up on
            // Wednesday is for its date to *be* Wednesday. So an earlier pick
            // moves `dueDate` honestly and hands the grid its own anchor to
            // keep stepping from.
            // The push/pull/reschedule rule itself lives in taskMoves, the leaf
            // that exists so it cannot drift from `isDateAnchored` beside it.
            // It was inline here until the away-date shift became its third
            // caller; the comments explaining the three arms moved with it.
            // A pull forward on a repeating task asks first whether the rest of
            // the schedule stays put or counts from here (confirmScheduleMove).
            const baseUpdates = { ...scheduleMoveUpdates(task, date, undefined, { restartSchedule }), timeSegments: segs };
            const picked = date ? getTaskDayStart(date) : null;
            // Pinning is for today's block specifically — moving the task off
            // the day it was sitting on means it no longer belongs there, so a
            // real reschedule (not just a time-of-day tweak on the same day)
            // drops the pin. Compared against the effective date, not the
            // stored one, so a pinned recurring task's anchor doesn't read as
            // "unchanged" when the visible day actually moved.
            const previousDay = (() => {
              const prev = getEffectiveTaskDate(task);
              return prev ? getTaskDayStart(new Date(prev)).getTime() : null;
            })();
            const moved = task.pinned && (picked?.getTime() ?? null) !== previousDay;
            // The row usually leaves its list on a move, so the buzz is the
            // physical confirmation that it went (a time-of-day-only change too).
            haptics.tap();
            // The user just picked this date, so a task pulled onto today by
            // it must not read as unseen — see updateTask's transitionedIntoNew.
            updateTask(
              task.id,
              moved ? { ...baseUpdates, pinned: false } : baseUpdates,
              { markSeenOnBecomeVisible: true, ...(segmentScope === 'occurrence' ? { scope: 'occurrence' as const } : {}) },
            );
            setLastAction({
              label: describeReschedule([snapshot], date, segs),
              // On the bar, not only the shake: the row usually leaves the list
              // it was on, so the bar is the one place left to take it back.
              announce: true,
              undo: () => updateTask(snapshot.id, snapshot),
              redo: redoRestoringRows([task.id]),
            });
            });
          }, release), release)}
          onClear={() => {
            setShowWhenPicker(false);
            holdUntilWhenPickerGone(() => {
              const snapshot = { ...task };
              updateTask(task.id, {
                dueDate: null,
                timeSegments: [],
                // A don't-do habit's only date is its hold, so clearing means
                // releasing it back onto Today.
                ...(isNegative ? { deferUntil: null } : {}),
                ...(task.pinned ? { pinned: false } : {}),
              });
              setLastAction({
                label: `Took the date off “${task.title}”`,
                announce: true,
                undo: () => updateTask(snapshot.id, snapshot),
                redo: redoRestoringRows([task.id]),
              });
            });
          }}
          onCancel={() => setShowWhenPicker(false)}
          onDismiss={onWhenPickerDismiss}
        />
      )}
      {mountBreakdown && (
        <TaskBreakdownSheet
          visible={showBreakdown}
          taskId={task.id}
          manual={!anthropicApiKey}
          onClose={() => setShowBreakdown(false)}
        />
      )}
      {mountDeliverablePrompt && (
        <DeliverablePromptSheet
          visible={showDeliverablePrompt}
          task={task}
          onConfirm={(value, reasoning) => {
            setShowDeliverablePrompt(false);
            runCompletion(value, reasoning);
          }}
          // Cancel leaves the task exactly as it was — the tap is taken back,
          // not turned into an unanswered completion.
          onCancel={() => setShowDeliverablePrompt(false)}
        />
      )}
      {mountAlarmCard && (
        <TomorrowAlarmSheet
          visible={showAlarmCard}
          task={task}
          onSettled={() => {
            alarmSettledRef.current = true;
            handleComplete();
          }}
          onClose={() => setShowAlarmCard(false)}
        />
      )}
      {mountTemplateRun && linkedTemplate && (
        <ApplyTemplateSheet
          visible={showTemplateRun}
          template={linkedTemplate}
          projectId={task.projectId ?? undefined}
          initialAnchors={anchorsForRun(templateRunProject)}
          onClose={() => setShowTemplateRun(false)}
          // Running it is the work the task was a reminder for.
          onApplied={(created) => { if (created.length > 0) handleComplete(); }}
        />
      )}
      {mountDoseSheet && task.medicationName && (
        <TaskDoseSheet
          visible={showDoseSheet}
          medication={task.medicationName}
          amount={task.medicationAmount ?? null}
          unit={task.medicationUnit ?? null}
          onSave={(amount, unit) => updateTask(task.id, { medicationAmount: amount, medicationUnit: unit })}
          onClose={() => setShowDoseSheet(false)}
        />
      )}
      {missionSheet && (
        <MissionSheet
          {...missionSheet}
          visible={showMission}
          onDone={() => {
            missionDoneRef.current = true;
            setShowMission(false);
            handleComplete();
          }}
          // Cancel takes the tap back, the same as the question's.
          onClose={() => setShowMission(false)}
        />
      )}
      {mountMealPicker && mealPickerSource && (
        <RecipePickerSheet
          visible={mealPickerOpen}
          dayKey={mealPickerSource.dayKey}
          dayLabel={format(dayKeyToDate(mealPickerSource.dayKey), 'EEEE')}
          defaultSlot={mealPickerSource.slot}
          forceSlot={mealPickerSource.slot}
          onPlan={useMealPlanStore.getState().planMeal}
          // Same deferred offer the Meal Plan screen's own picker makes —
          // this sheet is the same component, just mounted from a task row
          // instead of that screen, so it gets the same prep-task ask for free.
          onPlanned={offerPrepTasksForEach}
          onUnplan={useMealPlanStore.getState().removeEntry}
          onClose={() => setShowMealPicker(false)}
        />
      )}
      {mountRotationPick && (
        <RotationPickSheet
          visible={showRotationPick}
          task={task}
          onPick={handleRotationPick}
          onCancel={() => setShowRotationPick(false)}
          onPlan={itemId => planRotationItem(task.id, itemId)}
        />
      )}
      {actionMenu.element}
      </RootColors>
    </>
  );
});

const makeStyles = (colors: Colors) => StyleSheet.create({
  // Edge to edge in whatever holds it: no margin and no radius of its own. On Today
  // that is a section card (`SectionCardRow`), whose color `bg` is there; elsewhere it
  // is the page. Painted either way, because it slides over the swipe panels behind it.
  itemWrapper: {
    backgroundColor: colors.bg,
  },
  // A stack's row: its checkbox starts where the stack's title does, so what is
  // inside a stack reads as under it. The room is on this view, outside the
  // row, so the swipe panels stop at the stack's rail too.
  itemWrapperIndented: {
    marginLeft: STACK_INDENT,
    backgroundColor: colors.bg,
  },
  // The opened task. `bg` here is the raised surface (`useLiftedColors`).
  itemWrapperLifted: {
    marginHorizontal: LIFT_INSET,
    borderRadius: radius.lg,
  },
  // Its own view: clipping the one with the shadow would cut the shadow off.
  liftedClip: {
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  liftedRow: { marginHorizontal: -LIFT_INSET },
  liftedRowIndented: { marginLeft: STACK_INDENT - LIFT_INSET, marginRight: -LIFT_INSET },
  // Lifted look while being dragged: elevated background so the floating card
  // reads as clearly distinct from the resting rows.
  itemWrapperActive: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
  },
  // An outline, drawn inside the row, so the row is no taller than its neighbors.
  itemWrapperPaneActive: {
    outlineWidth: 2,
    outlineColor: colors.accent,
    outlineOffset: -2,
  },
  // Where the keyboard is: the same inside outline as the pane's row, dashed.
  itemWrapperCursor: {
    outlineWidth: 2,
    outlineColor: colors.accent,
    outlineStyle: 'dashed',
    outlineOffset: -2,
  },
  rowActive: {
    backgroundColor: colors.bgSecondary,
  },
  // A row with a strip under its content: the strip's full-width basis wraps
  // onto a second line. Only these rows wrap, so every other row keeps
  // shrinking its title rather than ever wrapping a control onto a new line.
  rowWrap: {
    flexWrap: 'wrap',
  },
  // Holds the row and its panel together over the swipe panels and the scrim.
  rowClip: {
    overflow: 'hidden',
  },
  highlightScrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.accent,
  },
  // Aligned to the top: the checkbox and every button beside the title center on
  // its first line (`listRow.line`), and stay there when details wrap under it.
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.bg,
    paddingVertical: listRow.padY,
    paddingRight: spacing.md,
    gap: spacing.sm,
  },
  // The first line's height, for a control that isn't the checkbox.
  lineBox: {
    minHeight: listRow.line,
    justifyContent: 'center',
  },
  circleWrapper: {
    marginLeft: spacing.md - CIRCLE_PAD,
    marginVertical: -CIRCLE_PAD,
    // With the row's own gap, the title starts at `listRow.text`.
    marginRight: listRow.gap - spacing.sm - CIRCLE_PAD,
    padding: CIRCLE_PAD,
  },
  circle: {
    width: CHECKBOX_SIZE,
    height: CHECKBOX_SIZE,
    borderRadius: checkboxRadius(CHECKBOX_SIZE),
    borderCurve: 'continuous',
    borderWidth: border.lg,
    borderColor: colors.controlBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // The ring turns gold at once; the inside fills from the centre (circleFill).
  circleCompleting: {
    borderColor: colors.doneEdge,
  },
  // Done by someone else: the ring takes the text color and never fills. Gold is the
  // person's own completion, so a completion they didn't make can't wear it.
  circleHandedOff: {
    borderColor: colors.text,
  },
  circleFill: {
    position: 'absolute',
    top: -border.lg,
    left: -border.lg,
    right: -border.lg,
    bottom: -border.lg,
    borderRadius: checkboxRadius(CHECKBOX_SIZE),
    borderCurve: 'continuous',
    backgroundColor: colors.done,
  },
  // The circle's glyph, lifted out of the circle entirely so nothing scales it
  // (see the note at the call site) and so it draws over the quota fill rather
  // than being laid out alongside it. Fills the wrapper rather than the circle,
  // which comes to the same centre: the circle is CHECKBOX_SIZE in a box padded
  // by 2 on every side.
  circleGlyphLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleLocked: {
    borderWidth: 0,
  },
  circleWaiting: {
    borderStyle: 'dashed',
    opacity: 0.55,
  },
  // Bulk selection: completing is unavailable, so the circle recedes. The
  // SelectionDot at the trailing edge is the live control.
  circleSelecting: {
    opacity: 0.35,
  },
  // A timed task whose countdown has run out. Tinted to pull the eye to the tap
  // that completes it, without filling the circle — it isn't done yet.
  circleReady: {
    borderColor: colors.green,
    backgroundColor: colors.bgTertiary,
  },
  circleQuota: {
    borderColor: colors.accent,
    overflow: 'hidden', // clips the fill to the circle
  },
  // The brim. Matches circleCompleting so a met target ends on the same gold a
  // ticked checkbox does, with the fill already that colour underneath it.
  circleQuotaDone: {
    // The same gold the fill ends on (`colors.done`), on both the ring and the
    // box's own background, so nothing of the row shows through at the corners.
    borderColor: colors.doneEdge,
    backgroundColor: colors.done,
  },
  // A broken day on a negative habit. Filled rather than outlined because it is
  // the one state on this row that wants to be legible at a glance from the top
  // of the list, and red rather than the row's own priority colour because it
  // reports an outcome rather than a ranking.
  circleSlipped: {
    backgroundColor: colors.redFill,
    borderColor: colors.redFill,
  },
  // Height and colour both come from Animated values at the call site — see
  // quotaFill / quotaDone. It's a level in a container, so it's a plain
  // rectangle: the top edge is the water line and must be straight and the
  // full width of the circle, and the corners it needs at the bottom are the
  // circle's own, which the parent's overflow:hidden already gives it. Rounding
  // the fill's top corners was the bug — at a 5.5pt radius in a 17pt-wide box
  // the water line was a 6pt bump in the middle, so a half-full meter read as a
  // white blob floating inside a blue circle rather than as a level. The
  // negative side insets put the fill under the ring rather than inside it, so
  // the filled part is solid to the circle's edge and the ring is left
  // outlining only the empty part above the line. `bottom` stays 0 because the
  // height is a percentage of the *inner* box: pulling the fill below it too
  // would leave a hairline of unfilled circle at the top at 100%, and the ring
  // it sits on is the fill's own colour anyway.
  quotaFill: {
    position: 'absolute',
    left: -border.lg,
    right: -border.lg,
    bottom: 0,
    borderRadius: 0,
  },
  // Patches the corner sliver quotaFill's own comment accepts — see the call
  // site. Fixed to the border's own width rather than animated, and pinned
  // to the true outer edge on every side (unlike quotaFill, which only does
  // that left/right) since it's covering the border ring itself, not racing
  // the water line. It runs 1pt up into the fill rather than butting against
  // its bottom edge: two abutting views meet on a fractional pixel (the circle
  // is scaled and the fill's edge is a percentage), and the antialiased seam
  // let the row's background show as a dark line under the fill.
  quotaFillCap: {
    position: 'absolute',
    left: -border.lg,
    right: -border.lg,
    bottom: -border.lg,
    height: border.lg + 1,
    borderRadius: 0,
  },
  // The pace line: same full-width, edge-to-edge treatment as quotaFill so it
  // reads as a mark on the same gauge rather than a shape floating inside it.
  // `bottom` is set at the call site from quotaPaceLevel; centering it on that
  // level (rather than sitting above it) is what makes the gap to the fill
  // read as "how far behind" instead of "how far until the next tick". Grey
  // rather than an alert colour — it's a ruler mark, not a warning, and the
  // gap it sets up to read is the signal, not the line itself. The 1pt edges
  // are the row's own colour: a bare grey line over the accent fill had almost
  // no contrast with it in any theme (the accent is deep in Light and pale in
  // Dark/Black, and textSecondary lands near it either way), so the edges are
  // what separate the line from the fill, and melt into the row above it.
  quotaPaceMark: {
    position: 'absolute',
    left: -border.lg,
    right: -border.lg,
    height: 4,
    marginBottom: -2,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.bg,
    backgroundColor: colors.text,
  },
  content: {
    flex: 1,
    gap: spacing.xxs,
    // Centers the title's first line on the checkbox.
    paddingTop: (listRow.line - lineHeight.md) / 2,
  },
  // Stands in for the checkbox's own leading margin on a row that has none.
  contentNoLeading: {
    marginLeft: spacing.md,
  },
  title: {
    color: colors.text,
    fontSize: font.lg,
    lineHeight: lineHeight.md,
    fontWeight: fontWeight.medium,
  },
  titleHeldBack: { color: colors.textSecondary },
  // The struck copy StrikeReveal draws over a done title, and mentions with it.
  titleDone: {
    color: colors.textSecondary,
    textDecorationLine: 'line-through',
    textDecorationColor: colors.textSecondary,
  },
  // The tint an "@name" mention keeps once it's part of a saved title — same
  // language quick add uses for a token still being composed.
  titleMention: {
    color: colors.accent,
    fontWeight: fontWeight.semibold,
  },
  titleInput: {
    color: colors.text,
    fontSize: font.lg,
    fontWeight: fontWeight.medium,
    // Height, not lineHeight — iOS lays a TextInput's glyphs out one full
    // line height below the top of the line box, so any lineHeight here
    // drops the text off-centre. minHeight keeps the row from resizing when
    // the title swaps between `title` (a Text with lineHeight.md) and edit mode.
    minHeight: lineHeight.md,
    padding: 0,
    margin: 0,
    includeFontPadding: false,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xsm,
  },
  // The compact row (`compact`): the title takes what it needs and the line of
  // details sits after it on the same line, giving way first.
  rowCompact: { paddingVertical: spacing.xs },
  compactLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.smd, minWidth: 0 },
  compactTitle: { flexShrink: 1, flexGrow: 1, minWidth: 0 },
  compactMeta: { flexShrink: 1, maxWidth: '55%', overflow: 'hidden', alignItems: 'flex-end' },
  metaRowCompact: { flexWrap: 'nowrap', justifyContent: 'flex-end' },
  titleFlex: {
    flexShrink: 1,
  },
  // The hidden copy of the title that counts its lines (`measuresMarkers`).
  // The left inset is the unread dot and its gap, which the real title row
  // gives up and `content` doesn't.
  markerMeasure: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    opacity: 0,
  },
  markerMeasureNew: {
    paddingLeft: 12,
  },
  newDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.accent,
    flexShrink: 0,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: spacing.sm,
    // Tighter than the column gap: chips that sit on a line of their own (the
    // reminder, arrival and transit alert lines of a travel row) read as one
    // block of facts, not as separate items.
    rowGap: spacing.xs,
  },
  // Tomorrow's alarm, the one chip on a row that's a button with a fill: it
  // opens the card, and on a morning with none it turns the warning colour.
  alarmChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderRadius: radius.full,
    backgroundColor: colors.accentSubtle,
  },
  alarmChipNone: { backgroundColor: colors.warningBg },
  // The countdown inside the chip: the same size as the time, quieter.
  alarmChipCountdown: { color: colors.textSecondary, fontSize: font.xs, fontWeight: fontWeight.medium, fontVariant: ['tabular-nums'] },
  alarmChipText: { color: colors.accentText, fontSize: font.xs, fontWeight: fontWeight.semibold, fontVariant: ['tabular-nums'] },
  alarmChipTextNone: { color: colors.warningText },
  // Recordmendations' sender and group: tinted like the alarm chip, the group's quieter.
  recordmendationsPill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderRadius: radius.full,
    backgroundColor: colors.accentSubtle,
    flexShrink: 1,
  },
  recordmendationsPillQuiet: { backgroundColor: colors.bgTertiary },
  recordmendationsPillText: { color: colors.accentText, fontSize: font.xs, fontWeight: fontWeight.semibold },
  recordmendationsPillTextQuiet: { color: colors.textSecondary },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
  },
  logsChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
    backgroundColor: colors.accentSubtle,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.xsm,
    paddingVertical: spacing.xxs,
  },
  logsChipLabel: {
    color: colors.accentText,
    fontSize: font.xs,
    fontWeight: fontWeight.medium,
  },
  // The streak flame + count read as one glyph, not an icon-label pair, so it
  // wants tighter spacing than every other metaChip (project, category, etc.)
  // — override just this chip rather than tightening the shared gap.
  streakChip: {
    gap: spacing.xs / 2,
  },
  importRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    // Sits a touch clear of the meta line above it: this is a control, not one
    // more thing the row is reporting about itself.
    marginTop: spacing.xxs,
  },
  importChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
    // Tinted rather than bare accent text, per the InlineAction note in
    // CLAUDE.md: accent text on a card reads as a link, and this is a button.
    backgroundColor: colors.accentSubtle,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.full,
  },
  importChipText: {
    color: colors.accent,
    fontSize: font.xs,
    lineHeight: lineHeight.xs,
    fontWeight: fontWeight.semibold,
    flexShrink: 1,
  },
  importDismiss: {
    width: 22,
    height: 22,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryLabel: {
    color: colors.textSecondary,
    fontSize: font.smd,
    lineHeight: lineHeight.smd,
  },
  projectLabel: {
    color: colors.textSecondary,
    fontSize: font.smd,
    lineHeight: lineHeight.smd,
  },
  // The one meta chip that isn't textTertiary. The rest describe the task and
  // sit back accordingly; this one says the row is on the day because the app
  // put it there, which is the only thing in the meta line the user might want
  // to act on — and at tertiary it read as one more attribute and got skipped.
  autoScheduledLabel: {
    color: colors.accent,
    fontSize: font.smd,
    lineHeight: lineHeight.smd,
  },
  groupLabel: {
    color: colors.textSecondary,
    fontSize: font.smd,
    lineHeight: lineHeight.smd,
  },
  // "Dinner" on an auto-generated meal task — plain tertiary like the chips
  // around it, since it describes the row rather than asking anything of it.
  mealSlotLabel: {
    color: colors.textSecondary,
    fontSize: font.smd,
    lineHeight: lineHeight.smd,
  },
  scheduledLabel: {
    color: colors.textSecondary,
    fontSize: font.smd,
    lineHeight: lineHeight.smd,
  },
  lateLabel: {
    color: colors.orangeText,
    fontSize: font.smd,
    lineHeight: lineHeight.smd,
    fontWeight: fontWeight.semibold,
  },
  leaveTimeLabel: {
    color: colors.text,
    fontSize: font.sm,
    fontWeight: fontWeight.semibold,
  },
  leaveAsapLabel: {
    color: colors.warningText,
  },
  // The alert's icon sits in a box as tall as one line of its text and the chip
  // aligns to the top, so the icon is centered on the first line, and stays there
  // when a long note wraps, instead of floating between two lines.
  travelAlertChip: {
    alignItems: 'flex-start',
  },
  travelAlertIcon: {
    height: lineHeight.xs,
    justifyContent: 'center',
  },
  travelAlertLabel: {
    lineHeight: lineHeight.xs,
  },
  travelDisruptionChip: {
    flexBasis: '100%',
  },
  // Last child of a `rowWrap` row: the full-width basis is what puts it on a
  // line of its own, and the left padding lines it up with the checkbox.
  travelStrip: {
    flexBasis: '100%',
    paddingLeft: spacing.md,
    paddingTop: spacing.xs,
  },
  // The "From ..." line opens the Start from card, so it is a row of its own
  // with a chevron, the same cue the Arrive line above it uses.
  travelOriginBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  // The chevron that opens the card. Its own width, so the title keeps the rest of the row.
  travelFoldBtn: {
    minHeight: listRow.line,
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
  // Open card: leave and arrive as the two ends of a line with the way of
  // getting there between them, then what that does to the event's start.
  travelTimeline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.smd,
    paddingBottom: spacing.xsm,
  },
  travelTimelineEnd: {
    gap: 2,
  },
  travelTimelineEndRight: {
    alignItems: 'flex-end',
  },
  travelTimelineTime: {
    color: colors.text,
    fontSize: font.lg,
    fontWeight: fontWeight.bold,
  },
  travelTimelineCaption: {
    color: colors.textSecondary,
    fontSize: font.xs,
  },
  travelTimelineTrack: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xsm,
  },
  travelTimelineLine: {
    flex: 1,
    height: 1,
    backgroundColor: colors.separator,
  },
  travelTimelineMode: {
    alignItems: 'center',
    gap: 2,
  },
  travelStartsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xsm,
    paddingHorizontal: spacing.smd,
    paddingVertical: spacing.xsm,
    borderRadius: radius.sm,
    marginBottom: spacing.smd,
  },
  travelStartsStripLate: {
    backgroundColor: colors.warningBg,
  },
  travelFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.smd,
  },
  travelFooterActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  travelOriginLabel: {
    color: colors.textSecondary,
    fontSize: font.xs,
  },
  travelDisruptionLabel: {
    color: colors.warningText,
    fontSize: font.smd,
    lineHeight: lineHeight.smd,
    flexShrink: 1,
  },
  blockingLabel: {
    color: colors.textSecondary,
    fontSize: font.smd,
    lineHeight: lineHeight.smd,
  },
  // A row held back by a task or a person. Filled like quietChip, since the
  // plain grey chip was indistinguishable from the category and date beside it.
  waitingChip: {
    backgroundColor: colors.warning + '29',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderRadius: radius.full,
  },
  waitingLabel: {
    color: colors.warningText,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    flexShrink: 1,
  },
  weatherNote: {
    marginTop: spacing.xxs,
  },
  // Why the app ticked this row, while it plays its completion.
  autoNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.xxs,
  },
  templateRun: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xsm,
    marginTop: spacing.xsm,
    marginBottom: spacing.xxs,
    paddingVertical: spacing.xsm,
    paddingHorizontal: spacing.smd,
    borderRadius: radius.lg,
    backgroundColor: colors.accentSubtle,
    maxWidth: '100%',
  },
  templateRunMissing: {
    backgroundColor: colors.bgTertiary,
  },
  templateRunText: {
    flexShrink: 1,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
  },
  autoNoteText: {
    flexShrink: 1,
    color: colors.textSecondary,
    fontSize: font.smd,
    lineHeight: lineHeight.smd,
    fontWeight: fontWeight.medium,
  },
  quotaLabel: {
    color: colors.accent,
    fontSize: font.smd,
    lineHeight: lineHeight.smd,
    fontWeight: fontWeight.medium,
  },
  // Worn by the count once what's outstanding no longer fits in the days left —
  // see rotationOverCommitted, which is deliberately a harder test than "behind".
  rotationTight: { color: colors.orangeText },
  // Deliberately textSecondary rather than red: the shield beside it is already
  // carrying the alarm, and a second red thing on the same row would make one
  // slip look like two separate problems.
  slipLabel: {
    color: colors.textSecondary,
    fontSize: font.smd,
    lineHeight: lineHeight.smd,
    fontWeight: fontWeight.medium,
  },
  /**
   * The supply chip. Grey at rest like every other counter on this line — a
   * supply with plenty left is a fact about the task, not a warning — and it
   * only takes a colour once the app is actually asking for more.
   */
  supplyLabel: {
    color: colors.textSecondary,
    fontSize: font.smd,
    lineHeight: lineHeight.smd,
    fontWeight: fontWeight.medium,
  },
  supplyLabelLow: { color: colors.orangeText },
  supplyLabelOut: { color: colors.redText },
  streakChipText: {
    color: colors.textSecondary,
    fontSize: font.smd,
    lineHeight: lineHeight.smd,
    fontWeight: fontWeight.semibold,
  },
  streakChipTextActive: {
    color: colors.orangeText,
  },
  windowLabel: {
    color: colors.redText,
    fontSize: font.smd,
    lineHeight: lineHeight.smd,
    fontWeight: fontWeight.semibold,
  },
  windowLabelExpired: {
    color: colors.textSecondary,
    fontSize: font.smd,
    lineHeight: lineHeight.smd,
  },
  linkBtn: {
    minHeight: listRow.line,
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
  callBtn: {
    minHeight: listRow.line,
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
  emailBtn: {
    minHeight: listRow.line,
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
  mapBtn: {
    minHeight: listRow.line,
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
  // Tinted while idle, filled while running — the same accent-fill/onAccent
  // pairing the expanded panel's timer pill uses for "this is going".
  rowTimerBtn: {
    width: 30,
    height: 30,
    marginVertical: (listRow.line - 30) / 2,
    borderRadius: radius.full,
    backgroundColor: colors.accentSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTimerBtnRunning: {
    backgroundColor: colors.accentFill,
  },
  rowTimerGlyphPlay: {
    marginLeft: spacing.xxs,
  },
  timerRunningGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xsm,
  },
  timerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.accentFill,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.xsm,
    paddingVertical: 3,
  },
  timerPillReady: {
    backgroundColor: colors.greenFill,
  },
  // The bar belongs to its line, so it sits closer than the rows do to each other.
  countdownRow: {
    gap: spacing.xs,
  },
  countdownHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xsm,
  },
  timerPillText: {
    color: colors.onAccent,
    fontSize: font.xxs,
    fontWeight: fontWeight.semibold,
    fontVariant: ['tabular-nums'],
  },
  // timerPillReady's green fill is a status colour, so its text is onFill.
  timerPillTextReady: {
    color: colors.onFill,
  },
  expandedPanelClip: {
    overflow: 'hidden',
  },
  panelMeasure: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  // Sections own the 8pt below them (sectionEnd), a divider owns the 8 under
  // its rule, and the action row owns the bottom edge, so the air on either
  // side of a divider is always the same and nothing stacks two paddings.
  expandedPanel: {
    backgroundColor: colors.bg,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
  },
  // PANEL_INSET puts the notes under the title, not the checkbox.
  expandNotes: {
    color: colors.textSecondary,
    fontSize: font.sm,
    lineHeight: lineHeight.sm,
    paddingLeft: PANEL_INSET,
  },
  // On the notes' own inset, so the thumbnails line up under the text.
  expandAttachments: { paddingLeft: PANEL_INSET, paddingTop: spacing.xs },
  expandSection: {
    gap: spacing.xsm,
  },
  sectionEnd: {
    paddingBottom: spacing.sm,
  },
  // One block of fact rows: every row the same distance from the next.
  factRows: {
    gap: spacing.sm,
    paddingBottom: spacing.sm,
  },
  // The subtasks' checkboxes line up under the task's own title (PANEL_INSET),
  // not under its checkbox. The rows pad themselves by spacing.xsm each, so the last one's bottom
  // padding plus this is the section's 8pt.
  subtaskSection: {
    paddingBottom: spacing.xxs,
  },
  subtaskSectionFirst: {
    marginTop: -spacing.xs,
  },
  sectionDivider: {
    borderTopWidth: border.hairline,
    borderTopColor: colors.separator,
    paddingTop: spacing.sm,
  },
  // The row sits at the section's left edge and pads itself in, so the rail it
  // draws (SubtaskRail) lives inside its own box rather than hanging outside it.
  subtaskRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xsm,
    paddingLeft: PANEL_INSET,
  },
  subtaskCheck: {
    width: SUBTASK_CHECKBOX_SIZE,
    height: SUBTASK_CHECKBOX_SIZE,
    borderRadius: checkboxRadius(SUBTASK_CHECKBOX_SIZE),
    borderCurve: 'continuous',
    borderWidth: border.md,
    borderColor: colors.controlBorder,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  subtaskCheckDone: {
    backgroundColor: colors.doneQuiet,
    borderColor: colors.doneQuiet,
  },
  subtaskTitleWrapper: {
    flex: 1,
  },
  subtaskTitle: {
    color: colors.textSecondary,
    fontSize: font.sm,
  },
  subtaskTitleDone: {
    color: colors.textTertiary,
    textDecorationLine: 'line-through',
  },
  subtaskTitleInput: {
    flex: 1,
    color: colors.textSecondary,
    fontSize: font.sm,
    padding: 0,
    margin: 0,
    includeFontPadding: false,
  },
  // The subtask's stretch of a timed task's countdown. Right-aligned against
  // the delete button so the column of times lines up however long the titles
  // are, and quiet by default — most subtasks of most tasks carry no stretch,
  // and the ones that do are only worth reading while the timer is going.
  subtaskSegment: {
    color: colors.textSecondary,
    fontSize: font.xxs,
    fontVariant: ['tabular-nums'],
    flexShrink: 0,
  },
  subtaskSegmentActive: {
    color: colors.accent,
    fontWeight: fontWeight.semibold,
  },
  // Passed, so it reads as spent rather than as the next thing to do. The row's
  // own tick box is untouched by this — the clock moving on isn't the user
  // saying they're done.
  subtaskSegmentDone: {
    color: colors.textTertiary,
    opacity: 0.5,
  },
  subtaskDeleteBtn: {
    padding: spacing.xxs,
  },
  recurrenceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xsm,
  },
  expandMeta: {
    color: colors.textSecondary,
    fontSize: font.xs,
  },
  followUpTaskSourceRow: {
    alignItems: 'flex-start',
    paddingBottom: spacing.sm,
    paddingLeft: PANEL_INSET,
  },
  // The icon has to sit at the text's cap-height, not centered against
  // however many lines the title wraps to below it.
  followUpTaskSourceIcon: {
    marginTop: spacing.xxs,
  },
  followUpTaskSourceText: {
    flex: 1,
    lineHeight: lineHeight.xs,
  },
  // A second fact on the row, set off from the first by the gap alone.
  nextFact: { marginLeft: spacing.xs },
  calendarReviewEventRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  calendarReviewEventTitle: {
    flex: 1,
  },
  calendarReviewSyncRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: spacing.xs,
  },
  timedEditAction: { color: colors.accent, fontSize: font.xs, fontWeight: fontWeight.semibold },
  timedEditActionDisabled: { color: colors.textTertiary },
  // Accent, like its Save — a bare-text confirm/cancel pair is ranked by
  // weight, not by greying one side out. Same rule SheetHeaderButton states
  // for the sheet headers; this pair sits inline in a row and keeps font.xs,
  // which is the one thing that component can't express.
  timedEditCancel: { color: colors.accent, fontSize: font.xs },
  streakBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
  },
  expandMetaActive: {
    color: colors.accent,
    fontWeight: fontWeight.semibold,
  },
  chainExpandSpacer: {
    flex: 1,
  },
  chainStepsList: {
    gap: spacing.xxs,
    paddingVertical: spacing.xs,
    paddingLeft: spacing.sm,
  },
  chainStepListRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 3,
  },
  chainStepListDot: {
    width: 16,
    height: 16,
    borderRadius: radius.full,
    backgroundColor: colors.bgTertiary,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  chainStepListDotDone: {
    backgroundColor: colors.doneQuiet,
  },
  chainStepListDotActive: {
    backgroundColor: colors.accentFill,
  },
  chainStepListDotText: {
    color: colors.textSecondary,
    fontSize: font.xxs,
    fontWeight: fontWeight.semibold,
  },
  chainStepListDotTextActive: {
    color: colors.onAccent,
  },
  chainStepListTitle: {
    flex: 1,
    color: colors.textSecondary,
    fontSize: font.xs,
  },
  chainStepListTitleDone: {
    color: colors.textTertiary,
    textDecorationLine: 'line-through',
  },
  chainStepListTitleActive: {
    color: colors.text,
    fontWeight: fontWeight.semibold,
  },
  chainBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    minHeight: listRow.line,
    gap: 3,
    backgroundColor: colors.accentSubtle,
    borderRadius: radius.sm,
    paddingHorizontal: 5,
    paddingVertical: spacing.xxs,
  },
  chainBadgeText: {
    color: colors.accent,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
  },
  subtaskBadgeText: {
    color: colors.textSecondary,
    fontSize: font.smd,
    lineHeight: lineHeight.smd,
    fontWeight: fontWeight.semibold,
  },
  countdownLabel: {
    color: colors.textSecondary,
    fontSize: font.smd,
    lineHeight: lineHeight.smd,
    fontWeight: fontWeight.semibold,
    // The digits change every second — without tabular figures the chip's
    // width twitches on each tick.
    fontVariant: ['tabular-nums'],
  },
  countdownLabelRunning: {
    color: colors.accent,
  },
  countdownLabelReady: {
    color: colors.greenText,
  },
  // "2/3 planned" on a meal-plan nudge day. Matches the countdown's weight and
  // size rather than the subtask badge's, because it reads as this row's state
  // rather than as one more count hung off it — and it takes the same green
  // when the day is full, which is the only colour this row lets a chip use to
  // mean ready.
  plannedMealsLabel: {
    color: colors.textSecondary,
    fontSize: font.smd,
    lineHeight: lineHeight.smd,
    fontWeight: fontWeight.semibold,
  },
  plannedMealsLabelReady: {
    color: colors.greenText,
  },
  // "Quiet 21 days" on a quiet project's review task — the only filled chip in
  // the meta line, and the only one that marks whose row this is rather than
  // describing the task.
  //
  // accentSubtle rather than a border: it's the tint the app already uses for
  // an informational surface that pairs with accent text (it was the
  // quiet-projects banner's own background), so this reads as the same voice
  // in a smaller place. Padding and a full radius rather than the bare
  // icon-and-label every other chip is — the shape is what does the work at a
  // glance, before any of it has been read.
  quietChip: {
    backgroundColor: colors.accentSubtle,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderRadius: radius.full,
  },
  // No ready colour, unlike the meal-plan counter it sits in for: there is no
  // threshold a project crosses into being handled, only the task being ticked.
  quietLabel: {
    color: colors.accent,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    // Without this the label keeps its full width inside a chip that has
    // shrunk, so a truncated "…" runs past the pill's right padding.
    flexShrink: 1,
  },
  // Trails the countdown in the chip, so the number stays the thing the eye
  // lands on and a long subtask title truncates instead of pushing it out.
  countdownSegment: {
    marginLeft: spacing.xs,
    color: colors.textSecondary,
    fontSize: font.smd,
    lineHeight: lineHeight.smd,
    flexShrink: 1,
  },
  deadlineLabel: {
    fontSize: font.smd,
    lineHeight: lineHeight.smd,
    fontWeight: fontWeight.semibold,
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },
  editSection: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    paddingBottom: spacing.sm,
    gap: spacing.xsm,
  },
  editSectionLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.xsm },
  editSectionRight: { flexDirection: 'row', gap: spacing.xsm, flexGrow: 1, justifyContent: 'flex-end', alignItems: 'center' },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.bgTertiary,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radius.full,
  },
  editBtnIconOnly: {
    paddingHorizontal: 9,
  },
  editBtnText: {
    color: colors.accent,
    fontSize: font.sm,
    fontWeight: fontWeight.semibold,
  },
  iconActionBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.full,
    backgroundColor: colors.bgTertiary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconActionBtnAccent: {
    backgroundColor: colors.accentSubtle,
  },
  // A labelled pill rather than a bare icon: starting a workout is the one
  // thing a workout task's panel is opened for, so it says what it does.
  workoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: 34,
    paddingHorizontal: spacing.smd,
    borderRadius: radius.full,
    backgroundColor: colors.accentSubtle,
  },
  workoutBtnText: {
    color: colors.accentText,
    fontSize: font.sm,
    fontWeight: fontWeight.semibold,
  },
});

/**
 * The row every list renders. A task in a locked project draws as
 * `LockedTaskRow` (dates kept, title and the rest hidden) and the real row,
 * with all its hooks, mounts only once the project is unlocked.
 */
export const TaskItem = React.memo(function TaskItem({
  spotlightDisabled = false,
  ...props
}: React.ComponentProps<typeof TaskItemRow>) {
  const locked = useProjectLockStore(s => isProjectLockedAway(props.task.projectId, s.lockedIds, s.unlocked));
  if (locked) return <LockedTaskRow task={props.task} indented={props.indented} />;
  // spotlightDisabled travels by context, so TaskItemRow's memo holds when it
  // flips (see RowSpotlightDisabled).
  return (
    <RowSpotlightDisabled.Provider value={spotlightDisabled}>
      <TaskItemRow {...props} />
    </RowSpotlightDisabled.Provider>
  );
});
