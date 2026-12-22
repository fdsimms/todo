// Today, Later, Unscheduled and Inbox: four `viewMode` lenses over one screen,
// not four routes (see the Navigation note in CLAUDE.md before adding a fifth).
// One component of ~3,000 lines, so grep a landmark rather than reading it
// start to finish:
//
//   ==== <name> ====        the section banners through the logic half
//   makeStyles              styles, at the bottom
//
// The small components above TodayScreen (SectionHeader, LaterTodaySection,
// HeldBackSection, …) are its section furniture and are declared at module level.
import React, { useState, useCallback, useMemo, useEffect, useRef, useOptimistic, startTransition } from 'react';
import {
  View,
  Text,
  FlatList,
  ScrollView,
  TouchableOpacity,
  Pressable,
  StyleSheet,
  RefreshControl,
  Alert,
  AppState,
  type GestureResponderEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { PinIcon } from '../components/PinIcon';
import { format } from 'date-fns/format';
import type { ContextRow, NutrientKey, Task, TaskGroup, TaskTemplate, Category, TimeOfDay } from '../types';
import { runAfterPaint, runAfterTransition } from '../utils/afterPaint';
import { landingFor, taskHomeFor } from '../utils/taskHome';
import { isTaskNew, isTaskVisible, isDismissedToday, isRelevantToGroupToday, groupRoster, isQuotaTask, isRecurrenceNotYetDue, displayTitleFor, getVisibleAt } from '../utils/visibilityUtils';
import { sameGroupsApartFromFold } from '../utils/groupFold';
import { openTasksOf } from '../utils/openTasks';
import { reuseUnchangedLists } from '../utils/stableLists';
import { confirmBulkSetWhen } from '../utils/scheduleMovePrompt';
import { type CreatedTaskDestination } from '../utils/createdTaskPlacement';
import { editedTaskMove } from '../utils/editedTaskMove';
import { completedOnDay, describeAllClear } from '../utils/allClear';
import { idsPresent, taskById } from '../utils/taskRows';
import {
  makeCategoryGroups,
  resolveDrop,
  flattenLaterSections,
  isLaterHeader,
  laterTaskOrder,
  LATER_TODAY_LABEL,
  laterVisibleOrder,
  laterTaskForDay,
  laterDaySections,
  laterStripDays,
  limitTodayItems,
  laterDropZones,
  laterTodaySections as computeLaterTodaySections,
  applyCategoryCollapse as applyCategoryCollapseTo,
  sectionTaskIds as computeSectionTaskIds,
  sectionTasksByLabel,
  findTaskJumpTarget,
  type LaterListItem,
  type CategoryListItem,
  type TodayListItem,
  type LaterTodaySectionData,
} from '../utils/taskGrouping';
import {
  HELD_BACK_COPY,
  heldBackGroups,
  heldBackHasHeadings,
  heldBackIcon,
  heldBackToggleText,
  type HeldBackGroup,
} from '../utils/heldBack';
import { liveGeneratedTask, liveGeneratedTasksOfKind } from '../utils/generatedTasks';
import { useDemoStore } from '../store/useDemoStore';
import {
  eventPlaceholderRows,
  eventContextRows,
  mealContextRows,
  healthContextRows,
  goalContextRows,
  limitContextRows,
  insertContextRows,
  withoutContextRows,
} from '../utils/dayContextRows';
import { nutrientsCoveredByTasks } from '../utils/nutrientTaskBar';
import { dragRange } from '../utils/reorder';
import { useAnswerFirstCompletion } from '../hooks/useAnswerFirstCompletion';
import { DeliverablePromptQueue } from '../components/DeliverablePromptQueue';
import { useTaskStore } from '../store/useTaskStore';
import { setAutoCompleteRowsLive } from '../utils/autoCompleteScope';
import { useLeftoverStore } from '../store/useLeftoverStore';
import { useWidgetCompletionStore } from '../store/useWidgetCompletionStore';
import { completionTapFor } from '../utils/completionTap';
import { useTaskSelection } from '../hooks/useTaskSelection';
import { useStableCallback } from '../hooks/useStableCallback';
import { featureHidden, visibleLenses } from '../utils/simpleMode';
import { coinBalance, goalBarFill, savingForGoal, formatCoins } from '../utils/rewards';
import { activeGoalPlan, savingsBalance } from '../utils/rewardSavings';
import { useRewardStore } from '../store/useRewardStore';
import { CoinIcon } from '../components/CoinIcon';
import { QuickClaimSheet } from '../components/QuickClaimSheet';
import { TreatYourselfCard } from '../components/TreatYourselfCard';
import { navigateToTab, navigateToTabWithBack, resetToMealPlan } from '../navigation/navigationRef';
import { BackChip } from '../components/BackChip';
import { KeyboardInsetFlatList } from '../components/KeyboardInsetFlatList';
import { useKeyboardLift } from '../hooks/useKeyboardLift';
import { InlineNameField } from '../components/InlineNameField';
import { useScrollToTopVisibility } from '../hooks/useScrollToTopVisibility';
import { useElevatedCellRenderer } from '../hooks/useElevatedCellRenderer';
import { useMealPlanNudgeProgress } from '../hooks/useMealPlanNudgeProgress';
import { useCategoryStore } from '../store/useCategoryStore';
import { offerGeneratedCategoryWriteBack, bulkSetCategoryOffering } from '../utils/generatedCategoryPrompt';
import { bulkAddTagsAsking, bulkSetPriorityAsking, bulkSetDifficultyAsking, confirmFollowUpScope } from '../utils/bulkScopePrompt';
import { hasFollowUpSource } from '../utils/followUpTask';
import { categoryLabel } from '../utils/categoryLabel';
import { useTaskGroupStore } from '../store/useTaskGroupStore';
import { useSettingsStore, type MealsOnToday } from '../store/useSettingsStore';
import { TodayGlanceStrip } from '../components/TodayGlanceStrip';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from 'zustand';
import { EDITOR_CLOSED, EditorSheetHost, QUICK_ADD_CLOSED, QuickAddSheetHost, editorChangedSummary, editorHasUnsavedChanges, useSheetStore, type EditorSheetState, type QuickAddSheetState } from '../components/SheetHosts';
import { confirmDiscard } from '../utils/confirmDiscard';
import { nextLayoutHold } from '../utils/twoPane';
import { boardReadingOrder, boardSections, dealBoardSections } from '../utils/todayBoard';
import { TodayBoard, type BoardDrop, type BoardTarget } from '../components/TodayBoard';
import { useTodayPaneStore } from '../store/useTodayPaneStore';
import { runningOnMac } from '../utils/runningOnMac';
import { confirmDeleteTask } from '../utils/confirmDeleteTask';
import { isNegativeTask } from '../utils/negativeHabits';
import { isRotationTask } from '../utils/rotation';
import { settleCursor, stepCursor } from '../utils/rowCursor';
import { NO_ROWS, flatRowOrder, laterRowOrder, todayRowOrder, unscheduledRowOrder, type OrderableRow, type RowOrder } from '../utils/rowOrder';
import { registerEscapeHandler, registerScreenKeys } from '../utils/keyActions';
import { useEscapeHandler } from '../hooks/useEscapeHandler';
import { useViewableRange } from '../hooks/useViewableRange';
import { useRowCursorStore } from '../store/useRowCursorStore';
import { MAX_SUGGESTED_PINS } from '../utils/pinSuggest';
import { SuggestedPinsSheet } from '../components/SuggestedPinsSheet';
import { MorningCheckInSheet } from '../components/MorningCheckInSheet';
import { TaskItem } from '../components/TaskItem';
import { TaskGroupHeader } from '../components/TaskGroupHeader';
import { TaskGroupBody } from '../components/TaskGroupBody';
import { TaskGroupTray } from '../components/TaskGroupTray';
import { LaterStackRow, LATER_STACK_PREVIEW } from '../components/LaterStackRow';
import { LaterDayStrip } from '../components/LaterDayStrip';
import { TaskGroupEditor } from '../components/TaskGroupEditor';
import { ReorderableList, type RowScroller, type DropCapture } from '../components/ReorderableList';
import { ScrollToTopButton } from '../components/ScrollToTopButton';
import { PaintSelectionProvider } from '../components/PaintSelection';
import { GroupDropTarget } from '../components/GroupDropTarget';
import {
  ChannelDropTarget,
  useDropTargetAimed,
  useDropTargetChannel,
  type DropTargetChannel,
} from '../components/DropTargetChannel';
import {
  FabDropZone,
  FabDropZoneProvider,
  useFabIntentChannel,
  useFabIntentSelector,
  type FabDropZonesHandle,
  type FabIntentChannel,
} from '../components/FabDropZones';
import {
  categoriesByIndex,
  type DragScroller,
  type DropZone,
  type FabDropIntent,
} from '../utils/fabDrop';
import { SortableList } from '../components/SortableList';
import type { TaskDraft } from '../components/TaskEditor';
import { InboxSortSheet } from '../components/InboxSortSheet';
import { QuickSearchModal } from '../components/QuickSearchModal';
import { EventImportSheet } from '../components/EventImportSheet';
import { TaskImportSheet } from '../components/TaskImportSheet';
import { SharedImageBanner } from '../components/SharedImageBanner';
import { useSharedEventStore } from '../store/useSharedEventStore';
import { SyncProblemBanner } from '../components/SyncProblemBanner';
import { catchUpWaitsNow, syncBeforeCatchUp, useSyncStore, selectSyncBannerProblem } from '../store/useSyncStore';
import { isDemoModeActive } from '../utils/demoState';
import { useSharedImageStore } from '../store/useSharedImageStore';
import {
  MAX_SHARED_IMAGES_PER_READ,
  discardSharedTaskImage,
  listSharedTaskImages,
  readSharedTaskImage,
} from '../utils/sharedTaskImages';
import type { RecipeImage } from '../services/aiSuggestions';
import type { ExtractedCalendarEvent } from '../services/aiSuggestions';
import { draftFromExtractedEvent, eventImportQuickSeed } from '../utils/calendarEventImport';
import type { TaskKind } from '../utils/taskKinds';
import { TemplatePickerSheet } from '../components/TemplatePickerSheet';
import { ApplyTemplateSheet } from '../components/ApplyTemplateSheet';
import { TemplateAppliedToast } from '../components/TemplateAppliedToast';
import { templateRunDestination, templateRunDestinationLabel, type TemplateRunDestination } from '../utils/templateRunDestination';
import { goToTemplateRun, currentTabName } from '../navigation/navigationRef';
import { SortFilterSheet } from '../components/SortFilterSheet';
import { WorkModeSheet } from '../components/WorkModeSheet';
import { ActiveFilterPill } from '../components/ActiveFilterPill';
import { matchesWorkMode, workModeActive, workModeHasPicks } from '../utils/workMode';
import { filterByTaskTypes } from '../utils/taskTypeFilter';
import { slotUpdates } from '../utils/projectOrder';
import { TodayOptionsMenu } from '../components/TodayOptionsMenu';
import type { CardAnchor } from '../components/CardSheet';
import { CategoryOrderSheet } from '../components/CategoryOrderSheet';
import { DeloadSheet } from '../components/DeloadSheet';
import { useMoodStore } from '../store/useMoodStore';
import { buildMoodDays, lowMoodRun } from '../utils/moodInsights';
import { lowMoodDeloadNote } from '../utils/moodTasks';
import { shortSleepDeloadNote } from '../utils/healthRules';
import { LookAheadSheet } from '../components/LookAheadSheet';
import { ProjectPullSheet } from '../components/ProjectPullSheet';
import { useProjectStore } from '../store/useProjectStore';
import { buildTodayProjectBands } from '../utils/todayProjectBands';
import type { ProjectListItem } from '../utils/projectStacks';
import { DayContextRow } from '../components/DayContextRow';
import { contextCardPositions, contextSectionSummaries } from '../utils/contextCards';
import { mealSlotSourceId } from '../utils/mealSlotTasks';
import { useMealPlanStore } from '../store/useMealPlanStore';
import { useRecipeStore } from '../store/useRecipeStore';
import { selectTodayMealEntries, recipeIndex } from '../utils/mealPlan';
import { formatTimeOfDay, getCurrentLogicalDayKey, getDayStart, getLogicalDayKey, getLogicalToday, isBeforeDayReset, liveStreakCount } from '../utils/dateUtils';
import { effectiveCalorieTargetKcal } from '../utils/activeEnergyBoost';
import { QuickEventSheet, type QuickEventSeed } from '../components/QuickEventSheet';
import { useEventTaskLinkStore } from '../store/useEventTaskLinkStore';
import { eventTaskKey, movedEventContextRows, movedEventNote, movedLinkedEvents } from '../utils/eventTaskLinks';
import { morningCheckInTasks } from '../utils/morningCheckIn';
import { reportMorningCheckIn } from '../components/FreezeWhenBlurred';
import { useMissionStore } from '../store/useMissionStore';
import { subscribeDismissAllSheets } from '../utils/sheetModal';
import { addDays } from 'date-fns/addDays';
import { useCalendarStore } from '../store/useCalendarStore';
import { useHealthStore } from '../store/useHealthStore';
import { useFoodLogStore } from '../store/useFoodLogStore';
import { foodLogTotals } from '../utils/foodLog';
import { NutrientContributorsSheet } from '../components/NutrientContributorsSheet';
import { describeAgainstTarget } from '../utils/nutritionTargets';
import { describeDrinks } from '../utils/alcohol';
import { NUTRIENT_LABEL } from '../utils/foodNutrition';
import { activeLimits, limitsShownOnToday } from '../utils/nutritionTargets';
import { useWeatherStore } from '../store/useWeatherStore';
import { weatherConditionAdjective, weatherIconFor } from '../utils/weatherCondition';
import { capitalize } from '../utils/capitalize';
import { busyMinutesIn, eventsIn, type BusyEvent } from '../utils/calendarBusy';
import { useHiddenEventsStore } from '../store/useHiddenEventsStore';
import { isEventHidden as isEventHiddenIn } from '../utils/hiddenEvents';
import { mergedForList } from '../utils/mergeCalendarEvents';
import { TodayEventsSheet } from '../components/TodayEventsSheet';
import {
  SpotlightOverlay,
  SpotlightProvider,
  SpotlightScrim,
  SpotlightElevatedView,
  useSpotlightProgress,
} from '../components/SpotlightOverlay';
import { BulkActionBar } from '../components/BulkActionBar';
import { ScreenHeader, type ScreenHeaderAction } from '../components/ScreenHeader';
import { useAskClaudeReady } from '../hooks/useAskClaudeReady';
import { useAskClaudeStore } from '../store/useAskClaudeStore';
import { EmptyState } from '../components/EmptyState';
import { TodayGlanceLine } from '../components/TodayGlance';
import { TodayDayPane } from '../components/TodayDayPane';
import { AgentSuggestionCards, useSuggestionCount } from '../components/AgentSuggestionCards';
import { AllClearMark } from '../components/AllClearMark';
import { CompletionCollapse } from '../components/CompletionCollapse';
import { NewTasksBanner } from '../components/NewTasksBanner';
import { CreatedTaskToast } from '../components/CreatedTaskToast';
import { TipHost } from '../components/TipHost';
import { FocusBar } from '../components/FocusBar';
import { FocusSetupSheet } from '../components/FocusSetupSheet';
import { FocusSessionSheet } from '../components/FocusSessionSheet';
import { useFocusStore } from '../store/useFocusStore';
import { PressableScale } from '../components/PressableScale';
import { AddTaskFab, type AddTaskType } from '../components/AddTaskFab';
import { type FabDragHandlers, FAB_SIZE, useFabBottom } from '../components/Fab';
import { useColors, useTheme } from '../theme/ThemeContext';
import { spacing, font, fontWeight, radius, interaction, iconSize, textScale, animation, type Colors } from '../theme';
import { AnimatedCollapsible } from '../components/AnimatedCollapsible';
import { haptics } from '../utils/haptics';
import { openEventDirections, openEventJoinLink } from '../utils/eventDirections';
import { useEventTravelNote } from '../hooks/useEventTravelNote';
import { openElsewhereResult } from '../navigation/openSearchResult';
import type { ElsewhereResult } from '../utils/searchElsewhere';
import { navigateToSettingsEntry, openSettingsGroup } from '../navigation/openSettings';
import { useScreenSettings } from '../hooks/useScreenSettings';
import { completesThroughQueue, stackCompletionScope } from '../utils/bulkCompletion';
import { animateLayout } from '../utils/layoutAnimation';
import { projectMoveTargets } from '../utils/projectList';
import { emitNowTick } from '../utils/nowTick';
import { useNowTick } from '../hooks/useNowTick';
import { sumEstimatedMinutes, formatDuration } from '../utils/effort';
import { dayTimeline, type DayEntry } from '../utils/todayGlance';
import { LazySheet } from '../components/LazySheet';
import { TwoPane } from '../components/TwoPane';
import { useTwoPane } from '../hooks/useTwoPane';
import { deviceIsMac } from '../utils/deviceKind';
import { ProgressBar } from '../components/ProgressBar';
import { AnimatedNumber } from '../components/AnimatedNumber';
import { useLingering } from '../hooks/useLingering';
import { PillHighlightLayer, PillLabel, usePillHighlight } from '../components/SlidingPills';
import { usePillRowReveal } from '../hooks/usePillRowReveal';
import { BUTTON_LABEL } from '../copy/shared';
import { RotatingChevron } from '../components/RotatingChevron';
import { loadEventRowMemo, saveEventRowMemo } from '../utils/eventRowMemo';
import { explainLockedDelete } from '../utils/lockedDelete';
import { HoverTouchable } from '../components/HoverTouchable';

// The four lenses of the pill switcher. They're disjoint by construction —
// isUnscheduledTask() excludes inbox tasks, and isTaskVisible() excludes both —
// so every uncompleted task shows in exactly one of them. All four are sub-views
// of this screen rather than routes: the switcher is a segmented control, and a
// segmented control that navigates would flash the previous view's content for a
// frame on every tap.
type ViewMode = 'today' | 'later' | 'unscheduled' | 'inbox';

const VIEW_MODES: ViewMode[] = ['today', 'later', 'unscheduled', 'inbox'];

const VIEW_TITLES: Record<ViewMode, string> = {
  today: 'Today',
  later: 'Later',
  unscheduled: 'Unscheduled',
  inbox: 'Inbox',
};

// What a pill's badge count means, read out after the view's name. Only the two
// lenses holding tasks that haven't been placed anywhere carry a badge — Today
// and Later already say their size in the header subtitle, and a count on every
// pill is a count on none of them.
const VIEW_BADGE_LABELS: Partial<Record<ViewMode, string>> = {
  unscheduled: 'with no date',
  inbox: 'to sort',
};

// Task budgets for the Later list (see the laterTaskLimit block below for why
// it has one at all). INITIAL is about a screenful — it's what the tap into
// Later has to mount before anything paints; SETTLED is topped up once that
// commit is done, and PAGE_SIZE is what each scroll toward the bottom adds.
//
// A page lands mid-scroll, usually mid-fling, and mounting it blocks the frame
// it commits in, so pages are small and asked for early: thirty rows a screen
// and a bit ahead of the end costs a short hitch where sixty at the last few
// rows cost a visible one, and could let a fling hit the bottom before they
// arrived.
const LATER_INITIAL_TASK_LIMIT = 12;
const LATER_SETTLED_TASK_LIMIT = 60;
const LATER_TASK_PAGE_SIZE = 30;
const LATER_END_REACHED_THRESHOLD = 900;
// The same first-paint budget for the Today list, which is remounted from
// scratch on every switch back to it (see the todayTaskLimit block below).
// There is no settled size: once the switch has painted, the whole day mounts.
/**
 * The longest Today holds blank rows for its events before giving up on the
 * calendar read (see `showEventPlaceholders`). A read lands in well under a
 * second; past this one is not coming soon, and blank cards would read as broken.
 */
const EVENT_PLACEHOLDER_MAX_MS = 3000;
const TODAY_INITIAL_TASK_LIMIT = 15;

// How long the created-task toast stays up before it dismisses itself —
// same span UndoBar uses, long enough to read and act on, short enough not
// to overstay a moment already passed.
const CREATED_TOAST_VISIBLE_MS = 6000;

/** A parent's subtasks plus their done tally — see subtasksByParent. */
interface SubtaskEntry {
  items: Task[];
  doneCount: number;
}

// One shared entry for every childless row, which is the common case. A
// `?? { items: [], doneCount: 0 }` at the call site would allocate a fresh
// array per row per render and defeat TaskItem's shallow compare precisely
// where the memo matters most — on the rows that have nothing to say.
const NO_SUBTASKS: SubtaskEntry = { items: [], doneCount: 0 };

// Stands in for a task selector this sub-view doesn't read — one shared
// identity, so useShallow sees no change rather than a fresh [] each time.
// See the selector block in TodayScreen for what gates what.
const NO_TASKS: Task[] = [];

// Same idea for a header with no rows of its own to leave alongside (see
// sectionTaskIds): one shared empty array rather than a fresh one per render.
const NO_SECTION_TASKS: string[] = [];

// Same idea again for a stack with no children (or none matching the current
// filter/section) — TaskGroupHeader's `allChildren` prop, so a fresh `[]`
// here would be exactly the identity churn NO_SUBTASKS above exists to avoid.
const NO_GROUP_CHILDREN: Task[] = [];
const NO_PINNED_ITEMS: never[] = [];
const NO_LIST_ITEMS: never[] = [];
/** Biostats rows while "everything else" is hidden: a stable empty list, so the glance strip's chips don't rebuild. */
const NO_BIOSTATS_ROWS: never[] = [];

// The add button's drop target for "create this already pinned". A module
// constant so its identity is stable across renders — FabDropZone keys zones by
// value but re-registers the payload every render, and the pinned block is one
// zone rather than one per row.
const PINNED_DROP_ZONE = { kind: 'pinned', key: '__pinned-header__' } as const;
// The Pinned block's id on the drag's DropTargetChannel, where the stacks are
// named by their own ids.
const PINNED_DRAG_TARGET = '__pinned-header__';

// Whether a pinned stack's copy in the Pinned Tasks block opens before anyone
// has toggled it. It follows the stack's own flag, except when a member was
// pinned by its own settings (`pinEachOccurrence`): that pin arrives unasked at
// the start of the day, and the stack arriving on Today collapses
// (`syncTodayPresence`), which would hide the very task the pin put there.
function pinnedCopyStartsOpen(group: TaskGroup, pinnedMembers: readonly Task[]): boolean {
  return !group.collapsed || pinnedMembers.some(t => t.pinEachOccurrence);
}

// Category section header. When `onToggle` is given, the header is a
// tappable collapse/expand control for its category (chevron reflects
// `collapsed`); otherwise it renders as static text (used for the
// non-category "Later Today" header).
//
// The SpotlightScrim mirrors TaskItem's: while a task is spotlighted, this
// header needs the same backdrop drawn over it so it recedes with the rest of
// the list instead of sitting bright above the spotlight overlay (the list is
// elevated above that overlay, so headers must dim themselves).
function SectionHeader({
  label,
  styles,
  colors,
  collapsed,
  onToggle,
  onPin,
  allPinned,
  count,
  summary,
}: {
  label: string;
  styles: ReturnType<typeof makeStyles>;
  colors: Colors;
  collapsed?: boolean;
  onToggle?: () => void;
  /** Pins (or, when all already are, unpins) every task shown under it. */
  onPin?: () => void;
  allPinned?: boolean;
  count?: number;
  /** One line shown beside the label while the section is folded away. */
  summary?: string;
}) {
  const scrim = <SpotlightScrim />;

  if (!onToggle) {
    return (
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionHeaderText}>{label}</Text>
        {scrim}
      </View>
    );
  }
  // Two touchables side by side rather than the pin nested inside the row's
  // own: a TouchableOpacity is `accessible` by default, which would fold the
  // pin button into the row and hide it from VoiceOver.
  return (
    <View style={styles.categorySectionHeader}>
      <HoverTouchable
        style={styles.categorySectionToggle}
        onPress={onToggle}
        // Still pins all, for anyone who learned it before the button below.
        onLongPress={onPin}
        activeOpacity={interaction.activeOpacity}
        accessibilityRole="button"
        accessibilityLabel={`${collapsed ? 'Expand' : 'Collapse'} ${label}`}
      >
        <View style={styles.categorySectionHeaderLeft}>
          <Text style={styles.sectionHeaderText}>
            {label}
            {collapsed && count !== undefined ? ` (${count})` : ''}
          </Text>
          <RotatingChevron open={!collapsed} closed="forward" size={13} color={colors.textTertiary} />
          {collapsed && summary ? (
            <Text style={styles.sectionHeaderSummary} numberOfLines={1}>{summary}</Text>
          ) : null}
        </View>
      </HoverTouchable>
      {/* Pinning a whole category was a long press on this header and
          nothing on screen said so. The button is that, visible; it's lit
          (filled, orange) when every task shown here is already pinned,
          which is also what the old leading pin said. */}
      {onPin && (
        <TouchableOpacity
          onPress={onPin}
          activeOpacity={interaction.activeOpacity}
          hitSlop={{ top: 10, bottom: 10, left: 12, right: 12 }}
          accessibilityRole="button"
          accessibilityLabel={allPinned ? `Unpin the tasks shown under ${label}` : `Pin the tasks shown under ${label}`}
        >
          <PinIcon filled={!!allPinned} size={iconSize.sm} color={allPinned ? colors.orangeText : colors.textTertiary} />
        </TouchableOpacity>
      )}
      {scrim}
    </View>
  );
}

// The two readers of the add button's drag target. Both exist as components
// purely so a target change re-renders them and nothing else — reading the
// intent as screen state re-ran every row's renderItem on each crossing, which
// is what made the drag stutter as it passed over tasks. Children arrive as an
// untouched prop, so the row underneath doesn't re-render with the wrapper.

// A stack row, lit by either drag that can land in it: an existing task dragged
// onto it (`dragTarget`), or the add button aimed at it.
function GroupDropTargetRow({
  channel,
  groupId,
  dragTarget,
  children,
}: {
  channel: FabIntentChannel;
  groupId: string;
  dragTarget: DropTargetChannel;
  children: React.ReactNode;
}) {
  const aimed = useFabIntentSelector(
    channel,
    intent => intent?.kind === 'joinGroup' && intent.groupId === groupId,
  );
  const dragAimed = useDropTargetAimed(dragTarget, groupId);
  return <GroupDropTarget active={dragAimed || aimed}>{children}</GroupDropTarget>;
}

// The add button, naming what a release right now would do.
function AddTaskFabWithDropLabel({
  channel,
  categories,
  ...props
}: {
  channel: FabIntentChannel;
  categories: Category[];
} & Omit<React.ComponentProps<typeof AddTaskFab>, 'dragLabel'>) {
  const label = useFabIntentSelector(channel, intent => {
    switch (intent?.kind) {
      case 'cancel': return BUTTON_LABEL.cancel;
      case 'joinGroup': return `Add to ${intent.groupTitle.trim() || 'stack'}`;
      case 'pin': return 'New pinned task';
      case 'insert':
        return intent.schedule
          ? `New task on ${intent.schedule.label}`
          : intent.category
            ? `New task in ${categoryLabel(intent.category, categories)}`
            : 'New task here';
      default: return null;
    }
  });
  return <AddTaskFab {...props} dragLabel={label} />;
}

// Collapsible reveal for tasks hidden by vacation mode (vacation-paused tasks
// and tasks in categories set to hide on vacation). Defaults to collapsed,
// always shows the hidden count, and renders the tasks inline when expanded.
function VacationHiddenSection({
  tasks,
  expanded,
  onToggle,
  renderHiddenTask,
  styles,
  colors,
}: {
  tasks: Task[];
  expanded: boolean;
  onToggle: () => void;
  renderHiddenTask: (task: Task) => React.ReactNode;
  styles: ReturnType<typeof makeStyles>;
  colors: Colors;
}) {
  if (tasks.length === 0) return null;
  return (
    <View style={styles.hiddenSection}>
      <TouchableOpacity
        style={styles.hiddenToggle}
        onPress={onToggle}
        activeOpacity={interaction.activeOpacity}
      >
        <Ionicons name="airplane" size={13} color={colors.textTertiary} />
        <Text style={styles.hiddenToggleText}>
          {expanded ? 'Hide' : 'Show'} {tasks.length} hidden on vacation
        </Text>
        <RotatingChevron open={expanded} size={13} color={colors.textTertiary} />
      </TouchableOpacity>
      {expanded && tasks.map(task => (
        <React.Fragment key={task.id}>{renderHiddenTask(task)}</React.Fragment>
      ))}
    </View>
  );
}

// Collapsible reveal for tasks that aren't due yet today — a time segment or
// window that hasn't opened, or a daily target you're keeping up with (which
// is also how a unit gets logged at a moment nothing asked for it: the rows
// here keep their meters, and one tap logs without sending the row anywhere).
// Mirrors HeldBackSection below: collapsed and deemphasized by default, expands
// in place to show the tasks, sub-grouped by time segment
// (Morning/Afternoon/Evening) the same way the Later screen sub-groups by
// segment within a day. A target has no segment, so it sits in the headerless
// bucket at the end.
function LaterTodaySection({
  sections,
  expanded,
  onToggle,
  renderTask,
  renderGroup,
  styles,
  colors,
}: {
  sections: LaterTodaySectionData[];
  expanded: boolean;
  onToggle: () => void;
  renderTask: (task: Task) => React.ReactNode;
  renderGroup: (group: TaskGroup, children: Task[]) => React.ReactNode;
  styles: ReturnType<typeof makeStyles>;
  colors: Colors;
}) {
  const totalCount = sections.reduce(
    (sum, s) => sum + s.tasks.length + s.groups.reduce((gSum, g) => gSum + g.children.length, 0),
    0,
  );
  if (totalCount === 0) return null;
  return (
    <View style={styles.hiddenSection}>
      <TouchableOpacity
        style={styles.hiddenToggle}
        onPress={onToggle}
        activeOpacity={interaction.activeOpacity}
      >
        <Ionicons name="time-outline" size={13} color={colors.textTertiary} />
        <Text style={styles.hiddenToggleText}>
          {expanded ? 'Hide' : 'Show'} {totalCount} later today
        </Text>
        <RotatingChevron open={expanded} size={13} color={colors.textTertiary} />
      </TouchableOpacity>
      {expanded && sections.map(section => (
        <View key={section.key}>
          {section.label && (
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionHeaderText}>{section.label}</Text>
              <SpotlightScrim />
            </View>
          )}
          {section.groups.map(g => (
            <React.Fragment key={g.group.id}>{renderGroup(g.group, g.children)}</React.Fragment>
          ))}
          {section.tasks.map(task => (
            <React.Fragment key={task.id}>{renderTask(task)}</React.Fragment>
          ))}
        </View>
      ))}
    </View>
  );
}

// Collapsible reveal for the tasks Today is holding back for a reason that will
// pass: a time window that has closed (it stays until it is deleted or, for a
// repeating task, skipped, since expiring never deletes unless "auto-remove" is
// on), a day with room (slot-in), or another task (Waits for). A held task is
// hidden from every list on Today, so without this nothing said where it had
// gone: the Stuck screen holds the blocked ones, but only if you already knew
// to look. One footer for all of them, collapsed by default; opened, each
// reason is named above its rows once there is more than one (see heldBack.ts).
function HeldBackSection({
  groups,
  expanded,
  onToggle,
  renderTask,
  styles,
  colors,
}: {
  groups: HeldBackGroup<Task>[];
  expanded: boolean;
  onToggle: () => void;
  renderTask: (task: Task) => React.ReactNode;
  styles: ReturnType<typeof makeStyles>;
  colors: Colors;
}) {
  const toggleText = heldBackToggleText(groups, expanded);
  if (toggleText === null) return null;
  const headings = heldBackHasHeadings(groups);
  return (
    <View style={styles.hiddenSection}>
      <TouchableOpacity
        style={styles.hiddenToggle}
        onPress={onToggle}
        activeOpacity={interaction.activeOpacity}
      >
        <Ionicons name={heldBackIcon(groups)} size={13} color={colors.textTertiary} />
        <Text style={styles.hiddenToggleText}>{toggleText}</Text>
        <RotatingChevron open={expanded} size={13} color={colors.textTertiary} />
      </TouchableOpacity>
      {expanded && groups.map(group => (
        <View key={group.kind}>
          {headings && (
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionHeaderText}>{HELD_BACK_COPY[group.kind].heading} ({group.tasks.length})</Text>
              <SpotlightScrim />
            </View>
          )}
          {group.tasks.map(task => (
            <React.Fragment key={task.id}>{renderTask(task)}</React.Fragment>
          ))}
        </View>
      ))}
    </View>
  );
}

// Id on the view switch's channel while a pill tap is waiting for its list.
const VIEW_SWITCHING = 'switching';

// Hides the outgoing list the instant a pill is tapped. It subscribes to the
// channel itself, so the tap repaints this wrapper and nothing else: the list
// inside arrives as an untouched prop. Without it the pill moved at once and
// the old list sat there until the new one finished rendering.
function ViewSwitchVeil({
  channel,
  children,
}: {
  channel: DropTargetChannel;
  children: React.ReactNode;
}) {
  const switching = useDropTargetAimed(channel, VIEW_SWITCHING);
  return <View style={switching ? veilStyles.hidden : veilStyles.shown}>{children}</View>;
}

const veilStyles = StyleSheet.create({
  shown: { flex: 1 },
  hidden: { flex: 1, opacity: 0 },
});

// The view mode switcher. Its own component so a tap can light the pill on a
// render of just this row: the switch itself (setViewMode) unmounts one list
// and mounts another, the most expensive render this screen does, so it runs
// as a transition and the optimistic highlight shows in the meantime. Without
// that, the pill, the haptic's visual partner, waited out the whole new list.
// A transition is also interruptible, so a second tap before the first list
// has rendered abandons it rather than queueing behind it. Programmatic
// switches (tabPress, a created task's jump) stay synchronous on purpose:
// they scroll the destination list straight after, and need it mounted.
// `onLeave` runs outside the transition: leaving selection mode calls
// animateLayout(), which applies to whichever commit lands next, and inside the
// transition that would be the pill's own render rather than the rows leaving.
//
// The highlight slides between pills (SlidingPills), aimed at `shownMode`, so
// it sets off on the tap rather than waiting for the list.
function ViewModePills({
  modes,
  viewMode,
  inboxCount,
  unscheduledCount,
  onLeave,
  onSelect,
  switchChannel,
  styles,
}: {
  modes: ViewMode[];
  viewMode: ViewMode;
  inboxCount: number;
  unscheduledCount: number;
  onLeave: () => void;
  onSelect: (mode: ViewMode) => void;
  switchChannel: DropTargetChannel;
  styles: ReturnType<typeof makeStyles>;
}) {
  const colors = useColors();
  const [shownMode, showMode] = useOptimistic(viewMode);
  const highlight = usePillHighlight(shownMode);
  // At large text sizes the row outgrows the screen; keep the chosen pill on it.
  const reveal = usePillRowReveal(shownMode);
  // Clears once the new mode has committed (or the tap changed nothing).
  useEffect(() => {
    switchChannel.publish(null);
  }, [viewMode, switchChannel]);
  return (
    <ScrollView
      {...reveal.scrollProps}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.viewModePillsScroll}
      contentContainerStyle={styles.viewModePills}
    >
      <PillHighlightLayer
        highlight={highlight}
        keys={modes}
        restColor={colors.bgSecondary}
        activeColor={colors.accentFill}
      />
      {modes.map(mode => {
        const active = shownMode === mode;
        const badge = mode === 'inbox'
          ? inboxCount
          : mode === 'unscheduled' ? unscheduledCount : 0;
        return (
          <HoverTouchable
            key={mode}
            onLayout={e => {
              highlight.onPillLayout(mode)(e);
              reveal.onPillLayout(mode)(e);
            }}
            style={[
              styles.viewModePill,
              active && styles.viewModePillActive,
              // Drawn by the layers underneath once they're placed.
              highlight.ready && styles.viewModePillLayered,
            ]}
            onPress={() => {
              haptics.tap();
              onLeave();
              // Urgent, outside the transition, so it lands with the pill.
              // Tapping the active pill switches nothing, so it hides nothing.
              if (mode !== viewMode) switchChannel.publish(VIEW_SWITCHING);
              startTransition(() => {
                showMode(mode);
                onSelect(mode);
              });
            }}
            activeOpacity={interaction.activeOpacity}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={
              badge > 0
                ? `${VIEW_TITLES[mode]} view, ${badge} ${VIEW_BADGE_LABELS[mode]}`
                : `${VIEW_TITLES[mode]} view`
            }
          >
            <PillLabel
              highlight={highlight}
              pillKey={mode}
              active={active}
              style={styles.viewModePillText}
              activeStyle={styles.viewModePillTextActive}
            >
              {VIEW_TITLES[mode]}
            </PillLabel>
            {badge > 0 && (
              <View style={[styles.viewModePillBadge, mode !== 'inbox' && styles.viewModePillBadgeQuiet]}>
                <AnimatedNumber
                  text={String(badge)}
                  value={badge}
                  style={[
                    styles.viewModePillBadgeText,
                    mode !== 'inbox' && styles.viewModePillBadgeTextQuiet,
                  ]}
                  maxFontSizeMultiplier={textScale.badge}
                />
              </View>
            )}
          </HoverTouchable>
        );
      })}
    </ScrollView>
  );
}

/** How long a task link waits for its task to arrive by sync before giving up. */
const OPEN_TASK_WAIT_MS = 20_000;


export function TodayScreen() {
  // ==== store bindings, navigation, layout insets ====
  const insets = useSafeAreaInsets();
  // In a store, for the reason quickAddStore gives. This screen reads it only
  // while something here depends on it: the two-pane layout, which lights the
  // row being edited and shows a placeholder beside the list, and an itinerary
  // import waiting for the editor to close before opening the next entry. Made
  // here, ahead of the layout below, which has to know whether an editor is open.
  const editorStore = useSheetStore<EditorSheetState>(EDITOR_CLOSED);
  // On a window with room for two panes (`twoPaneFor`) the task editor opens
  // beside the list, drawn in place, instead of as a sheet over it.
  const roomForTwoPane = useTwoPane();
  // Resizing the window across the breakpoint with an editor open used to swap
  // its host: widening unmounted the sheet and mounted the pane, narrowing the
  // reverse, and either way the form came back fresh and an unsaved edit was gone.
  // So the layout the editor opened in is held until it closes (`closeEditor`), or
  // until the window comes back to it. Decided while rendering, not in an effect:
  // an effect runs after the host has already been torn out.
  const [layoutHold, setLayoutHold] = useState<boolean | null>(null);
  const [lastRoomForTwoPane, setLastRoomForTwoPane] = useState(roomForTwoPane);
  if (lastRoomForTwoPane !== roomForTwoPane) setLastRoomForTwoPane(roomForTwoPane);
  const nextHold = nextLayoutHold(layoutHold, lastRoomForTwoPane, roomForTwoPane, editorStore.getState().visible);
  if (nextHold !== layoutHold) setLayoutHold(nextHold);
  const twoPane = layoutHold ?? roomForTwoPane;
  // Today as a board on a wide window (`todayWideLayout`, docs/arch/wide-layout.md,
  // "Today's board"): its sections in columns, and the editor in a pane at the right
  // only while a task is open. Later, Unscheduled and Inbox are lists, so they keep
  // the list beside a pane.
  const todayWideLayout = useSettingsStore(s => s.todayWideLayout);
  const boardLayout = twoPane && todayWideLayout === 'board';
  // Today as a list on a wide window draws one-line rows, on a Mac only: a pointer
  // doesn't need a touch-sized target, and an iPad held in a hand does.
  const compactRows = twoPane && todayWideLayout === 'list' && deviceIsMac();
  // How many columns the board settled on for its width, for the keyboard's reading order.
  const [boardColumns, setBoardColumns] = useState(1);
  const navigation = useNavigation();
  const syncProblem = useSyncStore(selectSyncBannerProblem);
  const dismissSyncProblem = useSyncStore(s => s.dismissProblem);
  // A task row's category chip opens that category's page. Stable, because
  // TaskItem is memoized.
  const handleOpenCategory = useCallback((category: string) => {
    (navigation as any).navigate('CategoryDetail', { category });
  }, [navigation]);
  const route = useRoute<any>();
  const inboxTasksAll = useTaskStore(useShallow(s => s.inboxTasks()));
  const tabBarHeight = useBottomTabBarHeight();
  const fabBottom = useFabBottom();
  // ==== local state (view mode, selection, expansion, sheets) ====
  const [bulkBarHeight, setBulkBarHeight] = useState(0);
  // Declared up here rather than with the rest of the sheet/selection state
  // below, because the selectors immediately after it are gated on it.
  const [viewMode, setViewMode] = useState<ViewMode>('today');
  // Each of these is a full filter and sort over every task in the database,
  // re-run on every store change. Only one sub-view's list is mounted at a
  // time, so all seven used to run for every completion, edit and reorder no
  // matter which lens was on screen. They are now gated on the view that
  // actually reads them: the hook still runs unconditionally (it has to), but
  // the work inside the selector doesn't.
  //
  // inboxTasks is deliberately ungated — its count is the badge on the Inbox
  // pill, which every view shows. vacationHiddenTasks covers two views because
  // VacationHiddenSection lives in the shared listFooter.
  const showingToday = viewMode === 'today';
  const visibleTasks = useTaskStore(useShallow(s => (showingToday ? s.visibleTasks() : NO_TASKS)));
  const pinnedTasks = useTaskStore(useShallow(s => (showingToday ? s.pinnedTasks() : NO_TASKS)));
  const deferredTasksAll = useTaskStore(useShallow(s => (viewMode === 'later' ? s.deferredTasks() : NO_TASKS)));
  const unscheduledTasksAll = useTaskStore(
    useShallow(s => (viewMode === 'unscheduled' ? s.unscheduledTasks() : NO_TASKS)),
  );
  // The type filter narrows all four lists, so these three are the lists as the
  // screen shows them. The *All* ones stay for what is about the whole lens
  // rather than the rows: the Inbox badge, the new-tasks banner, and telling an
  // empty lens from one the filter has emptied.
  const filterTypes = useSettingsStore(useShallow(s => s.filterTypes));
  const setFilterTypes = useSettingsStore(s => s.setFilterTypes);
  const inboxTasks = useMemo(() => filterByTaskTypes(inboxTasksAll, filterTypes), [inboxTasksAll, filterTypes]);
  // What an agent suggested and is waiting on a tap. Shown above the Inbox's
  // tasks and counted on its pill, so an Inbox holding only suggestions is not
  // drawn as an empty one.
  const suggestionCount = useSuggestionCount();
  const deferredTasks = useMemo(() => filterByTaskTypes(deferredTasksAll, filterTypes), [deferredTasksAll, filterTypes]);
  const unscheduledTasks = useMemo(
    () => filterByTaskTypes(unscheduledTasksAll, filterTypes),
    [unscheduledTasksAll, filterTypes],
  );
  const expiredTasks = useTaskStore(useShallow(s => (showingToday ? s.expiredTasks() : NO_TASKS)));
  const slotWaitingTasks = useTaskStore(useShallow(s => (showingToday ? s.slotWaitingTasks() : NO_TASKS)));
  const waitingOnTasks = useTaskStore(useShallow(s => (showingToday ? s.waitingTasks() : NO_TASKS)));
  const heldBack = useMemo(
    () => heldBackGroups({ expired: expiredTasks, slot: slotWaitingTasks, waitingOn: waitingOnTasks }),
    [expiredTasks, slotWaitingTasks, waitingOnTasks],
  );
  const vacationHiddenTasks = useTaskStore(
    useShallow(s => (showingToday || viewMode === 'later' ? s.vacationHiddenTasks() : NO_TASKS)),
  );
  const upcomingTodayTasks = useTaskStore(
    useShallow(s => (showingToday ? s.upcomingTodayTasks() : NO_TASKS)),
  );
  const allTasks = useTaskStore(s => s.tasks);
  const isEmptyDatabase = allTasks.length === 0;
  // The whole shortlist "batch the reach-outs" (#2091) starts from — the cap
  // on the generator is already the ranking, the same way pinnedTasks() is
  // for its own seed above.
  const reachOutTasks = useMemo(
    () => liveGeneratedTasksOfKind(openTasksOf(allTasks), 'reachOut'),
    [allTasks],
  );
  const allCategories = useTaskStore(useShallow(s => s.allCategories()));
  const updateTask = useTaskStore(s => s.updateTask);
  const clearAllPins = useTaskStore(s => s.clearAllPins);
  const reorderPinnedTasks = useTaskStore(s => s.reorderPinnedTasks);
  const reorderWithCategoryUpdates = useTaskStore(s => s.reorderWithCategoryUpdates);
  const categories = useCategoryStore(useShallow(s => s.categories));
  const bulkCompleteTasks = useTaskStore(s => s.bulkCompleteTasks);
  const bulkMarkMissed = useTaskStore(s => s.bulkMarkMissed);
  const bulkSkipRecurrence = useTaskStore(s => s.bulkSkipRecurrence);
  const rewardsEnabled = useSettingsStore(s => s.rewardsEnabled);
  const coinEntries = useRewardStore(s => s.entries);
  const coinTotal = useMemo(() => coinBalance(coinEntries), [coinEntries]);
  const rewardGoalId = useSettingsStore(s => s.rewardGoalId);
  const allRewards = useRewardStore(s => s.rewards);
  const bulkTogglePin = useTaskStore(s => s.bulkTogglePin);
  const markTasksSeen = useTaskStore(s => s.markTasksSeen);
  const markTaskSeen = useTaskStore(s => s.markTaskSeen);
  // Two views of the stacks. `liveTaskGroups` is the store as it is, for
  // anything that draws a stack open or shut (`liveGroup` below).
  // `taskGroups` is the array every list-building pass reads, held across a
  // change that only folds a stack open or shut, so a tap on a stack header
  // doesn't re-run the rosters, sections and counts built from it (see
  // sameGroupsApartFromFold). Its `collapsed` and `onToday` can be stale:
  // read those through `liveGroup` or the store, never off it.
  const liveTaskGroups = useTaskGroupStore(useShallow(s => s.groups));
  const structuralGroupsRef = useRef(liveTaskGroups);
  if (!sameGroupsApartFromFold(structuralGroupsRef.current, liveTaskGroups)) {
    structuralGroupsRef.current = liveTaskGroups;
  }
  const taskGroups = structuralGroupsRef.current;
  const liveGroupById = useMemo(() => new Map(liveTaskGroups.map(g => [g.id, g] as const)), [liveTaskGroups]);
  const liveGroup = (group: TaskGroup): TaskGroup => liveGroupById.get(group.id) ?? group;
  const setGroupCollapsed = useTaskGroupStore(s => s.setGroupCollapsed);
  const updateGroup = useTaskGroupStore(s => s.updateGroup);
  const createTaskGroup = useTaskGroupStore(s => s.createGroup);
  const removeGroupRow = useTaskGroupStore(s => s.removeGroupRow);
  const completeGroup = useTaskStore(s => s.completeGroup);
  const deferGroup = useTaskStore(s => s.deferGroup);
  const pinGroup = useTaskStore(s => s.pinGroup);
  const groupRosterOf = useTaskStore(s => s.groupRosterOf);
  const groupTasks = useTaskStore(s => s.groupTasks);
  const bulkAddToGroup = useTaskStore(s => s.bulkAddToGroup);
  const bulkMoveToProject = useTaskStore(s => s.bulkMoveToProject);
  const applyGroupCategory = useTaskStore(s => s.applyGroupCategory);
  const reorderGroupChildren = useTaskStore(s => s.reorderGroupChildren);
  const reorderProjectItems = useTaskStore(s => s.reorderProjectItems);
  const addExistingToGroup = useTaskStore(s => s.addExistingToGroup);
  const removeFromGroup = useTaskStore(s => s.removeFromGroup);
  const colors = useColors();
  const { shadows } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const segmentColors: Record<string, string> = useMemo(
    () => ({
      morning: colors.timeMorning,
      afternoon: colors.timeAfternoon,
      evening: colors.timeEvening,
      night: colors.timeNight,
    }),
    [colors],
  );

  // The quick-add and editor sheets' open state lives in a store of its own
  // rather than in this component's state (see SheetHosts), so opening one
  // re-renders the sheet and not this whole screen. The setters keep their
  // useState names, so every caller reads as it did.
  const quickAddStore = useSheetStore<QuickAddSheetState>(QUICK_ADD_CLOSED);
  const setQuickAddVisible = useCallback((visible: boolean) => quickAddStore.setState({ visible }), [quickAddStore]);
  const setQuickAddType = useCallback((type: TaskKind) => quickAddStore.setState({ type }), [quickAddStore]);
  const setQuickAddSeed = useCallback((seed: QuickAddSheetState['seed']) => quickAddStore.setState({ seed }), [quickAddStore]);
  const setQuickAddSeedLabel = useCallback((seedLabel: string | null) => quickAddStore.setState({ seedLabel }), [quickAddStore]);
  const [flashTaskId, setFlashTaskId] = useState<string | null>(null);
  const flashTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A row a jump is on its way to, held as state rather than scrolled straight
  // from the tap: the jump can expand a section in the same batch, and the
  // scroll has to happen against the list that expansion produced, not the one
  // the tap was made on. The counter makes a repeat tap on the same row a new
  // value, so it fires again instead of being deduped away.
  const [pendingJump, setPendingJump] = useState<{ key: string; n: number } | null>(null);
  const jumpCount = useRef(0);
  // The Later/Unscheduled/Inbox counterparts of pendingJump — a newly-created
  // task can land in any of the four views (see handleTaskCreated), and each
  // list needs its own queued scroll since each is its own component with its
  // own ref, mounted only while that view is showing.
  const [pendingLaterJump, setPendingLaterJump] = useState<{ key: string; n: number } | null>(null);
  const [pendingUnscheduledJump, setPendingUnscheduledJump] = useState<{ index: number; n: number } | null>(null);
  const [pendingInboxJump, setPendingInboxJump] = useState<{ index: number; n: number } | null>(null);
  // A newly-created task that landed off Today shows a toast naming where it
  // went instead of switching the screen there outright (see
  // handleTaskCreated) — this is that toast's state, cleared either by its
  // own timeout or by the two actions it offers. The same toast covers an
  // existing Inbox task that picked up a schedule from an in-row suggestion
  // (the Reminders-import chip) and left the Inbox as a result — see
  // presentMovedFromInbox — with `previous` carrying what Undo restores
  // instead of deleting the row outright.
  const [createdToast, setCreatedToast] = useState<
    | { source: 'created'; task: Task; destination: CreatedTaskDestination }
    | { source: 'moved'; task: Task; destination: CreatedTaskDestination; previous: Task }
    // Saved in the editor and left this list. No Undo: an edit can reach a whole
    // series, and one row's snapshot would put back only part of it.
    | { source: 'edited'; task: Task; destination: CreatedTaskDestination }
    | null
  >(null);
  const createdToastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Held on screen while the toast drops away after it clears (useLingering).
  const createdToastShown = useLingering(createdToast);
  const [autoCompletingIds, setAutoCompletingIds] = useState<Set<string>>(new Set());
  // The requests in `autoCompletingIds` no row has played yet, mirrored in a
  // ref so the first row to ask takes one synchronously (see TaskItem's
  // `claimAutoComplete`). Spent requests used to stay in the set for good, so
  // the row's effect replayed them each time Today was hidden and shown again
  // (logging another unit of a target), and a pinned task's two rows both
  // played the same one.
  const pendingAutoCompleteRef = useRef(new Set<string>());
  const claimAutoComplete = useCallback((taskId: string): boolean => {
    if (!pendingAutoCompleteRef.current.delete(taskId)) return false;
    setAutoCompletingIds(prev => {
      if (!prev.has(taskId)) return prev;
      const next = new Set(prev);
      next.delete(taskId);
      return next;
    });
    return true;
  }, []);
  const setEditorVisible = useCallback((visible: boolean) => editorStore.setState({ visible }), [editorStore]);
  const setEditingTask = useCallback((task: Task | null) => editorStore.setState({ task }), [editorStore]);
  const setEditorInitialDraft = useCallback((draft: Partial<TaskDraft> | null) => editorStore.setState({ draft }), [editorStore]);
  // Every way of pointing the editor somewhere goes through this. Beside the list, the editor
  // is a pane, and the next click on a row is one tap from a form holding edits nobody has
  // saved: opening another task over it threw them away with nothing said. A sheet covers
  // the list it was opened from, so this asks only while the pane is up and dirty, in the
  // app's usual "Discard changes?" alert; Keep editing leaves everything as it was.
  const twoPaneRef = useRef(twoPane);
  twoPaneRef.current = twoPane;
  const switchEditor = useCallback((open: () => void) => {
    if (twoPaneRef.current && editorHasUnsavedChanges(editorStore)) {
      confirmDiscard(open, { changed: editorChangedSummary(editorStore) });
      return;
    }
    open();
  }, [editorStore]);
  const [eventImportVisible, setEventImportVisible] = useState(false);
  const [quickClaimVisible, setQuickClaimVisible] = useState(false);
  const [taskImportVisible, setTaskImportVisible] = useState(false);
  // A screenshot shared in from another app, handed to the import sheet. The
  // file stays in the App Group folder until the tasks are added or it is
  // discarded, so closing the sheet leaves the banner up (see SharedImageBanner).
  const sharedImageNames = useSharedImageStore(useShallow(s => s.names));
  const [sharedImages, setSharedImages] = useState<{ names: string[]; images: RecipeImage[] } | null>(null);
  // Events still waiting to become a task, from an itinerary import that read
  // more than one. Drained one at a time by the effect below, which opens the
  // next as soon as the editor closes on the previous — see its own comment.
  const [pendingEventImports, setPendingEventImports] = useState<ExtractedCalendarEvent[]>([]);
  // Read only when watched (see editorStore): false otherwise, whatever the
  // sheet is doing, so opening and closing it leaves this screen alone.
  const editorWatched = twoPane || pendingEventImports.length > 0;
  const editorVisible = useStore(editorStore, st => editorWatched && st.visible);
  const paneEditingTaskId = useStore(editorStore, st => (twoPane && st.visible ? st.task?.id ?? null : null));
  const [quickEventVisible, setQuickEventVisible] = useState(false);
  const [quickEventSeed, setQuickEventSeed] = useState<QuickEventSeed | null>(null);
  const [pullingToSearch, setPullingToSearch] = useState(false);
  const [quickSearchVisible, setQuickSearchVisible] = useState(false);
  // The Inbox's one-card-at-a-time sort (InboxSortSheet).
  const [inboxSortVisible, setInboxSortVisible] = useState(false);
  const [filterVisible, setFilterVisible] = useState(false);
  // Work mode (utils/workMode.ts): the header button switches it, a long press opens
  // its sheet, and the pill under the tabs says it is narrowing the lists.
  const workMode = useSettingsStore(s => s.workMode);
  const setWorkMode = useSettingsStore(s => s.setWorkMode);
  const [workModeSheetVisible, setWorkModeSheetVisible] = useState(false);
  const [optionsMenuVisible, setOptionsMenuVisible] = useState(false);
  const [optionsMenuAnchor, setOptionsMenuAnchor] = useState<CardAnchor | null>(null);
  // Today's own settings, from the last row of the "…" menu rather than a
  // header icon: the header already holds up to four. See SCREEN_SETTINGS.
  const screenSettings = useScreenSettings('Today', 'Today settings');
  const [focusSetupVisible, setFocusSetupVisible] = useState(false);
  // Which entry point opened the setup sheet — whether it should seed from
  // the pinned block instead of running the suggester. See FocusSetupSheet's
  // `pinnedSeed` prop.
  const [focusFromPinned, setFocusFromPinned] = useState(false);
  // Same idea, seeded from the live reach-out tasks instead — see
  // FocusSetupSheet's `reachOutSeed` prop and the "…" menu's new row.
  const [focusFromReachOuts, setFocusFromReachOuts] = useState(false);
  const [focusSessionVisible, setFocusSessionVisible] = useState(false);
  const focusSession = useFocusStore(s => s.session);
  const startFocusSession = useFocusStore(s => s.startSession);
  const [categoryOrderVisible, setCategoryOrderVisible] = useState(false);
  const [deloadVisible, setDeloadVisible] = useState(false);
  const [lookAheadVisible, setLookAheadVisible] = useState(false);
  const [suggestedPinsVisible, setSuggestedPinsVisible] = useState(false);
  const [morningCheckInVisible, setMorningCheckInVisible] = useState(false);
  const [pullVisible, setPullVisible] = useState(false);
  // undefined = unscoped (opened from the "…" menu's "Pull from projects");
  // set = opened from the quiet-project nudge, restricted to those projects.
  const [pullScopeProjectIds, setPullScopeProjectIds] = useState<string[] | undefined>(undefined);
  // The day a link asked pulls to land on (the weekend nudge's Saturday), or
  // null for the sheet's own choice. See projectReviewLinkUrl.
  const [pullOnDay, setPullOnDay] = useState<string | null>(null);
  const [showUpcoming, setShowUpcoming] = useState(false);
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  // For the header toggles below, which only ask "is a row spotlighted" at tap
  // time: read through this rather than listed as a dependency, so a task
  // expanding or closing doesn't hand every memoized stack header a new
  // callback and re-render them all in the frame the row starts opening.
  const expandedTaskIdRef = useRef(expandedTaskId);
  expandedTaskIdRef.current = expandedTaskId;
  // Stable, so the memoized editor sitting closed under this screen isn't
  // re-rendered by every render of it (see TaskEditor).
  // The tab a task link was tapped from (Backfill's "Open this task"), handed
  // back to when the editor it opened closes. Consumed by the first close, so an
  // editor opened any other way afterwards never navigates anywhere.
  const editorReturnToRef = useRef<string | null>(null);
  // Filled in below, where the toast helpers live; closeEditor is cached with no
  // dependencies and reaches them through this, as the import chip's does.
  const presentEditedTaskRef = useRef<(previous: Task) => void>(() => {});
  const closeEditor = useCallback(() => {
    // The task as the editor opened it, read before anything closes: saving may
    // have moved it off the list it was opened from.
    const opened = editorStore.getState().task;
    setEditorVisible(false);
    setLayoutHold(null);
    setExpandedTaskId(null);
    const returnTo = editorReturnToRef.current;
    editorReturnToRef.current = null;
    if (returnTo) navigateToTab(returnTo);
    if (opened) presentEditedTaskRef.current(opened);
  }, [editorStore]);
  const {
    selectionMode,
    selectedIds,
    enterSelectionMode,
    toggleSelection,
    exitSelection,
    selectAll,
    deselectAll,
    handleBulkDelete,
    completableCount,
    painting,
    paintProps,
  } = useTaskSelection(allTasks);

  // Every path here that completes more than one task at a time asks first if
  // any of them would go unanswered — the bulk bar, and a stack's "complete
  // all". See useAnswerFirstCompletion. Selection is left alone until
  // something actually happens, so cancelling the confirm doesn't cost the
  // user the selection they just built.
  const handleOpenTaskFromDeliverable = useCallback((task: Task) => {
    switchEditor(() => {
      setEditingTask(task);
      setEditorInitialDraft(null);
      setEditorVisible(true);
    });
  }, [switchEditor]);
  const { requestComplete, enqueue, queueProps } = useAnswerFirstCompletion(handleOpenTaskFromDeliverable);
  const handleBulkComplete = () => {
    const ids = Array.from(selectedIds);
    requestComplete({
      ids,
      complete: skipIds => {
        bulkCompleteTasks(ids.filter(id => !skipIds.includes(id)));
        exitSelection();
      },
    });
  };
  // The two plain lists, one per view mode and only ever one mounted at a
  // time. Each owns its keyboard handling and its record of where it last
  // settled (`KeyboardInsetFlatList`, whose note says why the screen doesn't),
  // and both carry the pull-to-search RefreshControl (its `keyboardRefreshing`).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const unscheduledListRef = useRef<FlatList<any> | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const inboxListRef = useRef<FlatList<any> | null>(null);
  const unscheduledScrollTop = useScrollToTopVisibility();
  const inboxScrollTop = useScrollToTopVisibility();
  // Which rows these two plain lists have on screen, so the keyboard's cursor scrolls one into view
  // only when it has left (see `useViewableRange`).
  const unscheduledViewable = useViewableRange();
  const inboxViewable = useViewableRange();
  // Lifts the expanded row's cell above the row below it — Unscheduled and
  // Inbox are genuine FlatLists, unlike Today/Later's own ReorderableList
  // (see useElevatedCellRenderer for why that one needs no equivalent).
  const elevatedUnscheduledCell = useElevatedCellRenderer<Task>(t => t.id, expandedTaskId);
  // Extra bottom padding so the last rows aren't hidden behind the floating
  // BulkActionBar.
  const extraListBottomPadding = selectionMode
    ? tabBarHeight + spacing.sm + bulkBarHeight + spacing.sm
    : undefined;
  // "Hide everything but the pins", toggled by the eye in the pinned header.
  // Off by default and session-only: the pinned block is additive now —
  // pinning shows you a copy at the top, it doesn't take the rest of the day
  // away — so hiding is something you ask for, once, when you want it. The previous design had this the other way round ("Everything
  // else" arrived collapsed) and that's the half people turned the feature off
  // over.
  const [othersHidden, setOthersHidden] = useState(false);
  // Whether a pinned stack's *copy* in the Pinned Tasks block is open, per
  // group, for the session. The copy and the stack's own tray used to share
  // `group.collapsed`, so tapping either opened both — and with the pinned
  // copy above the screen, its tray growing pushed every row in view down by
  // its height, which read as the page scrolling as the stack opened. Same
  // rule as a pinned task row's expansion (keyed on the row, not the task):
  // the tray under the finger is the only one that moves. No entry means the
  // copy still follows the stack's own flag, which is how a freshly pinned
  // stack shows up; the first toggle of either tray records it here.
  const [pinnedGroupOpen, setPinnedGroupOpen] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  // The toggle lives on the pinned block's header, and the block itself
  // renders nothing once nothing is pinned — so if the last pin goes away
  // (Clear, or unpinning the last one) while this is still true, there's no
  // header left to switch it back off from, and the list stays empty for
  // good. Drop the hide the moment it has nothing left to hide besides.
  // ==== effects ====
  // Gated on the view as well as the count: pinnedTasks reads empty off Today
  // (see the selector block), and "hide everything but the pins" is a Today
  // display state that must survive a look at Later and back. Re-runs on the
  // way back in, so a pin cleared while away is still caught.
  useEffect(() => {
    if (showingToday && pinnedTasks.length === 0) setOthersHidden(false);
  }, [showingToday, pinnedTasks.length]);
  const [showHidden, setShowHidden] = useState(false);
  // One footer for everything held back (expired, waiting for a lighter day,
  // waiting on another task), so one flag.
  const [showHeldBack, setShowHeldBack] = useState(false);
  // Persisted: folding a section shut is a statement about how you want the
  // list to look, and it used to be forgotten on every cold start. Kept as a
  // Set here (the three call sites below all ask "is this one collapsed") and
  // written back as a plain array.
  const storedCollapsedCategories = useSettingsStore(useShallow(s => s.collapsedCategories));
  const setStoredCollapsedCategories = useSettingsStore(s => s.setCollapsedCategories);
  const collapsedCategories = useMemo(
    () => new Set(storedCollapsedCategories),
    [storedCollapsedCategories],
  );
  const setCollapsedCategories = useCallback(
    (update: (prev: Set<string>) => Set<string>) => {
      setStoredCollapsedCategories([...update(new Set(storedCollapsedCategories))]);
    },
    [storedCollapsedCategories, setStoredCollapsedCategories],
  );
  const [editingGroup, setEditingGroup] = useState<TaskGroup | null>(null);
  const [groupEditorVisible, setGroupEditorVisible] = useState(false);
  // The add menu's "Stack" name field, floating over the keyboard. See
  // createNamedStack.
  const [namingStack, setNamingStack] = useState(false);
  const stackNameKeyboard = useKeyboardLift(namingStack);
  // A stack just named there, while the quick add it opened is still up. An
  // empty stack never draws on Today, so one left with no tasks when that
  // sheet closes is dropped again (closeQuickAdd) rather than kept where
  // only the Stacks screen would show it.
  const namedStackIdRef = useRef<string | null>(null);
  // Two-step "add from a template" flow off the add menu: pick a template,
  // then the apply sheet takes over for anchors and the item checklist.
  const [templatePickerVisible, setTemplatePickerVisible] = useState(false);
  const [applyTemplate, setApplyTemplate] = useState<TaskTemplate | null>(null);
  const [templateAppliedCount, setTemplateAppliedCount] = useState<number | null>(null);
  const [templateAppliedDest, setTemplateAppliedDest] = useState<TemplateRunDestination | null>(null);

  // Collapse any expanded task when navigating away from this tab so it
  // isn't still expanded when the user comes back.
  useFocusEffect(
    useCallback(() => {
      return () => { setExpandedTaskId(null); setLensReturn(null); };
    }, [])
  );

  // Today's rows are the only ones that can play a task completing itself. A
  // record saved on another tab (a dream in the Journal) leaves the request
  // held, and this hands it to the rows now that they are back on screen.
  useFocusEffect(
    useCallback(() => {
      setAutoCompleteRowsLive(true);
      useTaskStore.getState().resumeAutoComplete();
      return () => setAutoCompleteRowsLive(false);
    }, [])
  );

  // Tapping the Today tab in the bottom nav should always land on the Today
  // sub-view, even if the screen was left showing Later (e.g. switched to
  // Search, then back). tabPress fires whether or not the tab was already
  // focused, unlike useFocusEffect.
  //
  // Pressing it while Today is already the tab *and* the sub-view means there
  // is nowhere left to go, so it scrolls the list back to the top instead —
  // the standard second-tap-on-the-active-tab gesture. The other sub-views
  // need no equivalent: each renders its own list, so switching back to Today
  // mounts that list fresh at offset 0. Deliberately gated on isFocused() —
  // arriving from another tab is a plain switch, and yanking the list the user
  // left mid-scroll back to the top isn't part of that.
  useEffect(() => {
    const unsubscribe = navigation.addListener('tabPress' as never, () => {
      if (navigation.isFocused() && viewMode === 'today') {
        todayRowScroller.current?.scrollToTop();
        return;
      }
      setViewMode('today');
    });
    return unsubscribe;
  }, [navigation, viewMode]);

  // Tapping the Today widget navigates here programmatically (resetToToday()
  // in src/navigation/navigationRef.ts), which doesn't fire tabPress. The param
  // is stamped fresh each time, so comparing against the last handled value is
  // what makes a repeat of the same destination fire again.
  //
  // Applied *during render* rather than from an effect: this screen stays
  // mounted in the tab navigator, so it re-renders with whatever sub-view it
  // was left on the moment the tab becomes visible, and an effect only runs
  // after that frame is committed — the user would see a flash of the old
  // sub-view before it swapped to Today. Adjusting state during render makes
  // React re-run this component before committing, so the stale sub-view is
  // never painted.
  // https://react.dev/reference/react/useState#storing-information-from-previous-renders
  const [handledReset, setHandledReset] = useState<number | undefined>(undefined);
  if (route.params?.resetToToday !== undefined && route.params.resetToToday !== handledReset) {
    setHandledReset(route.params.resetToToday);
    setViewMode('today');
  }

  // The "Add Task" Home Screen quick action (openQuickAddFromShortcut() in
  // navigationRef.ts) rides the same params object, stamped with its own
  // fresh timestamp. An effect rather than the during-render handling above:
  // there's no wrong-sub-view frame to avoid here, just a sheet appearing a
  // frame after the tab does, which isn't visible.
  const [handledOpenQuickAdd, setHandledOpenQuickAdd] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (route.params?.openQuickAdd === undefined || route.params.openQuickAdd === handledOpenQuickAdd) return;
    setHandledOpenQuickAdd(route.params.openQuickAdd);
    setQuickAddType('task');
    setQuickAddVisible(true);
  }, [route.params?.openQuickAdd, handledOpenQuickAdd]);

  // The same stamped-param handoff, for a quiet project's review task: its
  // linkUrl is dundundun://projects?pull=<id>, which lands here and pops the
  // pull sheet scoped to that one project (see utils/projectReviewTasks.ts).
  // The sheet is mounted by this screen, which is why the link routes to Today
  // rather than to the Projects tab.
  const [handledOpenPull, setHandledOpenPull] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (route.params?.openProjectPull === undefined || route.params.openProjectPull === handledOpenPull) return;
    setHandledOpenPull(route.params.openProjectPull);
    const projectId = route.params.pullProjectId as string | undefined;
    // An unscoped link opens the sheet over the whole board, the same thing the
    // options row does. A scoped one whose project has since been deleted or
    // archived scopes to nothing and lands on the sheet's own empty state,
    // which is the right answer and a narrow window anyway — the next sweep
    // drops a review task whose project has stopped being quiet, and a project
    // that no longer exists has certainly stopped.
    setPullScopeProjectIds(projectId ? [projectId] : undefined);
    setPullOnDay((route.params.pullOnDay as string | undefined) ?? null);
    setPullVisible(true);
  }, [route.params?.openProjectPull, route.params?.pullProjectId, handledOpenPull]);

  // The same handoff again, for every tap on the focus session's Live Activity
  // (dundundun://focus[?do=…] — see utils/focusLiveActivity.ts). Whatever the
  // link asked for has already been applied to the store by the time this
  // runs; this is only the sheet arriving on top so the result is visible.
  // A session that has since ended leaves the sheet's own `focusSession !==
  // null` guard to keep it shut.
  const [handledOpenFocus, setHandledOpenFocus] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (route.params?.openFocusSession === undefined || route.params.openFocusSession === handledOpenFocus) return;
    setHandledOpenFocus(route.params.openFocusSession);
    setFocusSessionVisible(true);
  }, [route.params?.openFocusSession, handledOpenFocus]);

  // The same handoff again, for a short-night health task's own link
  // (dundundun://deload — see utils/healthRules.ts). DeloadSheet already reads
  // the short-sleep note live off the health store below, so there's nothing
  // to pass along beyond opening it.
  const [handledOpenDeload, setHandledOpenDeload] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (route.params?.openDeload === undefined || route.params.openDeload === handledOpenDeload) return;
    setHandledOpenDeload(route.params.openDeload);
    setDeloadVisible(true);
  }, [route.params?.openDeload, handledOpenDeload]);

  // Claims completions queued by the Today widget's checkbox and by Live
  // Activity's Done button (see useWidgetCompletionStore / widgetSync.ts).
  // Handing a pending id off to a TaskItem via autoComplete triggers the real
  // tap-to-complete animation there — completeTask() itself is only called
  // once that animation finishes, not here — so dequeue right away to avoid
  // re-triggering it on a later render. A task that's already gone
  // (completed/deleted elsewhere in the meantime) is just dropped.
  //
  // resetToToday() (widgetSync.ts) always switches this screen to the
  // 'today' sub-view, so a TaskItem row only actually mounts here for tasks
  // isTaskVisible() would place in Today — the Today widget only ever lists
  // those, so its checkbox is always safe. A Live Activity, though, can be
  // started from any task with a link regardless of where it's scheduled
  // (Later, Unscheduled, Inbox); for those, no row is ever mounted to catch
  // the autoComplete prop, so the animated path would silently drop the
  // completion. Call completeTask() directly instead for anything that
  // wouldn't land in Today.
  const widgetCompletionIds = useWidgetCompletionStore(useShallow(s => s.pendingIds));
  const dequeueWidgetCompletion = useWidgetCompletionStore(s => s.dequeue);
  // Completes a task the way its own checkbox would, for a caller that is not that checkbox:
  // a tap on the widget or a Live Activity, or a key. A task with a row on Today is handed to
  // the row (`autoComplete`), which runs its whole ladder (a question, a mission, a lock); one
  // without can't be, so it is completed here by the same rules the row would have followed.
  const completeThroughRow = (task: Task) => {
    const id = task.id;
    if (!isTaskVisible(task)) {
      // No row is mounted to catch autoComplete, so the animated path (which
      // asks a decision task its question) can't run. Ask here instead
      // rather than completing straight through it — a Live Activity's Done
      // button is a person finishing a task, and it's the one completion
      // path left that would drop an answer with nobody told.
      // A target below its last unit logs one, as its own row's tap would;
      // completing it outright would mark every remaining unit done at once.
      // Ahead of the question for completionTapFor's own reason: a unit that
      // doesn't finish the task has nothing to ask.
      if (completionTapFor(task) === 'log-unit') {
        useTaskStore.getState().logQuotaUnit(id);
        return;
      }
      if (completesThroughQueue(task)) {
        enqueue([id]);
        return;
      }
      useTaskStore.getState().completeTask(id);
      return;
    }
    pendingAutoCompleteRef.current.add(id);
    setAutoCompletingIds(prev => (prev.has(id) ? prev : new Set(prev).add(id)));
  };
  useEffect(() => {
    if (widgetCompletionIds.length === 0) return;
    widgetCompletionIds.forEach(id => {
      dequeueWidgetCompletion(id);
      const task = taskById(allTasks, id);
      if (!task || task.completed) return;
      completeThroughRow(task);
    });
  }, [widgetCompletionIds]);

  // Briefly flags a task so its row tints — used to point at a task that was
  // just created, and at one jumped to from the new-todos banner. Cleared once
  // the animation has had time to finish.
  const flashTask = (taskId: string) => {
    if (flashTimeoutRef.current) clearTimeout(flashTimeoutRef.current);
    setFlashTaskId(taskId);
    flashTimeoutRef.current = setTimeout(() => setFlashTaskId(null), 1200);
  };

  // Scrolls Unscheduled's or Inbox's plain FlatList to a task's row, and says
  // whether there was one to land on. Shared by the created-task toast's "Go
  // to it" and by the new-todos banner's own jump, which want the same thing
  // for different reasons and had no business each indexing these two lists
  // their own way.
  const scrollToFlatViewTask = (task: Task, view: 'unscheduled' | 'inbox'): boolean => {
    if (view === 'unscheduled') {
      // Indexed against what's actually rendered (unscheduledTasks) —
      // with the reminder filter on, a task carrying no reminder has no row to
      // scroll to at all.
      const index = unscheduledTasks.findIndex(t => t.id === task.id);
      if (index < 0) return false;
      setPendingUnscheduledJump({ index, n: jumpCount.current++ });
      return true;
    }
    // A task filed into a stack (a drag onto a stack row — see
    // placeCreatedInboxTask) is a member rather than a loose row, so jump to
    // the stack's own row: the member itself isn't independently indexed here.
    const index = task.groupId
      ? inboxData.findIndex(item => item.type === 'group' && item.group.id === task.groupId)
      : inboxData.findIndex(item => item.type === 'task' && item.task.id === task.id);
    if (index < 0) return false;
    setPendingInboxJump({ index, n: jumpCount.current++ });
    return true;
  };

  // Scrolls Later to a task's row. Later pages itself in behind a task budget
  // (see laterTaskLimit), and the settled budget stops at 60 rows, so the
  // budget has to reach the task itself. A task in a stack folded into one
  // Later row has no row keyed by its own id (see flattenLaterSections), so
  // the jump aims at the stack's row key and opens it. Every Later jump goes
  // through here, so none of them can aim at a key that never lays out.
  const jumpToLaterTask = (task: Task) => {
    // deferredTasksAll is empty off the Later view, and a jump from another
    // sub-view calls this in the same handler that switches to Later, so the
    // closure's order would have no rows to aim at. Read the store instead.
    const order = viewMode === 'later'
      ? laterOrder
      : laterVisibleOrder(filterByTaskTypes(useTaskStore.getState().deferredTasks(), filterTypes));
    const position = order.findIndex(o => o.task.id === task.id);
    const limit = Math.max(laterTaskLimit, LATER_SETTLED_TASK_LIMIT, position + 1);
    setLaterTaskLimit(limit);
    const rows = flattenLaterSections(
      laterDaySections(order, limit, { cutMidDay: false, foldStacks: !selectionMode }).sections,
      { groupsById: laterGroupsById, fold: !selectionMode },
    );
    const stackRow = rows.find(r => r.type === 'stack' && r.tasks.some(t => t.id === task.id));
    if (stackRow) {
      setOpenLaterStacks(prev => new Set(prev).add(stackRow.key));
      setExpandedLaterStacks(prev => new Set(prev).add(stackRow.key));
    }
    setPendingLaterJump({ key: stackRow ? stackRow.key : task.id, n: jumpCount.current++ });
  };

  // Switches to whichever sub-view the task got jumped to and scrolls/flashes
  // its row there — the part of landing a new task off Today that's common to
  // going there straight away (destination === 'today', in handleTaskCreated)
  // and going there later from the created-task toast's "Go to it".
  const goToCreatedTask = (task: Task, destination: CreatedTaskDestination) => {
    if (destination === 'workHidden') {
      // Work mode is what is hiding it, so showing it means switching Work mode off.
      setWorkMode({ enabled: false });
      return;
    }
    if (destination === 'project') {
      // On none of this screen's lists: an undated project task lives on its
      // project's page, so that's where "Go to it" has to go.
      if (task.projectId) handleOpenProject(task.projectId);
      return;
    }
    if (destination !== viewMode) {
      setViewMode(destination);
      // A row left spotlighted on the view being switched away from has no
      // match in the destination's rows, so the dimmed backdrop would stay
      // up with nothing lit — same reset the view-mode pills do on a manual
      // switch (see leaveViewMode/selectViewMode below).
      setExpandedTaskId(null);
    }
    if (destination === 'later') {
      // Later pages itself in behind a task budget (see laterTaskLimit) — jump
      // it straight to the settled size so the new row's section is actually
      // in the data the list is about to scroll. The settled budget stops at
      // 60 rows, so the budget also has to reach the task's own position.
      jumpToLaterTask(task);
    } else {
      scrollToFlatViewTask(task, destination);
    }
    flashTask(task.id);
  };

  const dismissCreatedToast = () => {
    if (createdToastTimeoutRef.current) clearTimeout(createdToastTimeoutRef.current);
    createdToastTimeoutRef.current = null;
    setCreatedToast(null);
  };

  // Names where the task landed and offers a way to it and a way to undo the
  // creation, rather than switching the screen there outright — see the doc
  // comment on CreatedTaskToast for why.
  const showCreatedTaskToast = (task: Task, destination: CreatedTaskDestination) => {
    if (createdToastTimeoutRef.current) clearTimeout(createdToastTimeoutRef.current);
    setCreatedToast({ source: 'created', task, destination });
    createdToastTimeoutRef.current = setTimeout(dismissCreatedToast, CREATED_TOAST_VISIBLE_MS);
  };

  // Same toast, for a task that was already in the Inbox and left it by
  // taking a suggestion rather than being created — see presentMovedFromInbox.
  // `previous` is the whole row from before the suggestion was applied, so
  // Undo can restore it exactly rather than deleting a task the user didn't
  // just create.
  const showMovedTaskToast = (task: Task, destination: CreatedTaskDestination, previous: Task) => {
    if (createdToastTimeoutRef.current) clearTimeout(createdToastTimeoutRef.current);
    setCreatedToast({ source: 'moved', task, destination, previous });
    createdToastTimeoutRef.current = setTimeout(dismissCreatedToast, CREATED_TOAST_VISIBLE_MS);
  };

  // Where a task went when saving it in the editor took it off this list: the
  // same "it moved, and here is where" the quick-add toast gives, without Undo.
  const presentEditedTask = (previous: Task) => {
    const updated = taskById(useTaskStore.getState().tasks, previous.id);
    if (!updated) return;
    const destination = editedTaskMove(previous, updated, viewMode);
    if (!destination) return;
    if (createdToastTimeoutRef.current) clearTimeout(createdToastTimeoutRef.current);
    setCreatedToast({ source: 'edited', task: updated, destination });
    createdToastTimeoutRef.current = setTimeout(dismissCreatedToast, CREATED_TOAST_VISIBLE_MS);
  };
  presentEditedTaskRef.current = presentEditedTask;

  const handleCreatedToastGoTo = () => {
    if (!createdToast) return;
    const { task, destination } = createdToast;
    dismissCreatedToast();
    goToCreatedTask(task, destination);
  };

  const handleCreatedToastUndo = () => {
    if (!createdToast) return;
    const toast = createdToast;
    dismissCreatedToast();
    haptics.tap();
    // An edit has no Undo to offer (see the toast's state), so none reaches here.
    if (toast.source === 'edited') return;
    if (toast.source === 'moved') {
      // Whole-snapshot revert, same as deferTask's own undo — the row goes
      // back to exactly what it was before the suggestion was applied,
      // pendingImport included.
      useTaskStore.getState().updateTask(toast.task.id, toast.previous);
    } else {
      if (!useTaskStore.getState().deleteTask(toast.task.id)) explainLockedDelete();
    }
  };

  // Mirrors handleTaskCreated's placement logic below, for a task that was
  // already sitting in the Inbox and picked up a schedule from an in-row
  // suggestion (the Reminders-import chip's "here's what I think you meant"
  // chip, see TaskItem's importSuggestion) instead of being created just now.
  // 'today' switches the screen there outright, same as a fresh task landing
  // there does; anywhere else gets the same go-to/undo toast a creation does,
  // unless the row never actually left the view already being looked at.
  const presentMovedFromInbox = (previous: Task, updated: Task) => {
    const destination = landingFor(updated);
    // Still in the Inbox, or on none of the lists (blocked, a paused project):
    // there is no list to point at.
    if (destination === 'inbox' || destination === null) return;
    if (destination === 'today') {
      if (destination !== viewMode) {
        setViewMode(destination);
        setExpandedTaskId(null);
      }
      revealTaskInToday(updated);
      flashTask(updated.id);
      return;
    }
    if (destination === viewMode) {
      goToCreatedTask(updated, destination);
      return;
    }
    showMovedTaskToast(updated, destination, previous);
  };
  // handleApplyImport (below) is cached with an empty dependency array, the
  // same discipline the drag callbacks in this file follow and for the same
  // reason — so TaskItem's memo holds across every unrelated re-render. This
  // ref is how it reaches a version of presentMovedFromInbox that still sees
  // the render it was actually called in, rather than the one it was first
  // cached from.
  const presentMovedFromInboxRef = useRef(presentMovedFromInbox);
  presentMovedFromInboxRef.current = presentMovedFromInbox;

  // A quick-add with no organizing metadata at all is an Inbox task, whichever
  // view it was added from. Landing on Today reveals the row in place, same as
  // ever; anywhere else, stay on Today and let the toast above say where it
  // went instead of switching the screen there — a task landing off-screen (a
  // later page of Later, anywhere in Unscheduled/Inbox) would otherwise just
  // silently appear somewhere the user has to go looking for it, and jumping
  // away costs a quick-add of several tasks its place on Today after the
  // first one that isn't due today.
  // ==== handlers: creating, opening and acting on a row ====
  const handleTaskCreated = (task: Task, placed = false) => {
    // A drag of the add button chose where this goes; a plain tap didn't, and
    // shaking the chip off in the sheet takes the choice back.
    const dropped = pendingDropRef.current;
    pendingDropRef.current = null;

    // Work mode hides it on every list, so say so rather than leave it nowhere.
    if (!matchesWorkMode(task, workMode)) {
      showCreatedTaskToast(task, 'workHidden');
      return;
    }
    const destination = landingFor(task);
    // Position it only if it actually landed in the list it was dropped on: the
    // sheet can push a task out of Today entirely (a defer date, no date at
    // all), and then the spot it was dropped at isn't somewhere it can go.
    if (placed && dropped?.kind === 'insert') {
      if (destination === 'today') placeCreatedTask(task, dropped);
      else if (destination === 'later') placeCreatedLaterTask(task, dropped);
      else if (destination === 'unscheduled') placeCreatedUnscheduledTask(task, dropped);
      else if (destination === 'inbox') placeCreatedInboxTask(task, dropped);
    }

    // On none of the lists (blocked, a paused project): nothing to point at,
    // and naming Later for it sent "Go to it" to a list it was never in.
    if (destination === null) return;

    if (destination === 'today') {
      if (destination !== viewMode) {
        setViewMode(destination);
        setExpandedTaskId(null);
      }
      revealTaskInToday(task);
      flashTask(task.id);
      return;
    }
    if (destination === viewMode) {
      // Already looking at the list this landed in — jump straight to the
      // row, same as ever. The toast exists to avoid navigating away from
      // where the user was; it has nothing to offer when nowhere changed.
      goToCreatedTask(task, destination);
      return;
    }
    showCreatedTaskToast(task, destination);
  };

  useEffect(() => {
    return () => {
      if (flashTimeoutRef.current) clearTimeout(flashTimeoutRef.current);
      if (createdToastTimeoutRef.current) clearTimeout(createdToastTimeoutRef.current);
    };
  }, []);

  // visibleTasks()/expiredTasks()/upcomingTodayTasks() etc. are only
  // re-derived when a render happens; a task's visibility can flip purely
  // from time passing (a defer/time-segment threshold crossing, a window
  // expiring), with no store mutation to trigger that render. Tick while
  // shown so the list stays current on its own.
  //
  // On the shared heartbeat (nowTick.ts) that every task row already ticks
  // on, rather than an interval of its own: two unsynchronized 30-second
  // clocks meant two commits per half minute, the screen's and then every
  // row's, where one heartbeat batches both into one.
  const minuteTick = useNowTick();
  // The logical day the focus sweeps last ran on, after their sync wait.
  const caughtUpDayKeyRef = useRef<string | null>(null);
  useFocusEffect(
    useCallback(() => {
      // After the switch onto Today has settled rather than in the focus
      // commit itself: each pass below is a sweep over every task, and any
      // one that writes re-renders this whole screen, so running them inline
      // stacked that work on the frame the tab switch was trying to paint.
      // A stale row they clear can show for that moment and no longer.
      const sweeps = runAfterTransition(() => void syncBeforeCatchUp().then(() => {
        caughtUpDayKeyRef.current = getCurrentLogicalDayKey();
        // Behind syncBeforeCatchUp, as the foreground catch-up is: these write
        // whole rows, and on a device that hasn't synced since today began
        // that copy is stale. The negative-habit rollover especially, which
        // credited a clean day over a slip logged on the other device last
        // night and paid its coins. Past the sync's timeout they run anyway.
        // On *focus* as well as on foreground below, which is this pass alone and
        // deliberate: a pantry check is answered on another screen — its own link
        // opens the item sheet — and the six writes that answer it (both Pantry
        // pills, the kitchen row's ✕, the freezer, running low, marking a staple)
        // are six call sites that would each have to remember to clear the row.
        // That is the "four call sites and still missed one" the stacks note
        // warns about, so the sweep hangs off the one place the stale row would
        // actually be seen instead. Same move checkTripExpiry makes on focus, and
        // for the same reason: it turns something already true into something
        // visible. A no-op boolean check while the setting is off.
        // Ahead of the drip at every call site, so the bulk offer gets to
        // suppress the per-item rows in the same pass rather than one behind it.
        useTaskStore.getState().checkPantryReviewTasks();
        useTaskStore.getState().checkPantryCheckTasks();
        // On focus as well, for the pantry check's exact reason: a shortfall task
        // is answered somewhere else entirely — its link opens the Meal Plan
        // screen, and the add-to-list sheet there is what clears it — so hanging
        // the sweep off the one place the stale row would actually be seen beats
        // asking every grocery and meal-plan write to remember it.
        useTaskStore.getState().checkMealShortfallTasks();
        // And its freezer sibling, for the same reason: taking the chicken out
        // happens in the Pantry, which is where its row's link goes.
        useTaskStore.getState().checkMealThawTasks();
        // Same reasoning one row over: a supply crosses its lead time purely by
        // time passing (the run-out day stops being far enough away), and it
        // stops wanting anything the moment the user restocks it — including
        // from the reorder task's own completion prompt, which completeTask
        // already sweeps for. This is the half that catches the clock.
        useTaskStore.getState().checkSupplyReorderTasks();
        // On focus as well as on foreground below, and this one needs both: a
        // negative habit's run is credited by the clock rather than by anything
        // the user does (see rolloverNegativeStreaks), so a cold start the next
        // morning has to catch it up — and that is exactly the case AppState's
        // 'active' listener misses, since the app is already active by the time it
        // is registered. A no-op on all but the first call of each day.
        useTaskStore.getState().rolloverNegativeStreaks();
      }));
      // The logical day the food-log tasks were last caught up on. The tick below
      // re-runs them only when it changes, so a phone left open across midnight
      // swaps yesterday's Stay under / Aim for figures without a database read
      // every 30 seconds.
      let foodTaskDayKey = getLogicalDayKey(new Date(), useSettingsStore.getState().dayResetTime);
      const interval = setInterval(() => {
        // Waits on a sync the way the focus sweeps do, and for their reason,
        // until they have run today: past that the sync landed or timed out
        // (offline), and the tick carries on either way.
        if (catchUpWaitsNow() && caughtUpDayKeyRef.current !== getCurrentLogicalDayKey()) return;
        const dayKey = getLogicalDayKey(new Date(), useSettingsStore.getState().dayResetTime);
        if (dayKey !== foodTaskDayKey) {
          foodTaskDayKey = dayKey;
          judgeMorningCheckInRef.current();
          useTaskStore.getState().syncSnackNudgeTasks(false);
          useTaskStore.getState().syncLimitWarningTasks(false);
          useTaskStore.getState().syncGoalTargetTasks(false);
        }
        // On the tick as well as on foreground, unlike every other maintenance
        // pass, because this is the one whose trigger can arrive while the
        // user is looking at the row: a run ends when its window shuts, not at
        // the day boundary. Without it a run that closed at 17:00 with the app
        // open would leave the task sitting in the Expired bucket until the
        // next foreground — expired being precisely the wrong word for a
        // routine that just finished. Idempotent and self-clearing: the
        // completion it writes is what stops it matching again.
        useTaskStore.getState().sweepFinishedQuotaRuns();
        // And for an avoid-task's end time, which counts the day clean the
        // moment it passes. Idempotent: the anchor it moves is what stops it.
        useTaskStore.getState().rolloverNegativeStreaks();
        // Same reasoning as the quota sweep above, for a health rule's own
        // checkpoint hour: "under 2,006mg sodium, from 12 PM" can go from
        // not-yet-judgeable to judgeable by noon simply arriving while the
        // app sits open and nobody touches it — logging a meal or the app
        // backgrounding/foregrounding are the only other triggers, and
        // neither has to happen that afternoon. Gated on the read switch
        // rather than left to checkHealthTasks' own gate, so a person who
        // never turned health reading on isn't paying for a HealthKit query
        // every 30 seconds for a feature they don't use.
        if (useSettingsStore.getState().healthReadEnabled) {
          void useHealthStore.getState().refresh().then(() => {
            useTaskStore.getState().checkHealthTasks();
          });
        }
        // No re-render of its own: the heartbeat above is what refreshes the
        // list, and a sweep that writes re-renders it through the store.
      }, 30000);
      // Also refresh the instant the app comes back to the foreground
      // (e.g. reopened the next morning), instead of waiting on the tick.
      const subscription = AppState.addEventListener('change', state => {
        if (state === 'active') {
          // A phone left running overnight comes back to this screen already
          // mounted, so the morning check-in has to be asked for here.
          judgeMorningCheckInRef.current();
          // The day-rollover passes that used to sit here (vacation expiry,
          // the quota closes, every generator a day passing can fire) run from
          // useForegroundCatchUp in App.tsx instead: this listener only exists
          // while Today is the focused tab, so reopening the app on another one
          // skipped all of them.
          // The heartbeat, off schedule, refreshes this screen's list and the
          // rows' clock-derived text (deadline countdowns, "N left") together,
          // rather than leaving the pre-background values up until the next
          // 30s tick came round.
          emitNowTick();
        }
      });
      return () => {
        sweeps.cancel();
        clearInterval(interval);
        subscription.remove();
      };
    }, [])
  );

  const spotlightActive = expandedTaskId !== null && !selectionMode;
  // One animation for the whole mask: the backdrop, every row's scrim, every
  // header's scrim and the FAB below all read this value, so they can't drift
  // apart no matter how much work the expanding row's own render costs.
  const spotlightProgress = useSpotlightProgress(spotlightActive);

  // Fade the FAB out while a task is spotlighted. The elevated list (zIndex 10)
  // otherwise renders rows on top of the FAB, which looks broken; hiding it
  // also makes it non-interactive in this state, matching the dimmed list.
  const fabOpacity = useMemo(
    () => spotlightProgress.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
    [spotlightProgress],
  );

  // The spotlight overlay sits behind the elevated list (zIndex 10), so it
  // never sees taps over the list; the wrapper's onTouchEnd below catches
  // them instead. Raw touch events fire on release regardless of whether the
  // list itself claimed the gesture as a scroll, so without this distance
  // check, scrolling to browse the list (e.g. down to the bottom) would
  // dismiss the spotlight just like an intentional tap outside it.
  const listTouchStart = useRef<{ x: number; y: number } | null>(null);
  const handleListTouchStart = (e: GestureResponderEvent) => {
    const touch = e.nativeEvent.touches[0];
    listTouchStart.current = touch ? { x: touch.pageX, y: touch.pageY } : null;
  };
  const handleListTouchEnd = (e: GestureResponderEvent) => {
    const start = listTouchStart.current;
    const touch = e.nativeEvent.changedTouches[0];
    const moved = start && touch ? Math.hypot(touch.pageX - start.x, touch.pageY - start.y) : 0;
    if (moved < interaction.tapMoveThreshold) setExpandedTaskId(null);
  };

  // Pinning no longer moves anything: the task keeps its row where it is and a
  // copy appears in the pinned block above the list. Nothing shifts under the
  // finger, so a run of pins needs no settle delay and the list needs no second
  // layout to swap into. The ~110 lines of grace machinery that used to live
  // here — a 3s ceiling timer, five "the run is over" interaction signals, a
  // render-time prevPinnedCount check to kill a one-frame flash, and a
  // todayDragging hold so the two list components couldn't swap mid-gesture —
  // all existed to serve that reshuffle and went with it. Don't reintroduce
  // them: they are the cost of lifting rows out, and nothing lifts rows out now.

  const handleSuggestedPins = (ids: string[]) => {
    animateLayout();
    for (const id of ids) updateTask(id, { pinned: true });
  };

  const toggleCategoryCollapse = (label: string) => {
    if (expandedTaskId !== null) {
      setExpandedTaskId(null);
      return;
    }
    haptics.tap();
    animateLayout();
    setCollapsedCategories(prev => {
      const next = new Set(prev);
      if (next.has(label)) next.delete(label); else next.add(label);
      return next;
    });
  };

  /**
   * Long-press a category header to pin its section in one go. Pins unless
   * every row under the header is already pinned, in which case it unpins
   * them — the same mixed-selection rule the bulk bar's pin uses, which is
   * why this goes through bulkTogglePin rather than the store's pinCategory.
   *
   * The scope is the section as rendered (see sectionTasksByLabel), not the
   * category: a header speaks for the rows beneath it, and Today's sections
   * hold today's work. pinCategory reaches every live task filed under the
   * category, so a long-press here used to pin things dated weeks out as
   * well, and because pinnedTasks() ignores visibility on purpose (see the
   * Pinning note in CLAUDE.md) each of them landed in the Pinned block and
   * stayed. CategoryDetailScreen's own button keeps pinCategory: it sits
   * above a list of exactly the tasks it pins.
   *
   * A header can exist for a category holding only calendar-event context
   * rows (see the `data` memo below), which is why an empty section is still
   * checked for.
   */
  const handlePinCategory = (label: string) => {
    if (expandedTaskId !== null) {
      setExpandedTaskId(null);
      return;
    }
    const sectionTasks = sectionTasksByCategory.get(label) ?? NO_GROUP_CHILDREN;
    if (sectionTasks.length === 0) return;
    haptics.impactMedium();
    animateLayout();
    bulkTogglePin(sectionTasks.map(t => t.id));
  };

  const dayResetTime = useSettingsStore(s => s.dayResetTime);
  const standardDrinkGrams = useSettingsStore(s => s.standardDrinkGrams);

  // The morning check-in: recurring tasks whose day already passed with
  // nothing said about them. Shown once per logical day, on this screen's
  // first mount rather than gated behind focus/foreground — reopening the
  // app later the same day shouldn't ask twice, which is exactly what
  // morningCheckInLastDayKey is for (same "shown, not answered" reading as
  // moodLogLastDayKey/pantryReviewLastDayKey). The candidate list itself
  // stays live off `allTasks` so answering a row inside the sheet shrinks it
  // without needing its own refresh.
  const morningCheckInLastDayKey = useSettingsStore(s => s.morningCheckInLastDayKey);
  const setMorningCheckInLastDayKey = useSettingsStore(s => s.setMorningCheckInLastDayKey);
  const vacationEndedAt = useSettingsStore(s => s.vacationEndedAt);
  const morningCheckInCandidates = useMemo(
    () => morningCheckInTasks(openTasksOf(allTasks), dayResetTime, vacationEndedAt),
    [allTasks, dayResetTime, vacationEndedAt]
  );
  // Judged once per logical day, and only after tasks have loaded. Leaving
  // the tab hides it in an Activity (FreezeWhenBlurred), which tears effects
  // down and re-runs them on every return, so an effect with no guard re-asked
  // the question on each tab switch: a visit with nothing to ask about, then a
  // return after a mood log, opened the sheet "at random". The ref holds the
  // day last judged and survives the hide, so a return the same day never
  // judges again. It is a day rather than a boolean because a phone left
  // running overnight never remounts this screen: a once-per-mount judgment
  // meant the check-in waited for a cold launch (it opened at 12:57). The
  // foreground and the day-rollover tick call it too, and the day key is
  // what keeps those from asking twice.
  const checkInTasksLoaded = useTaskStore(s => s.initialized);
  const morningCheckInJudgedDay = useRef<string | null>(null);
  const morningCheckInPrevKey = useRef<string | null>(null);
  const judgeMorningCheckInRef = useRef<() => void>(() => {});
  judgeMorningCheckInRef.current = () => {
    if (!useTaskStore.getState().initialized) return;
    // An alarm's mission (pushups) comes first: the host opens it over
    // whatever is up, so a check-in shown now would flash and be dismissed, or
    // sit in front of the counter. Not judged yet, so the effect below asks
    // again once the host reports nothing owed.
    if (!useMissionStore.getState().clear) return;
    // Only while Today is the tab on screen. The sheet presents from the root,
    // so one opened while another tab is focused (an alarm's pushups button
    // lands the app on whatever tab it was left on, and the mission clearing
    // then asks) draws over that tab. Not judged, so coming back to Today
    // (its effects re-run when it thaws) asks instead.
    if (currentTabName() !== 'Today') return;
    const reset = useSettingsStore.getState().dayResetTime;
    const todayKey = getLogicalDayKey(new Date(), reset);
    if (morningCheckInJudgedDay.current === todayKey) return;
    morningCheckInJudgedDay.current = todayKey;
    const settings = useSettingsStore.getState();
    const candidates = morningCheckInTasks(
      openTasksOf(useTaskStore.getState().tasks),
      reset,
      settings.vacationEndedAt,
    );
    const opens = settings.morningCheckInLastDayKey !== todayKey && candidates.length > 0;
    reportMorningCheckIn({
      opened: opens,
      storedKey: settings.morningCheckInLastDayKey,
      todayKey,
      titles: candidates.map(t => t.title),
    });
    if (!opens) {
      // The first visit of the day is the only one that asks. With nothing to
      // ask about, the day is still used up, or a later visit that finds a
      // candidate (a sync landing, a task rolling over) opens it "at random".
      if (settings.morningCheckInLastDayKey !== todayKey) setMorningCheckInLastDayKey(todayKey);
      return;
    }
    morningCheckInPrevKey.current = settings.morningCheckInLastDayKey;
    setMorningCheckInVisible(true);
    setMorningCheckInLastDayKey(todayKey);
  };
  // A link from outside the app (a widget tap, a notification) or an alarm
  // mission closes every open sheet, and the check-in has already been marked
  // shown, so it never came back that day: it opened and vanished with nothing
  // answered. Undo the mark when that is what closed it, so the next return to
  // the app asks again (whatever is still unanswered; nothing if it all is).
  // Read off a ref set during render, not state: the sheet's own listener may
  // run first and queue its close, and this has to see the sheet as it was.
  const morningCheckInOpenRef = useRef(false);
  morningCheckInOpenRef.current = morningCheckInVisible;
  useEffect(() => subscribeDismissAllSheets(() => {
    if (!morningCheckInOpenRef.current) return;
    setMorningCheckInLastDayKey(morningCheckInPrevKey.current);
    morningCheckInJudgedDay.current = null;
  }), [setMorningCheckInLastDayKey]);
  useEffect(() => {
    if (checkInTasksLoaded) judgeMorningCheckInRef.current();
  }, [checkInTasksLoaded]);
  // Once the mission is done (or there never was one), ask again. A beat after,
  // so the mission sheet has finished sliding away before another presents.
  const missionsClear = useMissionStore(s => s.clear);
  useEffect(() => {
    if (!checkInTasksLoaded || !missionsClear) return;
    const timer = setTimeout(() => judgeMorningCheckInRef.current(), 600);
    return () => clearTimeout(timer);
  }, [checkInTasksLoaded, missionsClear]);

  // The one place the mood log reaches back into Today — one line under
  // "Lighten today", and only while a run of low days is actually going. See
  // lowMoodDeloadNote for why it is a line in a menu rather than a banner or a
  // second task, and why it changes nothing about what the plan proposes.
  const moodLogs = useMoodStore(s => s.logs);
  const moodNudgeAfterDays = useSettingsStore(s => s.moodNudgeAfterDays);
  const lowMoodNote = useMemo(() => {
    if (moodLogs.length === 0) return null;
    // Tasks aren't read: lowMoodRun looks only at mood, and handing it the
    // whole store would rebuild a categories index on every render of Today.
    const days = buildMoodDays(moodLogs, [], dayResetTime);
    return lowMoodDeloadNote(lowMoodRun(days, getLogicalDayKey(new Date(), dayResetTime)), moodNudgeAfterDays);
  }, [moodLogs, dayResetTime, moodNudgeAfterDays]);

  // The Health reading, and the two settings that decide what may be done with
  // it. Declared here rather than beside the context rows below because the
  // deload note wants them first, and one declaration beats two.
  //
  // The reading is nullable and means "no row": the store holds nothing until
  // the read is on and something has been recorded, and `healthTodayShown` is
  // the Biostats widget's switch for it. `useHealthSync` in App.tsx is what keeps the reading
  // current — nothing here fetches, the same split useCalendarStore draws.
  const healthReadEnabled = useSettingsStore(s => s.healthReadEnabled);
  const shortNightNoteEnabled = useSettingsStore(s => s.shortNightNoteEnabled);
  const shortNightMinutes = useSettingsStore(s => s.shortNightMinutes);
  const healthTodayShown = useSettingsStore(s => s.healthTodayShown);
  const stepGoal = useSettingsStore(s => s.stepGoal);
  const healthTodayHidden = useSettingsStore(s => s.healthTodayHidden);
  const healthToday = useHealthStore(s => s.today);
  const limitsTodayShown = useSettingsStore(s => s.limitsTodayShown);
  const limitsTodayHidden = useSettingsStore(s => s.limitsTodayHidden);
  const goalsTodayShown = useSettingsStore(s => s.goalsTodayShown);
  const goalsTodayHidden = useSettingsStore(s => s.goalsTodayHidden);
  const storedNutritionTargets = useSettingsStore(useShallow(s => s.nutritionTargets));
  const activeEnergyBoost = useSettingsStore(useShallow(s => s.activeEnergyBoost));
  // Today's calorie target with the movement boost applied, the same figure the
  // food log reads (see activeEnergyBoost.ts). Every Today row and breakdown
  // reads this rather than the stored map, or the calories row asks for fewer
  // calories than the food log on a day you moved more than usual.
  const nutritionTargets = useMemo(() => {
    const activeEnergyToday = healthToday?.dayKey === getLogicalDayKey(new Date(), dayResetTime)
      ? healthToday.activeEnergyKcal ?? null
      : null;
    const calorieKcal = effectiveCalorieTargetKcal(
      storedNutritionTargets.calorieKcal, activeEnergyToday, activeEnergyBoost,
    );
    return calorieKcal === storedNutritionTargets.calorieKcal
      ? storedNutritionTargets
      : { ...storedNutritionTargets, calorieKcal };
  }, [storedNutritionTargets, healthToday, activeEnergyBoost, dayResetTime]);
  const nutritionLimits = useSettingsStore(useShallow(s => s.nutritionLimits));
  const limitWarnPercent = useSettingsStore(s => s.limitWarnPercent);
  const recentFoodEntries = useFoodLogStore(s => s.recentEntries);
  // Read for their identity only: they change when an entry is added, removed
  // or revised, which is when today's totals below go stale.
  const foodLogCount = useFoodLogStore(s => s.totalCount);
  const foodLogWindow = useFoodLogStore(s => s.entries);

  // Today's reading, shown as a concise "68° Sunny" next to the header title
  // rather than as a row in the list. Gated on `weatherTaskCategory` the same
  // way the row it replaced was — that's the weather feature's own off switch
  // (see useSettingsStore) — and `useWeatherSync` in App.tsx is what keeps the
  // snapshot current, same split useHealthSync draws above.
  const weatherTaskCategory = useSettingsStore(s => s.weatherTaskCategory);
  // The live reading, else the one kept from the last launch (display only,
  // see useWeatherStore.cached), so the chip doesn't wait on the fetch.
  const liveWeatherSnapshot = useWeatherStore(s => s.snapshot);
  const liveWeatherDayKey = useWeatherStore(s => s.snapshotDayKey);
  const cachedWeather = useWeatherStore(s => s.cached);
  const weatherSnapshot = liveWeatherSnapshot ?? cachedWeather?.snapshot ?? null;
  const weatherSnapshotDayKey = liveWeatherSnapshot ? liveWeatherDayKey : cachedWeather?.dayKey ?? null;
  const headerWeather = weatherTaskCategory
    && weatherSnapshot
    && weatherSnapshotDayKey === getLogicalDayKey(new Date(), dayResetTime)
    ? {
        label: `${Math.round(weatherSnapshot.tempF)}° ${capitalize(weatherConditionAdjective(weatherSnapshot.weatherCode, weatherSnapshot.isDay ?? true))}`,
        icon: weatherIconFor(weatherSnapshot.weatherCode, weatherSnapshot.isDay ?? true),
      }
    : undefined;

  // The second line the same menu can carry, and the health feature's only
  // reach into Today beyond its own row. Gated on the *read* rather than on the
  // generator: this is a line in a menu somebody opened, not a task, so it
  // needs no switch of its own — the same argument lowMoodDeloadNote makes for
  // having none.
  const shortSleepNote = useMemo(() => {
    if (!healthReadEnabled || !shortNightNoteEnabled) return null;
    const key = getLogicalDayKey(new Date(), dayResetTime);
    if (!healthToday || healthToday.dayKey !== key) return null;
    return shortSleepDeloadNote(healthToday.sleepHours, shortNightMinutes / 60);
  }, [healthReadEnabled, shortNightNoteEnabled, shortNightMinutes, healthToday, dayResetTime]);

  const deloadNotes = useMemo(
    () => [lowMoodNote, shortSleepNote].filter((n): n is string => n !== null),
    [lowMoodNote, shortSleepNote],
  );

  // Sort & filter state. Persisted, like hideCategories below — the three are
  // set from the same sheet, and only one of them used to survive a launch.
  const sort = useSettingsStore(s => s.sortOption);
  const setSort = useSettingsStore(s => s.setSortOption);
  const filterPriorities = useSettingsStore(useShallow(s => s.filterPriorities));
  const setFilterPriorities = useSettingsStore(s => s.setFilterPriorities);
  const filterEfforts = useSettingsStore(useShallow(s => s.filterEfforts));
  const setFilterEfforts = useSettingsStore(s => s.setFilterEfforts);
  const hideCategories = useSettingsStore(s => s.hideCategories);
  const askClaudeReady = useAskClaudeReady();
  const setHideCategories = useSettingsStore(s => s.setHideCategories);
  const simpleMode = useSettingsStore(s => s.simpleMode);
  // Counted in every mode now, not just simplified: it's the badge on the
  // Unscheduled pill, which every view shows, so it can't be gated on the view
  // that reads the list (same trade inboxTasks makes above). A scalar, so it
  // can't churn renders — this recomputes on every store write and re-renders
  // only when the number itself moves.
  const unscheduledCount = useTaskStore(s => s.unscheduledTasks().length);
  // Later and Inbox stay whatever the mode is: each is the only route to a set
  // of real tasks, and a lens that hides tasks isn't a simplification. Only
  // Unscheduled goes, and only while it's empty and isn't the view you're on.
  // What a pill tap does: the first half at once, the second once its
  // transition renders (see ViewModePills). Same reset goToCreatedTask does on
  // a switch: an expanded or selected row on the view being left has no match
  // in the destination's rows.
  const leaveViewMode = () => {
    if (selectionMode) exitSelection();
  };
  const selectViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    setExpandedTaskId(null);
  };
  const viewModes = useMemo(
    () => (featureHidden('unscheduledLens', simpleMode)
      ? visibleLenses(VIEW_MODES, { unscheduled: unscheduledCount }, viewMode)
      : VIEW_MODES),
    [simpleMode, unscheduledCount, viewMode]
  );

  // The keyboard shortcuts 1 to 4 (showTodayViewModeFromKeyboard in
  // navigationRef.ts), the same stamped-param handoff as openQuickAdd. Does
  // what a pill tap does, and nothing for a lens simplified mode has hidden.
  const [handledShowViewMode, setHandledShowViewMode] = useState<number | undefined>(undefined);
  // A day Later should scroll to once it is the lens on show (the calendar's
  // "open in Later"). Applied after laterOrder below, which it reads.
  const [pendingLaterDay, setPendingLaterDay] = useState<string | null>(null);
  // The tab that opened this lens (the Calendar's "open in Later"), so the
  // header can offer a way back. It belongs to that one visit: leaving the
  // lens or the tab drops it.
  const [lensReturn, setLensReturn] = useState<{ tab: string; mode: ViewMode } | null>(null);
  const lensReturnTo = lensReturn && lensReturn.mode === viewMode ? lensReturn.tab : null;
  useEffect(() => {
    const at: number | undefined = route.params?.showViewModeAt;
    if (at === undefined || at === handledShowViewMode) return;
    setHandledShowViewMode(at);
    const mode: ViewMode = route.params.showViewMode;
    if (!viewModes.includes(mode)) return;
    const day: string | null = route.params.showViewModeDay ?? null;
    const returnTab = (route.params.showViewModeReturnTo as string | null | undefined) ?? null;
    setLensReturn(returnTab ? { tab: returnTab, mode } : null);
    if (mode === 'later' && day) setPendingLaterDay(day);
    if (mode === viewMode) return;
    leaveViewMode();
    selectViewMode(mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.params?.showViewModeAt, handledShowViewMode]);
  const projects = useProjectStore(useShallow(s => s.projects));
  // Where the bulk bar can file a selection: any active project, and any stack
  // that already exists. Stacks go by name, since a stack's sortOrder is a slot
  // among its category's tasks rather than an order among stacks.
  const bulkMoveTargets = useMemo(() => projectMoveTargets(projects), [projects]);
  const bulkStackTargets = useMemo(
    () => [...taskGroups].sort((a, b) => a.title.localeCompare(b.title)).map(g => ({ id: g.id, title: g.title })),
    [taskGroups],
  );

  // A lens with tasks in it that the type filter has emptied is a different
  // empty state from one with nothing in it: "Nothing for later" would be a lie.
  const typeFilterEmptied = (all: readonly Task[]) => filterTypes.length > 0 && all.length > 0;
  const typeFilterEmptyState = (
    <EmptyState
      icon="funnel-outline"
      title="No tasks match"
      subtitle="None of the tasks here are one of the selected types. Change the filter to see them."
      actionLabel="Clear filter"
      onAction={() => { animateLayout(); setFilterTypes([]); }}
      bottomOffset={tabBarHeight}
    />
  );

  const activeFilterCount =
    (sort !== 'default' ? 1 : 0) + filterPriorities.length + filterEfforts.length + filterTypes.length;
  // Only priority/effort filters narrow which tasks render — sort
  // just reorders them — so only those should suppress a stack's "N/M" tally
  // (see the filtered prop on TaskGroupHeader). Later Today's groups don't go
  // through this filter at all (upcomingTaskIds is unfiltered), so this only
  // applies to the main Today list's group rows below. The all-clear state
  // reads it for the same reason: a saved sort can't empty the list, so it
  // mustn't turn a finished day into "No tasks match these filters".
  const groupTallyFiltered = filterPriorities.length > 0 || filterEfforts.length > 0 || filterTypes.length > 0;

  // Every view here stays current on its own (see the tick effect above for
  // Today's), so pulling down on any of the four doesn't refresh anything —
  // it opens quick search. It used to open quick add on Today alone, but the
  // FAB and its add menu already cover adding; searching had no gesture of
  // its own, on any sub-view, and a gesture that worked on one lens but
  // silently did nothing on the other three was hard to learn (#821) —
  // Later, Unscheduled and Inbox all wire the same refreshControl to this.
  // The search shortcut ("/" or ⌘F, openQuickSearchFromKeyboard in
  // navigationRef.ts). Opens the same sheet a pull does, without the pull's
  // refresh-control bookkeeping: there's no pull to end.
  const [handledOpenQuickSearch, setHandledOpenQuickSearch] = useState<number | undefined>(undefined);
  useEffect(() => {
    const at: number | undefined = route.params?.openQuickSearch;
    if (at === undefined || at === handledOpenQuickSearch) return;
    setHandledOpenQuickSearch(at);
    setQuickSearchVisible(true);
  }, [route.params?.openQuickSearch, handledOpenQuickSearch]);

  const handlePullToSearch = useCallback(() => {
    setPullingToSearch(true);
    haptics.impactLight();
    setQuickSearchVisible(true);
    // The reset back to false waits for the sheet to be on screen
    // (`endPullToSearch`, from its onShow), and that wait is the fix.
    //
    // The pull has already put iOS's UIRefreshControl into its own refreshing
    // state, and it stays there — reserving the spinner's space and firing no
    // further onRefresh, so pulling again does nothing — until the `refreshing`
    // prop makes a real true→false transition. The Fabric component only acts
    // on a prop *diff* against what the UI thread last mounted, and the UI
    // thread mounts the newest commit, not each one: a true and a false
    // committed close together (same batch, or a `setTimeout(…, 0)` apart,
    // which is what this used to do) can reach it as one "no change", and the
    // control is stuck refreshing for the rest of the session. onShow fires
    // on the UI thread after the commit carrying the true (and the sheet) has
    // been mounted, so the false after it is always its own transition. It
    // also lands after the sheet has taken the touch, so the control isn't
    // ended mid-drag either.
  }, []);

  const endPullToSearch = useCallback(() => setPullingToSearch(false), []);

  // Pulling the list down to search is a touch gesture. A trackpad's rubber-band at the top of
  // a list can end past the threshold with no thought of searching, and the search is one
  // press away anyway: the header's magnifier, ⌘F and "/". So a Mac list has no pull.
  const pullToSearchControl = runningOnMac()
    ? undefined
    : (
      <RefreshControl
        refreshing={pullingToSearch}
        onRefresh={handlePullToSearch}
        tintColor={colors.textSecondary}
      />
    );

  // Anything the card's five slots couldn't answer goes to the real Search
  // screen, carrying the query so it isn't typed twice.
  const handleOpenFullSearch = useCallback((query: string) => {
    navigation.navigate({ name: 'Search', params: { query, at: Date.now() } } as never);
  }, [navigation]);

  const openEditor = (task?: Task) => {
    switchEditor(() => {
      setEditingTask(task ?? null);
      setEditorInitialDraft(null);
      setEditorVisible(true);
    });
  };

  // The row handlers below are shared verbatim by all five TaskItem call sites
  // in this file and are deliberately stable across renders: TaskItem is
  // memoized, and a fresh arrow per row per render defeats its shallow compare
  // silently — the list still works, it just goes back to re-rendering every
  // row on every store mutation. Each takes the row's own id (see TaskItem's
  // Props) so one callback serves the whole list rather than one closure per
  // row, which is what lets the identity be stable at all.
  //
  // Their deps are values that never change identity (a store made once, a
  // setter, a ref), so each is as stable as an empty list would be, and each
  // is written so a frozen closure can't read a stale value: the expand toggle
  // reaches state only through the functional form of setState, the editor
  // resolves its task from the store at call time instead of capturing it, and
  // whether the window has two panes is read from a ref.
  const handleRowEdit = useCallback((id: string) => {
    switchEditor(() => {
      setEditingTask(taskById(useTaskStore.getState().tasks, id) ?? null);
      setEditorInitialDraft(null);
      setEditorVisible(true);
    });
  }, [switchEditor]);

  // With room for the pane (`twoPane`), a click opens the task in it and the row stays as
  // it was. Expanding the row first, then finding the pencil inside it, took three clicks
  // to move from one task to the next, and the spotlight dimmed the rest of a list that
  // is meant to stay live beside the form. A pinned copy is keyed `pin-<id>`, so the id
  // is the task's own. Returns true for TaskItem: the press is handled, nothing to expand.
  const handleRowPress = useCallback((id: string): boolean => {
    if (twoPaneRef.current) {
      const taskId = id.startsWith('pin-') ? id.slice(4) : id;
      const open = editorStore.getState();
      if (!(open.visible && open.task?.id === taskId)) handleRowEdit(taskId);
      return true;
    }
    setExpandedTaskId(prev => {
      // A tap landing while a *different* row is spotlighted just dismisses
      // that one, rather than expanding the row that was tapped.
      if (prev !== null && prev !== id) return null;
      return prev === id ? null : id;
    });
    return false;
  }, [editorStore, handleRowEdit]);

  // A task link (dundundun://task?id=…, or the MCP server's https form of it)
  // opens that task's editor, through the same stamped-param handoff as the
  // pull sheet and Deload above. It waits for a task it doesn't have yet,
  // because the link usually comes from something just written on another
  // device or by Claude, and tapping it is what brings the app forward: the
  // foreground sync that pulls the task in starts at the same moment. Given up
  // on after OPEN_TASK_WAIT_MS, so a link to a deleted task opens nothing
  // rather than an editor popping up later out of nowhere.
  const [handledOpenTask, setHandledOpenTask] = useState<number | undefined>(undefined);
  const [pendingOpenTaskId, setPendingOpenTaskId] = useState<string | null>(null);
  useEffect(() => {
    if (route.params?.openTask === undefined || route.params.openTask === handledOpenTask) return;
    setHandledOpenTask(route.params.openTask);
    setPendingOpenTaskId((route.params.openTaskId as string | undefined) ?? null);
  }, [route.params?.openTask, route.params?.openTaskId, handledOpenTask]);
  const pendingOpenTaskArrived = useTaskStore(
    s => pendingOpenTaskId !== null && s.tasks.some(t => t.id === pendingOpenTaskId)
  );
  useEffect(() => {
    if (pendingOpenTaskId === null) return;
    if (pendingOpenTaskArrived) {
      handleRowEdit(pendingOpenTaskId);
      editorReturnToRef.current = (route.params?.openTaskReturnTo as string | undefined) ?? null;
      setPendingOpenTaskId(null);
      return;
    }
    const timer = setTimeout(() => setPendingOpenTaskId(null), OPEN_TASK_WAIT_MS);
    return () => clearTimeout(timer);
  }, [pendingOpenTaskId, pendingOpenTaskArrived, handleRowEdit]);

  const handleRowSwipeSelect = useCallback((id: string) => {
    setExpandedTaskId(null);
    enterSelectionMode(id);
  }, [enterSelectionMode]);

  // Read off the store rather than closed over, so these stay referentially
  // stable and TaskItem's memo keeps holding — the same reason every other row
  // handler here takes an id instead of being made per row.
  const handleApplyImport = useCallback((id: string) => {
    const before = taskById(useTaskStore.getState().tasks, id);
    if (!before) return;
    useTaskStore.getState().applyPendingImport(id);
    const after = taskById(useTaskStore.getState().tasks, id);
    if (after) presentMovedFromInboxRef.current(before, after);
  }, []);

  const handleDismissImport = useCallback((id: string) => {
    useTaskStore.getState().dismissPendingImport(id);
  }, []);

  // Anything quick search matched that isn't a task, stack or project: a
  // screen, a setting, a person, a recipe or a grocery item.
  const handleOpenElsewhere = useCallback((result: ElsewhereResult) => {
    openElsewhereResult(navigation, result);
  }, [navigation]);

  const handleOpenProject = useCallback((projectId: string) => {
    navigation.navigate({ name: 'ProjectDetail', params: { projectId } } as never);
  }, [navigation]);

  const handleQuickAddOpenFull = (draft: TaskDraft) => {
    // Asked before quick add closes, so Keep editing leaves what was typed there where it is.
    switchEditor(() => {
      // The draft carries everything the sheet had, including the seeded
      // category; only the placement is let go of, and the editor has no notion
      // of one anyway.
      // A stack just named for this sheet stays: the draft is filed into it,
      // and the editor hasn't saved it yet.
      namedStackIdRef.current = null;
      closeQuickAdd();
      setEditingTask(null);
      setEditorInitialDraft(draft);
      setEditorVisible(true);
    });
  };

  /**
   * A stack named from the add menu's field. It has no tasks yet, and an empty
   * stack doesn't draw on Today, so the quick add opens straight away filing
   * into it (its "Add another" keeps the stack for each task after the first).
   * The editor is still one tap away on the stack's header once it's there.
   */
  const createNamedStack = (name: string) => {
    setNamingStack(false);
    const group = createTaskGroup(name, null);
    namedStackIdRef.current = group.id;
    setQuickAddType('task');
    setQuickAddSeed({ groupId: group.id });
    setQuickAddSeedLabel(name);
    setQuickAddVisible(true);
  };

  const discardAndRefreshSharedImages = async (names: string[]) => {
    await Promise.all(names.map(discardSharedTaskImage));
    useSharedImageStore.getState().setNames(await listSharedTaskImages());
  };

  // Reads up to MAX_SHARED_IMAGES_PER_READ of the waiting images as one source,
  // oldest first, since a long thread is often shared as several screenshots.
  const handleReadSharedImage = async () => {
    const names = sharedImageNames.slice(0, MAX_SHARED_IMAGES_PER_READ);
    if (names.length === 0) return;
    const read = await Promise.all(names.map(async name => ({ name, image: await readSharedTaskImage(name) })));
    // Any that are gone since they were listed (pruned by a newer share, or
    // discarded elsewhere) are dropped from the list rather than blocking the rest.
    const gone = read.filter(r => !r.image).map(r => r.name);
    const present = read.filter((r): r is { name: string; image: RecipeImage } => !!r.image);
    if (gone.length > 0) void discardAndRefreshSharedImages(gone);
    if (present.length === 0) return;
    setSharedImages({ names: present.map(r => r.name), images: present.map(r => r.image) });
    setTaskImportVisible(true);
  };

  const handleAddMenuSelect = (type: AddTaskType) => {
    switch (type) {
      case 'task':
        setQuickAddType('task');
        setQuickAddVisible(true);
        break;
      case 'template':
        setTemplatePickerVisible(true);
        break;
      // Named in a field over the keyboard rather than in the editor sheet;
      // see createNamedStack for what happens next.
      case 'stack':
        setNamingStack(true);
        break;
      case 'import':
        setEventImportVisible(true);
        break;
      case 'importTasks':
        setTaskImportVisible(true);
        break;
      // No task: a one-line event ("lunch w/ @gideon sat 12pm") saved straight
      // into the calendar, with the calendar, alert and Busy/Free as chips.
      // See QuickEventSheet.
      case 'event':
        setQuickEventVisible(true);
        break;
    }
  };

  // Advances an itinerary import one entry at a time: an event with a real
  // date opens the app's own event card (`QuickEventSheet`), seeded from
  // `eventImportQuickSeed`. An entry with no date can't become an event at all
  // (nothing to start it on), so that one opens the full task editor instead,
  // pre-filled from `draftFromExtractedEvent`; quick add is skipped because
  // its seed can't carry notes or a location, and an imported event routinely
  // has both (a phone number, an address) — see the design note on
  // EventImportSheet.
  // Either surface closes on its own time (saved or cancelled), so the rest of
  // the queue waits in `pendingEventImports` and the effect below advances it
  // once both are closed.
  const advanceEventImportQueue = useCallback((queue: ExtractedCalendarEvent[]) => {
    const [next, ...rest] = queue;
    if (!next) return;
    setPendingEventImports(rest);
    const seed = eventImportQuickSeed(next);
    if (seed) {
      setQuickEventSeed(seed);
      setQuickEventVisible(true);
      return;
    }
    setEditingTask(null);
    setEditorInitialDraft(draftFromExtractedEvent(next));
    setEditorVisible(true);
  }, []);

  const handleEventsImported = (events: ExtractedCalendarEvent[]) => advanceEventImportQueue(events);

  // Events from a calendar file opened or shared in from another app (see
  // `useSharedEventStore`) go the same way an itinerary import's do: each opens
  // in the event card, and saving or cancelling it advances to the next. Not in
  // demo mode, where saving would write to the real calendar.
  const sharedEventCount = useSharedEventStore(s => s.events.length);
  useEffect(() => {
    if (sharedEventCount === 0 || isDemoModeActive()) return;
    // Queued rather than opened directly, so a file arriving while the card is
    // already open waits for it to close instead of replacing what is on screen.
    setPendingEventImports(prev => [...prev, ...useSharedEventStore.getState().take()]);
  }, [sharedEventCount]);

  // Drains the queue an itinerary import left behind: as soon as the editor
  // or the event card closes — saved or cancelled, either is "done with this
  // one" — and there's still something waiting, advance to the next entry.
  // Deliberately a separate effect rather than special-cased inside either
  // onClose: that callback fires while the sheet is still visible, and
  // flipping it false then true again in the same handler nets out to no
  // change at all, so the sheet's own seeding effect (keyed on visibility)
  // would never see a reason to re-run and the second event would silently
  // reuse the first one's draft. Watching the close land as its own render is
  // what makes the reopen real.
  useEffect(() => {
    if (editorVisible || quickEventVisible || pendingEventImports.length === 0) return;
    const queue = pendingEventImports;
    setPendingEventImports([]);
    advanceEventImportQueue(queue);
  }, [editorVisible, quickEventVisible, pendingEventImports, advanceEventImportQueue]);

  // ==== the lists: store tasks narrowed to what this view mode shows ====
  const filtered = useMemo(() => {
    let result = visibleTasks;
    if (filterPriorities.length > 0) result = result.filter(t => filterPriorities.includes(t.priority));
    if (filterEfforts.length > 0) result = result.filter(t => filterEfforts.includes(t.effort));
    result = filterByTaskTypes(result, filterTypes);
    switch (sort) {
      case 'priority': return [...result].sort((a, b) => b.priority - a.priority);
      case 'effort-asc': return [...result].sort((a, b) => (a.effort || 99) - (b.effort || 99));
      case 'effort-desc': return [...result].sort((a, b) => b.effort - a.effort);
      case 'due-date': return [...result].sort((a, b) => {
        if (!a.dueDate && !b.dueDate) return 0;
        if (!a.dueDate) return 1;
        if (!b.dueDate) return -1;
        return new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime();
      });
      case 'streak': {
        const all = useTaskStore.getState().tasks;
        const run = new Map(result.map(t => [t.id, liveStreakCount(t, all)]));
        return [...result].sort((a, b) => run.get(b.id)! - run.get(a.id)!);
      }
      default: return result;
    }
  }, [visibleTasks, sort, filterPriorities, filterEfforts, filterTypes]);

  // The rows the current sub-view is actually showing — what "select all" and
  // the bulk bar's tally operate on.
  const visibleForMode = useMemo(() => {
    switch (viewMode) {
      case 'later': return deferredTasks;
      case 'unscheduled': return unscheduledTasks;
      case 'inbox': return inboxTasks;
      default: return filtered;
    }
  }, [viewMode, deferredTasks, unscheduledTasks, inboxTasks, filtered]);

  // The pinned block is not in here: it renders above the list as its own
  // header (see pinnedBlock), and a pinned task keeps its ordinary row in this
  // data as well. Two rows for one task, which is the point — pinning now adds
  // a copy at the top rather than moving the original.
  // Headers, tasks and stacks — plus the `context` rows the day's calendar and
  // meal plan fold in, which render here but are never dragged, selected or
  // resolved into a drop (see dayContextRows.ts).
  type ListItem = TodayListItem;

  const upcomingTaskIds = useMemo(
    () => new Set(upcomingTodayTasks.map(t => t.id)),
    [upcomingTodayTasks],
  );

  // Every task currently assigned to a group, regardless of its own
  // visibility — TaskGroupHeader needs the full roster (not just what's
  // visible right now) to compute its "N/M done today" tally.
  // Unchanged stacks keep last time's array (reuseUnchangedLists), so a
  // write re-renders the stack headers it touched rather than all of them.
  const groupChildrenPrev = useRef<Map<string, Task[]> | null>(null);
  const childrenByGroupId = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const t of allTasks) {
      if (!t.groupId) continue;
      const list = map.get(t.groupId);
      if (list) list.push(t);
      else map.set(t.groupId, [t]);
    }
    // Sorted, not left in store order: `tasks` is only sort_order-ordered as it
    // comes out of SQLite at startup, and every mutation after that patches
    // rows in place without moving them. Reordering a stack's children writes
    // sortOrder and nothing else, so without this the drag committed and the
    // list carried on showing the order it had before — a drag that looked
    // like it did nothing at all. (groupChildrenOf sorts for the same reason.)
    for (const list of map.values()) list.sort((a, b) => a.sortOrder - b.sortOrder);
    return (groupChildrenPrev.current = reuseUnchangedLists(groupChildrenPrev.current, map));
  }, [allTasks]);

  // The same subset pinGroup itself acts on (see its own comment), computed
  // once per group here rather than inline at each of the four header call
  // sites — main list, Later Today, Inbox, and the pinned block's own
  // grouped headers all need the same answer to "is this stack pinned".
  //
  // Each stack's roster is worked out once per render here and shared with the
  // two memos below, which used to each collapse every stack's whole history
  // again on every task write. It can't be kept across renders keyed on the
  // children alone: whether a row is relevant to today moves with the clock.
  const rosterByGroupId = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const group of taskGroups) {
      map.set(group.id, groupRoster(childrenByGroupId.get(group.id) ?? NO_GROUP_CHILDREN));
    }
    return map;
    // `filtered` and `upcomingTaskIds` are deliberately here though unread:
    // they are what moves when the clock does, and the visible and Later Today
    // pairings below recomputed their rosters on each change of theirs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskGroups, childrenByGroupId, filtered, upcomingTaskIds]);

  const groupPinInfo = useMemo(() => {
    const map = new Map<string, { pinnable: boolean; pinned: boolean }>();
    for (const group of taskGroups) {
      const roster = rosterByGroupId.get(group.id) ?? NO_GROUP_CHILDREN;
      const eligible = roster.filter(c => !c.completed && isRelevantToGroupToday(c));
      map.set(group.id, { pinnable: eligible.length > 0, pinned: eligible.length > 0 && eligible.every(c => c.pinned) });
    }
    return map;
  }, [taskGroups, rosterByGroupId]);

  // Groups with at least one currently-visible child, each paired with just
  // that visible-and-filtered subset — a group with nothing left to show
  // simply doesn't render, same as an empty category would. Only the default
  // Today view groups/collapses.
  //
  // Having a visible child is the *whole* condition, which is what makes a
  // finished stack leave in the same commit its last row does rather than a
  // beat later: `filtered` comes from visibleTasks, so a just-ticked row is
  // still in it for the completion hold (see completionHoldIds), and the
  // header rides that window out with it. A stack used to stay behind here
  // reading "all 6 done for today" until it was tapped to dismiss; that tap
  // is gone along with the stamp it wrote (see isDismissedToday's note).
  // Nothing has to expire either — tomorrow's occurrences are visible tasks
  // again, so the stack comes back on its own.
  const visibleGroupItems = useMemo(() => {
    const filteredIds = new Set(filtered.map(t => t.id));
    return taskGroups
      .map(group => ({
        group,
        // Rostered first — otherwise a completed-today tombstone and the
        // fresh occurrence it just spawned can both land in `filtered` at
        // once (see groupRoster's own note on why that pair can look
        // "relevant today" together) and the tray renders both.
        children: (rosterByGroupId.get(group.id) ?? NO_GROUP_CHILDREN).filter(t => filteredIds.has(t.id)),
      }))
      .filter(g => g.children.length > 0);
  }, [taskGroups, rosterByGroupId, filtered]);

  // A project switched to "Group on Today" takes its loose tasks and its stacks
  // out of the category sections and into a band of its own, drawn under the
  // pinned block (see projectBandsBlock). Built from the same two inputs the
  // sections are, and reporting what it took, so a task is in a band or a
  // section and never both. Drag and the add button's drop targets are the
  // sections' business only: the bands sit in the list's header, like the
  // pinned block, so resolveDrop never sees a row it can't give a category.
  const projectBands = useMemo(
    () => buildTodayProjectBands(filtered, visibleGroupItems, projects),
    [filtered, visibleGroupItems, projects],
  );
  const sectionGroupItems = useMemo(
    () => projectBands.bandedGroupIds.size === 0
      ? visibleGroupItems
      : visibleGroupItems.filter(g => !projectBands.bandedGroupIds.has(g.group.id)),
    [visibleGroupItems, projectBands],
  );

  // Same pairing as visibleGroupItems, but for tasks deferred to later today
  // rather than currently visible — so a stack whose children are all still
  // waiting on a time segment/defer still renders as a collapsible group
  // header inside "Later Today" instead of each child appearing loose.
  //
  // Each stack's list is last time's array while its members are the same
  // (`reuseUnchangedLists`): the header these go to is memoized, and a fresh
  // array per rebuild re-rendered every Later Today header whenever any of
  // this was recomputed.
  const laterChildrenPrev = useRef<Map<string, Task[]> | null>(null);
  const laterGroupItems = useMemo(() => {
    const lists = new Map<string, Task[]>();
    for (const group of taskGroups) {
      // Rostered first, same reason visibleGroupItems is — see its comment.
      const children = (rosterByGroupId.get(group.id) ?? NO_GROUP_CHILDREN).filter(t => upcomingTaskIds.has(t.id));
      if (children.length > 0) lists.set(group.id, children);
    }
    const stable = (laterChildrenPrev.current = reuseUnchangedLists(laterChildrenPrev.current, lists));
    return taskGroups.flatMap(group => {
      const children = stable.get(group.id);
      return children ? [{ group, children }] : [];
    });
  }, [taskGroups, rosterByGroupId, upcomingTaskIds]);

  // Which stacks are on Today at all — a visible child or a Later Today one,
  // since both draw a header on this screen and a stack crossing from one to
  // the other hasn't arrived from anywhere. Built from visibleTasks rather
  // than `filtered` on purpose: the priority/effort/reminder filters narrow
  // what's on screen, not what's on the day, and a stack that dropped out of
  // a filter would otherwise re-collapse the moment the filter cleared.
  const todayGroupIds = useMemo(() => {
    if (!showingToday) return null;
    const ids = new Set<string>();
    for (const t of visibleTasks) if (t.groupId) ids.add(t.groupId);
    for (const t of upcomingTodayTasks) if (t.groupId) ids.add(t.groupId);
    return ids;
  }, [showingToday, visibleTasks, upcomingTodayTasks]);

  // A stack that has just arrived on Today opens collapsed (see
  // TaskGroup.onToday). Held until both stores have loaded — mid-load every
  // stack looks absent, and recording that would collapse the lot on every
  // cold launch rather than only on a genuine arrival.
  const syncTodayPresence = useTaskGroupStore(s => s.syncTodayPresence);
  const tasksLoaded = useTaskStore(s => s.initialized);
  const groupsLoaded = useTaskGroupStore(s => s.initialized);
  useEffect(() => {
    if (!tasksLoaded || !groupsLoaded || !todayGroupIds) return;
    syncTodayPresence(todayGroupIds);
  }, [tasksLoaded, groupsLoaded, todayGroupIds, syncTodayPresence]);

  // Same pairing again, for the Inbox lens: stacks with at least one Inbox
  // member, each paired with just those members. Being in a stack isn't one
  // of the things isInboxTask() counts as filed (a stack is a label, not a
  // schedule), so a stacked-but-otherwise-bare task legitimately sits here —
  // and it should sit under its stack's header, the same as everywhere else,
  // rather than loose among the untriaged rows.
  //
  // Built from inboxTasks (not childrenByGroupId) so the children come
  // out in the Inbox's own sortOrder and drop out with the rest of the row
  // when the reminder filter (#1798) doesn't match them.
  const inboxGroupItems = useMemo(() => {
    const byGroup = new Map<string, Task[]>();
    for (const t of inboxTasks) {
      if (!t.groupId) continue;
      const list = byGroup.get(t.groupId);
      if (list) list.push(t);
      else byGroup.set(t.groupId, [t]);
    }
    return taskGroups
      .map(group => ({ group, children: byGroup.get(group.id) ?? [] }))
      .filter(g => g.children.length > 0);
  }, [taskGroups, inboxTasks]);

  // The Inbox list itself: one row per untriaged task, with each stack's
  // header taking the slot of its first member and that member's siblings
  // pulled out of the loose run underneath it.
  const inboxData = useMemo((): ListItem[] => {
    const headerAt = new Map<string, { group: TaskGroup; children: Task[] }>();
    const inGroup = new Set<string>();
    for (const item of inboxGroupItems) {
      headerAt.set(item.children[0].id, item);
      for (const child of item.children) inGroup.add(child.id);
    }
    const items: ListItem[] = [];
    for (const task of inboxTasks) {
      const header = headerAt.get(task.id);
      if (header) items.push({ type: 'group', group: header.group, children: header.children });
      if (!inGroup.has(task.id)) items.push({ type: 'task', task });
    }
    return items;
  }, [inboxTasks, inboxGroupItems]);
  const inboxIsEmpty = inboxData.length === 0 && suggestionCount === 0;

  const upcomingUngroupedTasks = useMemo(
    () => upcomingTodayTasks.filter(t => !t.groupId),
    [upcomingTodayTasks],
  );

  // Sub-groups Later Today's tasks/groups by time segment, mirroring the
  // Later screen's own segment sub-headers. A task with no timeSegments falls
  // into the 'none' bucket, which renders without a header. A group is
  // assigned to every segment bucket any of its later-today children belong
  // to, but only once per bucket — with its full later-today children roster
  // underneath, not just the ones matching that segment — so a stack doesn't
  // fragment into duplicate headers when its children have mixed segments.
  const laterTodaySections = useMemo(
    (): LaterTodaySectionData[] => computeLaterTodaySections(upcomingUngroupedTasks, laterGroupItems),
    [upcomingUngroupedTasks, laterGroupItems],
  );

  // Hide task/group rows under a collapsed category header, leaving the
  // header itself in place so it stays tappable to re-expand. The "Later
  // Today" header is a time section, not a category, so it's never
  // collapsible.
  const applyCategoryCollapse = (items: ListItem[]): ListItem[] =>
    applyCategoryCollapseTo(items, collapsedCategories) as unknown as ListItem[];

  // When the "Hide categories" display option is on, drop every category
  // header (but keep the "Later Today" time-section header) so the list
  // reads as one flat run of tasks/groups instead of category sections.
  const stripCategoryHeaders = (items: ListItem[]): ListItem[] =>
    hideCategories
      ? items.filter(item => item.type !== 'header' || item.label === LATER_TODAY_LABEL)
      : items;

  // Keeps the "2/3 planned" counters on the weekly nudge's day tasks current.
  // Mounted here because this is where those rows live; it holds no state of
  // its own and renders nothing (see the hook's own note on why the counts are
  // a separate read from the window below).
  useMealPlanNudgeProgress();

  // Today's planned meals (#1133). Read passively rather than calling
  // loadRange: the store is range-scoped and the Meal Plan screen owns which
  // week is loaded, so Today shows what's already there instead of fighting it
  // for the window.
  // The *logical* day, not the calendar one. `dayKeyOf(new Date())` was the odd
  // one out on this screen: `getDayStart` a few lines below defaults to the
  // store's dayResetTime, so between midnight and a 2am reset the events came
  // from yesterday's logical day while the meals came from tomorrow's calendar
  // one — two sources rendered as sibling rows in the same list, a day apart.
  // `checkMealSlotTasks` had already drawn this line for the tasks those meals
  // sit beside, with a comment naming the same failure. See CLAUDE.md on the
  // grace window.
  //
  // `minuteTick` is in the deps so the key follows the clock. Memoized on the
  // reset time alone it was frozen at the day the screen mounted, and since
  // `todayCalendarDayEnd` below is keyed on it, an app left open past midnight
  // asked for events between today's start and yesterday's end: an empty range
  // that only an event spanning midnight overlaps. The key itself changes once
  // a day, so everything keyed on it stays as stable as before.
  const todayKey = useMemo(
    () => getLogicalDayKey(new Date(), dayResetTime),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dayResetTime, minuteTick],
  );
  const mealEntries = useMealPlanStore(useShallow(s => s.entries));
  const mealRangeStart = useMealPlanStore(s => s.rangeStart);
  const mealRangeEnd = useMealPlanStore(s => s.rangeEnd);
  const recipes = useRecipeStore(useShallow(s => s.recipes));
  const recipesById = useMemo(() => recipeIndex(recipes), [recipes]);
  const todayMealEntries = useMemo(
    () => selectTodayMealEntries(mealEntries, mealRangeStart, mealRangeEnd, todayKey),
    [mealEntries, mealRangeStart, mealRangeEnd, todayKey]
  );
  // Opens on today, not on whichever week the plan was last left showing:
  // these rows are today's meals (see MealPlanScreen's focusDay/focusStamp).
  const openMealPlan = useCallback(() => {
    resetToMealPlan(todayKey, null, null, true);
  }, [navigation, todayKey]);
  const setMealCookedPaired = useMealPlanStore(s => s.setCookedPaired);
  const setMealLastAction = useMealPlanStore(s => s.setLastAction);
  const leftovers = useLeftoverStore(useShallow(s => s.leftovers));
  /**
   * Ticking a meal off from its row here (#1571).
   *
   * One way only, and that isn't a missing half: `mealContextRows` drops a
   * cooked entry, so the row leaves the moment it's ticked and there is no
   * un-tick left to offer. The way back is the undo registered below — the same
   * one the Meal plan screen's own row badge registers, which is why the label
   * matches it word for word.
   *
   * `setCookedPaired` because the recipe's counters have to move with the
   * entry, exactly as they do when a meal task's last step is ticked off two
   * rows up this same list. Null back from it means nothing happened (a stale row, an
   * entry already cooked), so nothing is animated and no undo is stored.
   *
   * The leftover close-out ask (was that the last of it?) used to be raised
   * here too, but `setCooked` asks it now (askFinishLeftover), whether or not
   * a meal task is paired with the entry, so this row gets it via
   * FinishLeftoverPrompt without doing it a second time.
   */
  const handleMarkMealCooked = useCallback((entryId: string, title: string) => {
    const undo = setMealCookedPaired(entryId, true);
    if (!undo) return;
    animateLayout();
    setMealLastAction({ label: `Cooked “${title}”`, undo });
  }, [setMealCookedPaired, setMealLastAction]);
  // Resolved rather than read straight through: with the groceries/meals area
  // off, Today shows no meals whatever this is set to, but the setting itself
  // is left alone so turning the area back on restores the shape the user
  // picked. Both render sites below test this one value, so neither can be
  // missed.
  const storedMealsOnToday = useSettingsStore(s => s.mealsOnToday);
  const kitchenEnabled = useSettingsStore(s => s.kitchenEnabled);
  const mealsOnToday: MealsOnToday = kitchenEnabled ? storedMealsOnToday : 'off';
  // Today's calendar (#1489) — silent unless the read is on and succeeded.
  // `calendarLoaded` is checked separately from `events` being empty for the
  // reason useCalendarStore documents: an empty day and a failed read both
  // look like `[]`.
  //
  // Demo mode shows none of it, and that exception is the honest one: events
  // are read from EventKit into memory and never touch the database, so the
  // demo's swapped-out db can't seed them — which used to mean handing someone
  // the phone showed them your real meetings. Every other store rides the
  // database swap (see useTaskStore.initialize); this is the one that can't.
  const calendarReadEnabled = useSettingsStore(s => s.calendarReadEnabled);
  const demoActive = useDemoStore(s => s.active);
  const calendarEvents = useCalendarStore(s => s.events);
  const calendarLoaded = useCalendarStore(s => s.loaded);
  const calendarReadFailed = useCalendarStore(s => s.readFailed);
  // Blank rows held for today's events on a cold launch, as many as were drawn
  // last time today (eventRowMemo.ts), so the tasks below don't jump down when
  // the read lands. Only until the first read settles, either way, and never
  // longer than EVENT_PLACEHOLDER_MAX_MS: a read that never reports (every
  // calendar hidden by vacation, say) must not leave blank cards behind.
  const [rememberedEventRows] = useState(() => loadEventRowMemo(getLogicalDayKey(new Date(), dayResetTime)));
  const [eventReadSettled, setEventReadSettled] = useState(false);
  useEffect(() => {
    if (calendarLoaded || calendarReadFailed) setEventReadSettled(true);
  }, [calendarLoaded, calendarReadFailed]);
  useEffect(() => {
    if (rememberedEventRows.length === 0) return;
    const timer = setTimeout(() => setEventReadSettled(true), EVENT_PLACEHOLDER_MAX_MS);
    return () => clearTimeout(timer);
  }, [rememberedEventRows]);
  const calendarsById = useCalendarStore(s => s.calendarsById);
  // Which calendar an event came from is worth a row only once "which one" is
  // a real question — with a single calendar chosen every event already comes
  // from it. Settings' own calendarIds (what's picked), not calendarsById's
  // keys (what the last read actually reached), since the tag should stay off
  // for someone reading one calendar even if that read briefly failed.
  const calendarIds = useSettingsStore(s => s.calendarIds);
  const eventCalendarTags = calendarIds.length > 1 ? calendarsById : undefined;
  const [eventsSheetVisible, setEventsSheetVisible] = useState(false);
  // Which nutrient's food contribution breakdown is open, from a limit or goal row.
  const [contributorsKey, setContributorsKey] = useState<NutrientKey | null>(null);
  const contributorsEntries = useMemo(() => {
    if (contributorsKey === null) return [];
    const key = getLogicalDayKey(new Date(), dayResetTime);
    return recentFoodEntries(key, key);
  }, [contributorsKey, recentFoodEntries, dayResetTime, foodLogCount, foodLogWindow]);
  const contributorsTotal = useMemo(() => {
    if (contributorsKey === null) return null;
    const value = foodLogTotals(contributorsEntries).total[contributorsKey];
    if (value === undefined) return null;
    const unit = NUTRIENT_LABEL[contributorsKey].unit;
    return describeAgainstTarget(contributorsKey, value, nutritionTargets)
      ?? (contributorsKey === 'alcoholG'
        ? describeDrinks(value, standardDrinkGrams)
        : `${Math.round(value).toLocaleString()}${unit === 'cal' ? '' : unit}`);
  }, [contributorsKey, contributorsEntries, nutritionTargets, standardDrinkGrams]);

  // The Today widget's "Add event" shortcut (openQuickAddEventFromShortcut()
  // in navigationRef.ts, deep link dundundun://addevent) — the event
  // counterpart of the openQuickAdd handoff above, popping QuickEventSheet
  // instead. deepLinks.ts already keeps this from firing in demo mode.
  const [handledOpenQuickAddEvent, setHandledOpenQuickAddEvent] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (
      route.params?.openQuickAddEvent === undefined
      || route.params.openQuickAddEvent === handledOpenQuickAddEvent
    ) return;
    setHandledOpenQuickAddEvent(route.params.openQuickAddEvent);
    setQuickEventVisible(true);
  }, [route.params?.openQuickAddEvent, handledOpenQuickAddEvent]);
  const todayCalendarDayEnd = useMemo(() => addDays(getDayStart(new Date()), 1), [todayKey]);
  const todayCalendarEvents = useMemo(
    () => (calendarReadEnabled && calendarLoaded && !demoActive
      ? eventsIn(calendarEvents, getDayStart(new Date()), todayCalendarDayEnd)
      : []),
    [calendarReadEnabled, calendarLoaded, demoActive, calendarEvents, todayCalendarDayEnd]
  );
  // One row per event even when several calendars carry it (mergeCalendarEvents.ts), the same
  // grouping the Day timeline and the agenda draw. Hidden copies are left out first so one can't
  // stand for a group that still has a visible copy.
  const mergeDuplicateEventsOn = useSettingsStore(s => s.mergeDuplicateEvents);
  const hiddenEventsByKey = useHiddenEventsStore(s => s.hiddenByKey);
  const todayMerged = useMemo(
    () => mergedForList(
      todayCalendarEvents.filter(e => !isEventHiddenIn(hiddenEventsByKey, e)),
      mergeDuplicateEventsOn,
    ),
    [todayCalendarEvents, hiddenEventsByKey, mergeDuplicateEventsOn]
  );
  const showEventPlaceholders = rememberedEventRows.length > 0
    && !eventReadSettled
    && calendarReadEnabled
    && calendarIds.length > 0
    && !demoActive;

  // The day's events and its uncooked-and-untasked meals, as rows in the list
  // (#1571). Each files under a category — the calendar's own, and the cook
  // tasks' for meals, so a leftover sits with the "Make X" it isn't one of —
  // and inherits that section's place in the order, its collapse and its
  // focus. `minuteTick` is in the deps because both reads are against the
  // clock: an event drops when it ends and takes on the "Now" emphasis when it
  // starts, and nothing mutates a store at either moment.
  const calendarEventCategory = useSettingsStore(s => s.calendarEventCategory);
  const mealCookTaskCategory = useSettingsStore(s => s.mealCookTaskCategory);
  const use24HourTime = useSettingsStore(s => s.use24HourTime);
  // An event the user asked never to be reminded of again — read as the raw
  // map (not the store's own `isHidden`, which closes over `get()` and so
  // wouldn't re-render this on a change) same as TodayEventsSheet reads
  // `remindersByKey` directly rather than through `reminderFor`.
  const isEventHidden = useCallback(
    (event: Pick<BusyEvent, 'id' | 'start'>) => isEventHiddenIn(hiddenEventsByKey, event),
    [hiddenEventsByKey]
  );

  // Events that moved with tasks planned around them (eventTaskLinks.ts). The
  // row only says so; the offer to move the tasks is in the events sheet the
  // row opens.
  const eventTaskLinks = useEventTaskLinkStore(s => s.links);
  const calendarWindowStart = useCalendarStore(s => s.windowStart);
  const calendarWindowEnd = useCalendarStore(s => s.windowEnd);
  const movedEvents = useMemo(
    () => (calendarWindowStart && calendarWindowEnd
      ? movedLinkedEvents(eventTaskLinks, calendarEvents, new Date(calendarWindowStart), new Date(calendarWindowEnd))
      : []),
    [eventTaskLinks, calendarEvents, calendarWindowStart, calendarWindowEnd]
  );
  // Which of the tasks those events were planned around are still here. Asked
  // about the linked ids alone, which is none at all on most days: a set of
  // every task id, rebuilt on each task write, was a pass over all of history
  // to answer a question about a handful of rows.
  const liveTaskIds = useMemo(
    () => idsPresent(allTasks, movedEvents.flatMap(moved => moved.link.taskIds)),
    [allTasks, movedEvents],
  );
  const movedEventNotes = useMemo(() => {
    const notes = new Map<string, string>();
    for (const moved of movedEvents) {
      const note = movedEventNote(moved, liveTaskIds);
      if (note) notes.set(eventTaskKey(moved.event), note);
    }
    return notes;
  }, [movedEvents, liveTaskIds]);
  // A moved-off-today event's row opens the events sheet on that one event,
  // where the move offer is; null is the ordinary "today's events" sheet.
  const [eventsSheetFor, setEventsSheetFor] = useState<BusyEvent | null>(null);

  // Kept as the same array while a rebuild comes out the same, which is what
  // most of the heartbeat's rebuilds do (an event's "Now" only flips at its
  // start and end): a new array re-derived the whole list below and re-laid
  // the list every half minute for nothing.
  const contextRowsPrev = useRef<ContextRow[]>([]);
  const contextRowsPainted = useRef(false);
  useEffect(() => { contextRowsPainted.current = true; }, []);
  const eventTravelNote = useEventTravelNote();
  // Today's food totals, for the limit and goal rows below. Read here, keyed
  // on the food log and the day, rather than inside the rows' own memo: that
  // one also follows the task list and the clock, so the day's entries were
  // read from the database (twice, with both kinds of row on) on every task
  // ticked, deferred or edited and every half minute.
  const todayFoodKey = getLogicalDayKey(new Date(), dayResetTime);
  const todayFoodTotal = useMemo(
    () => (limitsTodayShown || goalsTodayShown
      ? foodLogTotals(recentFoodEntries(todayFoodKey, todayFoodKey)).total
      : null),
    [limitsTodayShown, goalsTodayShown, recentFoodEntries, todayFoodKey, foodLogCount, foodLogWindow],
  );
  // The Biostats widget's rows: Health's readings, then a row per Stay under
  // limit and per goal. Own memo rather than part of `contextRows`, since they
  // no longer file into the list; it re-runs on the minute tick so a reading
  // is dropped as soon as the day turns over.
  //
  // Health is gated on `!demoActive` as well as its switch. The demo database
  // has no switch and keeps `healthReadEnabled` off, but the health store is not
  // part of the database swap, so a real step count left in it must not be drawn
  // on a phone handed to someone as a demo.
  const biostatsRows = useMemo(() => {
    const rows: ContextRow[] = [];
    if (healthTodayShown && !demoActive) {
      rows.push(...healthContextRows(healthToday, {
        todayKey: getLogicalDayKey(new Date(), dayResetTime),
        category: null,
        stepGoal,
        hidden: healthTodayHidden,
      }));
    }
    // A nutrient whose Stay under / Aim for task is on the list draws its bar
    // on the task, so its row here would say the same thing twice.
    const coveredByTasks = nutrientsCoveredByTasks(allTasks, getLogicalDayKey(new Date(), dayResetTime));
    const todayLimits = limitsShownOnToday(nutritionLimits, limitsTodayHidden);
    if (limitsTodayShown && todayFoodTotal && activeLimits(nutritionTargets, todayLimits).length > 0) {
      rows.push(...limitContextRows(
        todayFoodTotal,
        nutritionTargets,
        todayLimits,
        { category: null, warnPercent: limitWarnPercent, covered: coveredByTasks },
      ));
    }
    if (goalsTodayShown && todayFoodTotal) {
      rows.push(...goalContextRows(
        todayFoodTotal,
        nutritionTargets,
        nutritionLimits,
        { category: null, hidden: goalsTodayHidden, covered: coveredByTasks },
      ));
    }
    return rows;
  }, [
    healthToday, healthTodayShown, demoActive, stepGoal, healthTodayHidden, dayResetTime, allTasks,
    limitsTodayShown, limitsTodayHidden, goalsTodayShown, goalsTodayHidden,
    nutritionTargets, nutritionLimits, limitWarnPercent, todayFoodTotal, minuteTick,
  ]);
  const contextRows = useMemo(() => {
    const rows: ContextRow[] = [];
    // Health's readings and the nutrition rows are not here: they draw in the
    // Biostats widget at the top of the list (`biostatsRows`), not in a section.
    // No category means nowhere to put them — see ensureCalendarEventCategory
    // for why a cleared setting is a real answer rather than a missing one.
    if (calendarEventCategory && showEventPlaceholders) {
      rows.push(...eventPlaceholderRows(rememberedEventRows, calendarEventCategory));
    } else if (calendarEventCategory) {
      rows.push(...eventContextRows(todayMerged.events, {
        calendarCountOf: todayMerged.calendarCountOf,
        now: new Date(),
        category: calendarEventCategory,
        use24Hour: use24HourTime,
        calendarsById: eventCalendarTags,
        isHidden: isEventHidden,
        movedNote: event => movedEventNotes.get(eventTaskKey(event)) ?? null,
        travelNote: eventTravelNote,
      }));
      // Events that moved off today, which today's own rows can't show.
      const todayKeys = new Set(todayCalendarEvents.map(eventTaskKey));
      rows.push(...movedEventContextRows(movedEvents, {
        liveTaskIds,
        category: calendarEventCategory,
        use24Hour: use24HourTime,
        isOnToday: event => todayKeys.has(eventTaskKey(event)),
      }));
    }
    if (mealsOnToday === 'inline' && todayMealEntries) {
      rows.push(...mealContextRows(todayMealEntries, recipesById, {
        category: mealCookTaskCategory,
        // Either generator covering this meal suppresses its row — the meal
        // task keyed by the day and slot it's in, or a legacy cook task keyed
        // by the meal itself, which still exists for a launch or two after the
        // fold. Captioning a meal that already has a task in the list is the
        // duplication this whole arrangement removed.
        hasCookTask: entry =>
          !!liveGeneratedTask(openTasksOf(allTasks), 'mealSlot', mealSlotSourceId(entry.date, entry.slot))
          || !!liveGeneratedTask(openTasksOf(allTasks), 'mealCook', entry.id),
      }));
    }
    const prev = contextRowsPrev.current;
    const same = prev.length === rows.length && prev.every((row, i) => JSON.stringify(row) === JSON.stringify(rows[i]));
    // Rows arriving or leaving after the first paint (the calendar read, Health,
    // the food log landing) used to pop in and shove every task below them down
    // in one frame. Easing the next layout makes it a short slide instead. Not
    // on the first build (nothing has been painted to move) and not on a
    // same-length rebuild (the minute tick flipping an event to "Now").
    if (contextRowsPainted.current && prev.length !== rows.length) animateLayout();
    return (contextRowsPrev.current = same ? prev : rows);
  }, [
    todayCalendarEvents, todayMerged, calendarEventCategory, use24HourTime, eventCalendarTags,
    isEventHidden, movedEventNotes, movedEvents, liveTaskIds, eventTravelNote,
    mealsOnToday, todayMealEntries, recipesById, mealCookTaskCategory, allTasks,
    minuteTick, showEventPlaceholders, rememberedEventRows,
  ]);

  // What the next cold launch holds space for: the event rows just drawn from
  // a read that landed, and which of them had a location line. Written as they
  // change, so a day whose meetings have ended holds none.
  useEffect(() => {
    if (!calendarLoaded || !calendarReadEnabled || demoActive) return;
    saveEventRowMemo(todayKey, contextRows
      .filter(r => r.kind === 'event' && !r.placeholder)
      .map(r => ({ withLocation: !!r.location })));
  }, [contextRows, calendarLoaded, calendarReadEnabled, demoActive, todayKey]);

  // Every row the current layout *has*, before anything the user has folded
  // away is dropped. `data` below is this narrowed to what's on screen; this
  // is what a jump searches, so a task inside a collapsed section can still be
  // found and the section it's in opened (see jumpToTask).
  const listItems: ListItem[] = useMemo(() => {
    // Pinned tasks are deliberately NOT filtered out. They keep their row in
    // their own category section — the pinned block above the list is a second
    // copy, not a relocation — which is what stops the list reflowing when one
    // is pinned, and what lets stacks keep working while pins exist (the old
    // pinned layout dropped visibleGroupItems on the floor and flattened them).
    //
    // The one exception is a task with no category: it has no section to stay
    // in, so its second row would just sit in the headerless block at the top
    // of the list beside the pinned block it is already in.
    const pinnedIds = new Set(pinnedTasks.map(t => t.id));
    const ungrouped = filtered.filter(
      t => !t.groupId && !(t.category === null && pinnedIds.has(t.id)) && !projectBands.bandedTaskIds.has(t.id),
    );
    // Stacks slot into the task order by sortOrder (see makeCategoryGroups) —
    // but only while the list is in its hand-ordered state. Any other sort
    // reorders the tasks by something sortOrder says nothing about, so the
    // stacks go back to heading their section.
    const grouped = makeCategoryGroups(ungrouped, allCategories, sectionGroupItems, {
      interleaveGroups: sort === 'default',
    });
    // Folded in *here*, before collapse runs over the result, so a context row
    // is hidden by its section's collapse without that growing a special case.
    // It's also what lets a category holding nothing but events have a header
    // at all — makeCategoryGroups only knows about tasks and stacks.
    return insertContextRows(grouped, contextRows, { categoryOrder: allCategories });
  }, [filtered, allCategories, sectionGroupItems, projectBands, sort, contextRows, pinnedTasks]);

  // The rows under each category header, for the header's own pin toggle and
  // the pin glyph that reports its state. Built from `listItems` rather than
  // `data` — before collapse and hideCategories run — so a collapsed header
  // still pins the section it has folded away.
  const sectionTasksByCategory = useMemo(() => sectionTasksByLabel(listItems), [listItems]);

  // What a folded Health or Calendar section says about itself, read off
  // `listItems` (headers present, nothing collapsed away yet).
  const contextSummaries = useMemo(() => contextSectionSummaries(listItems), [listItems]);

  // Whether anything other than the pinned block is on screen.
  const restVisible = !othersHidden;

  const data: ListItem[] = useMemo(() => {
    // "Hide everything else" empties the list rather than collapsing a section
    // inside it: what's hidden is every category section at once, and the
    // pinned block that stays behind isn't in this data to begin with.
    if (!restVisible) return [];
    return stripCategoryHeaders(applyCategoryCollapse(listItems) as unknown as ListItem[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listItems, restVisible, collapsedCategories, hideCategories]);

  const listItemKey = (item: ListItem): string =>
    item.type === 'header' ? `h-${item.label}`
    : item.type === 'group' ? `g-${item.group.id}`
    // Already prefixed by kind (see ContextRow.id), so it can't collide with a
    // task id sharing this list.
    : item.type === 'context' ? item.row.id
    : item.task.id;
  // The rows a collapsed section (or the pinned block's "hide everything
  // else") has taken out of `data`, handed to the list as `parked` so a row
  // already drawn stays built while it's folded away. Opening the section
  // again then shows rows that exist rather than building every one of them
  // in the tap's frame. Headers are left out: they're never folded away by a
  // collapse, only by Hide categories, and they cost nothing to build.
  const parkedRows = useMemo((): ListItem[] => {
    if (collapsedCategories.size === 0 && restVisible) return NO_LIST_ITEMS;
    const shown = new Set(data.map(listItemKey));
    return listItems.filter(item => item.type !== 'header' && !shown.has(listItemKey(item)));
    // listItemKey is a pure function of the item, rebuilt each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listItems, data, collapsedCategories, restVisible]);

  // Inbox's own elevated-cell renderer — same reasoning as
  // elevatedUnscheduledCell above, keyed the same way the list itself is.
  const elevatedInboxCell = useElevatedCellRenderer<ListItem>(listItemKey, expandedTaskId);

  // Set by Today's one list. There used to be two — a plain FlatList swapped
  // in whenever anything was pinned — and the swap is gone with the lift-out.
  const todayRowScroller = useRef<RowScroller | null>(null);
  // Later's counterpart — its ReorderableList never needed one before this,
  // since nothing but a fresh task's jump ever asks Later to scroll anywhere.
  const laterRowScroller = useRef<RowScroller | null>(null);

  // The scroll half of a jump (see jumpToTask). In an effect so it runs
  // against the committed list: expanding a section and asking for the jump
  // land in the same batch, and `data` here is the list that batch produced.
  // Deps are the request alone — it's cleared on arrival, so there's no second
  // run to read a later `data` from.
  useEffect(() => {
    if (!pendingJump) return;
    setPendingJump(null);
    todayRowScroller.current?.scrollToKey(pendingJump.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingJump]);

  useEffect(() => {
    if (!pendingLaterJump) return;
    setPendingLaterJump(null);
    laterRowScroller.current?.scrollToKey(pendingLaterJump.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingLaterJump]);

  // Unscheduled and Inbox are plain FlatLists with no row-layout tracking of
  // their own, so the scroll is by index rather than by key — and since
  // neither list measures every row up front, a target past what's already
  // rendered needs the onScrollToIndexFailed fallback wired below to retry
  // once RN has measured far enough to know where it is.
  useEffect(() => {
    if (!pendingUnscheduledJump) return;
    setPendingUnscheduledJump(null);
    unscheduledListRef.current?.scrollToIndex({ index: pendingUnscheduledJump.index, animated: true, viewPosition: 0.3 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingUnscheduledJump]);

  useEffect(() => {
    if (!pendingInboxJump) return;
    setPendingInboxJump(null);
    inboxListRef.current?.scrollToIndex({ index: pendingInboxJump.index, animated: true, viewPosition: 0.3 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingInboxJump]);

  // What each section header needs to know to leave with its rows when the last
  // of them is ticked off (see CompletionCollapse). Built from `data` — the list
  // as rendered — so a header whose rows a collapsed category has folded away
  // isn't told they're all leaving.
  const sectionTaskIds = useMemo(() => computeSectionTaskIds(data), [data]);

  // Every row per section, for the count a collapsed header shows: task rows,
  // context rows, and each stack's currently-visible children (the same
  // subset `visibleGroupItems` hands the tray itself, so a collapsed header's
  // total matches what expanding it would show). Built from `listItems` —
  // before collapse/hideCategories run — deliberately unlike
  // `sectionTaskIds` below: applyCategoryCollapse strips every task/group/
  // context row out of a *collapsed* section, so reading off `data` would
  // always report a collapsed header's own count as 0, stack or no stack.
  // This also can't come from sectionTaskIds even pre-collapse — that map
  // reads `data`, so a folded section is empty there, and it never counted
  // context rows (it drops any section holding one, since those rows can't be
  // ticked off and so keep their header on screen).
  const sectionDisplayCounts = useMemo(() => {
    const visibleCountByGroupId = new Map(visibleGroupItems.map(g => [g.group.id, g.children.length]));
    const counts = new Map<string, number>();
    let label: string | null = null;
    for (const item of listItems) {
      if (item.type === 'header') {
        label = item.label;
        counts.set(label, 0);
      } else if (label !== null) {
        if (item.type === 'task' || item.type === 'context') {
          counts.set(label, (counts.get(label) ?? 0) + 1);
        } else if (item.type === 'group') {
          const visibleCount = visibleCountByGroupId.get(item.group.id) ?? 0;
          counts.set(label, (counts.get(label) ?? 0) + visibleCount);
        }
      }
    }
    return counts;
  }, [listItems, visibleGroupItems]);

  // Local copy of data fed to ReorderableList. onReorder writes the settled
  // grouped layout here immediately so the list doesn't flash back to the
  // pre-drag order while the store write propagates; the render-time sync
  // below then reconciles to the store-derived `data` as soon as it changes.
  //
  // Both values are produced by makeCategoryGroups over the same tasks in the
  // same order, so they're structurally identical — the reconcile moves no
  // cells (no stranded drop), but it is essential: it hands the drag library a
  // fresh canonical array once the store catches up, so the library can't get
  // stuck showing its own internal drag order (e.g. a task left resting above
  // a header).
  //
  // Synced during render (comparing against a ref) rather than in a
  // useEffect, so a `data` change — including the very first store load —
  // reaches the list in the same render as everything else on screen, instead
  // of landing a frame late and popping in after the rest of the UI.
  //
  // Fed the budgeted list below rather than `data` itself: the Today list is
  // unmounted while another sub-view is showing, so switching back to it
  // mounts every row of the day in the same blocking commit as the tap — the
  // same stall the Later list's own budget (laterTaskLimit) exists to avoid,
  // and a day with stacks and a pinned block is easily sixty TaskItems. So the
  // switch mounts one screenful first (`data` is untouched; only what the
  // list is handed is cut short) and the effect below hands it the rest once
  // that commit is done, by which time nothing past the first screen has had
  // a chance to be scrolled to. Everything that reasons about the day's rows
  // rather than rendering them — sectionTaskIds, the header pin toggles, the
  // jump target — keeps reading `data`/`listItems`, so the budget can't hide
  // a row from a decision, only briefly from the screen.
  //
  // Leaving Today drops the budget back, and both directions wait for the
  // switch to settle for the reasons Later's block gives: the reset isn't
  // needed a frame early (the list it prunes is already gone), and deferring
  // it means switching out and straight back keeps the full list rather than
  // paying to re-mount it in two steps, because the pending reset is cancelled
  // by this effect's own cleanup.
  const [todayTaskLimit, setTodayTaskLimit] = useState<number | undefined>(TODAY_INITIAL_TASK_LIMIT);
  useEffect(() => {
    const handle = runAfterPaint(() => {
      setTodayTaskLimit(viewMode === 'today' ? undefined : TODAY_INITIAL_TASK_LIMIT);
    });
    return () => handle.cancel();
  }, [viewMode]);
  const mountedData = useMemo(() => limitTodayItems(data, todayTaskLimit), [data, todayTaskLimit]);

  //
  // A drop's settled layout is shown until the store-derived data next
  // changes, and is worked out here rather than copied into state during
  // render: a render-phase setState runs this whole component a second time
  // before anything below it renders, and the copy did that on every store
  // write (and every minute tick) for a value that was only ever `mountedData`
  // again. Keyed on the data the drop was made against, so the preview drops
  // away the moment the store moves, exactly as the copy was overwritten.
  const [dropPreview, setDropPreview] = useState<{ base: ListItem[]; data: ListItem[] } | null>(null);
  const mountedDataRef = useRef(mountedData);
  mountedDataRef.current = mountedData;
  const setDraggableData = useCallback(
    (data: ListItem[]) => setDropPreview({ base: mountedDataRef.current, data }),
    [],
  );
  const draggableData = dropPreview !== null && dropPreview.base === mountedData ? dropPreview.data : mountedData;
  // Where each readout falls in its run, so a run draws as one joined card.
  // Read off what the list is actually showing, so a collapsed section (whose
  // rows are gone from it) can't leave a row rounded for neighbours it no
  // longer has.
  const contextPositions = useMemo(() => contextCardPositions(draggableData), [draggableData]);

  // The settled layout a drop hands back, with the day's context rows put back
  // into it. resolveDrop is deliberately blind to them (they carry no order to
  // commit), so its `settled` is tasks-and-headers only — and setting that
  // straight into the list would blink the events out for the frame or two
  // before the store-derived `data` catches up.
  const settleWithContext = (settled: CategoryListItem[]): ListItem[] =>
    // resolveDrop always rebuilds `settled` with headers (its own job stops at
    // category resolution); strip them back out here so the preview matches
    // the store-derived `data`, which runs stripCategoryHeaders after it.
    stripCategoryHeaders(
      insertContextRows(settled, contextRows, { categoryOrder: allCategories }),
    );

  // ——— Dragging the add button into the list ———————————————————————————
  //
  // Pulling the button off its corner and dropping it on the list creates the
  // task where it lands: in a category section, into a stack, at a spot between
  // two rows, or pinned. The button reports raw pointer positions and
  // FabDropZoneProvider turns those into an intent; everything below is about
  // what each intent means here.

  const dropZonesRef = useRef<FabDropZonesHandle>(null);
  // The list the drag scrolls when it reaches the top or bottom of the screen.
  // One list now, so one control: the ReorderableList hands its own over.
  const todayScrollControl = useRef<DragScroller | null>(null);
  // Same scroller and the same measured viewport (FabDropZoneProvider's own),
  // handed to the nested SortableLists that reorder the pinned block and a
  // stack's children — both sit inside this same list and can run past
  // viewport height, so dragging a row in either one to the screen's edge
  // should autoscroll this list exactly as the add-button drag already does.
  // Stable identity (both refs, built once) so it isn't a fresh object every
  // render for SortableList's autoscroll-prop effect to resync.
  const pinnedAndStackAutoscroll = useMemo(() => ({
    scroller: todayScrollControl,
    getViewport: () => dropZonesRef.current?.getViewport() ?? { top: 0, bottom: 0 },
  }), []);
  // What the drag is currently aimed at goes through a channel rather than
  // state: it changes as the finger crosses each row, and re-rendering this
  // screen re-runs every row's renderItem. The two things that do change with
  // it — the label on the button, the highlight on a stack — subscribe.
  const fabIntentChannel = useFabIntentChannel();
  // The drop that opened the sheet, read once when the task comes back.
  const pendingDropRef = useRef<FabDropIntent | null>(null);

  /**
   * Close the quick-add sheet and forget what this opening of it was set up
   * for. Every path out of the sheet goes through here — cancel, create, and
   * "More details", which closes it without going through onClose. Missing one
   * leaves the placement armed, and the next plain tap on the button inherits
   * it: a task filed into a stack, or pinned, because of a drag two minutes
   * ago that landed somewhere else entirely.
   */
  const closeQuickAdd = () => {
    // A task created from the sheet is already in the store by now (onClose
    // runs after addTask), so an empty stack here is one nothing went into.
    const namedStackId = namedStackIdRef.current;
    namedStackIdRef.current = null;
    if (namedStackId && !useTaskStore.getState().tasks.some(t => t.groupId === namedStackId)) {
      removeGroupRow(namedStackId);
    }
    quickAddStore.setState(QUICK_ADD_CLOSED);
    pendingDropRef.current = null;
  };
  // Stable, because QuickAddModal is memoized and stays mounted while hidden:
  // a fresh prop each render would re-render the hidden sheet with this screen.
  const onQuickAddClose = useStableCallback(closeQuickAdd);
  const onQuickAddOpenFull = useStableCallback(handleQuickAddOpenFull);
  const onQuickAddCreated = useStableCallback(handleTaskCreated);

  // One list now, so one source of zones. The pinned block isn't in this data
  // (it's the list's header) and registers its own 'pinned' zone directly —
  // see PINNED_DROP_ZONE where the block is rendered.
  const todayListData = draggableData;
  // ==== drag-and-drop drop zones (see resolveDrop in src/utils/taskGrouping.ts) ====
  const zoneByKey = useMemo(() => {
    const categoriesFor = categoriesByIndex(
      todayListData.map(item =>
        item.type === 'header' && item.label !== LATER_TODAY_LABEL ? item.label : null,
      ),
    );
    const map = new Map<string, DropZone>();
    todayListData.forEach((item, i) => {
      const key = listItemKey(item);
      const category = categoriesFor[i] ?? null;
      switch (item.type) {
        case 'header':
          // "Later Today" is a time section, not a category — there's nothing
          // for a drop to inherit from it.
          map.set(key, item.label === LATER_TODAY_LABEL
            ? { kind: 'rest', key }
            : { kind: 'header', key, category: item.label });
          break;
        case 'group':
          map.set(key, {
            kind: 'group', key, groupId: item.group.id, groupTitle: item.group.title, category,
          });
          break;
        case 'task':
          map.set(key, { kind: 'task', key, category });
          break;
      }
    });
    return map;
  }, [todayListData]);

  // Inbox tasks carry no category by definition (isInboxTask), so every row's
  // zone is uncategorized — a stack row joins it (mirroring Today's own
  // 'group' zone), a loose task only marks a sort position.
  const inboxZoneByKey = useMemo(() => {
    const map = new Map<string, DropZone>();
    inboxData.forEach(item => {
      const key = listItemKey(item);
      if (item.type === 'group') {
        map.set(key, { kind: 'group', key, groupId: item.group.id, groupTitle: item.group.title, category: null });
      } else if (item.type === 'task') {
        map.set(key, { kind: 'task', key, category: null });
      }
    });
    return map;
  }, [inboxData]);

  // Flattest of the four sub-views — no headers, no stacks, so every row is
  // the same 'task' zone kind, sort-position only. Built off the filtered set
  // (#1798), matching listItems' own filtered-not-raw drop zones on Today.
  const unscheduledZoneByKey = useMemo(() => {
    const map = new Map<string, DropZone>();
    unscheduledTasks.forEach(task => {
      map.set(task.id, { kind: 'task', key: task.id, category: null });
    });
    return map;
  }, [unscheduledTasks]);

  /**
   * Give the freshly created task the position it was dropped at.
   *
   * Deliberately the same placement pass a finished row drag runs: splicing the
   * new row into the list at the drop point and handing the result to
   * resolveDrop means the category-from-nearest-header rule and the sortOrder
   * renumber are the ones already in use, not a second implementation of them.
   */
  const placeCreatedTask = (task: Task, intent: Extract<FabDropIntent, { kind: 'insert' }>) => {
    // The category the sheet actually committed wins: changing it there means
    // the row belongs in that section, wherever the button happened to land.
    if ((task.category ?? null) !== intent.category) return;
    const anchor = draggableData.findIndex(item => listItemKey(item) === intent.anchorKey);
    if (anchor < 0) return;

    const spliced = [...draggableData];
    spliced.splice(intent.before ? anchor : anchor + 1, 0, { type: 'task', task });
    const dropped = withoutContextRows(spliced);
    const { taskOrders, categoryUpdates, groupUpdates, settled } = resolveDrop(dropped, {
      isUpcoming: id => upcomingTaskIds.has(id),
      showUpcoming,
      categoryOrder: allCategories,
    });
    setDraggableData(settleWithContext(settled));
    groupUpdates.forEach(u => {
      updateGroup(u.id, { category: u.category, sortOrder: u.sortOrder });
      applyGroupCategory(u.id, u.category);
    });
    // No "this task or this and future occurrences?" prompt, unlike the drag
    // path: a task created a moment ago has no other occurrences to apply to.
    reorderWithCategoryUpdates(taskOrders, categoryUpdates);
  };

  /**
   * Later's counterpart to placeCreatedTask — splice the new row into the
   * flattened day/segment list at the drop point and hand the whole thing to
   * reorderListedTasks, the same commit a finished row drag runs (see the
   * ReorderableList's own onReorder just below).
   */
  const placeCreatedLaterTask = (task: Task, intent: Extract<FabDropIntent, { kind: 'insert' }>) => {
    // The date the sheet actually committed wins, same rule as Today's
    // category check — a date changed in the sheet means the task belongs
    // wherever that lands it, not where the button was dropped.
    if (!intent.schedule || (task.dueDate ?? null) !== intent.schedule.dueDate) return;
    const anchor = laterDraggableData.findIndex(item => item.key === intent.anchorKey);
    if (anchor < 0) return;

    const spliced = [...laterDraggableData];
    spliced.splice(intent.before ? anchor : anchor + 1, 0, { type: 'task', task, key: task.id });
    setLaterDraggableData(spliced);
    reorderListedTasks(laterTaskOrder(spliced));
  };

  /**
   * Persists an order for the rows a list shows, laid into the slots those rows
   * already hold (`slotUpdates`) so everything not shown keeps its place. Even
   * the whole lens is a slice: `Task.sortOrder` is one space shared with Today
   * and every project's page, and renumbering Later from 1 gave a deferred
   * project step a low number, moving it to the top of its project.
   */
  const reorderListedTasks = (orderedIds: string[]) => {
    const listed = new Set(orderedIds);
    const updates = slotUpdates(allTasks.filter(t => listed.has(t.id)), orderedIds);
    if (updates.length > 0) reorderWithCategoryUpdates(updates, []);
  };

  /** Shared by Inbox and Unscheduled: splice the new task's id into a flat id
   * order and hand it to reorderListedTasks — no categories, no stacks, nothing
   * resolveDrop's machinery is for. */
  const placeCreatedInFlatOrder = (ids: string[], anchorId: string, taskId: string, before: boolean) => {
    const anchor = ids.indexOf(anchorId);
    if (anchor < 0) return;
    const spliced = [...ids];
    spliced.splice(before ? anchor : anchor + 1, 0, taskId);
    reorderListedTasks(spliced);
  };

  const placeCreatedInboxTask = (task: Task, intent: Extract<FabDropIntent, { kind: 'insert' }>) => {
    const ids = inboxData.flatMap(item =>
      item.type === 'group' ? item.children.map(c => c.id) : item.type === 'task' ? [item.task.id] : [],
    );
    placeCreatedInFlatOrder(ids, intent.anchorKey, task.id, intent.before);
  };

  const placeCreatedUnscheduledTask = (task: Task, intent: Extract<FabDropIntent, { kind: 'insert' }>) => {
    placeCreatedInFlatOrder(unscheduledTasks.map(t => t.id), intent.anchorKey, task.id, intent.before);
  };

  const openQuickAddForDrop = (intent: FabDropIntent) => {
    // Dropped back on the button: the drag is the whole of what happened, so
    // no sheet, and nothing left armed for the next tap (see closeQuickAdd).
    if (intent.kind === 'cancel') {
      pendingDropRef.current = null;
      haptics.tap();
      return;
    }
    pendingDropRef.current = intent;
    switch (intent.kind) {
      case 'joinGroup':
        // Inheriting the stack's category matches what joining one by dragging
        // an existing task does (addExistingToGroup).
        setQuickAddSeed({ groupId: intent.groupId, category: intent.category });
        setQuickAddSeedLabel(intent.groupTitle.trim() || 'Stack');
        break;
      case 'pin':
        setQuickAddSeed({ pinned: true });
        setQuickAddSeedLabel('Pinned');
        break;
      case 'insert':
        if (intent.schedule) {
          // A Later day/time section — seeds the same fields the row's own
          // reschedule action writes (see ScheduleInfo).
          setQuickAddSeed({
            dueDate: intent.schedule.dueDate,
            timeSegments: intent.schedule.timeSegments as TimeOfDay[],
            windowStart: intent.schedule.windowStart,
            windowEnd: intent.schedule.windowEnd,
          });
          setQuickAddSeedLabel(intent.schedule.label);
        } else {
          setQuickAddSeed({ category: intent.category });
          setQuickAddSeedLabel(
            intent.category ? categoryLabel(intent.category, categories) : 'This spot',
          );
        }
        break;
      case 'plain':
        setQuickAddSeed(undefined);
        setQuickAddSeedLabel(null);
        break;
    }
    setQuickAddVisible(true);
  };

  // Rebuilt each render so it closes over fresh state; the button reads it
  // through a ref, and its responder is built once regardless.
  const fabDrag: FabDragHandlers = {
    onStart: () => {
      setExpandedTaskId(null);
      dropZonesRef.current?.begin();
    },
    // The x picks the column on the board (`zoneAtY`), and changes nothing in one column.
    onMove: (pageY, home, pageX) => dropZonesRef.current?.moveTo(pageY, home, pageX),
    onEnd: (pageY, home, pageX) => {
      // end()/cancel() publish a null intent themselves, which is what clears
      // the label and any lit stack.
      openQuickAddForDrop(dropZonesRef.current?.end(pageY, home, pageX) ?? { kind: 'plain' });
    },
    onCancel: () => {
      dropZonesRef.current?.cancel();
    },
  };

  // Set while a group header's drag() is in flight — lets the group's own
  // children collapse for the duration of the drag (rendered check further
  // down) without touching the rest of the category. Cleared in the outer
  // ReorderableList's onDragEnd.
  const [draggingGroupId, setDraggingGroupId] = useState<string | null>(null);
  // A stack's children are reordered by a nested SortableList, whose responder
  // sits *inside* this screen's list rather than around it — so the list has to
  // be told to stop scrolling for the drag to survive the first finger move
  // (see SortableList's onDragStateChange). Keyed by group id, not a plain
  // bool, so only the tray actually being dragged in gets lifted above its
  // siblings below — see the list's `rowElevated`.
  const [draggingStackChildGroupId, setDraggingStackChildGroupId] = useState<string | null>(null);
  // Same deal for the pinned block's own SortableList, which sits in the list's
  // header — inside the scroll view, so the scroll has to stand down for it too.
  const [draggingPin, setDraggingPin] = useState(false);
  // Same deal one level down: a drag of the inline subtask list inside an
  // expanded row (see TaskItem.onSubtaskDragStateChange).
  const [draggingSubtask, setDraggingSubtask] = useState(false);
  // And for a project band's SortableList, which is in the header too.
  const [draggingBand, setDraggingBand] = useState(false);
  // Project bands folded away, by project id. Session-only, like
  // pinnedGroupOpen: a band only exists on the days its project has something
  // on, and opening Today to a trip folded shut from last week would hide the
  // one thing the band is there to show.
  const [collapsedBands, setCollapsedBands] = useState<ReadonlySet<string>>(() => new Set());

  // Each of the three above already resets on its own gesture's release *and*
  // termination (SortableList, PaintSelection's own AppState backstop is the
  // model this follows) — but a touch cannot survive the app backgrounding,
  // so any drag still marked live when the app returns to the foreground is
  // stale by definition, whether or not the responder that owned it heard
  // about the cancellation in time. Left stuck true, any of these disables
  // the Today list's scrolling for the rest of the session (see its
  // `scrollEnabled`), with reopening the app the only way out — the same
  // shape as #2811. This is a backstop, not the primary reset.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        dropZonesRef.current?.cancel();
        setDraggingStackChildGroupId(null);
        setDraggingPin(false);
        setDraggingSubtask(false);
        setDraggingBand(false);
      }
    });
    return () => subscription.remove();
  }, []);
  // The group whose long-press is currently calling drag(), handed to
  // onDragBegin so the state above is only ever set once the list has
  // actually taken the drag.
  //
  // Setting it here directly (as this used to) strands it: startDrag no-ops
  // when a drag is already active — most easily hit by long-pressing a stack
  // during the ~160ms drop animation of the previous drag — and then neither
  // onDragBegin nor onDragEnd ever fires, so nothing clears it. A stranded id
  // hides that stack's children for the rest of the session while the header
  // keeps reading expanded (the chevron follows group.collapsed, which is
  // still false), so collapsing and expanding again appears to lose the
  // tasks.
  const pendingGroupDragRef = useRef<string | null>(null);
  const startGroupDrag = useCallback((groupId: string, drag: () => void) => {
    pendingGroupDragRef.current = groupId;
    drag();
    pendingGroupDragRef.current = null;
  }, []);

  // The wrapper above, cached per stack — the same thing ReorderableList's own
  // `dragHandlerFor` does for its rows, and for the same reason one level up:
  // TaskGroupHeader is memoized, and building this inline in the render map
  // handed every header a fresh function identity on every render of the list,
  // which is enough on its own to defeat the memo. The row's `drag` is already
  // stable per key, so the cache only has to notice the rare case where it
  // isn't (a stack that changed slot) and rebuild that one entry.
  const groupDragWrappersRef = useRef(new Map<string, { drag: () => void; wrapped: () => void }>());
  const groupDragHandlerFor = (groupId: string, drag: () => void) => {
    const cached = groupDragWrappersRef.current.get(groupId);
    if (cached && cached.drag === drag) return cached.wrapped;
    const wrapped = () => startGroupDrag(groupId, drag);
    groupDragWrappersRef.current.set(groupId, { drag, wrapped });
    return wrapped;
  };

  // Tracks a "drag onto a group to join it" gesture while a plain loose task
  // is being dragged: set from onDragMove below whenever the dragged card
  // sits over a group — header or children — and cleared the moment it isn't.
  // Read once at drop time in onDragEnd.
  //
  // The highlight and the list's freeze don't go through screen state: as
  // state, every crossing re-rendered all of Today mid-drag. The stack (or the
  // Pinned block, below) reads dropTargetChannel and the list is told through
  // dropCapture, so a crossing repaints only the target it lit. See
  // DropTargetChannel.
  const joinGroupIntentRef = useRef<string | null>(null);
  const dropTargetChannel = useDropTargetChannel();
  // Whether a pill tap is waiting on its list (see ViewSwitchVeil).
  const viewSwitchChannel = useDropTargetChannel();
  const dropCapture = useRef<DropCapture>(null);
  // Task the drop just handed to a group (set in onDragEnd, which runs before
  // onReorder), so the placement pass below leaves it alone — it belongs to
  // the group now, not to whatever slot it was let go over.
  const joinedTaskIdRef = useRef<string | null>(null);

  // Same shape as joinGroupIntentRef/joinedTaskIdRef above, for dragging a
  // task onto the Pinned Tasks block instead of into a group. `overHeader`
  // reports the card sitting over ReorderableList's ListHeaderComponent —
  // here, the pinned block — so there's no group id to track, just whether
  // the drop is currently aimed there.
  const pinIntentRef = useRef(false);
  const pinnedTaskIdRef = useRef<string | null>(null);
  // Index (within draggableData) of the row currently being dragged in the
  // main list — kept up to date from dragRange (called every hover update)
  // so onDragMove can tell which row is in flight without ReorderableList
  // needing to expose that itself.
  const activeDragIndexRef = useRef<number | null>(null);

  // Keyed by parent id, carrying the done tally alongside the rows so the
  // per-row `subs.filter(t => t.completed).length` that used to run on every
  // render of every row happens once per parent per change instead.
  // A parent whose subtasks didn't change keeps last time's entry, so its
  // memoized row isn't handed a fresh array on every write.
  const subtaskItemsPrev = useRef<Map<string, Task[]> | null>(null);
  const subtaskEntriesPrev = useRef<Map<string, SubtaskEntry> | null>(null);
  const subtasksByParent = useMemo(() => {
    const items = new Map<string, Task[]>();
    for (const t of allTasks) {
      if (!t.parentId) continue;
      const list = items.get(t.parentId);
      if (list) list.push(t);
      else items.set(t.parentId, [t]);
    }
    subtaskItemsPrev.current = reuseUnchangedLists(subtaskItemsPrev.current, items);
    const map = new Map<string, SubtaskEntry>();
    for (const [parentId, list] of subtaskItemsPrev.current) {
      const prev = subtaskEntriesPrev.current?.get(parentId);
      map.set(parentId, prev && prev.items === list ? prev : { items: list, doneCount: list.filter(t => t.completed).length });
    }
    return (subtaskEntriesPrev.current = map);
  }, [allTasks]);

  // Swiping a stack header left drops into bulk editing with the whole stack
  // already selected, so "reschedule these five things" is one gesture plus
  // one picker rather than five swipes.
  //
  // Roster, not children: a completed occurrence keeps its groupId forever and
  // so does the row that replaces it, so groupChildrenOf grows by one per
  // completion. groupRosterOf collapses those back to one entry per series
  // (see the Stacks note in CLAUDE.md). Live members only — selecting finished
  // history would put it in reach of the bulk bar's delete.
  // Id-bound like handleRowPress/handleRowEdit above, and for the same
  // reason: TaskGroupHeader takes the group's own id back rather than a
  // closure capturing it, so this one useCallback serves every stack header
  // instead of a fresh arrow per group per render.
  const handleGroupSwipeSelect = useCallback((groupId: string) => {
    const ids = groupRosterOf(groupId).filter(t => !t.completed).map(t => t.id);
    if (ids.length === 0) return;
    setExpandedTaskId(null);
    enterSelectionMode(ids);
  }, [groupRosterOf, enterSelectionMode]);

  const handleGroupComplete = useCallback((groupId: string, onlyIds?: string[]) => {
    // A stack's cascade is a bulk completion like any other, so it gets the
    // same question. skipIds is what keeps the members being asked about out
    // of the cascade until they've been answered.
    const roster = useTaskStore.getState().groupRosterOf(groupId);
    // Today's work only (see stackCompletionScope); the rest goes in
    // completeGroup's skip list beside whatever the answer prompt skips.
    const { ids, skip } = stackCompletionScope(roster.filter(t => !t.completed), onlyIds);
    requestComplete({
      ids,
      complete: skipIds => completeGroup(groupId, { skipIds: [...skipIds, ...skip] }),
    });
  }, [completeGroup, requestComplete]);
  const handleGroupDefer = useCallback((groupId: string, date: Date) => deferGroup(groupId, date), [deferGroup]);
  // Id-bound like the rest, and here it earns it twice over: TaskGroupHeader
  // is memoized, so a fresh arrow per group per render would defeat that
  // outright — and the one thing a stack header must not do is re-commit
  // while its own collapse is animating (see AnimatedCollapsible).
  //
  // No animateLayout(): AnimatedCollapsible already owns a smooth
  // Reanimated-driven height transition for this row, and stacking a
  // LayoutAnimation on the same commit fights it — LayoutAnimation grabs the
  // view's current committed frame to animate from, which can race the
  // in-progress Reanimated value and leave the row frozen at zero height
  // until something else (a remount) forces a fresh layout. Inbox's copy of
  // this handler called it for a while, which is most of why an Inbox stack
  // read worse than a Today one.
  //
  // Clearing draggingGroupId doubles as the recovery path if a header drag
  // ever ends without onDragEnd: a tap landing here means no drag is in
  // flight, and without it the stack would stay bodiless no matter how many
  // times it's collapsed and expanded. A no-op on the surfaces that can't
  // drag a header.
  //
  // Dismissing the spotlight first is why the tap can't fall through to the
  // collapse: a stack header is a big target sitting right beside a
  // spotlighted row, and tapping the dimmed-out page around that row means
  // "put it back", not "and also fold this stack away". Later Today's own
  // copy of this handler was the one that missed the guard, so a stack down
  // there collapsed under a tap the other four read as a dismissal.
  const handleGroupToggleCollapse = useCallback((groupId: string) => {
    if (expandedTaskIdRef.current !== null) { setExpandedTaskId(null); return; }
    haptics.tap();
    setDraggingGroupId(null);
    const group = useTaskGroupStore.getState().getGroupById(groupId);
    if (!group) return;
    // A pinned copy still following this flag keeps the state it has now,
    // rather than opening along with this tray (see pinnedGroupOpen).
    const pinnedMembers = useTaskStore.getState().tasks
      .filter(t => t.pinned && t.groupId === groupId && !t.completed);
    if (pinnedMembers.length > 0) {
      const copyOpen = pinnedCopyStartsOpen(group, pinnedMembers);
      setPinnedGroupOpen(prev => (prev.has(groupId) ? prev : new Map(prev).set(groupId, copyOpen)));
    }
    setGroupCollapsed(groupId, !group.collapsed);
  }, [setGroupCollapsed]);
  // The pinned copy's own toggle: session state only, never `group.collapsed`,
  // so the stack's tray down in its category stays exactly as it was.
  const handlePinnedGroupToggleCollapse = useCallback((groupId: string) => {
    if (expandedTaskIdRef.current !== null) { setExpandedTaskId(null); return; }
    haptics.tap();
    setDraggingGroupId(null);
    const group = useTaskGroupStore.getState().getGroupById(groupId);
    if (!group) return;
    const pinnedMembers = useTaskStore.getState().tasks
      .filter(t => t.pinned && t.groupId === groupId && !t.completed);
    const startsOpen = pinnedCopyStartsOpen(group, pinnedMembers);
    setPinnedGroupOpen(prev => new Map(prev).set(groupId, !(prev.get(groupId) ?? startsOpen)));
  }, []);
  const handleGroupPin = useCallback((groupId: string) => { animateLayout(); pinGroup(groupId); }, [pinGroup]);
  const handleGroupPressEdit = useCallback((groupId: string) => {
    const group = useTaskGroupStore.getState().getGroupById(groupId);
    if (!group) return;
    setEditingGroup(group);
    setGroupEditorVisible(true);
  }, []);

  const handleGroupOpen = useCallback((groupId: string) => {
    (navigation as any).navigate('StackDetail', { groupId });
  }, [navigation]);

  // The TaskGroupHeader callbacks below are identical across every place a
  // stack header renders (main list, Later Today, Inbox) — only
  // onToggleCollapse differs per site, so it stays out of this helper. Each
  // is one of the stable, id-bound handlers above, so spreading this object
  // (itself recreated every render) still hands TaskGroupHeader the same
  // four function identities call to call.
  const groupHeaderProps = {
    onComplete: handleGroupComplete,
    onDefer: handleGroupDefer,
    onSwipeSelect: handleGroupSwipeSelect,
    onPressEdit: handleGroupPressEdit,
    onPressOpen: handleGroupOpen,
    onPressPin: handleGroupPin,
  };

  // Shared by the plain 'task' row case and a group's expanded children —
  // group children are full TaskItem rows with every normal capability
  // (checkbox, swipe actions, timer, expand-for-notes, individual skip). A
  // group child's drag is driven by the nested SortableList in the 'group'
  // render branch below (reorder within the group / drag out to remove),
  // entirely separate from the outer ReorderableList's own drag machinery.
  // ==== row renderers ====
  const renderTaskRow = (
    task: Task,
    opts?: {
      drag?: (e?: GestureResponderEvent) => void;
      isActive?: boolean;
      indented?: boolean;
      showCategory?: boolean;
      /**
       * Which *row* this is, when one task has more than one on screen. A
       * pinned task renders twice — once in the pinned block, once in its own
       * category section — and the two expand independently, so the spotlight
       * is keyed on the row rather than on the task. Defaults to the task's own
       * id, which is what every single-row caller wants and what expandedTaskId
       * has always held.
       */
      rowKey?: string;
      duplicateRow?: boolean;
      hidesWhenOnPace?: boolean;
    },
  ) => {
    const subs = subtasksByParent.get(task.id) ?? NO_SUBTASKS;
    const rowKey = opts?.rowKey ?? task.id;
    return (
      <TaskItem
        task={task}
        indented={opts?.indented}
        showCategory={opts?.showCategory}
        onOpenCategory={handleOpenCategory}
        duplicateRow={opts?.duplicateRow}
        compact={compactRows}
        // Unconditional, unlike showCategory: Today's sections *are* the
        // categories, so a category chip only earns its place on a row outside
        // them (the pinned section). Nothing on this screen says which project
        // a task came from, and a task dated here by a project nudge —
        // dripStalledProjects, which the user never saw run — is otherwise a
        // title with no explanation of where it came from.
        showProject
        onOpenProject={handleOpenProject}
        // Handed to the row rather than bound here in an arrow: a fresh arrow
        // per row per render defeats TaskItem's memo, and on this screen that
        // means every mounted row re-renders on every store write — including
        // the one a stack's own collapse toggle makes, in the frame its 250ms
        // height animation starts. Neither list virtualizes, so "every mounted
        // row" is every row Today has (see ReorderableList's dragHandlerFor,
        // which is the same fix on the other unstable prop).
        onPress={handleRowPress}
        rowKey={opts?.rowKey}
        expanded={expandedTaskId === rowKey}
        spotlightDisabled={expandedTaskId !== null && expandedTaskId !== rowKey && !selectionMode}
        onEdit={handleRowEdit}
        paneActive={paneEditingTaskId === task.id}
        subtaskCount={subs.items.length}
        subtaskDoneCount={subs.doneCount}
        subtasks={subs.items}
        onSubtaskDragStateChange={setDraggingSubtask}
        // Stable per row, from either list: both cache one `drag` callback per
        // row key for the life of that key (ReorderableList's dragHandlerFor,
        // and SortableList's, which is what a stack's children come through).
        // Neither caches anything about the PanResponder itself, so the
        // lifecycle their headers warn about is untouched.
        //
        // It is `undefined` throughout selection mode anyway, which is where
        // the expensive case lives — a paint drag mutates the selection on
        // every frame, and with the memo only the rows whose `selected`
        // flipped re-render.
        //
        // A Later Today row can't be dragged in the main list (it has no slot
        // in the category ordering), but its pinned copy can: the block orders
        // by pinnedOrder, a number space of its own, so the copy passes
        // `duplicateRow` and keeps its handle.
        drag={
          selectionMode || !opts?.drag || (upcomingTaskIds.has(task.id) && !opts.duplicateRow)
            ? undefined
            : opts.drag
        }
        isActive={opts?.isActive}
        selectionMode={selectionMode}
        selected={selectedIds.has(task.id)}
        onSelect={toggleSelection}
        onSwipeSelect={handleRowSwipeSelect}
        highlighted={task.id === flashTaskId}
        autoComplete={autoCompletingIds.has(task.id)}
        claimAutoComplete={claimAutoComplete}
        // This list is `filtered`, i.e. visibleTasks — a row leaves it the
        // moment it stops being visible, which is what logging a unit does to
        // a daily target that's back on pace. The pinned block passes false:
        // pinnedTasks doesn't filter on visibility, so its copy stays whether
        // or not the task is due, and a row that isn't going anywhere
        // shouldn't play itself out.
        hidesWhenOnPace={opts?.hidesWhenOnPace ?? true}
        onApplyImport={handleApplyImport}
        onDismissImport={handleDismissImport}
      />
    );
  };

  const renderListItem = ({ item, drag, isActive }: { item: ListItem; drag?: () => void; isActive?: boolean }) => {
    // Headers sit in the same elevated list as task rows, above the spotlight
    // overlay, so each one draws its own scrim to dim in step with the rows.
    if (item.type === 'header') {
      // (Tapping it while a task is expanded still collapses the spotlight,
      // via the list wrapper's onTouchEnd.)
      const isCategory = item.label !== LATER_TODAY_LABEL;
      const sectionIds = sectionTaskIds.get(item.label) ?? NO_SECTION_TASKS;
      const categoryTasks = isCategory ? sectionTasksByCategory.get(item.label) ?? NO_GROUP_CHILDREN : NO_GROUP_CHILDREN;
      const allPinned = categoryTasks.length > 0 && categoryTasks.every(t => t.pinned);
      return (
        <CompletionCollapse taskIds={sectionIds}>
          <SectionHeader
            label={isCategory ? categoryLabel(item.label, categories) : item.label}
            styles={styles}
            colors={colors}
            collapsed={isCategory ? collapsedCategories.has(item.label) : undefined}
            onToggle={isCategory ? () => toggleCategoryCollapse(item.label) : undefined}
            // A section holding only context rows (Calendar Events) has no task
            // to pin, so it offers no pin at all rather than one that does nothing.
            onPin={isCategory && categoryTasks.length > 0 ? () => handlePinCategory(item.label) : undefined}
            allPinned={isCategory ? allPinned : undefined}
            count={isCategory ? sectionDisplayCounts.get(item.label) ?? 0 : undefined}
            summary={isCategory ? contextSummaries.get(item.label) : undefined}
          />
        </CompletionCollapse>
      );
    }
    if (item.type === 'group') {
      const group = liveGroup(item.group);
      const allChildren = childrenByGroupId.get(group.id) ?? NO_GROUP_CHILDREN;
      return (
        <GroupDropTargetRow
          channel={fabIntentChannel}
          groupId={group.id}
          dragTarget={dropTargetChannel}
        >
          {/* The tray leaves in the same motion as its last rows, instead of
              waiting out the rest of the completion hold after they fold away.
              Its ids are the visible children only, so it never collapses
              while any member is still live. */}
          <CompletionCollapse taskIds={item.children.map(c => c.id)}>
          <TaskGroupTray collapsed={group.collapsed}>
            <TaskGroupHeader
              selectionMode={selectionMode}
              group={group}
              allChildren={allChildren}
              filtered={groupTallyFiltered}
              pinned={groupPinInfo.get(group.id)?.pinned ?? false}
              pinDisabled={!(groupPinInfo.get(group.id)?.pinnable ?? false)}
              onToggleCollapse={handleGroupToggleCollapse}
              {...groupHeaderProps}
              onDrag={!selectionMode && drag ? groupDragHandlerFor(group.id, drag) : undefined}
            />
            <TaskGroupBody
              expanded={!group.collapsed && draggingGroupId !== group.id}
              hasChildren={item.children.length > 0}
              // Lets the dragged child's floating card cross the tray's edge
              // on its way out of the stack instead of being clipped there.
              dragging={draggingStackChildGroupId === group.id}
            >
              <SortableList
                data={item.children}
                onReorder={reordered => reorderGroupChildren(group.id, reordered.map(t => t.id))}
                onDragOut={task => removeFromGroup(task.id)}
                onDragStateChange={dragging => setDraggingStackChildGroupId(dragging ? group.id : null)}
                // The same drop slot the main list leaves behind — a stack's
                // rows are the main list's rows, so the gap should read the same.
                placeholderStyle={styles.stackDropSlot}
                autoscroll={pinnedAndStackAutoscroll}
                renderItem={(child, _displayIndex, childDrag, childIsActive) => (
                  <React.Fragment key={child.id}>
                    {renderTaskRow(child, {
                      indented: true,
                      isActive: childIsActive,
                      drag: selectionMode ? undefined : childDrag,
                    })}
                  </React.Fragment>
                )}
              />
            </TaskGroupBody>
          </TaskGroupTray>
          </CompletionCollapse>
        </GroupDropTargetRow>
      );
    }

    // Never handed `drag`: the app doesn't own these rows, so there is no
    // order to commit and nothing for resolveDrop to place. Same as a section
    // header, which is also in this data and also static.
    if (item.type === 'context') {
      const openContextRow = item.row.placeholder ? undefined
        : item.row.kind === 'event' ? () => {
              const moved = item.row.id.startsWith('moved-')
                ? movedEvents.find(m => `moved-${eventTaskKey(m.event)}` === item.row.id)
                : undefined;
              setEventsSheetFor(moved?.event ?? null);
              setEventsSheetVisible(true);
            }
            : openMealPlan;
      // While a task is focused, a tap anywhere else only unfocuses it, so a
      // context row must not open its sheet (or the meal plan) on that tap.
      const onContextPress = openContextRow && (() => {
        if (expandedTaskId !== null) { setExpandedTaskId(null); return; }
        openContextRow();
      });
      return (
        <DayContextRow
          row={item.row}
          onPress={onContextPress}
          cardPosition={contextPositions.get(item.row.id)}
          onDirections={
            item.row.kind === 'event' && item.row.location
              ? () => { void openEventDirections(item.row.sourceId, item.row.location); }
              : undefined
          }
          onJoinCall={
            item.row.kind === 'event' && item.row.videoCallStart
              ? () => { void openEventJoinLink(item.row.sourceId, item.row.videoCallStart!); }
              : undefined
          }
          onMarkCooked={
            item.row.kind === 'meal'
              ? () => handleMarkMealCooked(item.row.sourceId, item.row.title)
              : undefined
          }
        />
      );
    }

    return renderTaskRow(item.task, { drag, isActive });
  };

  // Every row doubles as a target for the add button being dragged in. The
  // wrapper only measures — it adds no styling and claims no touches — so a row
  // behaves exactly as it did without one.
  const renderItem = (info: { item: ListItem; drag?: () => void; isActive?: boolean }) => {
    const content = renderListItem(info);
    if (content === null) return null;
    // ReorderableList re-renders the dragged row into its floating overlay;
    // that copy must not claim the real row's slot in the registry.
    const zone = info.isActive ? null : zoneByKey.get(listItemKey(info.item)) ?? null;
    return <FabDropZone zone={zone}>{content}</FabDropZone>;
  };

  // Revealed vacation-hidden tasks are peek-only: no drag, but they can still
  // be swiped into selection like any other row so they don't lose delete
  // capability now that per-row swipe-delete is gone.
  const renderHiddenTask = (task: Task, opts?: { indented?: boolean }) => {
    const subs = subtasksByParent.get(task.id) ?? NO_SUBTASKS;
    return (
      <TaskItem
        task={task}
        indented={opts?.indented}
        showCategory
        onOpenCategory={handleOpenCategory}
        showProject
        onOpenProject={handleOpenProject}
        onPress={handleRowPress}
        expanded={expandedTaskId === task.id}
        spotlightDisabled={expandedTaskId !== null && expandedTaskId !== task.id && !selectionMode}
        onEdit={handleRowEdit}
        paneActive={paneEditingTaskId === task.id}
        subtaskCount={subs.items.length}
        subtaskDoneCount={subs.doneCount}
        subtasks={subs.items}
        onSubtaskDragStateChange={setDraggingSubtask}
        selectionMode={selectionMode}
        selected={selectedIds.has(task.id)}
        onSelect={toggleSelection}
        onSwipeSelect={handleRowSwipeSelect}
        onApplyImport={handleApplyImport}
        onDismissImport={handleDismissImport}
      />
    );
  };

  // Group header + children for a stack rendered inside the "Later Today"
  // reveal — mirrors renderItem's 'group' branch, including indenting
  // children under the header, but children use renderHiddenTask (no drag,
  // since Later Today rows are peek-only). The badge's "N/M" tally uses only
  // this group's later-today children (dueTodayOverride) rather than
  // TaskGroupHeader's default isRelevantToGroupToday filter, since those
  // children aren't currently visible yet and would otherwise never count.
  const renderLaterGroup = (structuralGroup: TaskGroup, children: Task[]) => {
    const group = liveGroup(structuralGroup);
    const allChildren = childrenByGroupId.get(group.id) ?? NO_GROUP_CHILDREN;
    return (
      <TaskGroupTray collapsed={group.collapsed}>
        <TaskGroupHeader
          selectionMode={selectionMode}
          group={group}
          allChildren={allChildren}
          dueTodayOverride={children}
          pinned={groupPinInfo.get(group.id)?.pinned ?? false}
          pinDisabled={!(groupPinInfo.get(group.id)?.pinnable ?? false)}
          onToggleCollapse={handleGroupToggleCollapse}
          {...groupHeaderProps}
        />
        <TaskGroupBody expanded={!group.collapsed} hasChildren={children.length > 0}>
          {children.map(child => (
            <React.Fragment key={child.id}>{renderHiddenTask(child, { indented: true })}</React.Fragment>
          ))}
        </TaskGroupBody>
      </TaskGroupTray>
    );
  };

  // An Inbox row. Deliberately plainer than renderTaskRow: no category or
  // project chip and no "today" label, because an Inbox task has none of
  // that by definition (see isInboxTask), and no drag, since the Inbox list
  // doesn't reorder. Shared by the loose rows and a stack's children.
  const renderInboxTask = (task: Task, opts?: { indented?: boolean }) => {
    const subs = subtasksByParent.get(task.id) ?? NO_SUBTASKS;
    return (
      <TaskItem
        task={task}
        indented={opts?.indented}
        onPress={handleRowPress}
        expanded={expandedTaskId === task.id}
        spotlightDisabled={expandedTaskId !== null && expandedTaskId !== task.id && !selectionMode}
        onEdit={handleRowEdit}
        paneActive={paneEditingTaskId === task.id}
        subtaskCount={subs.items.length}
        subtaskDoneCount={subs.doneCount}
        subtasks={subs.items}
        onSubtaskDragStateChange={setDraggingSubtask}
        selectionMode={selectionMode}
        selected={selectedIds.has(task.id)}
        onSelect={toggleSelection}
        onSwipeSelect={handleRowSwipeSelect}
        highlighted={task.id === flashTaskId}
        onApplyImport={handleApplyImport}
        onDismissImport={handleDismissImport}
      />
    );
  };

  // Group header + children for a stack rendered in the Inbox — mirrors
  // renderLaterGroup, minus the drag (the Inbox list doesn't reorder). No
  // dueTodayOverride here, unlike Later Today: these children are undated,
  // so the honest "N/M today" tally is the one TaskGroupHeader computes from
  // the full roster — 0 for an all-Inbox stack, which hides the badge, and
  // the real count for a stack that also has members due today.
  const renderInboxGroup = (structuralGroup: TaskGroup, children: Task[]) => {
    const group = liveGroup(structuralGroup);
    const allChildren = childrenByGroupId.get(group.id) ?? NO_GROUP_CHILDREN;
    return (
      <CompletionCollapse taskIds={children.map(c => c.id)}>
      <TaskGroupTray collapsed={group.collapsed}>
        <TaskGroupHeader
          selectionMode={selectionMode}
          group={group}
          allChildren={allChildren}
          pinned={groupPinInfo.get(group.id)?.pinned ?? false}
          pinDisabled={!(groupPinInfo.get(group.id)?.pinnable ?? false)}
          onToggleCollapse={handleGroupToggleCollapse}
          {...groupHeaderProps}
        />
        <TaskGroupBody expanded={!group.collapsed} hasChildren={children.length > 0}>
          {children.map(child => (
            <React.Fragment key={child.id}>{renderInboxTask(child, { indented: true })}</React.Fragment>
          ))}
        </TaskGroupBody>
      </TaskGroupTray>
      </CompletionCollapse>
    );
  };

  /**
   * One row the pinned block's own SortableList can hand back and forth: a
   * loose pinned task, or a stack that has at least one pinned member. Built
   * fresh from pinnedTasks below rather than stored anywhere — pinnedTasks
   * stays the flat, ungrouped list every other reader (focus sessions, the
   * suggested-pins count) already depends on.
   */
  type PinnedListItem =
    | { id: string; type: 'task'; task: Task }
    | { id: string; type: 'group'; group: TaskGroup; children: Task[] };

  // Clusters pinnedTasks by groupId without changing pinnedTasks itself. A
  // stack's header lands at the position of its first (lowest pinnedOrder)
  // pinned member; later members are folded into that same entry instead of
  // rendering a second time. Only the tasks that are actually pinned show
  // under the header (a member due today but not itself pinned stays out of
  // the block entirely) — same rule an individual pinned task already
  // follows for its own single row.
  const pinnedItems = useMemo(() => {
    const groupById = new Map(taskGroups.map(g => [g.id, g] as const));
    const childrenByGroup = new Map<string, Task[]>();
    for (const t of pinnedTasks) {
      if (!t.groupId || !groupById.has(t.groupId)) continue;
      const list = childrenByGroup.get(t.groupId);
      if (list) list.push(t);
      else childrenByGroup.set(t.groupId, [t]);
    }
    // A stack's pinned members read in the stack's own order, so a drag
    // inside the block (reorderGroupChildren) is what moves them.
    for (const list of childrenByGroup.values()) list.sort((a, b) => a.sortOrder - b.sortOrder);
    const seenGroups = new Set<string>();
    const items: PinnedListItem[] = [];
    for (const t of pinnedTasks) {
      const group = t.groupId ? groupById.get(t.groupId) : undefined;
      if (!group) {
        items.push({ id: t.id, type: 'task', task: t });
        continue;
      }
      if (seenGroups.has(group.id)) continue;
      seenGroups.add(group.id);
      items.push({ id: group.id, type: 'group', group, children: childrenByGroup.get(group.id) ?? NO_GROUP_CHILDREN });
    }
    return items;
  }, [pinnedTasks, taskGroups]);

  // The block eases in and out instead of popping, so it has to outlive its
  // last pin by one collapse: `pinnedMounted` keeps it rendered, `pinnedShown`
  // is what AnimatedCollapsible animates toward, and the last non-empty items
  // are held so the collapsing block still has rows to draw. Opening mounts it
  // collapsed first and flips on the next frame, or it would appear at full
  // height with nothing to animate from.
  const pinnedOpen = pinnedItems.length > 0;
  const heldPinnedItems = useRef(pinnedItems);
  if (pinnedOpen) heldPinnedItems.current = pinnedItems;
  const shownPinnedItems = pinnedOpen ? pinnedItems : heldPinnedItems.current;
  const [pinnedMounted, setPinnedMounted] = useState(pinnedOpen);
  const [pinnedShown, setPinnedShown] = useState(pinnedOpen);
  useEffect(() => {
    if (pinnedOpen) {
      setPinnedMounted(true);
      const frame = requestAnimationFrame(() => setPinnedShown(true));
      return () => cancelAnimationFrame(frame);
    }
    setPinnedShown(false);
    const timer = setTimeout(() => {
      heldPinnedItems.current = NO_PINNED_ITEMS;
      setPinnedMounted(false);
    }, animation.duration.normal + 60);
    return () => clearTimeout(timer);
  }, [pinnedOpen]);

  // A dragged group item moves as one block (long-press its header). Its
  // members are reordered by their own nested list (renderPinnedGroup), which
  // writes the stack's order rather than this one.
  const reorderPinnedItems = (next: PinnedListItem[]) => {
    const ids = next.flatMap(item => (item.type === 'group' ? item.children.map(c => c.id) : [item.task.id]));
    reorderPinnedTasks(ids);
  };

  // A stack's header inside the pinned block. Deliberately plainer than the
  // main list's 'group' branch: its header drags the whole stack within the
  // pinned order (the block's own SortableList supplies `drag`), and there is
  // no GroupDropTargetRow (there's nothing here for a dragged task to join).
  // filtered is passed unconditionally: the "N/M done today" tally is
  // computed from the full roster, which would overstate what's actually
  // shown under a header rendering only its pinned members.
  const renderPinnedGroup = (structuralGroup: TaskGroup, children: Task[], drag?: () => void) => {
    const group = liveGroup(structuralGroup);
    const open = pinnedGroupOpen.get(group.id) ?? pinnedCopyStartsOpen(group, children);
    return (
    <CompletionCollapse taskIds={children.map(c => c.id)}>
    <TaskGroupTray collapsed={!open}>
      <TaskGroupHeader
        selectionMode={selectionMode}
        group={group}
        allChildren={children}
        filtered
        pinned={groupPinInfo.get(group.id)?.pinned ?? false}
        pinDisabled={!(groupPinInfo.get(group.id)?.pinnable ?? false)}
        expanded={open}
        onToggleCollapse={handlePinnedGroupToggleCollapse}
        {...groupHeaderProps}
        onDrag={!selectionMode ? drag : undefined}
      />
      <TaskGroupBody expanded={open} hasChildren={children.length > 0}>
        {/* The stack's own order, not pinnedOrder: a stack has one order, so
            a drag here reorders it on the main list too. No onDragOut, so a
            pin can't be dragged out of its stack from this block. Its drag
            state shares draggingPin, which switches Today's scroll off. */}
        <SortableList
          data={children}
          onReorder={reordered => reorderGroupChildren(group.id, reordered.map(t => t.id))}
          onDragStateChange={setDraggingPin}
          placeholderStyle={styles.stackDropSlot}
          autoscroll={pinnedAndStackAutoscroll}
          renderItem={(child, _displayIndex, childDrag, childIsActive) => (
            <React.Fragment key={child.id}>
              {renderTaskRow(child, {
                indented: true,
                isActive: childIsActive,
                drag: selectionMode ? undefined : childDrag,
                showCategory: true,
                rowKey: `pin-${child.id}`,
                duplicateRow: true,
                hidesWhenOnPace: false,
              })}
            </React.Fragment>
          )}
        />
      </TaskGroupBody>
    </TaskGroupTray>
    </CompletionCollapse>
    );
  };

  /**
   * The Pinned block — Today's list header, and deliberately NOT part of the
   * list's data.
   *
   * A pinned task keeps its ordinary row in its own category section; this is a
   * *second* row for it, which is what makes pinning additive. Nothing below
   * moves when you pin, so you can pin a run of tasks without the next one
   * jumping out from under your finger, and the delay that used to buy that
   * (see the note where the grace machinery was) is gone.
   *
   * It's the list's header rather than rows in the list because the two want
   * different drags. The section is hand-orderable within itself (pinnedOrder,
   * its own number space — dragging a pin must not drag the original's place in
   * Work), and a nested SortableList gives exactly that, clamped to the block,
   * with no change to resolveDrop's category-from-nearest-header rule. As rows,
   * a pinned row dragged into a category section would inherit that category,
   * and a task dragged up into the block would inherit no category at all.
   *
   * ReorderableList renders it inside its ScrollView, which is load-bearing —
   * see the ListHeaderComponent prop for what a header outside it would do to
   * the drag math.
   */
  // The block is wrapped in AnimatedCollapsible (see pinnedMounted above).
    // One zone for the whole block rather than one per row: the add button only
    // ever asks "did this land on the pinned section", and the answer doesn't
    // change per row. The rows aren't in `zoneByKey` at all now.
    //
    // The trailing spacer (outside the zone, so it isn't part of the drop
    // target) is what stops the block visually fusing with an uncategorized
    // task's row right below it — that section deliberately has no header
    // (see makeCategoryGroups), so without it the pinned block's last card and
    // the next task's card sit back to back with only the ordinary 2px
    // inter-row gap, reading as one section.
  const pinnedBlock = !pinnedMounted ? null : (
    <AnimatedCollapsible expanded={pinnedShown}>
    <>
    <ChannelDropTarget channel={dropTargetChannel} id={PINNED_DRAG_TARGET}>
    <FabDropZone zone={PINNED_DROP_ZONE}>
      <Pressable style={styles.focusSectionHeader} onPress={() => setExpandedTaskId(null)}>
        <View style={styles.focusSectionTitleRow}>
          <PinIcon filled size={13} color={colors.orangeText} />
          <Text style={styles.focusSectionTitle}>Pinned Tasks</Text>
        </View>
        <View style={styles.pinnedSectionActions}>
          <HoverTouchable
            activeOpacity={interaction.activeOpacity}
            onPress={() => {
              // Same first-tap-dismisses rule every header on this screen has.
              if (expandedTaskId !== null) {
                setExpandedTaskId(null);
                return;
              }
              haptics.tap();
              animateLayout();
              setOthersHidden(h => !h);
            }}
            hitSlop={8}
            accessibilityRole="switch"
            accessibilityState={{ checked: othersHidden }}
            accessibilityLabel={
              othersHidden ? 'Show everything else' : 'Hide everything but pinned tasks'
            }
          >
            <Ionicons
              name={othersHidden ? 'eye-off' : 'eye-outline'}
              size={iconSize.sm}
              color={othersHidden ? colors.orangeText : colors.textTertiary}
            />
          </HoverTouchable>
          {/* Gone during a bulk edit (same reasoning as Clear, right below)
              and while a session is already running — there's nothing to
              start. Opens the ordinary setup sheet seeded from this block
              instead of the suggester, so the window, plan preview and swap
              still apply; see FocusSetupSheet's pinnedSeed prop. The "…" menu's
              "Reach out to people" row is the same idea (reachOutSeed) — that
              one lives there rather than here because it has nothing to
              anchor a header button to; there's no pinned-tasks-style block
              a reach-out set renders inside. */}
          {!selectionMode && !focusSession && (
            <HoverTouchable
              activeOpacity={interaction.activeOpacity}
              onPress={() => {
                haptics.tap();
                setFocusFromReachOuts(false);
                setFocusFromPinned(true);
                setFocusSetupVisible(true);
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Start a focus session with pinned tasks"
            >
              <Ionicons name="hourglass-outline" size={iconSize.sm} color={colors.textSecondary} />
            </HoverTouchable>
          )}
          {/* Gone during a bulk edit. It unpins every task in one tap and has
              no undo, and it sits a thumb's width from the rows being tapped
              in a mode whose whole gesture is tapping rows — so the one
              control here that ignores the selection is also the most
              expensive thing to hit by accident. A confirm is the guard for
              that: unlike the eye (reversible by tapping again), unpinning
              everything can't be undone, so it's the one action here worth
              stopping to ask about. Unpinning has a home in selection mode
              already, and it's the right one: the bulk bar's Pin/Unpin, which
              acts on what was picked. */}
          {!selectionMode && (
            <TouchableOpacity
              activeOpacity={interaction.activeOpacity}
              // No confirm: clearAllPins puts an undo on the bar that pins the
              // block back as it was.
              onPress={() => {
                haptics.tap();
                animateLayout();
                clearAllPins();
              }}
              hitSlop={8}
              accessibilityRole="button"
            >
              <Text style={styles.clearText}>Clear</Text>
            </TouchableOpacity>
          )}
        </View>
        <SpotlightScrim />
      </Pressable>
      <SortableList<PinnedListItem>
        data={shownPinnedItems}
        onReorder={reorderPinnedItems}
        onDragStateChange={setDraggingPin}
        placeholderStyle={styles.stackDropSlot}
        autoscroll={pinnedAndStackAutoscroll}
        renderItem={(item, _displayIndex, drag, isActive) =>
          item.type === 'group'
            ? renderPinnedGroup(item.group, item.children, drag)
            : renderTaskRow(item.task, {
                drag,
                isActive,
                // The section sits above the category headers, so a row in it
                // has nothing around it to say where the task actually lives.
                showCategory: true,
                rowKey: `pin-${item.task.id}`,
                duplicateRow: true,
                // pinnedTasks ignores visibility, so this copy isn't going
                // anywhere when a quota goes back on pace — only the real row is.
                hidesWhenOnPace: false,
              })
        }
      />
    </FabDropZone>
    </ChannelDropTarget>
    <View style={styles.pinnedBlockFooter}>
      <SpotlightScrim />
    </View>
    </>
    </AnimatedCollapsible>
  );

  const toggleBandCollapsed = (projectId: string) => {
    // Same first-tap-dismisses rule every header on this screen has.
    if (expandedTaskId !== null) {
      setExpandedTaskId(null);
      return;
    }
    haptics.tap();
    animateLayout();
    setCollapsedBands(prev => {
      const next = new Set(prev);
      if (next.has(projectId)) next.delete(projectId);
      else next.add(projectId);
      return next;
    });
  };

  // A band's rows keyed for its SortableList, which reads an `id` off each.
  // Memoized with the bands so the list isn't handed a fresh array every render.
  type BandListItem = ProjectListItem & { id: string };
  const bandListItems = useMemo(
    () => new Map(projectBands.bands.map(band => [
      band.project.id,
      band.items.map((item): BandListItem => ({ ...item, id: item.type === 'group' ? item.group.id : item.task.id })),
    ])),
    [projectBands],
  );

  /**
   * The project bands: each project switched to "Group on Today", under its own
   * name, holding its stacks and loose tasks for the day (see
   * buildTodayProjectBands for which rows those are).
   *
   * In the list's header beside the pinned block rather than rows in its data,
   * for the pinned block's reason: a band is not a category, and resolveDrop
   * gives every row the category of the nearest header above it, so a band as
   * rows would recategorize anything dragged across it. Its own SortableList
   * reorders within the project instead (reorderProjectItems, the project
   * page's own drag), which is the order a band is drawn in. A stack inside it
   * is the main list's stack renderer, so its tray, its own child drag and
   * its swipes behave exactly as they do in a category section.
   *
   * Hidden with everything else by the pinned block's eye, since that hides
   * every row but the pins.
   */
  const projectBandsBlock = !restVisible || projectBands.bands.length === 0 ? null : (
    <>
      {projectBands.bands.map(band => {
        const collapsed = collapsedBands.has(band.project.id);
        const bandTaskIds = band.items.flatMap(item => (item.type === 'group' ? item.children.map(c => c.id) : [item.task.id]));
        return (
          <React.Fragment key={band.project.id}>
            <CompletionCollapse taskIds={bandTaskIds}>
              <View style={styles.categorySectionHeader}>
                <TouchableOpacity
                  style={styles.categorySectionToggle}
                  onPress={() => toggleBandCollapsed(band.project.id)}
                  activeOpacity={interaction.activeOpacity}
                  accessibilityRole="button"
                  accessibilityLabel={`${collapsed ? 'Expand' : 'Collapse'} ${band.project.title}`}
                >
                  <View style={styles.categorySectionHeaderLeft}>
                    <Ionicons name="folder-outline" size={13} color={colors.accentText} />
                    <Text style={styles.projectBandTitle} numberOfLines={1}>
                      {band.project.title}
                      {collapsed ? ` (${band.taskCount})` : ''}
                    </Text>
                    <RotatingChevron open={!collapsed} closed="forward" size={13} color={colors.textTertiary} />
                  </View>
                </TouchableOpacity>
                <HoverTouchable
                  onPress={() => {
                    if (expandedTaskId !== null) { setExpandedTaskId(null); return; }
                    handleOpenProject(band.project.id);
                  }}
                  activeOpacity={interaction.activeOpacity}
                  hitSlop={{ top: 10, bottom: 10, left: 12, right: 12 }}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${band.project.title}`}
                >
                  <Ionicons name="open-outline" size={iconSize.sm} color={colors.textTertiary} />
                </HoverTouchable>
                <SpotlightScrim />
              </View>
            </CompletionCollapse>
            {!collapsed && (
              <SortableList<BandListItem>
                data={bandListItems.get(band.project.id) ?? []}
                onReorder={next => reorderProjectItems(band.project.id, next.map(item => item.id))}
                onDragStateChange={setDraggingBand}
                placeholderStyle={styles.stackDropSlot}
                autoscroll={pinnedAndStackAutoscroll}
                renderItem={(item, _displayIndex, drag, isActive) =>
                  item.type === 'group'
                    ? renderListItem({ item: { type: 'group', group: item.group, children: item.children }, drag: selectionMode ? undefined : drag })
                    : renderTaskRow(item.task, { drag, isActive, showCategory: true })
                }
              />
            )}
          </React.Fragment>
        );
      })}
      <View style={styles.pinnedBlockFooter}>
        <SpotlightScrim />
      </View>
    </>
  );

  // Footer shared by every list variant: the vacation-hidden reveal (when any)
  // followed by the tap-to-dismiss spacer. `fixedWhenEmpty` keeps the empty
  // state centered by stopping the spacer from growing.
  const listFooter = (fixedWhenEmpty = false) => (
    <>
      {viewMode === 'today' && restVisible && (
        <LaterTodaySection
          sections={laterTodaySections}
          expanded={showUpcoming}
          onToggle={() => {
            haptics.tap();
            animateLayout();
            setExpandedTaskId(null);
            setShowUpcoming(v => !v);
          }}
          renderTask={renderHiddenTask}
          renderGroup={renderLaterGroup}
          styles={styles}
          colors={colors}
        />
      )}
      {viewMode === 'today' && (
        <HeldBackSection
          groups={heldBack}
          expanded={showHeldBack}
          onToggle={() => {
            haptics.tap();
            animateLayout();
            setExpandedTaskId(null);
            setShowHeldBack(v => !v);
          }}
          renderTask={renderHiddenTask}
          styles={styles}
          colors={colors}
        />
      )}
      <VacationHiddenSection
        tasks={vacationHiddenTasks}
        expanded={showHidden}
        onToggle={() => {
          haptics.tap();
          animateLayout();
          setExpandedTaskId(null);
          setShowHidden(v => !v);
        }}
        renderHiddenTask={renderHiddenTask}
        styles={styles}
        colors={colors}
      />
      <TouchableOpacity
        style={[styles.listFooter, fixedWhenEmpty && styles.listFooterFixed]}
        activeOpacity={1}
        onPress={() => setExpandedTaskId(null)}
      />
    </>
  );

  // What the day has actually finished, for the empty state's own line and for
  // the header's "done" figure below (see completedTodayLabel).
  //
  // Scoped by logical day rather than by calendar day: this used to ask
  // date-fns `isToday`, which drops the day's completions at midnight even
  // where dayResetTime says the day runs to 4am, so anyone with a late reset
  // watched "40m done" go back to nothing hours before their day was over.
  const completedToday = useMemo(
    () => completedOnDay(allTasks, getLogicalDayKey(new Date(), dayResetTime), dayResetTime),
    [allTasks, dayResetTime],
  );

  // Nothing to say when the list is empty only because the user just hid it —
  // "All clear" over a screen of pinned tasks would be flatly wrong, and the
  // eye that emptied it is right there to undo it.
  // A day whose every task went to a project band leaves the list's own data
  // empty with the bands still showing above it, which is not "All clear".
  const emptyComponent = !restVisible || projectBands.bands.length > 0 ? null : isEmptyDatabase ? (
    <EmptyState
      icon="rocket-outline"
      title="No tasks yet"
      subtitle="Add your first task."
      actionLabel="New task"
      onAction={() => setQuickAddVisible(true)}
      bottomOffset={tabBarHeight}
    />
  ) : (
    <EmptyState
      icon="checkmark-circle"
      art={<AllClearMark filtered={groupTallyFiltered} doneToday={completedToday.length} />}
      title="All clear"
      subtitle={describeAllClear({
        filtered: groupTallyFiltered,
        doneToday: completedToday.length,
      })}
      // A finished day is when "what next" comes up, and the answer the app
      // has is the projects' next steps. Not through a filter: that list was
      // emptied by the filter, not by finishing.
      actionLabel={!groupTallyFiltered && bulkMoveTargets.length > 0 ? 'Pull from projects' : undefined}
      onAction={!groupTallyFiltered && bulkMoveTargets.length > 0
        ? () => { setPullScopeProjectIds(undefined); setPullVisible(true); }
        : undefined}
      bottomOffset={tabBarHeight}
    />
  );

  // The banner belongs to whichever sub-view is on screen, so it reads that
  // view's own rows: a task released from a hold lands on Today only if it
  // carries a date, and in Unscheduled or Inbox when it doesn't (see
  // isTaskListed). Later has no banner — see the same note for why.
  //
  // Sourced from the unfiltered lists, as Today's always has been: the sort
  // and filter sheet narrows what the *list* shows, and a task that just
  // appeared is worth naming whether or not it survives that. jumpToTask
  // opens one it can't scroll to rather than eating the tap.
  const newTasksSource =
    viewMode === 'today' ? visibleTasks
    : viewMode === 'unscheduled' ? unscheduledTasksAll
    : viewMode === 'inbox' ? inboxTasksAll
    : NO_TASKS;
  const newTasks = useMemo(() => newTasksSource.filter(isTaskNew), [newTasksSource]);
  const dismissNewTasksBanner = () => {
    animateLayout();
    markTasksSeen(newTasks.map(t => t.id));
  };
  // Expands/unhides whatever in Today's own list is folding a task away
  // (collapsed category, "everything else" hidden, a collapsed stack, a
  // category filter aimed elsewhere) and queues the scroll to its row.
  // Returns false if the task has no row in this list at all — a filter is
  // hiding it, not just folding it — so a caller can fall back to opening it
  // directly. Shared by jumpToTask and handleTaskCreated.
  const revealTaskInToday = (task: Task): boolean => {
    // A task in a project band isn't in `listItems` at all: the bands are the
    // list's header. They sit at the top, so opening its band (and its stack)
    // is the whole of landing on it.
    const band = projectBands.bands.find(b => b.items.some(item =>
      item.type === 'group' ? item.children.some(c => c.id === task.id) : item.task.id === task.id));
    if (band) {
      animateLayout();
      // The bands hide with everything else behind the pinned block's eye.
      if (othersHidden) setOthersHidden(false);
      setCollapsedBands(prev => {
        if (!prev.has(band.project.id)) return prev;
        const next = new Set(prev);
        next.delete(band.project.id);
        return next;
      });
      const group = task.groupId ? useTaskGroupStore.getState().getGroupById(task.groupId) : null;
      if (group?.collapsed) setGroupCollapsed(group.id, false);
      setExpandedTaskId(null);
      return true;
    }
    // Resolved against the pre-collapse list, so a task folded away still has
    // a row to aim at.
    const target = findTaskJumpTarget(listItems, task.id, listItemKey);
    if (!target) return false;
    const expandCategory = target.category !== null && collapsedCategories.has(target.category);
    // Every row but the pinned block is behind the hide, and the jump target is
    // always one of those (the block isn't in `listItems`), so a jump while
    // hidden has nothing to land on until the sections are back.
    const unhide = othersHidden;
    if (expandCategory || unhide) animateLayout();
    if (expandCategory) {
      setCollapsedCategories(prev => {
        const next = new Set(prev);
        next.delete(target.category!);
        return next;
      });
    }
    if (unhide) setOthersHidden(false);
    // The row being jumped to has to be in the data the list is about to
    // scroll, and a jump can arrive in the same batch as the switch to Today
    // (handleTaskCreated) — so lift the first-paint budget outright, the way
    // goToCreatedTask does for Later, rather than waiting for the top-up.
    setTodayTaskLimit(undefined);
    // The scroll lands on the stack's header, which doesn't move when the
    // stack opens — but the row the user asked for is inside it, so open it.
    // (No animateLayout here, for the reason TaskGroupHeader's own toggle
    // gives: AnimatedCollapsible already drives this transition.)
    if (target.groupId) {
      const group = useTaskGroupStore.getState().getGroupById(target.groupId);
      if (group?.collapsed) setGroupCollapsed(group.id, false);
    }
    setExpandedTaskId(null);
    setPendingJump({ key: target.key, n: jumpCount.current++ });
    return true;
  };

  /**
   * Take a title tapped in the new-todos banner to the row it stands for,
   * rather than opening it: the banner's job is "what showed up and where is
   * it", and the answer to the second half is a place in this list, not a
   * sheet on top of it. Anything folded over the row — its category section,
   * "Everything else", the stack it's filed in — opens on the way.
   *
   * Seeing where it landed counts as seeing it, the same as tapping the row
   * itself does (see TaskItem.handleContentPress).
   */
  const jumpToTask = (task: Task) => {
    markTaskSeen(task.id);
    // The banner names the rows of whichever sub-view it's sitting over, so
    // the jump lands in that same list — Today's has folding to open on the
    // way, the other two are flat and only need scrolling to.
    const landed =
      viewMode === 'today' ? revealTaskInToday(task)
      : viewMode === 'unscheduled' || viewMode === 'inbox' ? scrollToFlatViewTask(task, viewMode)
      : false;
    // Nothing to land on means a filter is hiding it — open it instead of
    // eating the tap.
    if (!landed) {
      openEditor(task);
      return;
    }
    haptics.tap();
    flashTask(task.id);
  };

  /**
   * Take a search result to where its task lives now, rather than opening it:
   * the right sub-view (Today, Later, Unscheduled, Inbox) scrolled to its row
   * and flashed, or the Archived screen for a paused one. A task no list holds
   * (completed, blocked, filed under a project) or one a filter is hiding has
   * no row to land on, so it opens in the editor instead of eating the tap.
   * A subtask lands on its parent, which is the row that exists.
   */
  const locateTask = (task: Task, editorIfMissing = true) => {
    const root = (task.parentId
      ? taskById(useTaskStore.getState().tasks, task.parentId)
      : undefined) ?? task;
    const home = taskHomeFor(root);
    if (home === 'archived') {
      navigation.navigate({ name: 'Archived', params: { focusTaskId: root.id, at: Date.now() } } as never);
      return;
    }
    let landed = false;
    if (home === 'today') {
      landed = revealTaskInToday(root);
    } else if (home === 'later') {
      // Later pages itself in behind a task budget — see goToCreatedTask. The
      // settled budget stops at 60 rows, so a task further down than that has
      // no row to scroll to; the budget has to reach the task itself.
      jumpToLaterTask(root);
      landed = true;
    } else if (home) {
      landed = scrollToFlatViewTask(root, home);
    }
    if (!landed || !home) {
      // A link that is only a glance (the Leave By card) lands on Today when
      // the task has no row, rather than opening an editor nobody asked for.
      if (editorIfMissing) openEditor(task);
      else if (viewMode !== 'today') setViewMode('today');
      return;
    }
    if (home !== viewMode) {
      setViewMode(home);
      // A row left spotlighted on the view being left has no match in the next.
      setExpandedTaskId(null);
    }
    markTaskSeen(root.id);
    flashTask(root.id);
  };

  // The same stamped-param handoff the editor link above uses, from a search
  // result tapped on some other screen (see resetToLocateTask).
  const [handledLocateTask, setHandledLocateTask] = useState<number | undefined>(undefined);
  useEffect(() => {
    const stamp = route.params?.locateTask as number | undefined;
    if (stamp === undefined || stamp === handledLocateTask) return;
    setHandledLocateTask(stamp);
    const task = taskById(useTaskStore.getState().tasks, route.params?.locateTaskId);
    if (task) {
      locateTask(task, route.params?.locateEditorIfMissing !== false);
      // The Calendar's task row: the lens the task lives on gets a way back.
      const returnTab = (route.params?.locateReturnTo as string | null | undefined) ?? null;
      const root = (task.parentId ? taskById(useTaskStore.getState().tasks, task.parentId) : undefined) ?? task;
      const home = taskHomeFor(root);
      setLensReturn(returnTab && home && viewModes.includes(home as ViewMode) ? { tab: returnTab, mode: home as ViewMode } : null);
    }
  }, [route.params?.locateTask, route.params?.locateTaskId, handledLocateTask]);

  // The quiet-projects banner used to sit here, above the pinned block. It's a
  // real task now (see utils/projectReviewTasks.ts), so the offer arrives in
  // the list rather than as a strip over it. What the header holds is the
  // glance strip (below, once the workload figures it shows are known), the
  // pinned block and, under it, the project bands.

  // The logical day, not the wall-clock one: before dayResetTime the header
  // has to name the same day the date picker calls "Today". In that grace
  // window the calendar has already rolled over, so it also says which date
  // that is ("Mon, Oct 12 → Tue, Oct 13"), or the two read as a mismatch.
  const today = isBeforeDayReset(dayResetTime)
    ? `${format(getLogicalToday(dayResetTime), 'EEE, MMM d')} → ${format(new Date(), 'EEE, MMM d')}`
    : format(new Date(), 'EEEE, MMMM d');


  // Split in two memos on purpose. The ordering is the O(every deferred task)
  // half and depends only on the deferred set; the grouping is bounded by the
  // row budget below and reruns each time that budget grows a page. Grouping
  // used to run over everything and be truncated afterwards, so the budget
  // bounded how many rows mounted but not what it cost to work out which.
  const laterOrder = useMemo(() => laterVisibleOrder(deferredTasks), [deferredTasks]);
  // The day chips under the pills. Read off the clock, so the days roll over
  // with the list whenever the tasks change; the strip only renders on Later.
  const laterStrip = useMemo(
    () => (viewMode === 'later' ? laterStripDays(laterOrder, dayResetTime) : []),
    [viewMode, laterOrder, dayResetTime],
  );

  // The render that shows Later already holds its tasks (deferredTasksAll is
  // read for the lens on show), so the day is settled on that pass whether or
  // not anything surfaces that late.
  useEffect(() => {
    if (!pendingLaterDay || viewMode !== 'later') return;
    setPendingLaterDay(null);
    const task = laterTaskForDay(laterOrder, pendingLaterDay, dayResetTime);
    if (task) jumpToLaterTask(task);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingLaterDay, viewMode, laterOrder]);

  // The Later list can grow unboundedly (nothing prunes it), and its
  // ReorderableList renders every row unmounted-free (no virtualization — see
  // the file's own comments on why that's deliberate for drag-and-drop). To
  // keep the initial mount cheap, only feed it sections up to a task budget,
  // growing that budget as the user scrolls near the bottom (see the Later
  // ReorderableList's onEndReached below). Whole sections are always included
  // together so a header never renders without at least one of its tasks.
  //
  // The budget starts at one screenful rather than at its settled size because
  // switching to Later mounts every row it's handed in the same blocking
  // commit as the tab switch, and a TaskItem is not a cheap row (four store
  // subscriptions, a PanResponder and several animated values each) — sixty of
  // them is a visible stall between the tap and the switch. The rest is topped
  // up right after that commit lands, so it's already there by the time anyone
  // can scroll to it.
  const [laterTaskLimit, setLaterTaskLimit] = useState(LATER_INITIAL_TASK_LIMIT);

  // Leaving Later drops the budget back: the list unmounts and returns
  // scrolled to the top, so anything it had paged in is just rows the next
  // switch would pay to mount off-screen.
  //
  // Both directions wait for the switch to settle. The ramp *up* always has,
  // for the reason above; the reset used to run synchronously on the commit
  // that left Later, which put a second full render of this screen (the budget
  // shrinks → laterData → laterDraggableData) in the very frame already
  // unmounting sixty TaskItems and mounting the destination list. Nothing
  // needs it to be that early — the list it prunes is already gone. Deferring
  // it also means switching out and straight back keeps the settled budget
  // rather than paying to re-mount the same rows: the pending reset is
  // cancelled by this effect's own cleanup, and the ramp-up that replaces it
  // is a Math.max.
  useEffect(() => {
    const handle = runAfterPaint(() => {
      setLaterTaskLimit(limit =>
        viewMode === 'later' ? Math.max(limit, LATER_SETTLED_TASK_LIMIT) : LATER_INITIAL_TASK_LIMIT,
      );
    });
    return () => handle.cancel();
  }, [viewMode]);

  const { sections: visibleLaterSections, hasMore: hasMoreLaterSections } = useMemo(
    // Only the first-paint budget may end a day partway: it is gone one
    // interaction later, and a drag needs whole days (see laterDaySections).
    () => laterDaySections(laterOrder, laterTaskLimit, {
      cutMidDay: laterTaskLimit === LATER_INITIAL_TASK_LIMIT,
      foldStacks: !selectionMode,
    }),
    [laterOrder, laterTaskLimit, selectionMode],
  );

  // Stacks with three or more tasks on one Later day fold into a row (see
  // LATER_STACK_FOLD_MIN). Unfolded while selecting, so every task is a row the
  // selection can reach and the paint drag can run down.
  const laterGroupsById = useMemo(() => new Map(taskGroups.map(g => [g.id, g])), [taskGroups]);
  const laterData = useMemo(
    () => flattenLaterSections(visibleLaterSections, { groupsById: laterGroupsById, fold: !selectionMode }),
    [visibleLaterSections, laterGroupsById, selectionMode],
  );
  // Session state, keyed by the folded row's own key (a stack can fold on
  // several days, and opening one day's must not open the others).
  const [openLaterStacks, setOpenLaterStacks] = useState<ReadonlySet<string>>(() => new Set());
  const [expandedLaterStacks, setExpandedLaterStacks] = useState<ReadonlySet<string>>(() => new Set());

  // ==== Today's board (`TodayBoard`) ====
  const boardActive = boardLayout && viewMode === 'today';
  // The editor's pane beside the board shows only while a task is in it, so the
  // floating bars outside the navigator need to know where the board ends.
  const setBoardPane = useTodayPaneStore(st => st.setBoard);
  useEffect(() => {
    setBoardPane(boardActive ? (editorVisible ? 'open' : 'closed') : null);
  }, [boardActive, editorVisible, setBoardPane]);
  useEffect(() => () => setBoardPane(null), [setBoardPane]);
  // Stable, so the board's memoized dealing isn't redone on every render.
  const boardWeightOf = useCallback((item: ListItem): number => {
    if (item.type !== 'group') return 1;
    return liveGroupById.get(item.group.id)?.collapsed === true ? 1 : 1 + item.children.length;
  }, [liveGroupById]);
  const canDragOnBoard = (item: ListItem) => !selectionMode && (item.type === 'task' || item.type === 'group');
  const canJoinOnBoard = (dragged: ListItem, target: ListItem) => dragged.type === 'task' && target.type === 'group';
  const canPinOnBoard = (dragged: ListItem) => dragged.type === 'task' && !dragged.task.pinned;
  // Each region of the board (the header, each column, the footer) paints on its own:
  // its gutter at its own trailing edge, its own rows (each registers with the nearest
  // provider). `flex: 0` because a region is as tall as its rows, inside a scroll view.
  const wrapBoardRegion = (children: React.ReactNode, key: string) => (
    <PaintSelectionProvider key={key} {...paintProps} style={styles.boardRegion}>{children}</PaintSelectionProvider>
  );
  // A task's card is its row, drawn as the column's drag draws it. A stack's is its
  // title alone: a second tray would register its rows a second time.
  const renderBoardDragCard = (item: ListItem) => {
    if (item.type === 'task') return renderTaskRow(item.task, { isActive: true });
    if (item.type !== 'group') return null;
    return (
      <View style={styles.boardDragStack}>
        <Ionicons name="layers-outline" size={iconSize.sm} color={colors.textSecondary} />
        <Text style={styles.boardDragStackTitle} numberOfLines={1}>{liveGroup(item.group).title}</Text>
      </View>
    );
  };

  // ==== committing a drop on Today, from the column and the board alike ====
  // The flat list as a drop left it, filed through `resolveDrop`: each row takes
  // the category of the nearest header above it. `ReorderableList` hands it over
  // as it lets go of a row, and `TodayBoard` builds the same list from the seam
  // it was aimed at (`moveListItem`), so the two file a drop the same way.
  const commitTodayReorder = (reordered: ListItem[]) => {
    // Context rows ride along in the list but never in a drop — see
    // withoutContextRows, and settleWithContext for the way back.
    const dropped = withoutContextRows(reordered);

    const joinedTaskId = joinedTaskIdRef.current;
    joinedTaskIdRef.current = null;
    const pinnedTaskId = pinnedTaskIdRef.current;
    pinnedTaskIdRef.current = null;
    // The two are mutually exclusive (the card can only be over one
    // drop target at release), but read both defensively rather than
    // assuming it.
    const absorbedTaskId = joinedTaskId ?? pinnedTaskId;

    // A task dragged onto a group, or onto the Pinned Tasks block
    // (see onDragMove), has already been handled in onDragEnd — drop
    // it from the normal placement pass so resolveDrop never assigns
    // it a category/order of its own.
    if (absorbedTaskId !== null) {
      const withoutJoined = dropped.filter(
        item => !(item.type === 'task' && item.task.id === absorbedTaskId),
      );
      const { taskOrders, categoryUpdates, groupUpdates, settled } = resolveDrop(withoutJoined, {
        isUpcoming: id => upcomingTaskIds.has(id),
        showUpcoming,
        categoryOrder: allCategories,
      });
      groupUpdates.forEach(u => {
        updateGroup(u.id, { category: u.category, sortOrder: u.sortOrder });
        applyGroupCategory(u.id, u.category);
      });
      setDraggableData(settleWithContext(settled));
      reorderWithCategoryUpdates(taskOrders, categoryUpdates);
      return;
    }

    const { taskOrders, categoryUpdates, groupUpdates, settled } = resolveDrop(dropped, {
      isUpcoming: id => upcomingTaskIds.has(id),
      showUpcoming,
      categoryOrder: allCategories,
    });

    const commitDrop = (scope?: 'occurrence' | 'series') => {
      // Show the final grouped layout immediately to avoid a flash; the
      // effect then reconciles to the store-derived `data` (structurally
      // identical) once the store write lands.
      setDraggableData(settleWithContext(settled));
      groupUpdates.forEach(u => {
        updateGroup(u.id, { category: u.category, sortOrder: u.sortOrder });
        applyGroupCategory(u.id, u.category);
      });
      reorderWithCategoryUpdates(taskOrders, categoryUpdates, scope ? { scope } : undefined);
      offerGeneratedCategoryWriteBack(categoryUpdates);
    };

    // Dragging a recurring task into a new category is a content-field
    // edit like any other (category is a CONTENT_FIELD) and needs the
    // same "just this task or this and future occurrences" choice as
    // editing it through the editor. Cancel has to hand the list a
    // fresh copy of the pre-drag order: ReorderableList keeps showing
    // the dropped order it committed locally until its `data` prop
    // changes by reference, so leaving draggableData untouched left
    // the task sitting in the new category with nothing saved.
    const recategorizedRecurring = categoryUpdates.some(u => {
      const task = taskById(allTasks, u.id);
      return task && task.recurrenceType !== 'none';
    });
    // A follow-up task repeats nothing itself, but the ones its rule
    // adds later are filed where the rule's draft says, so a drag
    // gets the same question with the wording for that.
    const recategorizedFollowUp = !recategorizedRecurring && categoryUpdates.some(u => {
      const task = taskById(allTasks, u.id);
      return task && hasFollowUpSource(task, allTasks);
    });
    if (recategorizedFollowUp) {
      confirmFollowUpScope('this category change', commitDrop, { onCancel: () => setDraggableData([...draggableData]) });
      return;
    }
    if (recategorizedRecurring) {
      Alert.alert(
        'Update recurring task',
        'This task repeats. Apply this category change to this task, or to this and future tasks?',
        [
          { text: BUTTON_LABEL.cancel, style: 'cancel', onPress: () => setDraggableData([...draggableData]) },
          { text: 'This task', onPress: () => commitDrop('occurrence') },
          { text: 'This and future tasks', onPress: () => commitDrop('series') },
        ],
      );
      return;
    }

    commitDrop();
  };

  /** A row let go of on the board: into a stack, onto the Pinned Tasks block, or at a place in the list. */
  const handleBoardDrop = ({ dragged, reordered, join, pin }: BoardDrop<ListItem>) => {
    if (join?.type === 'group' && dragged.type === 'task') {
      addExistingToGroup(dragged.task.id, join.group.id);
      haptics.success();
      return;
    }
    if (pin && dragged.type === 'task') {
      updateTask(dragged.task.id, { pinned: true });
      haptics.success();
      return;
    }
    if (reordered) commitTodayReorder(reordered);
  };

  /** What the board's drag is aimed at, lit up the way the column's drag lights it. */
  const handleBoardTarget = (target: BoardTarget<ListItem>) => {
    dropTargetChannel.publish(
      target === null ? null
        : target.kind === 'pin' ? PINNED_DRAG_TARGET
          : target.item.type === 'group' ? target.item.group.id : null,
    );
  };

  // ==== the keyboard: a row cursor, and what the keys do to it ====
  // A hardware keyboard (a Mac, an iPad with one) steps a cursor down the rows the view draws and
  // acts on the row it is on. The cursor is a place and nothing more: it opens, completes or selects
  // nothing by moving, and it is not the task the editor pane has open. What a key means lives in
  // `keyShortcuts.ts`; the list of rows it walks is `rowOrder.ts`.
  const rowOrder = useMemo((): RowOrder => {
    // A stack shows its members unless it is folded. Read off the store, not off the
    // group in the list, whose `collapsed` can be stale (see `liveGroup`).
    const groupOpen = (group: { id: string }) => liveGroupById.get(group.id)?.collapsed !== true;
    if (viewMode === 'today') {
      if (!restVisible) return NO_ROWS;
      // On the board the rows are read down each column in turn, the order they are drawn in.
      const drawn = boardActive
        ? boardReadingOrder(
            boardSections(draggableData),
            dealBoardSections(boardSections(draggableData).map(sec => sec.items.reduce((sum, item) => sum + boardWeightOf(item), 0)), boardColumns),
          )
        : data;
      return todayRowOrder(
        projectBands.bands.filter(band => !collapsedBands.has(band.project.id)).map(band => band.items),
        drawn as readonly OrderableRow[],
        groupOpen,
      );
    }
    if (viewMode === 'later') return laterRowOrder(laterData, openLaterStacks, expandedLaterStacks, LATER_STACK_PREVIEW);
    if (viewMode === 'unscheduled') return unscheduledRowOrder(unscheduledTasks);
    return flatRowOrder(inboxData as readonly OrderableRow[], groupOpen);
  }, [viewMode, restVisible, projectBands, collapsedBands, data, laterData, openLaterStacks, expandedLaterStacks, unscheduledTasks, inboxData, liveGroupById, boardActive, draggableData, boardWeightOf, boardColumns]);

  // The cursor follows its row when the list changes under it. A task that was just completed or
  // moved hands it to the one below, so a run of Space presses clears a list from the top.
  const previousRowOrder = useRef<RowOrder>(rowOrder);
  useEffect(() => {
    const cursor = useRowCursorStore.getState();
    const settled = settleCursor(previousRowOrder.current.ids, rowOrder.ids, cursor.cursorId);
    previousRowOrder.current = rowOrder;
    if (settled !== cursor.cursorId) cursor.setCursor(settled);
  }, [rowOrder]);
  // A place on one view means nothing on another, and nothing once the screen is left.
  useEffect(() => { useRowCursorStore.getState().setCursor(null); }, [viewMode]);
  useEffect(() => () => useRowCursorStore.getState().setCursor(null), []);

  /** Scrolls the row a task is drawn in into view, only if it isn't already. */
  const revealCursorRow = (taskId: string) => {
    const slot = rowOrder.slots.get(taskId);
    if (viewMode === 'today' || viewMode === 'later') {
      const scroller = viewMode === 'today' ? todayRowScroller : laterRowScroller;
      // A project band is part of the list's header, which has no row key: bring the top back.
      if (typeof slot === 'string') scroller.current?.keepKeyInView(slot);
      else if (viewMode === 'today') scroller.current?.scrollToTop();
      return;
    }
    if (typeof slot !== 'number') return;
    const viewable = viewMode === 'unscheduled' ? unscheduledViewable : inboxViewable;
    if (viewable.isInView(slot)) return;
    const list = viewMode === 'unscheduled' ? unscheduledListRef : inboxListRef;
    list.current?.scrollToIndex({ index: slot, animated: true, viewPosition: 0.3 });
  };

  const moveCursor = (delta: 1 | -1) => {
    const store = useRowCursorStore.getState();
    const next = stepCursor(rowOrder.ids, store.cursorId, delta);
    if (next === null) return;
    store.setCursor(next);
    revealCursorRow(next);
  };

  const cursorTask = (): Task | null => {
    const id = useRowCursorStore.getState().cursorId;
    return id === null ? null : taskById(useTaskStore.getState().tasks, id) ?? null;
  };

  /** Space: complete the task under the cursor, by the checkbox's own rules. */
  const completeCursorTask = () => {
    const task = cursorTask();
    if (!task || task.completed) return;
    // The refusals the row's right-click menu applies: a habit about not doing something has no
    // completion, and a rotation is ticked through its own pills. A task still waiting out its
    // recurrence can't be finished ahead of schedule; a row on Today enforces that itself, but one
    // in Later has no checkbox dispatch to hand it to.
    if (isNegativeTask(task) || (isQuotaTask(task) && isRotationTask(task))) { haptics.error(); return; }
    if (!isTaskVisible(task) && isRecurrenceNotYetDue(task)) { haptics.error(); return; }
    completeThroughRow(task);
  };

  const deleteCursorTask = () => {
    const task = cursorTask();
    if (task) confirmDeleteTask(task);
  };

  // Read through a ref so the registration below is made once per focus and the handlers it holds
  // are always this render's.
  const rowKeys = useRef({
    moveCursor, completeCursorTask, deleteCursorTask,
    handleRowEdit, toggleSelection, handleBulkDelete, selectAll, enterSelectionMode,
    selectionMode, selectedIds, rowOrder,
  });
  rowKeys.current = {
    moveCursor, completeCursorTask, deleteCursorTask,
    handleRowEdit, toggleSelection, handleBulkDelete, selectAll, enterSelectionMode,
    selectionMode, selectedIds, rowOrder,
  };
  // On focus and off on blur, through a focus effect rather than
  // `useIsFocused`: that hook is a context read, so the screen rendered in
  // full each time a card was pushed over it and again when it was popped,
  // only to run these two registrations.
  useFocusEffect(useCallback(() => (
    registerScreenKeys({
      cursorDown: () => rowKeys.current.moveCursor(1),
      cursorUp: () => rowKeys.current.moveCursor(-1),
      // Return edits the task, in the pane when there is room and in a sheet otherwise. While
      // selecting it does nothing: the row's job then is to be ticked or not.
      openCursor: () => {
        if (rowKeys.current.selectionMode) return;
        const id = useRowCursorStore.getState().cursorId;
        if (id !== null) rowKeys.current.handleRowEdit(id);
      },
      // Space completes the task, or while selecting, ticks the row in or out of the selection.
      completeCursor: () => {
        if (rowKeys.current.selectionMode) {
          const id = useRowCursorStore.getState().cursorId;
          if (id !== null) rowKeys.current.toggleSelection(id);
          return;
        }
        rowKeys.current.completeCursorTask();
      },
      // Delete removes what is selected while selecting (the bulk bar's own delete, which asks),
      // and the task under the cursor otherwise (`confirmDeleteTask`, which asks).
      deleteCursor: () => {
        if (rowKeys.current.selectionMode) {
          if (rowKeys.current.selectedIds.size > 0) rowKeys.current.handleBulkDelete();
          return;
        }
        rowKeys.current.deleteCursorTask();
      },
      // Everything the view draws, not everything it filters (`rowOrder.ts`).
      selectAll: () => {
        const ids = rowKeys.current.rowOrder.ids;
        if (ids.length === 0) return;
        if (rowKeys.current.selectionMode) rowKeys.current.selectAll(ids);
        else rowKeys.current.enterSelectionMode(ids);
      },
    })
  ), []));

  // Escape steps back out of what the screen is holding open, innermost first. Registered
  // while each is up, so the most recent is the one Escape reaches; a sheet always goes first.
  useFocusEffect(useCallback(() => (
    registerEscapeHandler(() => {
      const cursor = useRowCursorStore.getState();
      if (cursor.cursorId === null) return false;
      cursor.setCursor(null);
    })
  ), []));
  useEscapeHandler(expandedTaskId !== null, () => { setExpandedTaskId(null); });
  useEscapeHandler(selectionMode, () => { exitSelection(); });
  const handleLaterStackToggle = useCallback((key: string) => {
    if (expandedTaskIdRef.current !== null) { setExpandedTaskId(null); return; }
    haptics.tap();
    setOpenLaterStacks(prev => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }, []);
  const handleLaterStackShowAll = useCallback((key: string) => {
    setExpandedLaterStacks(prev => new Set(prev).add(key));
  }, []);
  // Scoped to the day's members the row holds, never the stack's roster: see
  // LaterStackRow.
  const handleLaterStackComplete = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    requestComplete({
      ids,
      complete: skipIds => bulkCompleteTasks(ids.filter(id => !skipIds.includes(id))),
    });
  }, [requestComplete, bulkCompleteTasks]);
  const handleLaterStackDefer = useCallback((ids: string[], date: Date) => {
    if (ids.length > 0) useTaskStore.getState().bulkDefer(ids, date);
  }, []);
  const handleLaterStackSelect = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    setExpandedTaskId(null);
    enterSelectionMode(ids);
  }, [enterSelectionMode]);
  // Synced during render (comparing against a ref), same as Today's own
  // draggableData above — a useEffect sync lands a frame late, which is what
  // made switching to Later always flash "Nothing deferred" (the stale,
  // still-empty laterDraggableData from before the switch) alongside a
  // correctly-computed "Loading more" footer (already reflecting the real,
  // paginated laterData) for one frame before the effect caught up.
  //
  // Derived the way Today's draggableData is, for its reason.
  const [laterDropPreview, setLaterDropPreview] = useState<{ base: LaterListItem[]; data: LaterListItem[] } | null>(null);
  const laterDataRef = useRef(laterData);
  laterDataRef.current = laterData;
  const setLaterDraggableData = useCallback(
    (data: LaterListItem[]) => setLaterDropPreview({ base: laterDataRef.current, data }),
    [],
  );
  const laterDraggableData =
    laterDropPreview !== null && laterDropPreview.base === laterData ? laterDropPreview.data : laterData;

  // One zone per row, keyed the same way ReorderableList's own keyExtractor
  // reads them (item.key) — see laterDropZones for what a header/subheader/
  // task zone each carry.
  const laterZoneByKey = useMemo(() => {
    const zones = laterDropZones(laterDraggableData);
    const map = new Map<string, DropZone>();
    laterDraggableData.forEach((item, i) => map.set(item.key, zones[i]));
    return map;
  }, [laterDraggableData]);

  const handleLaterEndReached = useCallback(() => {
    setLaterTaskLimit(limit => limit + LATER_TASK_PAGE_SIZE);
  }, []);

  // Shared by the header subtitle and the "Lighten today" action's hint.
  const plannedLabel = useMemo(() => {
    const minutes = sumEstimatedMinutes(visibleTasks);
    return minutes > 0 ? formatDuration(minutes) : undefined;
  }, [visibleTasks]);

  // Same estimate machinery as plannedLabel, scoped to what the day finished —
  // paired with it so the header reads "done · planned" instead of planned
  // alone. (completedToday itself is computed above, where the empty state
  // needs it too.)
  const completedTodayLabel = useMemo(() => {
    const minutes = sumEstimatedMinutes(completedToday);
    return minutes > 0 ? formatDuration(minutes) : undefined;
  }, [completedToday]);

  // Meeting time still ahead today, beside the task time still planned, so
  // the line says how much of the rest of the day is spoken for and not only
  // how much of it is tasks. From now rather than from the day's start, the
  // same forward reading "planned" gives (it counts only what's outstanding),
  // and without the events hidden from Today. `minuteTick` keeps it following
  // the clock as meetings end.
  const eventsLeftLabel = useMemo(() => {
    const now = new Date();
    const minutes = busyMinutesIn(
      todayCalendarEvents.filter(e => !isEventHidden(e)),
      now,
      todayCalendarDayEnd,
    );
    return minutes > 0 ? formatDuration(minutes) : undefined;
  }, [todayCalendarEvents, isEventHidden, todayCalendarDayEnd, minuteTick]);

  // Dropped by simplified mode: "40m done · 2h 15m planned" is a reading of the
  // day rather than a part of it, and it needs the effort ratings that mode
  // also takes away. Drawn as one quiet line under the view pills rather than
  // in the header, since it's the least important thing the header held.
  const workloadLine =
    viewMode === 'today' && !featureHidden('workloadSubtitle', simpleMode)
    && (plannedLabel || completedTodayLabel || eventsLeftLabel)
      ? [
          [
            completedTodayLabel ? `${completedTodayLabel} done` : undefined,
            plannedLabel ? `${plannedLabel} planned` : undefined,
          ]
            .filter(Boolean)
            .join(' · '),
          eventsLeftLabel ? `${eventsLeftLabel} of events left` : undefined,
        ]
          .filter(Boolean)
          .join(' · ')
      : undefined;

  // On call, Biostats, the meal strip and the workload line are one row of chips
  // (`TodayGlanceStrip`) that opens a card in place, so the permanent blocks cost
  // one row instead of a screen's worth. It is the first thing in the list header,
  // so it scrolls with the rows rather than sitting fixed above them. Each card's
  // own gate is still here: the meal strip replaces the meal tasks (`mealsOnToday`),
  // biostats is part of "everything else" for the pinned block's eye button, and
  // the workload line stays where a board or the day pane shows it already.
  const workloadChip = useMemo(
    () => (
      viewMode === 'today' && workloadLine && !(boardActive && completedToday.length + visibleTasks.length > 0)
        ? { line: workloadLine, parts: { done: completedTodayLabel, planned: plannedLabel, eventsLeft: eventsLeftLabel } }
        : null
    ),
    [viewMode, workloadLine, boardActive, completedToday.length, visibleTasks.length, completedTodayLabel, plannedLabel, eventsLeftLabel],
  );
  const glanceBlock = viewMode === 'today' ? (
    <TodayGlanceStrip
      dayKey={todayKey}
      refreshKey={minuteTick}
      mealsOn={mealsOnToday === 'top'}
      biostatsRows={restVisible ? biostatsRows : NO_BIOSTATS_ROWS}
      onNutrientPress={setContributorsKey}
      workload={workloadChip}
    />
  ) : null;
  // Rewards you can claim now, once half the day's work is done (TreatYourselfCard).
  const treatBlock = viewMode === 'today' ? <TreatYourselfCard dayKey={todayKey} /> : null;
  const todayListHeader = glanceBlock === null && treatBlock === null && pinnedBlock === null && projectBandsBlock === null ? null : (
    <>
      {glanceBlock}
      {treatBlock}
      {pinnedBlock}
      {projectBandsBlock}
    </>
  );

  // The pane beside Today as a list (`TodayDayPane`): the rest of the day an hour a row, with
  // the events the glance would list and the tasks still to surface later today. Read off the
  // same events and the same Later Today tasks the list draws, so the two can't disagree.
  const dayPaneData = useMemo(() => {
    if (!twoPane || todayWideLayout !== 'list') return null;
    const now = new Date();
    const entries: DayEntry[] = [];
    const allDay: string[] = [];
    for (const event of todayMerged.events) {
      if (event.allDay) { allDay.push(event.title); continue; }
      if (new Date(event.end).getTime() <= now.getTime()) continue;
      entries.push({ key: `e-${event.id}-${event.start}`, title: event.title, kind: 'event', at: new Date(event.start) });
    }
    for (const task of upcomingTodayTasks) {
      entries.push({ key: `t-${task.id}`, title: displayTitleFor(task), kind: 'task', at: getVisibleAt(task) });
    }
    return { hours: dayTimeline(entries, now, todayCalendarDayEnd), allDay };
  }, [twoPane, todayWideLayout, todayMerged, upcomingTodayTasks, todayCalendarDayEnd, minuteTick]);
  const formatPaneTime = useCallback((at: Date) => formatTimeOfDay(at, use24HourTime), [use24HourTime]);


  const showCoinPill = rewardsEnabled && !featureHidden('rewardsScreen', simpleMode);
  const savingGoal = useMemo(() => {
    if (!showCoinPill) return null;
    return savingForGoal(allRewards, coinEntries, rewardGoalId, r => (r.taskId ? taskById(allTasks, r.taskId) ?? null : null));
  }, [showCoinPill, allTasks, allRewards, coinEntries, rewardGoalId]);
  // While saving for the goal with a plan (rewardSavings.ts), the bar is the
  // savings toward it rather than the whole balance, which is partly spending money.
  const rewardGoalPlan = useSettingsStore(s => s.rewardGoalPlan);
  const goalPlan = savingGoal ? activeGoalPlan(rewardGoalPlan, rewardGoalId, true) : null;
  const goalSavings = useMemo(() => (goalPlan ? savingsBalance(coinEntries, goalPlan) : 0), [goalPlan, coinEntries]);
  const goalHave = goalPlan ? goalSavings : coinTotal;
  const headerActions: ScreenHeaderAction[] = [
    // Ask Claude, first so it sits apart from the list's own tools. Drawn only
    // while a message could go out (useAskClaudeReady); the sheet is the app
    // root's, so the side menu opens the same conversation.
    ...(askClaudeReady ? [{
      icon: 'sparkles' as const,
      onPress: () => useAskClaudeStore.getState().show(),
      accessibilityLabel: 'Ask Claude',
    }] : []),
    // The same quick search a pull opens, on all four lenses: a pull is a
    // gesture nothing on screen points to, and this is the screen people
    // land on.
    {
      icon: 'search' as const,
      onPress: () => setQuickSearchVisible(true),
      accessibilityLabel: 'Search',
    },
    // Work mode narrows all four lenses, so the button is on every one of them. A tap
    // switches it once something is picked; with nothing picked there is nothing to
    // switch, so the tap opens the sheet where the picking is.
    {
      icon: 'briefcase-outline' as const,
      onPress: () => (workModeHasPicks(workMode)
        ? setWorkMode({ enabled: !workMode.enabled })
        : setWorkModeSheetVisible(true)),
      onLongPress: () => setWorkModeSheetVisible(true),
      active: workModeActive(workMode),
      accessibilityLabel: workModeActive(workMode) ? 'Turn off Work mode' : 'Work mode',
    },
    // Filing the Inbox a task at a time: its date, category and project on one
    // card, where a row needs a swipe and a sheet per field and leaves the
    // Inbox after the first.
    ...(viewMode === 'inbox' && inboxTasks.length > 0 ? [{
      icon: 'albums-outline' as const,
      onPress: () => setInboxSortVisible(true),
      accessibilityLabel: 'Sort the Inbox one task at a time',
    }] : []),
    // Sort and filter only apply to Today's own list, except the type filter,
    // which narrows the other three lenses too. So they show the funnel while
    // one is set, counting only that, or a narrowed list says nothing of why.
    ...(viewMode === 'today' ? [{
      icon: 'funnel' as const,
      onPress: () => setFilterVisible(true),
      active: activeFilterCount > 0,
      badge: activeFilterCount,
      accessibilityLabel: 'Sort and filter',
    }] : filterTypes.length > 0 ? [{
      icon: 'funnel' as const,
      onPress: () => setFilterVisible(true),
      active: true,
      badge: filterTypes.length,
      accessibilityLabel: 'Filter by type',
    }] : []),
    // Suggested pins and starting a focus session live in the "…" menu now (two
    // more icon-only buttons on a screen whose job is the list). A *running*
    // focus session keeps its header button whatever the mode says: only
    // starting a new one is tucked away.
    ...(viewMode === 'today' && focusSession
      ? [{
          icon: 'hourglass-outline' as const,
          onPress: () => setFocusSessionVisible(true),
          active: true,
          accessibilityLabel: 'Focus session running',
        }]
      : []),
    ...(viewMode === 'today'
      ? [{
          icon: 'ellipsis-horizontal' as const,
          onPress: (e: GestureResponderEvent) => {
            setOptionsMenuAnchor({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });
            setOptionsMenuVisible(true);
          },
          active: hideCategories,
          accessibilityLabel: 'More options',
        }]
      // Later, Unscheduled and Inbox have no "…" menu, which is where Today's
      // settings row lives, so they get a settings button that jumps straight
      // into Settings, the same jump that row makes. The list is the same one:
      // where quick add files a task, Hide categories, Day starts and vacation
      // all apply to those lists too.
      : screenSettings.link ? [{
        icon: 'settings-outline' as const,
        onPress: () => navigateToSettingsEntry(navigation, screenSettings.link!.entryId),
        accessibilityLabel: 'Today settings',
      }] : []),
  ];

  // ==== render. Everything below is JSX ====
  const screenBody = (
    <SpotlightProvider progress={spotlightProgress}>
      <View style={[styles.container, { paddingTop: insets.top }]}>
        {/* gridLayout gives all four lenses the same two rows (date and coin
            pill, then title and buttons), so the header is one height and the
            title and buttons stay put when the lens switches. */}
        <ScreenHeader
          title={VIEW_TITLES[viewMode]}
          gridLayout
          overline={viewMode === 'today' ? today : undefined}
          topLeft={lensReturnTo ? <BackChip tab={lensReturnTo} onPress={() => setLensReturn(null)} /> : undefined}
          actions={headerActions}
          titleAdornment={
            viewMode === 'today' && headerWeather ? (
              <View style={styles.headerWeather}>
                <Ionicons name={headerWeather.icon} size={16} color={colors.textSecondary} />
                <Text style={styles.headerWeatherText} numberOfLines={1}>{headerWeather.label}</Text>
              </View>
            ) : undefined
          }
          topRight={
            viewMode === 'today' && showCoinPill ? (
              <HoverTouchable
                style={styles.coinPill}
                onPress={() => { haptics.tap(); setQuickClaimVisible(true); }}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="button"
                accessibilityLabel={savingGoal
                  ? `${coinTotal} coins. Saving for ${savingGoal.title}: ${Math.max(0, Math.min(goalHave, savingGoal.reward.cost))} of ${formatCoins(savingGoal.reward.cost)}${goalHave >= savingGoal.reward.cost ? ', ready to claim' : ''}`
                  : `${coinTotal} coins`}
                accessibilityHint="Shows the rewards you can claim now."
              >
                <View style={styles.coinPillTop}>
                  <CoinIcon size={iconSize.sm} color={colors.done} filled />
                  <AnimatedNumber text={String(coinTotal)} value={coinTotal} style={styles.coinPillText} />
                  {savingGoal && !goalPlan && <Text style={styles.coinPillGoal}>{`/ ${savingGoal.reward.cost}`}</Text>}
                </View>
                {savingGoal && (
                  <ProgressBar progress={goalBarFill(goalHave, savingGoal.reward.cost)} height={4} color={colors.done} style={styles.coinPillBar} decorative />
                )}
              </HoverTouchable>
            ) : undefined
          }
        />

        <ViewModePills
          modes={viewModes}
          viewMode={viewMode}
          inboxCount={inboxTasksAll.length + suggestionCount}
          unscheduledCount={unscheduledCount}
          onLeave={leaveViewMode}
          onSelect={selectViewMode}
          switchChannel={viewSwitchChannel}
          styles={styles}
        />

        {workModeActive(workMode) && (
          <View style={styles.workModePillRow}>
            <ActiveFilterPill
              label="Work mode"
              color={colors.accent}
              onRemove={() => setWorkMode({ enabled: false })}
            />
          </View>
        )}

        {viewMode === 'later' && (
          <LaterDayStrip
            days={laterStrip}
            onSelect={day => {
              const task = laterTaskForDay(laterOrder, day.dayKey, dayResetTime);
              if (task) jumpToLaterTask(task);
            }}
          />
        )}

        {boardActive && completedToday.length + visibleTasks.length > 0 ? (
          <View style={styles.boardGlance}>
            <TodayGlanceLine done={completedToday.length} left={visibleTasks.length} summary={workloadLine} />
          </View>
        ) : null}

        {/* Outside the `viewMode` gate on purpose: a session runs against the
            tasks, not against a lens over them, so switching to Later must
            not make it look as though it stopped. */}
        {focusSession && <FocusBar onOpen={() => setFocusSessionVisible(true)} />}

        {/* No `viewMode` test of its own: newTasks is already empty in the one
            sub-view that has no banner (see newTasksSource). */}
        {newTasks.length > 0 && (
          <NewTasksBanner tasks={newTasks} onJumpToTask={jumpToTask} onDismiss={dismissNewTasksBanner} />
        )}

        {syncProblem !== null && !isDemoModeActive() && (
          <SyncProblemBanner
            message={syncProblem}
            onOpen={() => openSettingsGroup(navigation, 'dataReset', 'syncEnabled')}
            onDismiss={dismissSyncProblem}
          />
        )}

        {sharedImageNames.length > 0 && !isDemoModeActive() && (
          <SharedImageBanner
            count={sharedImageNames.length}
            onRead={handleReadSharedImage}
            onDiscard={() => { void discardAndRefreshSharedImages(sharedImageNames.slice(0, MAX_SHARED_IMAGES_PER_READ)); }}
          />
        )}

        {/* Last of the things above the list, because it's the least urgent of
            them by a distance: anything the app actually has to *ask* is above
            it, and a tip is only ever an aside.

            Explicitly suppressed while the new-tasks banner is up, which is
            the one competing notice this screen knows the state of. The other
            thing a tap here can raise, the post-cook sheet, is raised from the
            navigator and covers the screen rather than sharing it, so a tip
            underneath is never a thing you have to read past. See
            `chooseTip`. */}
        {viewMode === 'today' && newTasks.length === 0 && <TipHost screen="today" />}

        {/*
          Nothing about the day's calendar or its menu renders above the list
          any more. Both were a fixed block here — which meant the top of the
          Today screen was never a task — and both are rows in the list itself
          now (see contextRows / dayContextRows.ts). Nor does the kitchen render
          anything here any longer, the opt-in meal strip (now the list's first row) aside: what a
          cooking asks is a sheet raised from the navigator (CookRecap), not a
          banner this screen has to make room for above its own list.
        */}
        <SpotlightOverlay
          visible={spotlightActive}
          onPress={() => setExpandedTaskId(null)}
        />

        <SpotlightElevatedView
          active={spotlightActive}
          style={styles.listWrapper}
          elevatedStyle={styles.listWrapperElevated}
          // The list sits above the spotlight overlay, so the overlay can't see
          // taps here — catch any touch in the list area instead. The expanded
          // card stops propagation so its own controls keep working.
          onTouchStart={spotlightActive ? handleListTouchStart : undefined}
          onTouchEnd={spotlightActive ? handleListTouchEnd : undefined}
        >
        <ViewSwitchVeil channel={viewSwitchChannel}>
        {/* Painting a run of rows finds them by height alone (`rowIdAtY`), which
            columns side by side would confuse, so on the board each column has a
            provider of its own (`wrapBoardRegion`) and this one stands down. */}
        <PaintSelectionProvider {...paintProps} enabled={paintProps.enabled && !boardActive}>
        <FabDropZoneProvider
          ref={dropZonesRef}
          onIntentChange={fabIntentChannel.publish}
          // Only Today's own ReorderableList hands this ref a live
          // DragScroller (scrollControlRef, below) — Later/Unscheduled/Inbox
          // don't wire autoscroll yet (#807's own note), so the drag simply
          // doesn't scroll their lists rather than driving a stale Today ref.
          scroller={viewMode === 'today' ? todayScrollControl : undefined}
        >
        {viewMode === 'later' && (
          <ReorderableList
            scrollEnabled={!painting && !draggingSubtask}
            rowScrollerRef={laterRowScroller}
            scrollToTop={{ bottom: fabBottom }}
            data={laterDraggableData}
            keyExtractor={item => item.key}
            // See the Today list's own note: an expanded row's card shadow
            // falls across the row below it.
            rowElevated={item => item.type === 'task' && item.task.id === expandedTaskId}
            renderItem={({ item, drag, isActive }) => {
              let content: React.ReactNode;
              if (item.type === 'header') {
                content = (
                  <Pressable style={styles.sectionHeader} onPress={() => setExpandedTaskId(null)}>
                    <Text style={styles.sectionHeaderText}>{item.label}</Text>
                    <SpotlightScrim />
                  </Pressable>
                );
              } else if (item.type === 'subheader') {
                content = (
                  <Pressable style={styles.laterSubHeader} onPress={() => setExpandedTaskId(null)}>
                    <View
                      style={[
                        styles.laterSubHeaderDot,
                        { backgroundColor: item.segment ? segmentColors[item.segment] : colors.textTertiary },
                      ]}
                    />
                    <Text style={styles.laterSubHeaderText}>{item.label}</Text>
                    <SpotlightScrim />
                  </Pressable>
                );
              } else if (item.type === 'stack') {
                content = (
                  <LaterStackRow
                    itemKey={item.key}
                    group={item.group}
                    tasks={item.tasks}
                    open={openLaterStacks.has(item.key)}
                    showAll={expandedLaterStacks.has(item.key)}
                    selectionMode={selectionMode}
                    onToggle={handleLaterStackToggle}
                    onShowAll={handleLaterStackShowAll}
                    onCompleteIds={handleLaterStackComplete}
                    onDeferIds={handleLaterStackDefer}
                    onSelectIds={handleLaterStackSelect}
                    onPressEdit={handleGroupPressEdit}
                    renderTask={task => renderTaskRow(task, { indented: true })}
                  />
                );
              } else {
                const subs = subtasksByParent.get(item.task.id) ?? NO_SUBTASKS;
                content = (
                  <TaskItem
                    task={item.task}
                    onPress={handleRowPress}
                    expanded={expandedTaskId === item.task.id}
                    spotlightDisabled={expandedTaskId !== null && expandedTaskId !== item.task.id && !selectionMode}
                    onEdit={handleRowEdit}
                    paneActive={paneEditingTaskId === item.task.id}
                    subtaskCount={subs.items.length}
                    subtaskDoneCount={subs.doneCount}
                    subtasks={subs.items}
                    onSubtaskDragStateChange={setDraggingSubtask}
                    drag={selectionMode || !drag ? undefined : drag}
                    isActive={isActive}
                    selectionMode={selectionMode}
                    selected={selectedIds.has(item.task.id)}
                    onSelect={toggleSelection}
                    onSwipeSelect={handleRowSwipeSelect}
                    showCategory
                    onOpenCategory={handleOpenCategory}
                    showProject
                    onOpenProject={handleOpenProject}
                    showGroup
                    showActions={false}
                    highlighted={item.task.id === flashTaskId}
                    onApplyImport={handleApplyImport}
                    onDismissImport={handleDismissImport}
                  />
                );
              }
              // Row drags of their own take the responder, same reasoning as
              // Today's renderItem: the dragged row's floating overlay copy
              // must not steal the real row's registered slot.
              const zone = isActive ? null : laterZoneByKey.get(item.key) ?? null;
              return <FabDropZone zone={zone}>{content}</FabDropZone>;
            }}
            onDragBegin={() => setExpandedTaskId(null)}
            dragRange={(data, idx) => dragRange(data, idx, isLaterHeader)}
            placeholderStyle={styles.dropSlot}
            onReorder={reordered => {
              setLaterDraggableData(reordered);
              reorderListedTasks(laterTaskOrder(reordered));
            }}
            onEndReached={handleLaterEndReached}
            onEndReachedThreshold={LATER_END_REACHED_THRESHOLD}
            contentContainerStyle={
              laterDraggableData.length === 0
                ? styles.emptyContainer
                : [styles.listContent, extraListBottomPadding !== undefined && { paddingBottom: extraListBottomPadding }]
            }
            ListEmptyComponent={
              typeFilterEmptied(deferredTasksAll) ? typeFilterEmptyState : isEmptyDatabase ? (
                <EmptyState
                  icon="rocket-outline"
                  title="No tasks yet"
                  subtitle="Add your first task."
                  actionLabel="New task"
                  onAction={() => setQuickAddVisible(true)}
                  bottomOffset={tabBarHeight}
                />
              ) : (
                <EmptyState
                  icon="moon"
                  title="Nothing for later"
                  subtitle={
                    'Swipe a task right and pick a later day to move it here.'
                  }
                  bottomOffset={tabBarHeight}
                />
              )
            }
            ListFooterComponent={
              <>
                {hasMoreLaterSections && (
                  <View style={styles.laterLoadingMore}>
                    <Text style={styles.laterLoadingMoreText}>Loading more…</Text>
                  </View>
                )}
                {listFooter(laterOrder.length === 0)}
              </>
            }
            refreshControl={pullToSearchControl}
          />
        )}

        {viewMode === 'today' && boardActive && (
          <TodayBoard
            data={draggableData}
            keyExtractor={listItemKey}
            // With FabDropZone, like the column's: the add button's drop finds the
            // row under it by height within the column under it (`zoneAtY`'s x).
            renderItem={renderItem}
            renderDragCard={renderBoardDragCard}
            canDrag={canDragOnBoard}
            weightOf={boardWeightOf}
            canJoin={canJoinOnBoard}
            canPin={canPinOnBoard}
            header={todayListHeader}
            footer={listFooter(filtered.length === 0 && data.length === 0)}
            empty={emptyComponent}
            scrollEnabled={!painting && !draggingStackChildGroupId && !draggingSubtask && !draggingPin && !draggingBand}
            // As the column's: an empty day centers its empty state.
            contentContainerStyle={
              filtered.length === 0 && data.length === 0
                ? styles.emptyContainer
                : [styles.listContent, extraListBottomPadding !== undefined && { paddingBottom: extraListBottomPadding }]
            }
            rowScrollerRef={todayRowScroller}
            scrollControlRef={todayScrollControl}
            wrapRegion={wrapBoardRegion}
            onColumnsChange={setBoardColumns}
            // A stack dragged here keeps its rows open, unlike in the column: the
            // board measures every row as the drag starts and aims by those
            // places, so nothing may change height under it until the drop.
            onDragBegin={() => {
              setExpandedTaskId(null);
              dropTargetChannel.publish(null);
            }}
            onTargetChange={handleBoardTarget}
            onDrop={handleBoardDrop}
          />
        )}
        {viewMode === 'today' && !boardActive && (
          <ReorderableList
            // The user can't scroll during an add-button drag (the button's
            // responder has the touch); the drag scrolls it instead, through
            // this control.
            scrollEnabled={!painting && !draggingStackChildGroupId && !draggingSubtask && !draggingPin && !draggingBand}
            scrollControlRef={todayScrollControl}
            rowScrollerRef={todayRowScroller}
            scrollToTop={{ bottom: fabBottom }}
            data={draggableData}
            keyExtractor={listItemKey}
            renderItem={renderItem}
            parked={parkedRows}
            // Two rows draw outside their own slot and so have to be lifted
            // over the ones below them: a stack whose child is being dragged
            // (the nested SortableList's floating card only paints above its
            // own siblings inside the tray, so it disappears under the next
            // row down the moment it crosses the tray's edge), and an expanded
            // row, whose card shadow falls across its neighbour.
            rowElevated={item =>
              (item.type === 'group' && item.group.id === draggingStackChildGroupId) ||
              (item.type === 'task' && item.task.id === expandedTaskId)
            }
            ListHeaderComponent={todayListHeader}
            // Pinning a task far down the list grows the pinned block while
            // it's scrolled out of view; this keeps the rows you're looking at
            // from being shoved down by it.
            holdRowsOnHeaderResize
            onDragBegin={() => {
              setExpandedTaskId(null);
              joinedTaskIdRef.current = null;
              pinnedTaskIdRef.current = null;
              pinIntentRef.current = false;
              joinGroupIntentRef.current = null;
              dropTargetChannel.publish(null);
              // Fires synchronously inside drag(), so this is the group whose
              // header started this drag — or null for any other row, which
              // also clears a previous group drag that somehow outlived its
              // own onDragEnd.
              setDraggingGroupId(pendingGroupDragRef.current);
            }}
            onDragEnd={({ committed }) => {
              const joinGroupId = joinGroupIntentRef.current;
              joinGroupIntentRef.current = null;
              const pinTarget = pinIntentRef.current;
              pinIntentRef.current = false;
              dropTargetChannel.publish(null);
              dropCapture.current?.capture(null);
              // The join/pin lands here rather than in onReorder: a drop onto a
              // group or the pinned block leaves the list order untouched (the
              // list stops reordering once it's aimed at either), and onReorder
              // stays silent when nothing moved. `committed` keeps a cancelled
              // drag — touch loss, app switch — from quietly stacking or
              // pinning the task.
              const dragged = draggableData[activeDragIndexRef.current ?? -1];
              if (committed && joinGroupId !== null && dragged?.type === 'task') {
                joinedTaskIdRef.current = dragged.task.id;
                addExistingToGroup(dragged.task.id, joinGroupId);
                haptics.success();
              } else if (committed && pinTarget && dragged?.type === 'task') {
                pinnedTaskIdRef.current = dragged.task.id;
                updateTask(dragged.task.id, { pinned: true });
                haptics.success();
              }
              // Unconditional: the guard this used to carry read a
              // render-stale draggingGroupId, so a drag that began and ended
              // before the state update committed left it set.
              setDraggingGroupId(null);
            }}
            onDragMove={({ overIndex, overHeader }) => {
              const draggedItem = draggableData[activeDragIndexRef.current ?? -1];
              // Only a plain loose task can be dragged onto a group, or onto
              // the pinned block, to join/pin it.
              if (draggedItem?.type !== 'task') return;
              // The target is the group the card is physically over, anywhere
              // from the top of its header to the bottom of its last child —
              // not the reorder gap next to it. hoverIndex describes a gap
              // between rows, and the rows sliding to open that gap are exactly
              // what used to move the group out from under the card, leaving a
              // sliver at the group's top edge as the only place a drop
              // registered.
              const over = overIndex !== null ? draggableData[overIndex] : null;
              const target = over?.type === 'group' ? over.group : null;
              const nextId = target ? target.id : null;
              // Already-pinned task hovering its own block would be a no-op
              // write, so it's left out of the intent rather than treated as a
              // target.
              const wantsPin = nextId === null && overHeader && !draggedItem.task.pinned;
              if (nextId === joinGroupIntentRef.current && wantsPin === pinIntentRef.current) return;
              joinGroupIntentRef.current = nextId;
              pinIntentRef.current = wantsPin;
              dropTargetChannel.publish(nextId ?? (wantsPin ? PINNED_DRAG_TARGET : null));
              // Aiming at a group or the pinned block takes the drag over: the
              // list stops opening a reorder gap, so the target stays put under
              // the card instead of sliding away from the finger chasing it,
              // and a drop settles into it.
              dropCapture.current?.capture(nextId !== null ? overIndex : wantsPin ? 'header' : null);
              if (nextId || wantsPin) haptics.impactLight();
            }}
            dropCaptureRef={dropCapture}
            // Only here to record which row is in flight (onDragMove reads it);
            // every draggable row on this list may go anywhere in it. Section
            // headers aren't draggable at all — their order is set from the "…"
            // menu (see CategoryOrderSheet).
            dragRange={(rangeData, activeIndex) => {
              activeDragIndexRef.current = activeIndex;
              return [0, rangeData.length - 1];
            }}
            placeholderStyle={styles.dropSlot}
            onReorder={commitTodayReorder}
            contentContainerStyle={
              // `data.length` as well as `filtered.length`: a day with no tasks
              // but something on the calendar still has rows to lay out, and
              // the centering this style does is for a genuinely empty screen.
              filtered.length === 0 && data.length === 0
                ? styles.emptyContainer
                : [styles.listContent, extraListBottomPadding !== undefined && { paddingBottom: extraListBottomPadding }]
            }
            refreshControl={pullToSearchControl}
            ListEmptyComponent={emptyComponent}
            ListFooterComponent={
              // Direct child of the scroll content (no cell wrapper), so the
              // spacer's own flexGrow stretches it; pinned when empty so the
              // empty state stays centered.
              listFooter(filtered.length === 0 && data.length === 0)
            }
          />
        )}

        {viewMode === 'unscheduled' && (
          <KeyboardInsetFlatList
            listRef={unscheduledListRef}
            keyboardRefreshing={pullingToSearch}
            {...unscheduledViewable.props}
            scrollEnabled={!painting && !draggingSubtask}
            data={unscheduledTasks}
            keyExtractor={t => t.id}
            CellRendererComponent={elevatedUnscheduledCell}
            // No getItemLayout (rows are variable-height), so a target past
            // what's mounted so far fails the first attempt — retry once RN's
            // own estimate has caught up.
            onScrollToIndexFailed={info => {
              setTimeout(() => {
                unscheduledListRef.current?.scrollToIndex({ index: info.index, animated: true, viewPosition: 0.3 });
              }, 100);
            }}
            scrollEventThrottle={16}
            onScroll={unscheduledScrollTop.onScroll}
            renderItem={({ item }) => {
              const subs = subtasksByParent.get(item.id) ?? NO_SUBTASKS;
              return (
                <FabDropZone zone={unscheduledZoneByKey.get(item.id) ?? null}>
                  <TaskItem
                    task={item}
                    onPress={handleRowPress}
                    expanded={expandedTaskId === item.id}
                    spotlightDisabled={expandedTaskId !== null && expandedTaskId !== item.id && !selectionMode}
                    onEdit={handleRowEdit}
                    paneActive={paneEditingTaskId === item.id}
                    subtaskCount={subs.items.length}
                    subtaskDoneCount={subs.doneCount}
                    subtasks={subs.items}
                    onSubtaskDragStateChange={setDraggingSubtask}
                    selectionMode={selectionMode}
                    selected={selectedIds.has(item.id)}
                    onSelect={toggleSelection}
                    onSwipeSelect={handleRowSwipeSelect}
                    showCategory
                    onOpenCategory={handleOpenCategory}
                    showProject
                    onOpenProject={handleOpenProject}
                    highlighted={item.id === flashTaskId}
                    onApplyImport={handleApplyImport}
                    onDismissImport={handleDismissImport}
                  />
                </FabDropZone>
              );
            }}
            contentContainerStyle={
              unscheduledTasks.length === 0
                ? styles.emptyContainer
                : [styles.listContent, extraListBottomPadding !== undefined && { paddingBottom: extraListBottomPadding }]
            }
            ListEmptyComponent={
              typeFilterEmptied(unscheduledTasksAll) ? typeFilterEmptyState : isEmptyDatabase ? (
                <EmptyState
                  icon="rocket-outline"
                  title="No tasks yet"
                  subtitle="Add your first task."
                  actionLabel="New task"
                  onAction={() => setQuickAddVisible(true)}
                  bottomOffset={tabBarHeight}
                />
              ) : (
                <EmptyState
                  icon="calendar-clear-outline"
                  title="Nothing unscheduled"
                  subtitle={
                    'Tasks with no date land here once they have a category, tag, or priority.'
                  }
                  bottomOffset={tabBarHeight}
                />
              )
            }
            ListFooterComponent={
              <TouchableOpacity
                style={[styles.listFooter, unscheduledTasks.length === 0 && styles.listFooterFixed]}
                activeOpacity={1}
                onPress={() => setExpandedTaskId(null)}
              />
            }
            ListFooterComponentStyle={unscheduledTasks.length === 0 ? undefined : styles.listFooterCell}
            refreshControl={pullToSearchControl}
          />
        )}

        {/* Triage view of "loose" tasks — title only, no category, tag, date,
            time window, recurrence, reminder or priority (see isInboxTask).
            It's where voice-added ("Hey Siri") and quickly-jotted tasks surface
            for sorting. A computed lens like the others, so a task leaves the
            moment it's organized — no rows show their metadata because by
            definition they have none. Stacks are the exception: a stack is a
            label rather than a schedule, so its members can still be untriaged,
            and they render under the stack's header here just as they do on
            Today (see inboxData). */}
        {viewMode === 'inbox' && (
          <KeyboardInsetFlatList
            listRef={inboxListRef}
            keyboardRefreshing={pullingToSearch}
            {...inboxViewable.props}
            scrollEnabled={!painting && !draggingSubtask}
            data={inboxData}
            keyExtractor={listItemKey}
            CellRendererComponent={elevatedInboxCell}
            onScrollToIndexFailed={info => {
              setTimeout(() => {
                inboxListRef.current?.scrollToIndex({ index: info.index, animated: true, viewPosition: 0.3 });
              }, 100);
            }}
            scrollEventThrottle={16}
            onScroll={inboxScrollTop.onScroll}
            renderItem={({ item }) => {
              const content =
                item.type === 'group'
                  ? renderInboxGroup(item.group, item.children)
                  : item.type === 'task'
                    ? renderInboxTask(item.task)
                    : null;
              if (content === null) return null;
              return <FabDropZone zone={inboxZoneByKey.get(listItemKey(item)) ?? null}>{content}</FabDropZone>;
            }}
            ListHeaderComponent={<AgentSuggestionCards />}
            contentContainerStyle={
              inboxIsEmpty
                ? styles.emptyContainer
                : [styles.listContent, extraListBottomPadding !== undefined && { paddingBottom: extraListBottomPadding }]
            }
            ListEmptyComponent={
              suggestionCount > 0 ? null : typeFilterEmptied(inboxTasksAll) ? typeFilterEmptyState : isEmptyDatabase ? (
                <EmptyState
                  icon="rocket-outline"
                  title="No tasks yet"
                  subtitle="Add your first task."
                  actionLabel="New task"
                  onAction={() => setQuickAddVisible(true)}
                  bottomOffset={tabBarHeight}
                />
              ) : (
                <EmptyState
                  icon="file-tray-outline"
                  title="Nothing in the Inbox"
                  subtitle={
                    'Voice-added and quick tasks land here to be sorted.'
                  }
                  bottomOffset={tabBarHeight}
                />
              )
            }
            ListFooterComponent={
              <TouchableOpacity
                style={[styles.listFooter, inboxIsEmpty && styles.listFooterFixed]}
                activeOpacity={1}
                onPress={() => setExpandedTaskId(null)}
              />
            }
            ListFooterComponentStyle={inboxIsEmpty ? undefined : styles.listFooterCell}
            refreshControl={pullToSearchControl}
          />
        )}
        </FabDropZoneProvider>
        </PaintSelectionProvider>
        </ViewSwitchVeil>
        </SpotlightElevatedView>

        {/* Today and Later get their own scroll-to-top button from
            ReorderableList's scrollToTop prop; Unscheduled and Inbox are
            plain FlatLists, so they need one wired by hand. */}
        {viewMode === 'unscheduled' && (
          <ScrollToTopButton
            visible={unscheduledScrollTop.visible}
            bottom={fabBottom}
            onPress={() => unscheduledListRef.current?.scrollToOffset({ offset: 0, animated: true })}
          />
        )}
        {viewMode === 'inbox' && (
          <ScrollToTopButton
            visible={inboxScrollTop.visible}
            bottom={fabBottom}
            onPress={() => inboxListRef.current?.scrollToOffset({ offset: 0, animated: true })}
          />
        )}

        {!selectionMode && !namingStack && (
          <AddTaskFabWithDropLabel
            channel={fabIntentChannel}
            categories={categories}
            disabled={spotlightActive}
            opacity={fabOpacity}
            onSelect={handleAddMenuSelect}
            drag={fabDrag}
          />
        )}

        {/* Over the keyboard, since a new stack has no row on any of the four
            lists to sit under until it has a task. Before the keyboard is up
            it waits above the tab bar, where the add button is. */}
        {namingStack && (
          <View
            style={[
              styles.stackNameBar,
              { bottom: stackNameKeyboard.height > 0 ? stackNameKeyboard.height + spacing.sm : fabBottom },
            ]}
          >
            <InlineNameField
              placeholder="Stack name"
              onSubmit={createNamedStack}
              onCancel={() => setNamingStack(false)}
              accessibilityLabel="New stack name"
              style={shadows.card}
            />
          </View>
        )}

        {createdToastShown.value && (
          <CreatedTaskToast
            task={createdToastShown.value.task}
            destination={createdToastShown.value.destination}
            mode={createdToastShown.value.source === 'created' ? 'created' : 'moved'}
            canUndo={createdToastShown.value.source !== 'edited'}
            dayResetTime={dayResetTime}
            projectName={projects.find(p => p.id === createdToastShown.value?.task.projectId)?.title}
            bottom={fabBottom + FAB_SIZE + spacing.md}
            onGoToTask={handleCreatedToastGoTo}
            onUndo={handleCreatedToastUndo}
            onDismiss={dismissCreatedToast}
            leaving={createdToastShown.leaving}
            onLeft={createdToastShown.onLeft}
          />
        )}

        <QuickAddSheetHost
          store={quickAddStore}
          onClose={onQuickAddClose}
          onOpenFull={onQuickAddOpenFull}
          context={viewMode}
          onCreated={onQuickAddCreated}
        />

        <LazySheet open={inboxSortVisible}>
          <InboxSortSheet
            visible={inboxSortVisible}
            inbox={inboxTasks}
            onClose={() => setInboxSortVisible(false)}
          />
        </LazySheet>

        {/* Opened by pulling any of the four lists down — Today, Later,
            Unscheduled and Inbox all wire the same refreshControl to it. */}
        <LazySheet open={quickSearchVisible}>
          <QuickSearchModal
            visible={quickSearchVisible}
            onClose={() => { setQuickSearchVisible(false); endPullToSearch(); }}
            onShown={endPullToSearch}
            onSelectTask={locateTask}
            onSelectGroup={group => handleGroupPressEdit(group.id)}
            onSelectProject={handleOpenProject}
            onSelectElsewhere={handleOpenElsewhere}
            onOpenFullSearch={handleOpenFullSearch}
          />
        </LazySheet>

        {/* Add from a template: pick one here, then the apply sheet below. */}
        <LazySheet open={templatePickerVisible}>
          <TemplatePickerSheet
            visible={templatePickerVisible}
            onClose={() => setTemplatePickerVisible(false)}
            onSelect={setApplyTemplate}
          />
        </LazySheet>

        <LazySheet open={applyTemplate !== null}>
          <ApplyTemplateSheet
            visible={applyTemplate !== null}
            template={applyTemplate}
            onClose={() => setApplyTemplate(null)}
            onApplied={tasks => {
          if (tasks.length === 0) return;
          setTemplateAppliedCount(tasks.length);
          setTemplateAppliedDest(templateRunDestination(tasks));
        }}
          />
        </LazySheet>

        {templateAppliedCount !== null && (
          <TemplateAppliedToast
            count={templateAppliedCount}
            bottom={fabBottom + FAB_SIZE + spacing.md}
            goTo={templateAppliedDest && !(templateAppliedDest.kind === 'view' && templateAppliedDest.mode === viewMode) ? {
            label: templateRunDestinationLabel(templateAppliedDest),
            onPress: () => goToTemplateRun(templateAppliedDest),
          } : undefined}
          onDismiss={() => { setTemplateAppliedCount(null); setTemplateAppliedDest(null); }}
          />
        )}

        <LazySheet open={quickClaimVisible}>
          <QuickClaimSheet
            visible={quickClaimVisible}
            onClose={() => setQuickClaimVisible(false)}
            onOpenRewards={() => navigateToTabWithBack('Rewards')}
          />
        </LazySheet>

        <LazySheet open={eventImportVisible}>
          <EventImportSheet
            visible={eventImportVisible}
            onClose={() => setEventImportVisible(false)}
            onImported={handleEventsImported}
          />
        </LazySheet>

        <LazySheet open={taskImportVisible}>
          <TaskImportSheet
            visible={taskImportVisible}
            initialPhotos={sharedImages?.images}
            onClose={() => { setTaskImportVisible(false); setSharedImages(null); }}
            onAdd={drafts => {
              const added = drafts.map(draft => useTaskStore.getState().addTask(draft));
              setTemplateAppliedCount(added.length);
              setTemplateAppliedDest(templateRunDestination(added));
              if (sharedImages) void discardAndRefreshSharedImages(sharedImages.names);
            }}
          />
        </LazySheet>

        <DeliverablePromptQueue {...queueProps} />

        {/* A sheet over the list, unless there is room for it beside it (below). */}
        {!twoPane && (
          <EditorSheetHost store={editorStore} onClose={closeEditor} />
        )}

        <LazySheet open={workModeSheetVisible}>
          <WorkModeSheet visible={workModeSheetVisible} onClose={() => setWorkModeSheetVisible(false)} />
        </LazySheet>

        <LazySheet open={filterVisible}>
          <SortFilterSheet
            visible={filterVisible}
            onClose={() => setFilterVisible(false)}
            sort={sort}
            onSortChange={setSort}
            priorities={filterPriorities}
            onPrioritiesChange={setFilterPriorities}
            efforts={filterEfforts}
            onEffortsChange={setFilterEfforts}
            types={filterTypes}
            onTypesChange={setFilterTypes}
          />
        </LazySheet>

        <LazySheet open={optionsMenuVisible}>
          <TodayOptionsMenu
            visible={optionsMenuVisible}
            onClose={() => setOptionsMenuVisible(false)}
            hideCategories={hideCategories}
            onHideCategoriesChange={setHideCategories}
            onLightenDay={visibleTasks.length > 0 && !featureHidden('deload', simpleMode) ? () => {
              setOptionsMenuVisible(false);
              setDeloadVisible(true);
            } : undefined}
            onStartFocus={!focusSession && !featureHidden('focusSessions', simpleMode) ? () => {
              setOptionsMenuVisible(false);
              setFocusFromPinned(false);
              setFocusFromReachOuts(false);
              setFocusSetupVisible(true);
            } : undefined}
            onSuggestPins={!featureHidden('suggestedPins', simpleMode)
              && pinnedTasks.length < MAX_SUGGESTED_PINS && visibleTasks.length > 0 ? () => {
              setOptionsMenuVisible(false);
              setSuggestedPinsVisible(true);
            } : undefined}
            onSelectTasks={() => {
              setOptionsMenuVisible(false);
              setExpandedTaskId(null);
              enterSelectionMode();
            }}
            plannedLabel={plannedLabel}
            lightenNote={deloadNotes[0] ?? null}
            onLookAhead={featureHidden('lookAhead', simpleMode) ? undefined : () => {
              setOptionsMenuVisible(false);
              setLookAheadVisible(true);
            }}
            onPullFromProjects={() => {
              setOptionsMenuVisible(false);
              setPullScopeProjectIds(undefined);
              setPullVisible(true);
            }}
            onBatchReachOuts={reachOutTasks.length > 0 && !focusSession ? () => {
              setOptionsMenuVisible(false);
              setFocusFromPinned(false);
              setFocusFromReachOuts(true);
              setFocusSetupVisible(true);
            } : undefined}
            reachOutCount={reachOutTasks.length}
            onReorderCategories={() => {
              setOptionsMenuVisible(false);
              setCategoryOrderVisible(true);
            }}
            categoryCount={allCategories.length}
            onManageEvents={calendarReadEnabled && calendarLoaded && !demoActive ? () => {
              setOptionsMenuVisible(false);
              setEventsSheetFor(null);
              setEventsSheetVisible(true);
            } : undefined}
            eventCount={todayCalendarEvents.length}
            anchor={optionsMenuAnchor}
            onOpenSettings={screenSettings.link ? () => {
              setOptionsMenuVisible(false);
              navigateToSettingsEntry(navigation, screenSettings.link!.entryId);
            } : undefined}
            settingsHint={screenSettings.link?.hint}
          />
        </LazySheet>

        <LazySheet open={categoryOrderVisible}>
          <CategoryOrderSheet
            visible={categoryOrderVisible}
            onClose={() => setCategoryOrderVisible(false)}
          />
        </LazySheet>

        <LazySheet open={quickEventVisible}>
          <QuickEventSheet
            visible={quickEventVisible}
            seed={quickEventSeed}
            onClose={() => { setQuickEventVisible(false); setQuickEventSeed(null); }}
          />
        </LazySheet>

        <LazySheet open={contributorsKey !== null}>
          <NutrientContributorsSheet
            visible={contributorsKey !== null}
            nutrientKey={contributorsKey}
            entries={contributorsEntries}
            total={contributorsTotal}
            onClose={() => setContributorsKey(null)}
          />
        </LazySheet>

        <LazySheet open={eventsSheetVisible}>
          <TodayEventsSheet
            visible={eventsSheetVisible}
            onClose={() => setEventsSheetVisible(false)}
            events={eventsSheetFor ? [eventsSheetFor] : todayCalendarEvents}
            calendarsById={eventCalendarTags}
            title={eventsSheetFor
              ? new Date(eventsSheetFor.start).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
              : undefined}
            day={eventsSheetFor ? new Date(eventsSheetFor.start) : undefined}
          />
        </LazySheet>

        <LazySheet open={deloadVisible}>
          <DeloadSheet
            visible={deloadVisible}
            todaysTasks={visibleTasks}
            notes={deloadNotes}
            onClose={() => setDeloadVisible(false)}
          />
        </LazySheet>

        <LazySheet open={lookAheadVisible}>
          <LookAheadSheet
            visible={lookAheadVisible}
            onClose={() => setLookAheadVisible(false)}
          />
        </LazySheet>

        <LazySheet open={morningCheckInVisible}>
          <MorningCheckInSheet
            visible={morningCheckInVisible}
            onClose={() => setMorningCheckInVisible(false)}
            tasks={morningCheckInCandidates}
          />
        </LazySheet>

        <LazySheet open={suggestedPinsVisible}>
          <SuggestedPinsSheet
            visible={suggestedPinsVisible}
            tasks={visibleTasks}
            pinnedTasks={pinnedTasks}
            onClose={() => setSuggestedPinsVisible(false)}
            onConfirm={handleSuggestedPins}
          />
        </LazySheet>

        <LazySheet open={focusSetupVisible}>
          <FocusSetupSheet
            visible={focusSetupVisible}
            tasks={visibleTasks}
            allTasks={allTasks}
            pinnedSeed={focusFromPinned ? pinnedTasks : undefined}
            reachOutSeed={focusFromReachOuts ? reachOutTasks : undefined}
            onClose={() => setFocusSetupVisible(false)}
            onStart={(queue, options, hideTimers) => {
              startFocusSession(queue, options, hideTimers);
              setFocusSetupVisible(false);
              setFocusSessionVisible(true);
            }}
          />
        </LazySheet>

        <LazySheet open={focusSessionVisible && focusSession !== null}>
          <FocusSessionSheet
            visible={focusSessionVisible && focusSession !== null}
            onClose={() => setFocusSessionVisible(false)}
          />
        </LazySheet>

        <LazySheet open={pullVisible}>
          <ProjectPullSheet
            visible={pullVisible}
            scopeProjectIds={pullScopeProjectIds}
            landOnDayKey={pullOnDay}
            onOpenProject={projectId => navigation.navigate({ name: 'ProjectDetail', params: { projectId } } as never)}
            onClose={() => {
              setPullVisible(false);
              setPullScopeProjectIds(undefined);
              setPullOnDay(null);
            }}
          />
        </LazySheet>

        <LazySheet open={groupEditorVisible}>
          <TaskGroupEditor
            visible={groupEditorVisible}
            group={editingGroup}
            onClose={() => {
              setGroupEditorVisible(false);
              setEditingGroup(null);
            }}
            onCompleteToday={handleGroupComplete}
          />
        </LazySheet>

        {selectionMode && (
          <BulkActionBar
            selectedCount={selectedIds.size}
            totalCount={visibleForMode.length}
            existingTags={useTaskStore.getState().allTags()}
            onComplete={handleBulkComplete}
            completableCount={completableCount}
            onDelete={handleBulkDelete}
            onSetWhen={(date, segs) => confirmBulkSetWhen(Array.from(selectedIds), date, segs, exitSelection)}
            onSetCategory={category => bulkSetCategoryOffering(Array.from(selectedIds), category, exitSelection)}
            onAddTags={tags => bulkAddTagsAsking(Array.from(selectedIds), tags, exitSelection)}
            onSetPriority={p => bulkSetPriorityAsking(Array.from(selectedIds), p, exitSelection)}
            onSetDifficulty={rewardsEnabled ? d => bulkSetDifficultyAsking(Array.from(selectedIds), d, exitSelection) : undefined}
            onMarkMissed={() => { bulkMarkMissed(Array.from(selectedIds)); exitSelection(); }}
            onSkip={() => { bulkSkipRecurrence(Array.from(selectedIds)); exitSelection(); }}
            // Grouping works from the Inbox too: the tasks stay here (being in
            // a stack isn't one of the things isInboxTask() counts as filed),
            // but they collect under the new stack's header instead of staying
            // loose — see inboxData.
            // The new stack takes the category its members most often already
            // have, and they all adopt it (see applyGroupCategory). Mixed
            // selections used to fall back to no category at all, which was
            // harmless while the stack's category was its own business — now
            // that it cascades, that fallback would strip the category off
            // every task in the selection.
            onGroup={title => {
              const ids = Array.from(selectedIds);
              const tally = new Map<string | null, number>();
              for (const id of ids) {
                const c = taskById(allTasks, id)?.category ?? null;
                tally.set(c, (tally.get(c) ?? 0) + 1);
              }
              let category: string | null = null;
              let best = 0;
              // Insertion order is selection order, so ties go to whichever
              // category appeared first rather than to an arbitrary winner.
              for (const [c, n] of tally) {
                if (n > best) { best = n; category = c; }
              }
              groupTasks(ids, title, category);
              exitSelection();
            }}
            addToGroup={{
              groups: bulkStackTargets,
              onAdd: groupId => { animateLayout(); bulkAddToGroup(Array.from(selectedIds), groupId); exitSelection(); },
            }}
            moveToProject={{
              projects: bulkMoveTargets,
              onMove: projectId => { animateLayout(); bulkMoveToProject(Array.from(selectedIds), projectId); exitSelection(); },
            }}
            onTogglePin={() => { animateLayout(); bulkTogglePin(Array.from(selectedIds)); exitSelection(); }}
            allPinned={selectedIds.size > 0 && Array.from(selectedIds).every(
              id => taskById(allTasks, id)?.pinned,
            )}
            onSelectAll={() => selectAll(visibleForMode.map(t => t.id))}
            onDeselectAll={deselectAll}
            onCancel={exitSelection}
            bottomInset={tabBarHeight}
            onHeightChange={setBulkBarHeight}
          />
        )}
      </View>
    </SpotlightProvider>
  );

  return (
    <TwoPane
      twoPane={twoPane}
      // Later, Unscheduled and Inbox keep the list beside a pane; only Today is a board.
      board={boardActive ? { open: editorVisible } : undefined}
      list={screenBody}
      detail={(
        <>
          {!editorVisible && !boardActive && (
            viewMode === 'today' && completedToday.length + visibleTasks.length > 0 && dayPaneData ? (
              <TodayDayPane
                done={completedToday.length}
                left={visibleTasks.length}
                summary={workloadLine}
                hours={dayPaneData.hours}
                allDay={dayPaneData.allDay}
                formatTime={formatPaneTime}
              />
            ) : (
              <EmptyState
                icon="create-outline"
                title="Pick a task to edit"
                subtitle="Its details open here. Select a task in the list, or add a new one."
              />
            )
          )}
          <EditorSheetHost store={editorStore} onClose={closeEditor} inline />
        </>
      )}
    />
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  headerWeather: { flexDirection: 'row', alignItems: 'center', gap: spacing.xxs },
  // Column so the saving-for bar can sit under the count; with no goal it is one row, as before.
  coinPill: { paddingHorizontal: spacing.xsm, paddingVertical: spacing.xxs, borderRadius: radius.full, backgroundColor: colors.bgSecondary, gap: spacing.xxs },
  coinPillTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  // The pill's ends are fully rounded, so a bar running edge to edge meets the curve; inset it.
  coinPillBar: { marginHorizontal: spacing.xs },
  coinPillGoal: { fontSize: font.xxs, fontWeight: fontWeight.medium, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  coinPillText: { fontSize: font.md, fontWeight: fontWeight.semibold, color: colors.textSecondary },
  boardGlance: { paddingHorizontal: spacing.md, paddingTop: spacing.sm, paddingBottom: spacing.xs },
  headerWeatherText: { flexShrink: 1, fontSize: font.md, fontWeight: fontWeight.medium, color: colors.textSecondary },
  clearBtn: {
    paddingHorizontal: spacing.md, paddingVertical: 7,
    borderRadius: radius.full, backgroundColor: colors.bgSecondary,
  },
  clearText: { color: colors.textSecondary, fontSize: font.sm, fontWeight: fontWeight.medium },
  selectBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: spacing.md, paddingVertical: 7,
    borderRadius: radius.full, backgroundColor: colors.accent,
  },
  selectText: { color: colors.text, fontSize: font.sm, fontWeight: fontWeight.semibold },
  // ScrollView defaults its outer container to flexGrow/flexShrink: 1, which
  // let it balloon to fill the screen's remaining flex space (competing with
  // listWrapper below) instead of sizing to its own (short, pill-height)
  // content — this pins it back to its natural height.
  viewModePillsScroll: { flexGrow: 0, flexShrink: 0 },
  // gap: spacing.sm, not xs. A badge hangs 4pt past its pill's right edge, which
  // an xs gap gave it exactly nowhere to hang — fine while Inbox (the last pill)
  // was the only badged one, but Unscheduled's landed on the Inbox pill's left
  // edge, and RN paints later siblings on top, so the neighbour would have
  // clipped it rather than the other way round.
  viewModePills: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    paddingHorizontal: spacing.md, paddingTop: spacing.xsm, paddingBottom: 4,
  },
  workModePillRow: { flexDirection: 'row', paddingHorizontal: spacing.md, paddingTop: spacing.xsm, paddingBottom: spacing.xs },
  viewModePill: {
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
    borderRadius: radius.full, backgroundColor: colors.bgSecondary,
  },
  viewModePillActive: { backgroundColor: colors.accentFill },
  viewModePillLayered: { backgroundColor: 'transparent' },
  viewModePillText: { color: colors.textSecondary, fontSize: font.sm, fontWeight: fontWeight.medium },
  viewModePillTextActive: { color: colors.onAccent, fontWeight: fontWeight.semibold },
  viewModePillBadge: {
    position: 'absolute', top: -4, right: -4,
    minWidth: 16, minHeight: 16, borderRadius: radius.full, paddingHorizontal: 3,
    backgroundColor: colors.redFill, alignItems: 'center', justifyContent: 'center',
  },
  viewModePillBadgeText: { color: colors.onFill, fontSize: font.xxs, fontWeight: fontWeight.bold },
  // Same badge, muted: Unscheduled is a pile of things with no date, not a pile
  // of things owed, so a red alert dot overstates it — and two red dots side by
  // side stop reading as "this one needs you". Red stays the Inbox's alone.
  viewModePillBadgeQuiet: { backgroundColor: colors.bgQuaternary },
  viewModePillBadgeTextQuiet: { color: colors.text },
  sectionHeader: {
    paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.xs,
    backgroundColor: colors.bg,
  },
  sectionHeaderText: {
    color: colors.textSecondary, fontSize: font.xs, fontWeight: fontWeight.semibold,
    textTransform: 'uppercase', letterSpacing: 0.8,
  },
  // A lighter sub-grouping inside a Later day section (morning/afternoon/
  // evening/night, or a time window) — no full section break, so same-day
  // segments read as one day rather than several unrelated blocks (#1162).
  laterSubHeader: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.xsm,
    paddingHorizontal: spacing.md, paddingTop: spacing.sm, paddingBottom: spacing.xxs,
    backgroundColor: colors.bg,
  },
  laterSubHeaderDot: {
    width: 6, height: 6, borderRadius: 3,
  },
  laterSubHeaderText: {
    color: colors.textTertiary, fontSize: font.xs, fontWeight: fontWeight.medium,
  },
  categorySectionHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.xs,
    backgroundColor: colors.bg,
  },
  categorySectionToggle: { flex: 1 },
  categorySectionHeaderLeft: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.xsm,
  },
  // The line a folded Health or Calendar section leaves in place of its rows.
  // Sentence case and regular weight, so it reads as the section's content
  // rather than as a second label.
  sectionHeaderSummary: {
    flexShrink: 1, color: colors.textTertiary, fontSize: font.xs,
    fontWeight: fontWeight.regular,
  },
  focusSectionHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.xs,
    backgroundColor: colors.bg,
  },
  projectBandTitle: {
    flexShrink: 1,
    color: colors.accentText, fontSize: font.xs, fontWeight: fontWeight.semibold,
    textTransform: 'uppercase', letterSpacing: 0.8,
  },
  focusSectionTitleRow: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
  },
  focusSectionTitle: {
    color: colors.orangeText, fontSize: font.xs, fontWeight: fontWeight.semibold,
    textTransform: 'uppercase', letterSpacing: 0.8,
  },
  pinnedSectionActions: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
  },
  // Gap between the pinned block and whatever renders below it — see the note
  // on pinnedBlock. Page-background colored, same as categorySectionHeader's
  // own paddingTop, so it reads as a break rather than more card.
  pinnedBlockFooter: {
    height: spacing.md,
    backgroundColor: colors.bg,
  },
  emptyContainer: { flexGrow: 1 },
  listContent: { paddingTop: spacing.sm, paddingBottom: 20, flexGrow: 1 },
  boardRegion: { flex: 0 },
  boardDragStack: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    marginHorizontal: spacing.md, paddingHorizontal: spacing.md, paddingVertical: spacing.smd,
    borderRadius: radius.md, backgroundColor: colors.bgTertiary,
  },
  boardDragStackTitle: { flex: 1, minWidth: 0, color: colors.text, fontSize: font.md, fontWeight: fontWeight.semibold },
  hiddenSection: { paddingTop: spacing.sm },
  hiddenToggle: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: spacing.xs, paddingVertical: spacing.md, paddingHorizontal: spacing.md,
  },
  hiddenToggleText: {
    color: colors.textTertiary, fontSize: font.sm, fontWeight: fontWeight.medium,
  },
  laterLoadingMore: {
    paddingVertical: spacing.md, alignItems: 'center',
  },
  laterLoadingMoreText: {
    color: colors.textTertiary, fontSize: font.sm, fontWeight: fontWeight.medium,
  },
  // Subtle slot marking where a dragged task will land; mirrors the task
  // card's footprint (margin + radius).
  dropSlot: {
    marginHorizontal: spacing.md,
    marginVertical: spacing.xxs,
    borderRadius: radius.md,
    backgroundColor: colors.bgSecondary,
    opacity: 0.55,
  },
  // Same slot for a drag inside a stack, minus the horizontal margin: an
  // `indented` row drops its own margins so the tray's padding is its only
  // inset (see TaskGroupTray), and a slot 16pt narrower than the row it
  // stands in for reads as a different, smaller thing.
  stackDropSlot: {
    marginVertical: spacing.xxs,
    borderRadius: radius.md,
    backgroundColor: colors.bgSecondary,
    opacity: 0.55,
  },
  // The footer stretches to fill any space left below the last task so a tap
  // anywhere under the list dismisses the expanded-task spotlight.
  listFooterCell: { flexGrow: 1 },
  stackNameBar: { position: 'absolute', left: 0, right: 0 },
  listFooter: { flexGrow: 1, minHeight: 120 },
  // On an empty list there is no expanded row to dismiss and nothing below to
  // reach for, so the tap catcher collapses entirely: any height it kept would
  // come off the bottom of the box the empty state centres in, and land it
  // half that height above where every other empty state in the app sits.
  listFooterFixed: { flexGrow: 0, minHeight: 0 },
  listWrapper: { flex: 1 },
  listWrapperElevated: { zIndex: 10 },
});
