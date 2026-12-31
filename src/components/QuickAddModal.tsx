// Quick add: the sheet that turns one typed line into a task. One component of
// ~1,800 lines, so grep a landmark rather than reading it start to finish:
//
//   ==== <name> ====        the section banners through the logic half
//   makeStyles              styles, at the bottom
//
// The parsing itself lives in src/utils/parseTaskInput.ts and parseNaturalDate.ts;
// this file only decides what to do with what they return.
import React, { useState, useEffect, useRef, useMemo, useCallback, useDeferredValue } from 'react';
import { useSubmitOnce } from '../hooks/useSubmitOnce';
import {
  Alert,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Animated,
  StyleSheet,
  Keyboard,
  Platform,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import { SheetModal } from './SheetModal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SafeBlurView } from './SafeBlurView';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useScrollEdgeFade } from '../hooks/useScrollEdgeFade';
import { useColors } from '../theme/ThemeContext';
import { useTheme } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, animation, interaction, iconSize, border, type Colors, textScale } from '../theme';
import { useTextScale } from '../hooks/useTextScale';
import { haptics } from '../utils/haptics';
import { alertFailedWithSettings } from '../utils/permissionAlert';
import { askForReminderPermissionIfNeeded } from '../utils/reminderPermission';
import { useTitleSelection } from '../hooks/useTitleSelection';
import { animateLayout } from '../utils/layoutAnimation';
import { RotatingChevron } from './RotatingChevron';
import { useMedicationStore } from '../store/useMedicationStore';
import { doseUnitLabel, medicationVocabulary, type MedicationDose } from '../utils/medicationLog';
import { MAX_DOSE_STEPS, doseSteps, parseQuickDose, steppedDose, withUsualAmount } from '../utils/quickDose';
import { defaultUsualDose, prefsFor } from '../utils/medicationSettings';
import { confirmWithinLimit, recordDose } from '../utils/doseRecording';
import { useTaskStore } from '../store/useTaskStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { workModeCategory } from '../utils/workMode';
import { useCategoryStore } from '../store/useCategoryStore';
import { useProjectStore } from '../store/useProjectStore';
import { useTemplateStore } from '../store/useTemplateStore';
import { matchTemplate } from '../utils/templateMatch';
import { ApplyTemplateSheet } from './ApplyTemplateSheet';
import { LazySheet } from './LazySheet';
import { categoryLabel } from '../utils/categoryLabel';
import { CategoryPickerSheet } from './CategoryPicker';
import { ProjectPickerSheet } from './ProjectPickerSheet';
import { useShallow } from 'zustand/react/shallow';
import type { Priority, Effort, Difficulty, TimeOfDay, RecurrenceType, Task, ChainItem, QuotaPeriod, Polarity, WeatherCondition, TaskFieldDefaults, TaskTemplate, ReminderKind } from '../types';
import { RemindMePicker } from './RemindMePicker';
import { QuickAddPhrasesSheet } from './QuickAddPhrasesSheet';
import { defaultReminderAt } from '../utils/reminderDefault';
import { PRIORITY_COLORS, TITLE_MAX_LENGTH } from '../types';
import { generateId } from '../utils/id';
import {
  bakedFields,
  blockedReason,
  canSaveType,
  isChipVisible,
  typeSummary,
  DEFAULT_TARGET_COUNT,
  DEFAULT_TIMED_MINUTES,
  MAX_TARGET_COUNT,
  MIN_TARGET_COUNT,
  QUICK_ADD_CHIP_LABELS,
  QUICK_ADD_CHIP_LIMIT,
  TIMED_MINUTE_OPTIONS,
  type QuickAddChip,
  type TaskKind,
  type TypeValues,
} from '../utils/taskKinds';
import { isSimpleChip } from '../utils/simpleTaskForm';
import { featureShown } from '../utils/simpleMode';
import { resolvePillOverflow } from '../utils/pillOverflow';
import { MAX_TARGET_UNIT_LENGTH, normalizeTargetUnit } from '../utils/quotaUnit';
import { firstWeekAnchor, proratedWeeklyTarget, weekDaysLeft, firstWeekPatch } from '../utils/quotaSchedule';
import { WhenPicker } from './WhenPicker';
import { projectDateAnchor } from '../utils/projectDateShortcuts';
import { WeekdaySelector } from './WeekdaySelector';
import { TitleSuggestionBanner } from './TitleSuggestionBanner';
import { PressableScale } from './PressableScale';
import { CountStepper } from './CountStepper';
import { NumberPadAccessory, NUMBER_PAD_ACCESSORY_ID } from './NumberPadAccessory';
import { TitleTokenAccessory, QUICK_ADD_TITLE_TOKENS } from './TitleTokenAccessory';
import { useCommitHandler } from '../hooks/useCommitHandler';
import { tokenChipsFor, applyTokenChip, type TokenChip } from '../utils/titleTokenChips';
import { chipUseKey, suggestExistingTags } from '../utils/chipUses';
import { HighlightedText } from './HighlightedText';
import { suggestTitles, type TitleSuggestion } from '../utils/titleSuggestions';
import { againFields, describeAgainFields } from '../utils/taskAgain';
import { findArchivedMatch } from '../utils/archiveMatch';
import { parseTaskInput, scheduleClockInstant, describeSchedule, scheduleHint, stripRemindPrefix, parseCategoryAndTagsInput, parsePriorityInput, parseDifficultyInput, parseProjectInput, parseEstimateInput, matchPersonMentions, contactForMention, findAmbiguousMention, getMentionSuggestions, getPhraseMentionSuggestion, unconfirmedPhraseMentions, phraseOverrideKey, applyMentionOverrides, withTrailingSpace, type ParsedCategoryAndTags, type ParsedTaskInput, type MentionSuggestionCandidate } from '../utils/parseTaskInput';
import { mergeRanges } from '../utils/ranges';
import { aimTooltip } from '../utils/tooltipAim';
import { pickTitleSuggestion, describeTitleSuggestion, linkLabel } from '../utils/titleSuggestion';
import { usePersonStore, displayNameOf } from '../store/usePersonStore';
import { usePersonGroupStore } from '../store/usePersonGroupStore';
import { groupMentionTokens } from '../utils/peopleRegistry';
import { eventMarkerText, parseQuickEvent } from '../utils/quickEvent';
import { getCalendarPermission, listWritableCalendars } from '../utils/calendarSync';
import { readSavedPlaces } from '../utils/savedPlaces';
import { originCandidates } from '../utils/travelTasks';
import { readQuickEventDefaults, writeQuickEventDefaults } from '../utils/quickEventDefaults';
import { quickEventFromLine, quickEventSaveFields } from '../utils/quickEventSave';
import { MAX_EVENT_TEXT_CHARS, readLabeledEvent } from '../utils/eventTextParse';
import { eventImportQuickSeed } from '../utils/calendarEventImport';
import { readEventMemory, recallEvent, rememberEvent, writeEventMemory } from '../utils/eventMemory';
import { findSavedEvent, readSavedEvents, recordSavedEventUse, savedEventRecall, writeSavedEvents } from '../utils/savedEvents';
import { useCalendarStore } from '../store/useCalendarStore';
import { addDays } from 'date-fns/addDays';
import { calendarCovers, firstFreeSlot } from '../utils/eventConflicts';
import { useOnCallStore } from '../store/useOnCallStore';
import { onLogicalDay } from '../utils/clockTime';
import { onCallWarningForDay, onCallWarningForTime } from '../utils/onCall';
import { OnCallWarning } from './OnCallWarning';
import { useEventPeopleStore } from '../store/useEventPeopleStore';
import { isDemoModeActive } from '../utils/demoState';
import { clampSupplyCount, formatSupplyLeft, MAX_SUPPLY_COUNT } from '../utils/supply';
import { describeTitleRuleTargets, resolveTitleRules } from '../utils/titleRules';
import { useSavedLinks } from '../hooks/useSavedLinks';
import { useBusy } from '../hooks/useBusy';
import { askAboutLink, deferForLinkAnswer, linkNeedsAnswer, settledLink } from '../utils/linkCleanPrompt';
import { LinkFieldActions, SavedLinksHint } from './SavedLinkParts';
import { tagColor } from '../utils/tagColor';
import { formatPhoneInput } from '../utils/phone';
import { format } from 'date-fns/format';
import { isSameDay } from 'date-fns/isSameDay';
import { getLogicalToday, getLogicalTomorrow, getLogicalNow, getCurrentDayStart, getTaskDayStart, formatTimeOfDay, formatHHMM } from '../utils/dateUtils';
import { sunLocationOn } from '../utils/visibilityUtils';
import { describeSunAnchor, parseSunAnchor, sunAnchorHHMM } from '../utils/sunTimes';
import { blockerFields } from '../utils/blocking';
import { minutesToEffort, formatDuration, effortTimeLabel, ESTIMATE_PRESET_MINUTES, estimatePatchForMinutes, chosenEstimateMinutes } from '../utils/effort';
import { TaskEditor, type TaskDraft } from './TaskEditor';
import { RECURRENCE_LABELS, onlyNewestWeekday } from './RecurrencePicker';
import { SegmentedControl } from './SegmentedControl';
import { ScrollEdgeFade } from './ScrollEdgeFade';
import { SheetScrim } from './SheetScrim';
import { PRIORITY_SEGMENTS } from '../utils/prioritySegments';
import { DIFFICULTY_PICKER_SEGMENTS, DIFFICULTY_SEGMENTS } from '../utils/rewards';
import { ORDINAL_OPTIONS } from '../utils/recurrenceLabels';
import { ordinal } from '../utils/ordinal';
import { TextField } from './TextField';
import { BUTTON_LABEL } from '../copy/shared';
import { overlayCard } from '../utils/frameWidth';
import { HoverTouchable } from './HoverTouchable';
import { landingDuration } from '../utils/linkLanding';
import { FactRow } from './FactLines';
import { BusyIcon } from './BusyIcon';
import { joinAnd } from '../utils/joinWords';

/** How long a draft left by tapping outside quick add waits to be picked up. */
const QUICK_ADD_KEEP_DRAFT_MS = 10 * 60 * 1000;

/** How long a phrase found in the title must stay unchanged before its tooltip shows. */
const MATCH_REVEAL_DELAY_MS = 350;

const TITLE_TOKEN_ACCESSORY_ID = 'quickAddTitleTokenAccessory';

interface Props {
  visible: boolean;
  onClose: () => void;
  onOpenFull: (draft: TaskDraft) => void;
  /**
   * Which list this was opened from — determines the default due date.
   * Omit to fall back to Settings' newTaskDefaults.destination (Today/Inbox/
   * Unscheduled) — see the `visible` effect below.
   */
  context?: 'today' | 'later' | 'inbox' | 'unscheduled';
  /**
   * Called right after a new task is created (not on the "resume archived"
   * path). `placed` is false when there was no seed, or when the chip shook it
   * off — a caller that also wanted to position the row shouldn't.
   */
  onCreated?: (task: Task, placed: boolean) => void;
  /** Called instead of onCreated when the user resumes an archived task rather than creating one. */
  onResumed?: (task: Task) => void;
  /**
   * Placement handed in by a drag of the add button onto the list. `category`
   * seeds the form's own category field (so it shows, and can be changed like
   * any other); `groupId` and `pinned` ride along to addTask untouched.
   * `dueDate`/`timeSegments` seed those same visible fields (a drop onto a
   * Later day/time section); `windowStart`/`windowEnd` have no field of their
   * own in this sheet, so — like `groupId`/`pinned` — they ride along
   * untouched, only while the chip is still active.
   */
  seed?: {
    category?: string | null;
    groupId?: string;
    /** Tags the new task starts with (a tag's own page). Put in the Tags field, so they can be removed like any other. */
    tags?: string[];
    pinned?: boolean;
    dueDate?: string | null;
    timeSegments?: TimeOfDay[];
    windowStart?: string | null;
    windowEnd?: string | null;
  };
  /** Names the seed on a removable chip, e.g. "Errands". No chip without one. */
  seedLabel?: string | null;
  /** Which task type the sheet opens in — the add menu's Chain entry lands here. */
  initialType?: TaskKind;
  /** Seeds the title field on open, e.g. handing a search query straight into a new task. */
  initialTitle?: string;
  /**
   * The project this sheet adds into, when it was opened from one. Every task
   * created here is filed under it, including each one "Add another" makes,
   * and the category field starts at the project's own default
   * (Project.defaultTaskCategory) rather than Settings' global one.
   *
   * It used to be left to the caller's onCreated, which "Add another"
   * deliberately never calls, so a burst of tasks typed on a project's page
   * all landed in Unscheduled with no project.
   */
  intoProjectId?: string | null;
}

// Category is absent on purpose: it opens its own sheet rather than a panel
// inside this one, the way the date chip opens WhenPicker. The sheet has room
// to list every category, which this sheet — capped to the space above the
// keyboard — does not.
type ActivePanel = 'priority' | 'effort' | 'difficulty' | 'tags' | 'repeat' | 'segment' | 'link' | 'phone' | 'email' | 'supply' | null;

/** One attribute chip in the quick-add toolbar. See `chipDescriptors`. */
interface ToolChipDescriptor {
  key: QuickAddChip;
  /** Omitted only by priority, which shows a coloured dot instead. */
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  /** `null` is the resting state — the chip then reads its label instead. */
  value: string | null;
  /** The panel this chip opens. Omitted by chips that open their own picker. */
  panel?: Exclude<ActivePanel, null>;
  /** Overrides the accent tint a set chip normally takes. */
  tint?: string;
  dotColor?: string;
  /** Long free text (a URL, an address) that has to give way rather than wrap. */
  truncate?: boolean;
  /** A value that is meant to be read whole ("Weekly after done"), so the chip may outgrow the usual half-row cap. */
  wide?: boolean;
  /** Set only by chips that don't just toggle `panel`. */
  onPress?: () => void;
}

/** The type row's labels and icons. Order is fixed: plain first, then the modes. */

/** Known app name for a link scheme, else the raw URL. */
/**
 * The title "remind me to … at 4pm" leaves once the schedule phrase and the
 * request are both gone, or null when the request doesn't apply: without a
 * clock time there's no moment to remind at, so the words stay in the title
 * (see stripRemindPrefix).
 */
function remindsFromTitle(parsed: ParsedTaskInput): string | null {
  return parsed.schedule.explicitClockTime ? stripRemindPrefix(parsed.cleanTitle) : null;
}

/** Tooltip label for a "#word" match — category, tag count/name, or both joined. */
function categoryTagsLabel(parsed: ParsedCategoryAndTags, categories: Parameters<typeof categoryLabel>[1]): string {
  const parts: string[] = [];
  if (parsed.category) parts.push(categoryLabel(parsed.category, categories));
  if (parsed.tags.length > 0) {
    parts.push(parsed.tags.length > 1 ? `${parsed.tags.length} tags` : `#${parsed.tags[0]}`);
  }
  return parts.join(' + ');
}

const SEGMENTS: { key: TimeOfDay; label: string; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { key: 'morning', label: 'Morning', icon: 'sunny-outline' },
  { key: 'afternoon', label: 'Afternoon', icon: 'partly-sunny-outline' },
  { key: 'evening', label: 'Evening', icon: 'moon-outline' },
  { key: 'night', label: 'Night', icon: 'moon' },
];

// Same ceiling RecurrencePicker's identical "Every N" stepper uses.
const MAX_RECURRENCE_INTERVAL = 99;

// Singular/plural units for the interval stepper ("Every 2 weeks").
const RECURRENCE_UNITS: Record<Exclude<RecurrenceType, 'none'>, [string, string]> = {
  daily: ['day', 'days'],
  weekly: ['week', 'weeks'],
  monthly: ['month', 'months'],
  yearly: ['year', 'years'],
  // Quick add's own picker never offers 'hours' (see RecurrencePicker.tsx) —
  // present only so this map stays exhaustive over the type.
  hours: ['hour', 'hours'],
};

// Mounted on every screen that can add a task, and hidden most of the time.
// The two task-store reads below are gated on `visible` and the component is
// memoized, so a hidden sheet costs nothing on a task write or on its host's
// re-render: it used to re-render, and rescan every task's tags, on each one.
const NO_TASKS: Task[] = [];
const NO_TAGS: string[] = [];

/** A reminder's settings beyond its instant; see `reminderSettings` in the component. */
interface QuickReminderSettings {
  kind: ReminderKind;
  offsetDays: number | null;
  anchor: 'wallClock' | 'fixed';
  tracksVisibility: boolean;
}
const PLAIN_REMINDER: QuickReminderSettings = { kind: 'notification', offsetDays: null, anchor: 'wallClock', tracksVisibility: false };

export const QuickAddModal = React.memo(function QuickAddModal({
  visible, onClose, onOpenFull, context, onCreated, onResumed, seed, seedLabel,
  initialType = 'task', initialTitle, intoProjectId = null,
}: Props) {
  const addTask = useTaskStore(s => s.addTask);
  const applyTaskDates = useTaskStore(s => s.applyTaskDates);
  const addSubtask = useTaskStore(s => s.addSubtask);
  const registerTaskAdded = useTaskStore(s => s.registerTaskAdded);
  const updateTask = useTaskStore(s => s.updateTask);
  const unarchiveTask = useTaskStore(s => s.unarchiveTask);
  const allTags = useTaskStore(useShallow(s => (visible ? s.allTags() : NO_TAGS)));
  const categories = useCategoryStore(useShallow(s => s.categories));
  // Archived people are out of the picker but never stripped off a task that
  // already names them, the same call TaskEditor makes.
  const people = usePersonStore(useShallow(s => s.people.filter(p => !p.archived)));
  const groups = usePersonGroupStore(useShallow(s => s.groups));
  // To name the project on the Project chip and in a title rule's caption.
  const projects = useProjectStore(useShallow(s => s.projects));
  // Read at reset time, so a default changed in the editor is picked up by
  // the next task rather than frozen at mount.
  const hostDefaultCategory = () =>
    (intoProjectId ? projects.find(p => p.id === intoProjectId)?.defaultTaskCategory : null) ?? null;
  // A default category Work mode hides would make the task vanish the moment it is
  // added, so it is swapped for the first picked one (utils/workMode.ts).
  const workMode = useSettingsStore(s => s.workMode);
  const visibleCategory = (category: string | null) => workModeCategory(category, workMode);
  // The project's own priority, difficulty and estimate, seeded the way its
  // category is, so the sheet shows what the task will get. Only the project the
  // sheet was opened into: one picked by hand mid-sheet is still covered by
  // newTaskFromDraft for difficulty, which the sheet leaves null until chosen.
  const hostFieldDefaults = () =>
    (intoProjectId ? projects.find(p => p.id === intoProjectId)?.taskDefaults : null) ?? null;
  const tasks = useTaskStore(s => (visible ? s.tasks : NO_TASKS));
  const dayResetTime = useSettingsStore(s => s.dayResetTime);
  const use24Hour = useSettingsStore(s => s.use24HourTime);
  // Where a new reminder starts out: the start of the task's time of day.
  const segmentStarts = useSettingsStore(useShallow(s => ({
    morning: s.morningStart, afternoon: s.afternoonStart, evening: s.eveningStart, night: s.nightStart,
  })));
  const mirroringMode = useSettingsStore(s => s.mirroringMode);
  const weekStartsOn = useSettingsStore(s => s.weekStartsOn);
  const newTaskDefaults = useSettingsStore(s => s.newTaskDefaults);
  const setNewTaskDefaults = useSettingsStore(s => s.setNewTaskDefaults);
  const chipUses = useSettingsStore(useShallow(s => s.chipUses));
  // Titles filed since the sheet opened, while "Add another" is on — the
  // sheet's own record of a burst, since nothing behind it is announcing them
  // (see createTask). Cleared with the rest of the draft when it reopens.
  const [burstAdded, setBurstAdded] = useState<string[]>([]);
  // One task, dose or event per opening. "Add another" stays open, so there the
  // next one is allowed once the fields have rendered empty.
  const once = useSubmitOnce(visible);
  // An event waits on the calendar before the sheet closes; a task doesn't.
  const addingEvent = useBusy();
  useEffect(() => once.release(), [burstAdded, once]);
  const titleRules = useSettingsStore(useShallow(s => s.titleRules));
  const kitchenEnabled = useSettingsStore(s => s.kitchenEnabled);
  const simpleTaskForm = useSettingsStore(s => s.simpleTaskForm);
  const simpleMode = useSettingsStore(s => s.simpleMode);
  // Which list this actually lands in: the caller's explicit choice (a
  // screen's current sub-view, a project's "unscheduled" drop) if it named
  // one, else Settings' destination default.
  const effectiveContext = context ?? newTaskDefaults.destination;
  // The date a fresh sheet opens with, absent a drop seed — factored out so
  // shaking off the seed chip can revert to exactly this rather than to a
  // second, drifting copy of the same rule.
  const defaultDueDate = () =>
    effectiveContext === 'later' ? getLogicalTomorrow(dayResetTime)
    : effectiveContext === 'inbox' || effectiveContext === 'unscheduled' ? null
    : getLogicalToday(dayResetTime);
  // Holds the task created by this sheet while its editor is open — only used
  // when newTaskDefaults.openEditorAfterQuickAdd is on (see createTask below).
  // ==== sheet-level state (keyboard, panels, post-create follow-ups) ====
  const [postCreateTask, setPostCreateTask] = useState<Task | null>(null);
  const closePostCreateEditor = useCallback(() => setPostCreateTask(null), []);
  const colors = useColors();
  const { isDark, shadows } = useTheme();
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const inputRef = useRef<TextInput>(null);
  const tagInputRef = useRef<TextInput>(null);
  const scaleAnim = useRef(new Animated.Value(0.95)).current;
  const translateYAnim = useRef(new Animated.Value(16)).current;
  const sheetOpacity = useRef(new Animated.Value(0)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  // Independent of the keyboard's own slide-up motion — rather than tracking
  // it 1:1 (which reads as the sheet getting shoved), the sheet glides to its
  // new centered resting spot on its own spring once the keyboard height is
  // known, landing shortly after the keyboard settles.
  const keyboardOffsetAnim = useRef(new Animated.Value(0)).current;
  // iOS rounds the keyboard's own top corners, and the sliver that curve
  // exposes is whatever sits behind it in the Modal — here, the dark blurred
  // backdrop. This backs that sliver with the same color as the accessory
  // bar above it, so the corner reads as a continuation of the bar rather
  // than a dim gap. Only needs to be as tall as the keyboard itself.
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  // Only while the sheet is open. It is mounted for the life of Today, and
  // listening all the time re-rendered it (and the editor beside it) on every
  // keyboard show and hide anywhere in the app: typing in the task editor's
  // title, a search field, any sheet. Opening reads where the keyboard is
  // now, which is what a listener that never stopped would have last heard.
  useEffect(() => {
    if (!visible) return;
    const openHeight = Keyboard.metrics()?.height ?? 0;
    setKeyboardHeight(openHeight);
    keyboardOffsetAnim.setValue(-openHeight / 2);
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const updateHeight = (e: { endCoordinates?: { height: number } }) => {
      const height = e.endCoordinates?.height ?? 0;
      if (height <= 0) return;
      setKeyboardHeight(height);
      Animated.spring(keyboardOffsetAnim, {
        toValue: -height / 2,
        ...animation.spring.smooth,
        useNativeDriver: true,
      }).start();
    };
    const showSub = Keyboard.addListener(showEvent, updateHeight);
    // TitleTokenAccessory/NumberPadAccessory's InputAccessoryView can attach
    // to the keyboard a frame after this field's first focus in a session —
    // iOS then reports the corrected total height (keyboard + accessory bar)
    // through keyboardWillChangeFrame rather than a second keyboardWillShow.
    // Without listening for it, keyboardHeight stays sized to the keyboard
    // alone: keyboardBacking and the sheet's own centering don't reserve
    // room for the bar, which then doesn't clear the keyboard.
    const changeFrameSub = Platform.OS === 'ios'
      ? Keyboard.addListener('keyboardWillChangeFrame', updateHeight)
      : null;
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
      Animated.spring(keyboardOffsetAnim, {
        toValue: 0,
        ...animation.spring.smooth,
        useNativeDriver: true,
      }).start();
    });
    return () => {
      showSub.remove();
      changeFrameSub?.remove();
      hideSub.remove();
    };
  }, [visible]);

  // The sheet centers in the full screen and, once the keyboard is up,
  // re-centers in what's left above it (see keyboardOffsetAnim). Left
  // unbounded, a sheet tall enough to need that room — several attribute
  // panels open, a long category grid — gets shifted until its own top,
  // title input included, is off the top of the screen. Capping it to the
  // space actually available and letting the rest scroll (below) keeps the
  // title in view no matter how tall the open panel is.
  const sheetMaxHeight = windowHeight - keyboardHeight - insets.top - insets.bottom - spacing.xl * 2;
  const textScaleFactor = useTextScale();
  const styles = useMemo(
    () => makeStyles(colors, sheetMaxHeight, textScaleFactor),
    [colors, sheetMaxHeight, textScaleFactor],
  );
  const fade = useScrollEdgeFade();

  // `onDone` runs after `onClose`, once the sheet has actually faded out —
  // callers that also need to change what's on screen behind the sheet (e.g.
  // switching Today's view to wherever a just-created task landed) pass it
  // here instead of doing that first. Doing it first used to change the
  // background while the sheet was still fully visible on top of it: a flash
  // of the wrong screen, then the sheet vanishing over it a beat later.
  const dismiss = (onDone?: () => void) => {
    Keyboard.dismiss();
    Animated.parallel([
      Animated.timing(scaleAnim, { toValue: 0.95, duration: landingDuration(animation.duration.dismiss), useNativeDriver: true }),
      Animated.timing(sheetOpacity, { toValue: 0, duration: landingDuration(animation.duration.dismiss), useNativeDriver: true }),
      Animated.timing(backdropOpacity, { toValue: 0, duration: landingDuration(animation.duration.fast), useNativeDriver: true }),
    ]).start(() => {
      scaleAnim.setValue(0.95);
      sheetOpacity.setValue(0);
      onClose();
      onDone?.();
    });
  };

  // ==== the draft: every field this sheet can set ====
  const [title, setTitle] = useState('');
  // The caret is tracked so TitleTokenAccessory's # / @ buttons know where to
  // splice in a token, and deliberately not rendered — see the hook's note on
  // why feeding it back through `selection` breaks ordinary typing.
  const titleCaret = useTitleSelection(title);
  const [priority, setPriority] = useState<Priority>(0);
  const [effort, setEffort] = useState<Effort>(0);
  // Null is unrated, the same as a task made anywhere else. No new-task
  // default seeds it: a rating is an answer about this task.
  const [difficulty, setDifficulty] = useState<Difficulty | null>(null);
  const rewardsEnabled = useSettingsStore(s => s.rewardsEnabled);
  const [estimatedMinutes, setEstimatedMinutes] = useState<number | null>(null);
  const [customEffortText, setCustomEffortText] = useState('');
  const [dueDate, setDueDate] = useState<Date | null>(null);
  // "~thu" read off the title: the date waits if that day is full (Task.slotIn).
  const [titleSlotIn, setTitleSlotIn] = useState(false);
  const [deadline, setDeadline] = useState<Date | null>(null);
  const [timeSegments, setTimeSegments] = useState<TimeOfDay[]>([]);
  // A reminder actually accepted off the offer below — nothing sets this on
  // its own, so an explicit clock time never schedules a notification
  // without a person choosing to.
  const [reminderTime, setReminderTime] = useState<Date | null>(null);
  // A pending suggestion, live only until the offer row is tapped or
  // dismissed — see applyParse, which is the only thing that sets it.
  const [reminderOffer, setReminderOffer] = useState<Date | null>(null);
  // What the reminder picker chose beyond the instant (an alarm, days before
  // the date, a fixed time zone, when it shows), written with the task so the
  // chip's picker drops nothing it offered.
  const [reminderSettings, setReminderSettings] = useState<QuickReminderSettings>(PLAIN_REMINDER);
  const [reminderPickerVisible, setReminderPickerVisible] = useState(false);
  // "What can I type?", from the "?" on the keyboard bar.
  const [phrasesVisible, setPhrasesVisible] = useState(false);
  // The template the typed title resembles, and the one being run from it.
  // Dismissals are per template for the rest of this add, so a "no" isn't
  // re-asked on the next keystroke.
  const [templateToApply, setTemplateToApply] = useState<TaskTemplate | null>(null);
  const [dismissedTemplateIds, setDismissedTemplateIds] = useState<ReadonlySet<string>>(() => new Set());
  // No field of its own in this sheet — see the seed prop's doc comment.
  const [windowStart, setWindowStart] = useState<string | null>(null);
  const [windowEnd, setWindowEnd] = useState<string | null>(null);
  // "after 3pm" off the schedule tooltip. Kept apart from the seed's window
  // above, which only applies while its chip is active: this one is the
  // title's, and lasts until another schedule phrase replaces it.
  const [titleWindowStart, setTitleWindowStart] = useState<string | null>(null);
  // "on the 10th and the 15th" off the schedule tooltip: the rest of the set,
  // and the due date it was parsed beside. Created as a series only while the
  // due date is still that day, so picking a different date afterwards drops
  // the set rather than splicing a picked date into a typed one.
  const [titleSeries, setTitleSeries] = useState<{ anchor: Date; extraDates: Date[] } | null>(null);
  // Off the waiting-on and subtask tooltips. Neither has a chip, so each
  // shows as a line under the title once accepted (see the applied lines).
  const [blockerIds, setBlockerIds] = useState<string[]>([]);
  // "only today" / "expires friday" off the schedule tooltip, and "don't …"
  // off the avoid tooltip. Same applied-line treatment as the two above.
  const [titleWindowEnd, setTitleWindowEnd] = useState<string | null>(null);
  // "after sunset" / "expires at dark" off the sun tooltip: the anchor each
  // bound follows, beside the clock time it resolved to in titleWindowStart /
  // titleWindowEnd (see Task.windowStartSun). Cleared with its clock time.
  const [titleWindowStartSun, setTitleWindowStartSun] = useState<string | null>(null);
  const [titleWindowEndSun, setTitleWindowEndSun] = useState<string | null>(null);
  const [polarity, setPolarity] = useState<Polarity>('positive');
  const [subtaskTitles, setSubtaskTitles] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  // Manual picks off the ambiguous-"@name" tooltip, keyed by lowercased token
  // text — see applyAmbiguousCandidate and applyMentionOverrides.
  const [personOverrides, setPersonOverrides] = useState<Record<string, string>>({});
  const [category, setCategory] = useState<string | null>(null);
  // Written by the Project chip (ProjectPickerSheet) or by a title rule. The
  // rule effect only moves it while it still holds what the rule last wrote,
  // so a project picked by hand isn't taken back by the next keystroke.
  const [projectId, setProjectId] = useState<string | null>(null);
  // What priority, effort and difficulty were last seeded to from a project's
  // defaults, so choosing another project re-seeds only a pill nobody touched.
  const fieldSeedRef = useRef<{ priority: Priority; effort: Effort; difficulty: Difficulty | null } | null>(null);
  // The project the picker last set, as opposed to one a title rule filled.
  const pickedProjectRef = useRef<string | null>(null);
  const pickProject = (id: string | null) => {
    pickedProjectRef.current = id;
    setProjectId(id);
  };
  // "Not on this task" for whatever a rule filled in. Sheet-lifetime, like
  // showAllChips: the next task starts from the rules again rather than
  // inheriting a decision made once about a different title.
  const [rulesOptedOut, setRulesOptedOut] = useState(false);
  const [linkUrl, setLinkUrl] = useState<string | null>(null);
  const [phoneNumber, setPhoneNumber] = useState<string | null>(null);
  const [emailAddress, setEmailAddress] = useState<string | null>(null);
  // Set once the person clears a number or address that "Call @name" filled in,
  // so it doesn't come straight back while the mention is still in the title.
  const [mentionContactOff, setMentionContactOff] = useState(false);
  const [type, setType] = useState<TaskKind>('task');
  const [timedMinutes, setTimedMinutes] = useState<number | null>(null);
  const [customTimedText, setCustomTimedText] = useState('');
  const [targetCount, setTargetCount] = useState<number | null>(null);
  const [targetUnit, setTargetUnit] = useState('');
  const [quotaPeriod, setQuotaPeriod] = useState<QuotaPeriod>('day');
  // "on the next sunny day" off the title tooltip (Task.weatherWait).
  const [weatherWait, setWeatherWait] = useState<WeatherCondition | null>(null);
  const weatherTasksOn = useSettingsStore(s => s.weatherTasks);
  // Read for the re-render alone: the sun tooltip resolves through
  // sunLocationOn, which reads the setting itself.
  const sunLocationSetting = useSettingsStore(s => s.sunLocation);
  const [chainItems, setChainItems] = useState<ChainItem[]>([]);
  // The step being renamed in the chain list, and what's typed so far.
  const [editingStepId, setEditingStepId] = useState<string | null>(null);
  const [editingStepTitle, setEditingStepTitle] = useState('');
  const [newStepTitle, setNewStepTitle] = useState('');
  const [customLinkText, setCustomLinkText] = useState('');
  // The app shortcuts stay folded unless the link already is one: most links are a web address.
  const [linkAppsOpen, setLinkAppsOpen] = useState(false);
  const [phoneText, setPhoneText] = useState('');
  const [emailText, setEmailText] = useState('');
  const [tagInput, setTagInput] = useState('');
  const [activePanel, setActivePanel] = useState<ActivePanel>(null);
  const savedLinks = useSavedLinks(kitchenEnabled, activePanel === 'link');
  // Lifts the toolbar's cap for this sheet only. Deliberately not persisted:
  // the folded chips are the rarely-wanted ones, so the next task starts from
  // the short toolbar again rather than inheriting a decision made once.
  const [showAllChips, setShowAllChips] = useState(false);
  const [recurrenceType, setRecurrenceType] = useState<RecurrenceType>('none');
  const [recurrenceInterval, setRecurrenceInterval] = useState(1);
  const [recurrenceDays, setRecurrenceDays] = useState<number[]>([]);
  const [recurrenceMonthDay, setRecurrenceMonthDay] = useState<number | null>(null);
  const [recurrenceWeekOrdinal, setRecurrenceWeekOrdinal] = useState<number | null>(null);
  const [recurrenceEndDate, setRecurrenceEndDate] = useState<string | null>(null);
  const [recurrenceCount, setRecurrenceCount] = useState<number | null>(null);
  const [recurrenceFromCompletion, setRecurrenceFromCompletion] = useState(false);
  const [supplyCount, setSupplyCount] = useState<number | null>(null);
  const [supplyUnit, setSupplyUnit] = useState('');
  // Natural-language suggestion measurements: mirror-text widths locate the
  // highlighted phrase so the tooltip can point at it.
  const [inputW, setInputW] = useState(0);
  // The title's natural single-line width, measured only while a highlight wants drawing.
  const [titleW, setTitleW] = useState(0);
  const [prefixW, setPrefixW] = useState<number | null>(null);
  const [matchW, setMatchW] = useState<number | null>(null);
  const [tooltipRowW, setTooltipRowW] = useState(0);
  const [bubbleW, setBubbleW] = useState(0);
  // Per-pill x/width for a multi-candidate suggestion row (ambiguousMention/
  // mentionSuggestion), so the caret below can aim at whichever pill sits
  // under the matched text instead of the raw pixel offset — which can land
  // in the gap between two pills, where there's nothing for it to touch.
  const [candidateLayouts, setCandidateLayouts] = useState<{ x: number; width: number }[]>([]);
  const setCandidateLayoutAt = (i: number, layout: { x: number; width: number }) => {
    setCandidateLayouts(prev => {
      const next = prev.slice();
      next[i] = layout;
      return next;
    });
  };
  const tooltipAnim = useRef(new Animated.Value(0)).current;
  const hadParse = useRef(false);
  // Which detected phrase the person said "no, leave it as text" to — keyed
  // by position + text so it resets the moment the title changes enough that
  // it isn't the same phrase anymore. Same mechanism as TaskEditor's own
  // schedule banner.
  const [dismissedMatchSignature, setDismissedMatchSignature] = useState<string | null>(null);
  const [whenPickerVisible, setWhenPickerVisible] = useState(false);
  const [categoryPickerVisible, setCategoryPickerVisible] = useState(false);
  const [projectPickerVisible, setProjectPickerVisible] = useState(false);
  // Whether the drop's placement still applies — the chip can shake it off.
  const [seedActive, setSeedActive] = useState(false);
  // Read only when the sheet opens: a seed that changes identity mid-edit must
  // not re-run the reset below and wipe what's already been typed.
  const seedRef = useRef(seed);
  seedRef.current = seed;

  /**
   * Every field back to what a freshly opened sheet shows, with no seed
   * applied. Two callers: the open effect below, which then layers the drop
   * seed on top, and a burst add (see createTask), which deliberately doesn't
   * get one — a dropped task's slot is a one-task intent, so "Add another"
   * isn't offered for a seeded sheet at all.
   *
   * Deliberately a plain function rather than a useCallback in the effect's
   * dependency array: it closes over newTaskDefaults, and an effect that
   * re-ran when those changed would wipe a half-typed task out from under the
   * user. The effect's deps stay exactly what they were.
   */
  const resetDraft = (nextTitle: string, opts?: { keepProject?: boolean }) => {
    // "Add another" keeps a project picked by hand: filling a project is the
    // case for adding several in a row. One a title rule chose isn't kept,
    // since the next title answers for itself.
    const keptProjectId = opts?.keepProject ? pickedProjectRef.current : null;
    if (!opts?.keepProject) pickedProjectRef.current = null;
    setTitle(nextTitle);
    titleCaret.resetCaret(nextTitle);
    setPriority(hostFieldDefaults()?.priority ?? newTaskDefaults.priority ?? 0);
    setEffort(hostFieldDefaults()?.effort ?? newTaskDefaults.effort ?? 0);
    setDifficulty(hostFieldDefaults()?.difficulty ?? newTaskDefaults.difficulty ?? null);
    fieldSeedRef.current = null;
    setEstimatedMinutes(null);
    setCustomEffortText('');
    setDueDate(defaultDueDate());
    setTimeSegments(newTaskDefaults.timeSegment ? [newTaskDefaults.timeSegment] : []);
    setWindowStart(null);
    setWindowEnd(null);
    setTags([]);
    setPersonOverrides({});
    setCategory(visibleCategory(hostDefaultCategory() ?? newTaskDefaults.category));
    setSeedActive(false);
    setLinkUrl(null);
    setPhoneNumber(null);
    setEmailAddress(null);
    setMentionContactOff(false);
    setDeadline(null);
    setReminderTime(null);
    setReminderOffer(null);
    setReminderSettings(PLAIN_REMINDER);
    setReminderPickerVisible(false);
    setPhrasesVisible(false);
    setType(initialType);
    setTimedMinutes(initialType === 'timed' ? DEFAULT_TIMED_MINUTES : null);
    setCustomTimedText('');
    setTargetCount(initialType === 'target' ? DEFAULT_TARGET_COUNT : null);
    setQuotaPeriod('day');
    setWeatherWait(null);
    setTitleWindowStart(null);
    setTitleWindowStartSun(null);
    setTitleSeries(null);
    setTitleSlotIn(false);
    setBlockerIds([]);
    setSubtaskTitles([]);
    setTitleWindowEnd(null);
    setTitleWindowEndSun(null);
    setPolarity('positive');
    setChainItems([]);
    setEditingStepId(null);
    setNewStepTitle('');
    setCustomLinkText('');
    setPhoneText('');
    setEmailText('');
    setTagInput('');
    setActivePanel(null);
    setShowAllChips(false);
    // A quota resets by spawning its next occurrence, so opening straight
    // into Target has to arrive with the repeat already on.
    setRecurrenceType(initialType === 'target' ? 'daily' : 'none');
    setRecurrenceInterval(1);
    setRecurrenceDays([]);
    setRecurrenceMonthDay(null);
    setRecurrenceWeekOrdinal(null);
    setRecurrenceEndDate(null);
    setRecurrenceCount(null);
    setRecurrenceFromCompletion(false);
    setSupplyCount(null);
    setSupplyUnit('');
    setProjectId(keptProjectId);
    setRulesOptedOut(false);
    appliedRuleRef.current = null;
    setPrefixW(null);
    setMatchW(null);
    tooltipAnim.setValue(0);
    hadParse.current = false;
    setDismissedMatchSignature(null);
    setTemplateToApply(null);
    setDismissedTemplateIds(new Set());
    setWhenPickerVisible(false);
    setCategoryPickerVisible(false);
    setProjectPickerVisible(false);
    setPostCreateTask(null);
  };

  // ==== effects: seeding and resetting the draft ====
  // A draft left by tapping outside the sheet (or swiping it away) rather than
  // by Cancel: the next plain open within QUICK_ADD_KEEP_DRAFT_MS picks it up
  // where it was, every chip included, since the sheet stays mounted and the
  // state is still here. A brush against the backdrop used to throw away a
  // half-typed task. An open that brings its own title or a drop seed, or a
  // different list or kind, starts fresh as before.
  const keptDraft = useRef<{ at: number; context: string; type: string } | null>(null);
  const dismissKeepingDraft = () => {
    keptDraft.current = title.trim()
      ? { at: Date.now(), context: effectiveContext, type: initialType }
      : null;
    dismiss();
  };
  const dismissDiscarding = () => {
    keptDraft.current = null;
    dismiss();
  };

  useEffect(() => {
    if (visible) {
      const kept = keptDraft.current;
      keptDraft.current = null;
      const resume = kept !== null
        && !initialTitle
        && !seedRef.current
        && kept.context === effectiveContext
        && kept.type === initialType
        && Date.now() - kept.at <= QUICK_ADD_KEEP_DRAFT_MS;
      if (!resume) resetDraft(initialTitle ?? '');
      // Applied after the reset rather than folded into it, so a drop's
      // category overrides the default instead of racing it.
      if (seedRef.current) {
        const seeded = seedRef.current;
        if (seeded.dueDate !== undefined) setDueDate(seeded.dueDate ? new Date(seeded.dueDate) : null);
        if (seeded.timeSegments) setTimeSegments(seeded.timeSegments);
        if (seeded.windowStart) setWindowStart(seeded.windowStart);
        if (seeded.windowEnd) setWindowEnd(seeded.windowEnd);
        if (seeded.category != null) setCategory(seeded.category);
        if (seeded.tags?.length) setTags(seeded.tags);
        setSeedActive(true);
      }
      setBurstAdded([]);
      scaleAnim.setValue(0.95);
      translateYAnim.setValue(16);
      sheetOpacity.setValue(0);
      backdropOpacity.setValue(0);
      keyboardOffsetAnim.setValue(0);
      Animated.parallel([
        Animated.spring(scaleAnim, { toValue: 1, ...animation.spring.smooth, useNativeDriver: true }),
        Animated.spring(translateYAnim, { toValue: 0, ...animation.spring.smooth, useNativeDriver: true }),
        Animated.timing(sheetOpacity, { toValue: 1, duration: animation.duration.normal, useNativeDriver: true }),
        Animated.timing(backdropOpacity, { toValue: 1, duration: animation.duration.normal, useNativeDriver: true }),
      ]).start();
      // Focus is requested from the SheetModal's `onShow` instead of here —
      // this effect fires the moment the `visible` prop flips, which can be a
      // commit or more before the native Modal has actually presented (see
      // the sibling-Modal sequencing note on SheetModal.tsx), and a `.focus()`
      // call before then is a silent no-op with nothing left to retry it.
    }
  }, [visible, effectiveContext, initialType, initialTitle]);

  // Title rules — the authored counterpart to the four parsers below (see
  // utils/titleRules.ts). Those read English and guess, so nothing they find
  // is applied until the tooltip is tapped; a rule is a filing decision the
  // user already wrote down, so it applies itself and says so in the caption
  // under the input. The strip half is deliberately *not* live: rewriting the
  // field someone is typing in would fight the cursor, so `cleanTitle` is
  // taken at handleAdd.
  const ruleFill = useMemo(
    () => (!rulesOptedOut && titleRules.length > 0 && title.trim()
      ? resolveTitleRules(title, titleRules)
      : null),
    [title, titleRules, rulesOptedOut],
  );

  /**
   * Exactly what the effect below last wrote, so a field the user has since
   * changed by hand is recognised and left alone — and so a rule that stops
   * matching (a keystroke later, the word is gone) takes its own values back
   * out instead of leaving them stranded. Comparing against the last write is
   * what makes this need no per-field "touched" bookkeeping: a value that
   * isn't what we put there is, by definition, someone else's.
   */
  const appliedRuleRef = useRef<{
    category: string | null;
    projectId: string | null;
    priority: Priority;
    effort: Effort;
    tags: string[];
    linkUrl: string | null;
  } | null>(null);

  useEffect(() => {
    if (!visible) return;
    // The baseline is what the sheet would hold with no rules at all — the
    // drop's category or Settings' default. A rule is one step more specific
    // than those, so it wins them, and losing the match hands the field back.
    // linkUrl has no such baseline (the sheet always opens with none), so its
    // base is simply null, same as projectId.
    const baseCategory = seedRef.current?.category ?? visibleCategory(hostDefaultCategory()
      ?? newTaskDefaults.category);
    const basePriority: Priority = hostFieldDefaults()?.priority ?? newTaskDefaults.priority ?? 0;
    const baseEffort: Effort = hostFieldDefaults()?.effort ?? newTaskDefaults.effort ?? 0;
    const prev = appliedRuleRef.current
      ?? { category: baseCategory, projectId: null, priority: basePriority, effort: baseEffort, tags: [], linkUrl: null };
    const next = {
      category: ruleFill?.category ?? baseCategory,
      projectId: ruleFill?.projectId ?? null,
      priority: ruleFill && ruleFill.priority !== 0 ? ruleFill.priority : basePriority,
      effort: ruleFill && ruleFill.effort !== 0 ? ruleFill.effort : baseEffort,
      tags: ruleFill?.tags ?? [],
      linkUrl: ruleFill?.linkUrl ?? null,
    };
    setCategory(cur => (cur === prev.category ? next.category : cur));
    setProjectId(cur => (cur === prev.projectId ? next.projectId : cur));
    setPriority(cur => (cur === prev.priority ? next.priority : cur));
    setEffort(cur => (cur === prev.effort ? next.effort : cur));
    setLinkUrl(cur => (cur === prev.linkUrl ? next.linkUrl : cur));
    // Tags accumulate rather than claim a slot (see resolveTitleRules), so the
    // reconcile is per tag: drop the ones this put there and the rule no
    // longer names, keep everything else exactly where it was.
    setTags(cur => {
      const kept = cur.filter(t => !prev.tags.includes(t) || next.tags.includes(t));
      return [...kept, ...next.tags.filter(t => !kept.includes(t))];
    });
    appliedRuleRef.current = next;
    // newTaskDefaults is read through a ref-like baseline that only matters at
    // open; re-running on it would fight a value already applied.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ruleFill, visible]);

  // A project picked by hand (or by a title rule) answers priority, estimate
  // and difficulty the way the project the sheet opened into does. A value the
  // person already changed is left alone, the same compare-to-what-we-put-there
  // reconcile the title rules above use.
  useEffect(() => {
    if (!visible) { fieldSeedRef.current = null; return; }
    const seedFor = (fd: TaskFieldDefaults | null | undefined) => ({
      priority: (fd?.priority ?? newTaskDefaults.priority ?? 0) as Priority,
      effort: (fd?.effort ?? newTaskDefaults.effort ?? 0) as Effort,
      difficulty: fd?.difficulty ?? newTaskDefaults.difficulty ?? null,
    });
    const next = seedFor((projectId ? projects.find(p => p.id === projectId)?.taskDefaults : null) ?? hostFieldDefaults());
    const prev = fieldSeedRef.current ?? seedFor(hostFieldDefaults());
    setPriority(cur => (cur === prev.priority ? next.priority : cur));
    setEffort(cur => (cur === prev.effort ? next.effort : cur));
    setDifficulty(cur => (cur === prev.difficulty ? next.difficulty : cur));
    fieldSeedRef.current = next;
    // Only a change of project re-seeds; the defaults read here are a baseline.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, visible]);

  /**
   * "“expense” → Work and #receipts" — the word that fired, and what it filled
   * in. Only names a field the rule *still* holds: the reconcile effect above
   * leaves a field alone the moment the user overrides it by hand (picking a
   * different category from the chip, say), so a rule's own guess can go
   * stale without ever being taken back out of state. Re-deriving "did this
   * field stay what the rule set" from current state — rather than trusting
   * ruleFill outright — is what makes an overridden field drop out of the
   * caption instead of continuing to name a category that's no longer
   * selected. When every field the rule set has been overridden, there's
   * nothing left for the caption to say, so it disappears rather than
   * showing a bare, now-meaningless keyword.
   */
  const ruleCaption = useMemo(() => {
    if (!ruleFill) return null;
    const stillSet = {
      category: ruleFill.category !== null && category === ruleFill.category ? ruleFill.category : null,
      projectId: ruleFill.projectId !== null && projectId === ruleFill.projectId ? ruleFill.projectId : null,
      priority: ruleFill.priority !== 0 && priority === ruleFill.priority ? ruleFill.priority : (0 as Priority),
      effort: ruleFill.effort !== 0 && effort === ruleFill.effort ? ruleFill.effort : (0 as Effort),
      linkUrl: ruleFill.linkUrl !== null && linkUrl === ruleFill.linkUrl ? ruleFill.linkUrl : null,
      tags: ruleFill.tags.filter(t => tags.includes(t)),
    };
    const targets = describeTitleRuleTargets(
      stillSet,
      stillSet.category ? categoryLabel(stillSet.category, categories) : null,
      projects.find(p => p.id === stillSet.projectId)?.title ?? null,
      stillSet.linkUrl ? linkLabel(stillSet.linkUrl, savedLinks.saved) : null,
    );
    if (targets.length === 0) return null;
    const word = ruleFill.matched[0].match.keyword;
    // An arrow: the word causes the targets.
    return `“${word}” → ${joinAnd(targets)}`;
  }, [ruleFill, categories, projects, category, projectId, priority, effort, linkUrl, tags]);

  // Natural-language scheduling: detect a trailing date/recurrence phrase in
  // the title ("go for a run on tuesday", "water plants every 3 days"). The
  // phrase is highlighted in the input and described in a tooltip; nothing is
  // applied until the user taps the tooltip.
  // ==== parsing the typed line: date, category/tags, link, phone, email, duration ====
  const parsed = useMemo(
    () => (title.trim() ? parseTaskInput(title, getLogicalNow(dayResetTime), new Date(), dayResetTime, polarity === 'negative') : null),
    [title, dayResetTime, polarity]
  );
  // "pay rent tmrw #home #errand" — one or more "#word" tokens, the first
  // naming a category and the rest naming tags (see
  // parseCategoryAndTagsInput for the priority rule). Same single tooltip
  // slot, checked right after the schedule phrase (and before link/phone/
  // duration below) so a trailing token that blocks the suffix-anchored
  // schedule match — the phrase has to reach the true end of the title —
  // doesn't leave both undetected: this fires instead, and once the token is
  // stripped the schedule phrase parses cleanly on the next keystroke or tap.
  // Only matches tokens that name a real category/tag, so a stray "#"
  // elsewhere in the title never lights it up.
  const categoryTagsParsed = useMemo(
    () => (!parsed && title.trim()
      ? parseCategoryAndTagsInput(title, categories.map(c => c.name), allTags)
      : null),
    [title, parsed, categories, allTags]
  );
  // "beach with @kel" where a Kelsey and a Kelsie both answer to it — the
  // one case a "@name" token can't resolve on its own (see matchPersonMentions'
  // doc comment) and so still needs the tooltip slot, right after the
  // category/tag token for the same reason peopleParsed used to sit here: a
  // sigil naming something that already exists. `personOverrides` is passed
  // through so a token already resolved by a previous pick stops reappearing.
  const ambiguousMention = useMemo(
    () => (!parsed && !categoryTagsParsed && title.trim()
      ? findAmbiguousMention(title, people, personOverrides)
      : null),
    [title, parsed, categoryTagsParsed, people, personOverrides]
  );
  // Hoisted above mentionSuggestion (which needs it) from where it otherwise
  // sits, right beside personMentions below.
  const groupTokens = useMemo(() => groupMentionTokens(), [people, groups]);
  // "beach with @lu" — a "@name" token still being typed, too short to have
  // resolved (or ruled out) on its own yet. Same single tooltip slot, checked
  // right after the ambiguous-mention case so a token that's already a
  // genuine collision keeps first claim on it; see getMentionSuggestions'
  // doc comment for exactly which tokens this does and doesn't cover.
  const mentionSuggestion = useMemo(
    () => (!parsed && !categoryTagsParsed && !ambiguousMention && title.trim()
      ? getPhraseMentionSuggestion(title, people, personOverrides) ?? getMentionSuggestions(title, people, groupTokens)
      : null),
    [title, parsed, categoryTagsParsed, ambiguousMention, people, groupTokens, personOverrides]
  );
  // Identifies the current candidate row (if any) by its pills, so the reset
  // below only fires when the row actually changes shape — a new token, a
  // different candidate list, or no row at all — rather than on every
  // keystroke. Without it, a stale per-pill layout from a previous,
  // differently-sized row could misdirect the caret aimed at a new one.
  const candidateRowKey = ambiguousMention
    ? `amb:${ambiguousMention.start}:${ambiguousMention.candidates.map(c => c.id).join(',')}`
    : mentionSuggestion
      ? `sug:${mentionSuggestion.start}:${mentionSuggestion.candidates.map(c => c.id).join(',')}`
      : null;
  useEffect(() => {
    setCandidateLayouts([]);
  }, [candidateRowKey]);
  // Everything a typed line can say after the schedule phrase, the "#word"
  // token and the "@name" mention: priority, project, chain, link, phone, email,
  // timer, supply, target, estimate, weather wait, sun window,
  // waiting on, subtasks, avoid. One suggestion at a time, in that order,
  // through pickTitleSuggestion (src/utils/titleSuggestion.ts), which the task
  // editor reads too so the two can't disagree about what a line means. Each
  // parser's own gate (plain kind, a repeat, the weather switch, ...) is the
  // context passed in below; its doc comment says why.
  // "book hotel +japan" — the "+" sigil for a project, resolved against the
  // live ones only (see parseProjectInput). A sigil like "#" and "!", so it's
  // checked beside them, ahead of the chain: a "+trip" inside a line that
  // also splits into steps belongs to the task, not to one step.
  //
  // Not offered on a sheet opened inside a project: createTask files the task
  // there whatever this says, and a tooltip setting a project that would then
  // be ignored is an input the save drops.
  const liveProjects = useMemo(
    () => projects.filter(p => !p.archived && !p.completedAt),
    [projects]
  );
  const sunDayStart = dueDate ? getTaskDayStart(dueDate, dayResetTime) : getCurrentDayStart();
  // "file taxes after get W-2" — waiting on another task. Matched strictly
  // (see parseWaitingOnInput) against live top-level tasks, one row per
  // series so a dated set doesn't read as several tasks of the same name.
  // Behind every other phrase: "after 3pm" and "after completion" are the
  // schedule tooltip's, which comes first.
  const waitCandidates = useMemo(() => {
    if (!visible) return [];
    const seen = new Set<string>();
    return tasks.filter(t => {
      if (t.parentId || t.completed || t.archived) return false;
      if (t.seriesId) {
        if (seen.has(t.seriesId)) return false;
        seen.add(t.seriesId);
      }
      return true;
    });
  }, [tasks, visible]);
  const titleSuggestion = useMemo(
    () => (!parsed && !categoryTagsParsed && !ambiguousMention && !mentionSuggestion
      ? pickTitleSuggestion(title, {
        plainKind: type === 'task',
        estimateOffered: isChipVisible(type, 'effort'),
        recurrenceType,
        recurrenceInterval,
        recurrenceDays,
        hasSeries: !!titleSeries,
        hasChainSteps: chainItems.length > 0,
        // Not offered on a sheet opened inside a project: createTask files the
        // task there whatever this says, and a tooltip setting a project that
        // would then be ignored is an input the save drops.
        projects: intoProjectId ? null : liveProjects,
        waitCandidates,
        weatherTasksOn,
        weatherWait,
        polarity,
        windowEnd: titleWindowEnd,
        sunClock: anchor => sunAnchorHHMM(anchor, sunDayStart, sunLocationOn(sunDayStart)),
      })
      : null),
    // sunLocation is a dep for the re-read alone: sunLocationOn reads it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [title, parsed, categoryTagsParsed, ambiguousMention, mentionSuggestion, type, recurrenceType, recurrenceInterval, recurrenceDays, titleSeries, chainItems, intoProjectId, liveProjects, waitCandidates, weatherTasksOn, weatherWait, polarity, titleWindowEnd, sunDayStart.getTime(), sunLocationSetting]
  );
  const titleSuggestionDescription = titleSuggestion
    ? describeTitleSuggestion(titleSuggestion, hhmm => formatHHMM(hhmm), savedLinks.saved)
    : null;
  const priorityParsed = titleSuggestion?.kind === 'priority' ? titleSuggestion.hit : null;
  const difficultyParsed = titleSuggestion?.kind === 'difficulty' ? titleSuggestion.hit : null;
  const projectParsed = titleSuggestion?.kind === 'project' ? titleSuggestion.hit : null;
  const chainParsed = titleSuggestion?.kind === 'chain' ? titleSuggestion.hit : null;
  const linkParsed = titleSuggestion?.kind === 'link' ? titleSuggestion.hit : null;
  const phoneParsed = titleSuggestion?.kind === 'phone' ? titleSuggestion.hit : null;
  const emailParsed = titleSuggestion?.kind === 'email' ? titleSuggestion.hit : null;
  const durationParsed = titleSuggestion?.kind === 'duration' ? titleSuggestion.hit : null;
  const supplyParsed = titleSuggestion?.kind === 'supply' ? titleSuggestion.hit : null;
  const targetParsed = titleSuggestion?.kind === 'target' ? titleSuggestion.hit : null;
  const estimateParsed = titleSuggestion?.kind === 'estimate' ? titleSuggestion.hit : null;
  const weatherParsed = titleSuggestion?.kind === 'weather' ? titleSuggestion.hit : null;
  const sunParsed = titleSuggestion?.kind === 'sun' ? titleSuggestion.hit : null;
  const waitingParsed = titleSuggestion?.kind === 'waiting' ? titleSuggestion.hit : null;
  const subtasksParsed = titleSuggestion?.kind === 'subtasks' ? titleSuggestion.hit : null;
  const avoidParsed = titleSuggestion?.kind === 'avoid' ? titleSuggestion.hit : null;
  // Whether the task being built is an avoid-task: the flag, on the one kind
  // that can hold it (a later switch to Timed or Target leaves it unset).
  const avoidsHere = polarity === 'negative' && type === 'task';
  const rawMatch = parsed
    ? { matchStart: parsed.matchStart, matchedText: parsed.matchedText }
    : categoryTagsParsed
      ? {
          matchStart: categoryTagsParsed.matchStart,
          matchedText: title.slice(categoryTagsParsed.matchStart, categoryTagsParsed.matchEnd),
        }
      : ambiguousMention
        ? {
            matchStart: ambiguousMention.start,
            matchedText: title.slice(ambiguousMention.start, ambiguousMention.end),
          }
      : mentionSuggestion
        ? {
            matchStart: mentionSuggestion.start,
            matchedText: title.slice(mentionSuggestion.start, mentionSuggestion.end),
          }
      : priorityParsed
        ? {
            matchStart: priorityParsed.matchStart,
            matchedText: title.slice(priorityParsed.matchStart, priorityParsed.matchEnd),
          }
      : difficultyParsed
        ? {
            matchStart: difficultyParsed.matchStart,
            matchedText: title.slice(difficultyParsed.matchStart, difficultyParsed.matchEnd),
          }
      : projectParsed
        ? {
            matchStart: projectParsed.matchStart,
            matchedText: title.slice(projectParsed.matchStart, projectParsed.matchEnd),
          }
      : chainParsed
        ? { matchStart: chainParsed.matchStart, matchedText: chainParsed.matchedText, wholeLine: true }
      : linkParsed
        ? { matchStart: linkParsed.matchStart, matchedText: linkParsed.url }
        : phoneParsed
          ? { matchStart: phoneParsed.matchStart, matchedText: phoneParsed.number }
          : emailParsed
            ? { matchStart: emailParsed.matchStart, matchedText: emailParsed.address }
            : durationParsed
              ? {
                  matchStart: durationParsed.matchStart,
                  matchedText: title.slice(durationParsed.matchStart, durationParsed.matchEnd),
                }
              : supplyParsed
                ? {
                    matchStart: supplyParsed.matchStart,
                    matchedText: title.slice(supplyParsed.matchStart, supplyParsed.matchEnd),
                  }
                : targetParsed
                  ? {
                      matchStart: targetParsed.matchStart,
                      matchedText: title.slice(targetParsed.matchStart, targetParsed.matchEnd),
                    }
                  : estimateParsed
                    ? {
                        matchStart: estimateParsed.matchStart,
                        matchedText: title.slice(estimateParsed.matchStart, estimateParsed.matchEnd),
                      }
                    : weatherParsed
                      ? {
                          matchStart: weatherParsed.matchStart,
                          matchedText: title.slice(weatherParsed.matchStart, weatherParsed.matchEnd),
                        }
                    : sunParsed
                      ? {
                          matchStart: sunParsed.matchStart,
                          matchedText: title.slice(sunParsed.matchStart, sunParsed.matchEnd),
                        }
                    : waitingParsed
                      ? {
                          matchStart: waitingParsed.matchStart,
                          matchedText: title.slice(waitingParsed.matchStart, waitingParsed.matchEnd),
                        }
                      : subtasksParsed
                        ? {
                            matchStart: subtasksParsed.matchStart,
                            matchedText: title.slice(subtasksParsed.matchStart, subtasksParsed.matchEnd),
                          }
                        : avoidParsed
                          ? {
                              matchStart: avoidParsed.matchStart,
                              matchedText: title.slice(avoidParsed.matchStart, avoidParsed.matchEnd),
                            }
                          : null;
  // The tooltip's own ✕ answers "not that" for this one phrase — comparing
  // by position+text (rather than a bare boolean) means editing the title so
  // a *different* phrase parses brings the tooltip straight back, with no
  // separate reset needed.
  const rawMatchSignature = rawMatch ? `${rawMatch.matchStart}|${rawMatch.matchedText}` : null;
  const matchDismissed = rawMatchSignature !== null && rawMatchSignature === dismissedMatchSignature;
  const activeMatch = matchDismissed ? null : rawMatch;
  // The "#cat #tag" token is the one parse applied without a tap (the effect
  // under applyCategoryTags, and resolveTags/resolveCategory/handleAdd as a
  // fallback), so it's the one that has to honor "Not that" by hand: every
  // other parse only ever applies from the tooltip or from Add while the
  // tooltip is showing, and a dismissal hides it from both.
  // When it's present it's always rawMatch (it outranks everything but
  // `parsed`, which excludes it), so matchDismissed is about this token.
  const categoryTagsKept = matchDismissed ? null : categoryTagsParsed;
  // A phrase is offered only once it has stayed the same for a moment, so
  // typing "Monika" quickly doesn't flash a "Mon" -> Monday bubble on the way.
  // Once it's showing it follows the typing with no delay, and it goes the
  // moment the phrase does. Only what is shown waits: Add still takes the
  // active match, as before.
  const [matchRevealed, setMatchRevealed] = useState(false);
  useEffect(() => {
    if (!activeMatch) {
      setMatchRevealed(false);
      return;
    }
    if (matchRevealed) return;
    const timer = setTimeout(() => setMatchRevealed(true), MATCH_REVEAL_DELAY_MS);
    return () => clearTimeout(timer);
  }, [activeMatch?.matchStart, activeMatch?.matchedText, matchRevealed]);
  const shownMatch = matchRevealed ? activeMatch : null;
  const matchEnd = activeMatch ? activeMatch.matchStart + activeMatch.matchedText.length : 0;

  // "beach with @gideon @tessa sat" — every "@name" token that resolves to
  // somebody already added. Unlike the tooltip chain above, a mention is never
  // stripped out of the title (see matchPersonMentions' doc comment) and needs
  // no tap to accept: nothing about the typed text changes, so there is
  // nothing to confirm. It resolves live as you type and renders as a token in
  // place; personIds is simply derived from whatever mentions are currently in
  // the title, the same way the tooltip parsers derive their own fields.
  //
  // A token more than one person answers to can't resolve this way no matter
  // what's typed next (see ambiguousMention above), so a pick made from that
  // tooltip is layered on top here instead of changing the title text — see
  // applyMentionOverrides' doc comment for why.
  const personMentions = useMemo(() => {
    // A multi-word name ("@eye j") stays plain until its tap-to-link row is
    // confirmed; see unconfirmedPhraseMentions.
    const matched = unconfirmedPhraseMentions(title, matchPersonMentions(title, people, groupTokens), personOverrides);
    return applyMentionOverrides(title, matched, personOverrides);
  }, [title, people, groupTokens, personOverrides]);
  const personIds = useMemo(
    () => [...new Set(personMentions.map(m => m.personId))],
    [personMentions]
  );
  // "Call @kelsey", "Text @kelsey", "Email @kelsey": a leading contact verb and
  // exactly one person named means the task gets that person's number (or
  // address) and so the row's call/text (or email) buttons, with nothing to
  // confirm. A number or address typed or picked by hand wins, and a group or
  // several people name no one in particular, so they add nothing.
  const mentionedContact = useMemo(() => {
    if (mentionContactOff || personIds.length !== 1) return { phone: null, email: null };
    return contactForMention(title, people.find(p => p.id === personIds[0]));
  }, [title, personIds, people, mentionContactOff]);
  const effectivePhone = phoneNumber ?? mentionedContact.phone;
  const effectiveEmail = emailAddress ?? mentionedContact.email;
  // Every mention's span, plus the tooltip's own match (if any) — merged so
  // the input overlay below can render both kinds of token with one pass.
  // A resolved mention is settled: it keeps its color but loses the fill, which
  // is left for what is still being typed or picked (the tooltip's own match).
  const settledMentionRanges = useMemo(
    () => mergeRanges(personMentions.map((m): [number, number] => [m.start, m.end])),
    [personMentions]
  );
  const highlightRanges = useMemo(() => {
    const ranges: [number, number][] = [];
    // A match that is the whole line (a chain) gets no highlight: the overlay
    // is a wrapping Text drawn over a single-line input that scrolls sideways,
    // so on a long line the two disagree about where the text is and the caret
    // ends up off the visible text. The tooltip still points at it.
    if (shownMatch && !shownMatch.wholeLine) ranges.push([shownMatch.matchStart, matchEnd]);
    return mergeRanges(ranges);
  }, [shownMatch, matchEnd]);
  // The overlay is a wrapping Text laid over a single-line input that scrolls
  // sideways, so it can only stand in for the input while the whole line fits.
  // Past that the two disagree about where the text is, and the caret lands off
  // the visible text. A line that has outgrown the field shows the plain input
  // (highlights are lost, but what's typed stays where the caret is).
  const wantsOverlay = highlightRanges.length > 0 || settledMentionRanges.length > 0;
  const titleFits = inputW === 0 || titleW <= inputW;
  const hasOverlay = wantsOverlay && titleFits;

  // Suggest previously-used titles that match what's being typed. Suppressed
  // while a schedule/link phrase is detected so the list doesn't fight the
  // tooltip that renders just below the input row.
  // Deferred: it scans every task, so it runs behind the keystroke rather
  // than holding the field up while it does.
  const suggestQuery = useDeferredValue(title);
  const suggestions = useMemo(
    () => (activeMatch ? [] : suggestTitles(tasks, suggestQuery)),
    [tasks, suggestQuery, activeMatch]
  );
  // Each suggestion's line of what it brings, keyed by the task it comes from.
  const suggestionMeta = useMemo(() => {
    const out = new Map<string, string[]>();
    for (const s of suggestions) {
      const source = tasks.find(t => t.id === s.taskId);
      out.set(s.taskId, source ? describeAgainFields(againFields(source)) : []);
    }
    return out;
  }, [suggestions, tasks]);

  // Picking a past title brings the rest of that task with it (its category,
  // tags, priority, estimate and link; see taskAgain.ts), each only into a
  // field nothing else has filled since the sheet opened: a value the
  // person or a title rule put there stays.
  const applySuggestion = (suggestion: TitleSuggestion) => {
    haptics.tap();
    setTitle(suggestion.title);
    titleCaret.moveCaret(suggestion.title);
    inputRef.current?.focus();
    const source = tasks.find(t => t.id === suggestion.taskId);
    if (!source) return;
    const fill = againFields(source);
    const base = appliedRuleRef.current;
    if (fill.category) setCategory(cur => (cur === (base?.category ?? null) ? fill.category : cur));
    if (fill.priority) setPriority(cur => (cur === (base?.priority ?? 0) ? fill.priority : cur));
    if (fill.effort) setEffort(cur => (cur === (base?.effort ?? 0) ? fill.effort : cur));
    if (fill.estimatedMinutes !== null) setEstimatedMinutes(cur => cur ?? fill.estimatedMinutes);
    if (fill.linkUrl) setLinkUrl(cur => cur ?? fill.linkUrl);
    if (fill.tags.length > 0) setTags(cur => [...cur, ...fill.tags.filter(t => !cur.includes(t))]);
  };

  // Splices a token in at the current cursor position, same as a normal
  // keypress would, rather than always appending to the end.
  const insertTitleToken = (token: string) => {
    haptics.tap();
    setTitle(titleCaret.insertToken(token));
  };

  // Choices that finish a sigil typed at the end of the title. Projects are
  // left out inside a project: createTask files the task there regardless.
  const titleChips = useMemo(
    () => tokenChipsFor(title, {
      categories: categories.map(c => c.name),
      categoryEmoji: Object.fromEntries(categories.filter(c => c.emoji).map(c => [c.name, c.emoji!])),
      tags: allTags,
      projects: intoProjectId ? [] : liveProjects.map(p => p.title),
      uses: chipUses,
    }),
    [title, categories, allTags, intoProjectId, liveProjects, chipUses]
  );
  const applyTitleChip = (chip: TokenChip) => {
    if (!titleChips) return;
    haptics.tap();
    const next = applyTokenChip(title, titleChips, chip);
    // A "#word" that names a real category or tag is applied and stripped by
    // the effect under applyCategoryTags, one commit after the title changes.
    // Writing it into the title first showed that commit: the tooltip and the
    // bar's confirm checkmark flashed for a frame. Resolving it here puts the
    // stripped title and the category/tags in the same update.
    // The other sigils (! ^ + ~) are not applied by an effect, so left in the
    // title they sat behind a tooltip and the checkmark waiting for a second
    // tap on what the chip already said. They resolve here the same way.
    const settle = (cleanTitle: string, apply: () => void) => {
      const nextTitle = withTrailingSpace(cleanTitle);
      setTitle(nextTitle);
      titleCaret.moveCaret(nextTitle);
      apply();
    };
    if (titleChips.kind === 'category') {
      const hit = parseCategoryAndTagsInput(next, categories.map(c => c.name), allTags);
      if (hit) {
        settle(hit.cleanTitle, () => {
          if (hit.category) setCategory(hit.category);
          if (hit.tags.length > 0) setTags(prev => [...new Set([...prev, ...hit.tags])]);
        });
        return;
      }
    } else if (titleChips.kind === 'priority') {
      const hit = parsePriorityInput(next);
      if (hit) { settle(hit.cleanTitle, () => setPriority(hit.priority)); return; }
    } else if (titleChips.kind === 'difficulty') {
      const hit = parseDifficultyInput(next);
      if (hit) { settle(hit.cleanTitle, () => setDifficulty(hit.difficulty)); return; }
    } else if (titleChips.kind === 'project' && !intoProjectId) {
      const hit = parseProjectInput(next, liveProjects);
      if (hit) { settle(hit.cleanTitle, () => setProjectId(hit.projectId)); return; }
    } else if (titleChips.kind === 'estimate' && isChipVisible(type, 'effort')) {
      const hit = parseEstimateInput(next);
      if (hit) {
        settle(hit.cleanTitle, () => {
          setEstimatedMinutes(hit.minutes);
          setEffort(minutesToEffort(hit.minutes));
          setCustomEffortText(ESTIMATE_PRESET_MINUTES.includes(hit.minutes) ? '' : String(hit.minutes));
        });
        return;
      }
    }
    setTitle(next);
    titleCaret.moveCaret(next);
  };

  // The measurements the bubble's position depends on all land after its first
  // render (the mirror text, the bubble and its row each report through
  // onLayout). Forget them when the phrase goes away so the next one can't be
  // placed from the last one's widths, and hold the entrance until every one
  // is in: a spring that starts on mount is already visible at the unmeasured
  // resting spot (the left edge) when the real position arrives.
  useEffect(() => {
    if (shownMatch) return;
    setPrefixW(null);
    setMatchW(null);
    setBubbleW(0);
    setTooltipRowW(0);
  }, [shownMatch]);
  const tooltipReady = shownMatch != null && prefixW != null && matchW != null && bubbleW > 0 && tooltipRowW > 0;

  // Pop the tooltip in once it is measured and placed (not on every keystroke
  // that merely extends the phrase).
  // JS-driven on purpose: the render that makes the tooltip ready is also the
  // one that moves the bubble off the left edge, and a native-driven spring
  // starts on the UI thread without waiting for that render to be mounted, so
  // the bubble could show at the left edge for a frame before jumping into
  // place. A JS-driven frame is a commit of its own, after the move.
  useEffect(() => {
    if (tooltipReady && !hadParse.current) {
      tooltipAnim.setValue(0);
      Animated.spring(tooltipAnim, { toValue: 1, ...animation.spring.bouncy, useNativeDriver: false }).start();
    } else if (!tooltipReady) {
      tooltipAnim.setValue(0);
    }
    hadParse.current = tooltipReady;
  }, [tooltipReady]);

  // Tooltip geometry: center the bubble under the highlighted phrase and aim
  // the caret at it, clamped to the row. The bubble stays at opacity 0 (see
  // tooltipReady) until every width here is known.
  const { bubbleLeft, caretLeft } = shownMatch
    ? aimTooltip({ prefixW, matchW, inputW, bubbleW, rowW: tooltipRowW, candidateLayouts })
    : { bubbleLeft: 0, caretLeft: 14 };

  // Apply the suggested schedule and strip the phrase from the title.
  const applyParse = () => {
    if (!parsed) return;
    haptics.success();
    animateLayout();
    const remindTitle = remindsFromTitle(parsed);
    const nextTitle = withTrailingSpace(remindTitle ?? parsed.cleanTitle);
    setTitle(nextTitle);
    titleCaret.moveCaret(nextTitle);
    setDueDate(parsed.schedule.dueDate);
    setTitleSlotIn(parsed.schedule.slotIn === true);
    // Only a phrase that names a deadline ("by Friday") replaces one; a plain
    // date phrase has no say about it, so an accepted deadline survives.
    setDeadline(parsed.schedule.deadline ?? deadline);
    setTitleWindowStart(parsed.schedule.windowStart ?? null);
    setTitleWindowEnd(parsed.schedule.windowEnd ?? null);
    setTitleWindowStartSun(null);
    setTitleWindowEndSun(null);
    setTitleSeries(parsed.schedule.extraDates?.length
      ? { anchor: parsed.schedule.dueDate, extraDates: parsed.schedule.extraDates }
      : null);
    setTimeSegments(parsed.schedule.timeSegments);
    setRecurrenceType(parsed.schedule.recurrenceType);
    setRecurrenceInterval(parsed.schedule.recurrenceInterval);
    setRecurrenceDays(parsed.schedule.recurrenceDays);
    setRecurrenceMonthDay(parsed.schedule.recurrenceMonthDay ?? null);
    setRecurrenceWeekOrdinal(parsed.schedule.recurrenceWeekOrdinal ?? null);
    setRecurrenceEndDate(parsed.schedule.recurrenceEndDate ?? null);
    setRecurrenceCount(parsed.schedule.recurrenceCount ?? null);
    setRecurrenceFromCompletion(parsed.schedule.recurrenceFromCompletion ?? false);
    // A literal clock reading ("5pm") is otherwise discarded entirely —
    // dueDate lands on noon and timeSegments only keeps the coarse
    // morning/afternoon/evening bucket (see ParsedSchedule.explicitClockTime).
    // Surface it as something to accept rather than silently scheduling a
    // notification for it.
    //
    // "remind me to … at 4pm" already chose, so that one is set rather than
    // offered (the tooltip says so before it's tapped).
    // scheduleClockInstant places the hour on the due day's *logical* day, so a
    // time before dayResetTime is the small hours at that day's end rather
    // than an instant already past on its calendar date.
    const clockAt = scheduleClockInstant(parsed.schedule, dayResetTime);
    if (clockAt && remindTitle) {
      setReminderTime(clockAt);
      setReminderSettings(PLAIN_REMINDER);
      setReminderOffer(null);
      // The editor asks here too: "remind me to" is the person asking for one.
      void askForReminderPermissionIfNeeded();
    } else if (clockAt && !reminderTime) {
      setReminderOffer(clockAt);
    } else {
      setReminderOffer(null);
    }
  };

  const acceptReminderOffer = () => {
    if (!reminderOffer) return;
    haptics.success();
    setReminderTime(reminderOffer);
    setReminderSettings(PLAIN_REMINDER);
    setReminderOffer(null);
    // Accepting the offer is the person asking for a reminder: ask for the
    // permission now if it has never been asked.
    void askForReminderPermissionIfNeeded();
  };

  // Behind every phrase tooltip and the reminder offer: those answer what the
  // line says, this answers what it resembles.
  const templates = useTemplateStore(s => s.templates);
  const templateOffer = useMemo(
    () => (visible && !activeMatch && !reminderOffer ? matchTemplate(title, templates, dismissedTemplateIds) : null),
    [visible, activeMatch, reminderOffer, title, templates, dismissedTemplateIds],
  );
  const openTemplateOffer = () => {
    if (!templateOffer) return;
    haptics.tap();
    Keyboard.dismiss();
    setTemplateToApply(templateOffer);
  };
  const dismissTemplateOffer = () => {
    if (!templateOffer) return;
    haptics.tap();
    animateLayout();
    setDismissedTemplateIds(prev => new Set(prev).add(templateOffer.id));
  };

  const dismissReminderOffer = () => {
    haptics.tap();
    setReminderOffer(null);
  };

  // Apply the detected "#category"/"#tag" tokens and strip them from the title.
  const applyCategoryTags = () => {
    if (!categoryTagsParsed) return;
    haptics.success();
    animateLayout();
    const nextTitle = withTrailingSpace(categoryTagsParsed.cleanTitle);
    setTitle(nextTitle);
    titleCaret.moveCaret(nextTitle);
    if (categoryTagsParsed.category) setCategory(categoryTagsParsed.category);
    if (categoryTagsParsed.tags.length > 0) {
      setTags(prev => [...new Set([...prev, ...categoryTagsParsed.tags])]);
    }
  };

  // Auto-accept a "#word" token the moment it names a real category or tag,
  // rather than waiting on the tooltip tap — matches how an "@name" mention
  // resolves live above. The one thing a mention doesn't have to worry about
  // is that applying this one rewrites the title, so this only fires once
  // there's text past the matched token (another word, a space, a second
  // tag): that's the signal the token itself is done growing, not a
  // still-being-typed prefix a further keystroke would have changed the
  // meaning of. A token sitting at the very end of the title is still
  // covered — handleAdd applies it as a fallback right before saving.
  useEffect(() => {
    if (categoryTagsKept && categoryTagsKept.matchEnd < title.length) {
      applyCategoryTags();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryTagsKept]);

  // Record a pick off the ambiguous-token list. Unlike every other tooltip
  // here, this doesn't touch the title text — matchPersonMentions can't be
  // made to resolve "@sam" on its own no matter what's typed next when two
  // people share the whole first name, and the token grammar has no way to
  // spell a two-word full name inline to disambiguate that way either (see
  // applyMentionOverrides). So the pick is recorded by token text instead,
  // and layered back onto the live matches on every render.
  const applyAmbiguousCandidate = (personId: string) => {
    if (!ambiguousMention) return;
    haptics.success();
    animateLayout();
    setPersonOverrides(prev => ({ ...prev, [ambiguousMention.token]: personId }));
  };

  // Completes an in-progress "@lu" to "@Luke " — unlike applyAmbiguousCandidate,
  // this rewrites the title rather than recording an override: the typed
  // prefix doesn't yet spell any name exactly, so there's no collision an
  // override would need to work around. matchPersonMentions picks the
  // completed word up and tints it on the very next render, same as if it
  // had been typed out by hand. See getMentionSuggestions' doc comment.
  const applyMentionSuggestion = (candidate: MentionSuggestionCandidate) => {
    if (!mentionSuggestion) return;
    haptics.success();
    animateLayout();
    if (mentionSuggestion.exact) {
      // The name is already typed in full, so confirming records the link and leaves the text alone.
      setPersonOverrides(prev => ({
        ...prev,
        [phraseOverrideKey(title.slice(mentionSuggestion.start + 1, mentionSuggestion.end))]: candidate.id,
      }));
      return;
    }
    const next = `${title.slice(0, mentionSuggestion.start)}@${candidate.resolveKey} `;
    setTitle(next);
    titleCaret.moveCaret(next);
  };

  // Apply the detected link and strip it from the title.
  // Apply the detected "!word" priority token and strip it from the title.
  const applyPriority = () => {
    if (!priorityParsed) return;
    haptics.success();
    animateLayout();
    const nextTitle = withTrailingSpace(priorityParsed.cleanTitle);
    setTitle(nextTitle);
    titleCaret.moveCaret(nextTitle);
    setPriority(priorityParsed.priority);
  };

  // Apply the detected "^word" difficulty token and strip it from the title.
  const applyDifficulty = () => {
    if (!difficultyParsed) return;
    haptics.success();
    animateLayout();
    const nextTitle = withTrailingSpace(difficultyParsed.cleanTitle);
    setTitle(nextTitle);
    titleCaret.moveCaret(nextTitle);
    setDifficulty(difficultyParsed.difficulty);
  };

  // Apply the detected "->" chain: the first step becomes the task's own
  // title, the rest become chainItems. Typing "->" is someone describing a
  // chain in their own words, so accepting it switches the sheet into that
  // mode the same way applyDuration switches into Timed.
  const applyChain = () => {
    if (!chainParsed) return;
    haptics.success();
    animateLayout();
    const [first, ...rest] = chainParsed.steps;
    setTitle(first.title);
    titleCaret.moveCaret(first.title);
    setType('chain');
    if (first.estimatedMinutes !== null) setEstimatedMinutes(first.estimatedMinutes);
    if (first.linkUrl !== null) setLinkUrl(first.linkUrl);
    setChainItems(rest.map(step => ({
      id: generateId(),
      title: step.title,
      estimatedMinutes: step.estimatedMinutes,
      linkUrl: step.linkUrl,
    })));
  };

  const applyLink = () => {
    if (!linkParsed) return;
    haptics.success();
    animateLayout();
    const nextTitle = withTrailingSpace(linkParsed.cleanTitle);
    setTitle(nextTitle);
    titleCaret.moveCaret(nextTitle);
    setLinkUrl(linkParsed.url);
  };

  // Apply the detected number and strip it from the title.
  const applyPhone = () => {
    if (!phoneParsed) return;
    haptics.success();
    animateLayout();
    const nextTitle = withTrailingSpace(phoneParsed.cleanTitle);
    setTitle(nextTitle);
    titleCaret.moveCaret(nextTitle);
    setPhoneNumber(phoneParsed.number);
  };

  // Apply the detected email address and strip it from the title.
  const applyEmail = () => {
    if (!emailParsed) return;
    haptics.success();
    animateLayout();
    const nextTitle = withTrailingSpace(emailParsed.cleanTitle);
    setTitle(nextTitle);
    titleCaret.moveCaret(nextTitle);
    setEmailAddress(emailParsed.address);
  };

  // Apply the detected duration and strip the phrase from the title. Typing
  // "for 15 minutes" is someone describing a timed task in their own words, so
  // accepting it switches the sheet into that mode rather than quietly setting
  // a field they'd have no way to see.
  const applyDuration = () => {
    if (!durationParsed) return;
    haptics.success();
    animateLayout();
    const nextTitle = withTrailingSpace(durationParsed.cleanTitle);
    setTitle(nextTitle);
    titleCaret.moveCaret(nextTitle);
    setType('timed');
    setTimedMinutes(durationParsed.minutes);
    setCustomTimedText('');
  };

  const applySupply = () => {
    if (!supplyParsed) return;
    haptics.success();
    animateLayout();
    const nextTitle = withTrailingSpace(supplyParsed.cleanTitle);
    setTitle(nextTitle);
    titleCaret.moveCaret(nextTitle);
    setSupplyCount(clampSupplyCount(supplyParsed.count));
    setSupplyUnit(supplyParsed.unit ?? '');
  };

  // Same as applyDuration: typing "8 times a day" is describing a target, so
  // accepting it switches the sheet into Target with the count set and the
  // repeat on (a target resets by repeating, daily or weekly to match its
  // period, as resetForm does when the sheet opens straight into Target).
  const applyTarget = () => {
    if (!targetParsed) return;
    haptics.success();
    animateLayout();
    const nextTitle = withTrailingSpace(targetParsed.cleanTitle);
    setTitle(nextTitle);
    titleCaret.moveCaret(nextTitle);
    setType('target');
    setTargetCount(targetParsed.count);
    setQuotaPeriod(targetParsed.period);
    setRecurrenceType(targetParsed.period === 'week' ? 'weekly' : 'daily');
  };

  // Fills the Effort chip's custom field, exactly as typing the minutes into
  // it would, so the chip reads the estimate and the panel shows where it
  // came from.
  const applyEstimate = () => {
    if (!estimateParsed) return;
    haptics.success();
    animateLayout();
    const nextTitle = withTrailingSpace(estimateParsed.cleanTitle);
    setTitle(nextTitle);
    titleCaret.moveCaret(nextTitle);
    setEstimatedMinutes(estimateParsed.minutes);
    setEffort(minutesToEffort(estimateParsed.minutes));
    setCustomEffortText(ESTIMATE_PRESET_MINUTES.includes(estimateParsed.minutes) ? '' : String(estimateParsed.minutes));
  };

  // Holds the task for that kind of day. Nothing else on the sheet changes:
  // the appliedLine below says it is set, and its ✕ takes it back off.
  const applyWeather = () => {
    if (!weatherParsed) return;
    haptics.success();
    animateLayout();
    const nextTitle = withTrailingSpace(weatherParsed.cleanTitle);
    setTitle(nextTitle);
    titleCaret.moveCaret(nextTitle);
    setWeatherWait(weatherParsed.condition);
  };

  // Sets one bound of the window to follow the sun, with the clock time it
  // comes to on the task's day beside it. The applied line says which.
  const applySun = () => {
    if (!sunParsed) return;
    haptics.success();
    animateLayout();
    const nextTitle = withTrailingSpace(sunParsed.cleanTitle);
    setTitle(nextTitle);
    titleCaret.moveCaret(nextTitle);
    if (sunParsed.bound === 'start') {
      setTitleWindowStart(sunParsed.clock);
      setTitleWindowStartSun(sunParsed.anchor);
    } else {
      setTitleWindowEnd(sunParsed.clock);
      setTitleWindowEndSun(sunParsed.anchor);
    }
  };

  const applyProject = () => {
    if (!projectParsed) return;
    haptics.success();
    animateLayout();
    const nextTitle = withTrailingSpace(projectParsed.cleanTitle);
    setTitle(nextTitle);
    titleCaret.moveCaret(nextTitle);
    setProjectId(projectParsed.projectId);
  };

  const applyWaiting = () => {
    if (!waitingParsed) return;
    haptics.success();
    animateLayout();
    const nextTitle = withTrailingSpace(waitingParsed.cleanTitle);
    setTitle(nextTitle);
    titleCaret.moveCaret(nextTitle);
    setBlockerIds(prev => (prev.includes(waitingParsed.taskId) ? prev : [...prev, waitingParsed.taskId]));
  };

  const applySubtasks = () => {
    if (!subtasksParsed) return;
    haptics.success();
    animateLayout();
    const nextTitle = withTrailingSpace(subtasksParsed.cleanTitle);
    setTitle(nextTitle);
    titleCaret.moveCaret(nextTitle);
    setSubtaskTitles(prev => [...prev, ...subtasksParsed.subtasks]);
  };

  // Leaves the title alone: "No snacking after 8pm" is the habit's name. An
  // "until 4pm" on the end becomes the time its day counts as clean.
  const applyAvoid = () => {
    if (!avoidParsed) return;
    haptics.success();
    animateLayout();
    setPolarity('negative');
    if (avoidParsed.endsAt) {
      setTitleWindowEnd(avoidParsed.endsAt);
      setTitleWindowEndSun(null);
    }
  };

  // Whichever single tooltip is currently up, applied — shared by the
  // tooltip bubble's own tap and the accessory bar's confirm checkmark
  // (TitleTokenAccessory), a second way to accept it without looking away
  // from the keyboard. Excludes ambiguousMention on purpose: that state
  // offers a row of candidate pills instead of one thing to confirm. A
  // mention suggestion with exactly one candidate is one thing to confirm.
  const soleMentionCandidate = mentionSuggestion?.candidates.length === 1
    ? mentionSuggestion.candidates[0]
    : null;
  const applyActiveParse = () => {
    if (soleMentionCandidate) applyMentionSuggestion(soleMentionCandidate);
    else if (parsed) applyParse();
    else if (categoryTagsParsed) applyCategoryTags();
    else if (priorityParsed) applyPriority();
    else if (difficultyParsed) applyDifficulty();
    else if (projectParsed) applyProject();
    else if (chainParsed) applyChain();
    else if (linkParsed) applyLink();
    else if (phoneParsed) applyPhone();
    else if (emailParsed) applyEmail();
    else if (durationParsed) applyDuration();
    else if (supplyParsed) applySupply();
    else if (targetParsed) applyTarget();
    else if (estimateParsed) applyEstimate();
    else if (weatherParsed) applyWeather();
    else if (sunParsed) applySun();
    else if (waitingParsed) applyWaiting();
    else if (subtasksParsed) applySubtasks();
    else if (avoidParsed) applyAvoid();
  };
  const confirmVisible = activeMatch !== null && !ambiguousMention && (!mentionSuggestion || soleMentionCandidate !== null);

  // "No, that's just part of the title" — leaves the title and every other
  // field untouched, just drops the tooltip for this phrase.
  const dismissActiveParse = () => {
    if (!activeMatch) return;
    haptics.tap();
    animateLayout();
    setDismissedMatchSignature(`${activeMatch.matchStart}|${activeMatch.matchedText}`);
  };

  const addStep = (stepTitle: string) => {
    const t = stepTitle.trim();
    if (!t) return;
    haptics.tap();
    animateLayout();
    setChainItems(prev => [...prev, { id: generateId(), title: t, estimatedMinutes: null }]);
    setNewStepTitle('');
  };

  const removeStep = (id: string) => {
    haptics.tap();
    animateLayout();
    setChainItems(prev => prev.filter(s => s.id !== id));
    if (editingStepId === id) setEditingStepId(null);
  };

  // Tap a step to rename it in place. Only the title changes: the step's
  // estimate and link, which a typed "->" chain can carry, stay as they were.
  const startEditStep = (item: ChainItem) => {
    setEditingStepId(item.id);
    setEditingStepTitle(item.title);
  };

  // Runs on submit and on blur. A cleared field keeps the old title rather than
  // making an empty step; the ✕ is how a step is removed.
  const commitStepEdit = () => {
    const id = editingStepId;
    if (id === null) return;
    const t = editingStepTitle.trim();
    if (t) setChainItems(prev => prev.map(s => (s.id === id ? { ...s, title: t } : s)));
    setEditingStepId(null);
  };

  // A step typed but not yet submitted still counts — the main add button is
  // right there, and losing the last step to an un-hit return key is the
  // failure this mode would be judged on.
  const pendingStep = newStepTitle.trim();
  const resolvedChainItems = useMemo(
    // The id is regenerated on each keystroke and only ever committed by
    // createTask, so churn here costs nothing.
    () => (pendingStep ? [...chainItems, { id: generateId(), title: pendingStep, estimatedMinutes: null }] : chainItems),
    [chainItems, pendingStep],
  );

  // The set's other dates, while the due date is still the day they were
  // typed beside (see titleSeries).
  const seriesExtraDates = titleSeries && dueDate && isSameDay(dueDate, titleSeries.anchor)
    ? titleSeries.extraDates
    : [];

  // The wait only survives on a plain one-off, the same rule the editor applies
  // on save: a Target or a repeat chosen after accepting the phrase drops it.
  const weatherWaitHere = weatherWait !== null && type === 'task' && recurrenceType === 'none' && seriesExtraDates.length === 0 && chainItems.length === 0;
  // The repeat it skips has to survive too: a later switch to a one-off or an
  // hourly repeat drops it, the editor's rule on save.

  const typeValues: TypeValues = {
    // Always empty here, for the same reason healthMetric is null: quick add
    // has no Rotation kind to pick, and a set is authored in the editor.
    rotationEnabled: false,
    rotationItems: [],
    timedMinutes,
    targetCount,
    targetUnit,
    quotaPeriod,
    // Always null here: quick add has no Health kind to pick. The kind picker
    // deliberately lives in the editor (see taskKinds.ts), and a sheet whose
    // job is capturing a title in two taps is the wrong place to ask which
    // Apple Health reading a task should watch.
    healthMetric: null,
    healthTarget: null,
    chainItems: resolvedChainItems,
    recurrenceType,
    effort,
    estimatedMinutes,
  };
  const summary = typeSummary(type, typeValues);
  const blocked = blockedReason(type, typeValues);


  // A countdown no preset names, so it came from the field or the title.
  const customTimedActive = timedMinutes != null && !(TIMED_MINUTE_OPTIONS as readonly number[]).includes(timedMinutes);

  const applyCustomTimed = (text: string) => {
    setCustomTimedText(text);
    const n = parseInt(text, 10);
    setTimedMinutes(Number.isFinite(n) && n > 0 ? n : null);
  };

  const commitCustomLink = () => {
    const typed = customLinkText.trim();
    const finish = (t: string) => { setLinkUrl(t || null); setActivePanel(null); };
    if (linkNeedsAnswer(savedLinks.saved, typed, linkUrl)) void askAboutLink(typed).then(finish);
    else finish(settledLink(typed));
  };

  const commitPhone = () => {
    const t = phoneText.trim();
    setPhoneNumber(t || null);
    setActivePanel(null);
  };

  const commitEmail = () => {
    const t = emailText.trim();
    setEmailAddress(t || null);
    setActivePanel(null);
  };

  // Add/Open full can fire before the link/phone/email/tag fields' own blur
  // or Enter has committed their text — same race TaskEditor's
  // resolveLinkUrl/resolvePhoneNumber/resolveEmailAddress guard against.
  // Read the live text box instead of trusting state that may not have
  // caught up yet.
  const resolveLinkUrl = () => {
    const t = settledLink(customLinkText);
    return activePanel === 'link' && t ? t : linkUrl;
  };
  const resolvePhoneNumber = () => {
    const t = phoneText.trim();
    return activePanel === 'phone' && t ? t : effectivePhone;
  };
  const resolveEmailAddress = () => {
    const t = emailText.trim();
    return activePanel === 'email' && t ? t : effectiveEmail;
  };
  const resolveTags = () => {
    const t = tagInput.trim().toLowerCase();
    const base = t && !tags.includes(t) ? [...tags, t] : tags;
    // Same race, for a "#tag" token still sitting unconfirmed at the very end
    // of the title — the auto-accept effect only fires once something
    // follows the token, so hitting Add straight off the last keystroke
    // needs this fallback too.
    return categoryTagsKept?.tags.length
      ? [...new Set([...base, ...categoryTagsKept.tags])]
      : base;
  };
  const resolveCategory = () => categoryTagsKept?.category ?? category;

  // ==== creating the task ====
  // The burst mode itself. Gated on there being no drop seed, so the toggle is
  // neither shown nor honoured for a sheet opened by dragging the add button
  // onto a spot in the list.
  //
  // One seed is the exception: a section and nothing else. Filling a section
  // is the case for adding several in a row, and every task it makes belongs
  // in the same section, so the seed is kept for each rather than spent.
  // A tag's page seeds the same way: every task added there carries the tag.
  const sectionOnlySeed = (!!seed?.groupId || !!seed?.tags?.length) && seed.dueDate === undefined && !seed.timeSegments
    && !seed.windowStart && !seed.pinned && seed.category == null;
  const keepOpen = newTaskDefaults.keepOpenAfterQuickAdd && (!seedActive || sectionOnlySeed);

  // A weekly target typed partway through a week starts with fewer that week,
  // the editor's default (see firstWeekPatch). There's no room for the
  // editor's toggle here, so the caption under the stepper says what the
  // first week will ask for, and the editor can turn it off afterwards.
  const firstWeekDayStart = firstWeekAnchor(dueDate ? getTaskDayStart(dueDate, dayResetTime) : null, getCurrentDayStart());
  const firstWeekDaysLeft = weekDaysLeft(firstWeekDayStart, weekStartsOn);
  const firstWeekCount = type === 'target' && quotaPeriod === 'week' && targetCount !== null
    ? proratedWeeklyTarget(targetCount, firstWeekDaysLeft)
    : null;

  const createTask = (finalTitle: string) => {
    if (!once.claim()) return;
    haptics.success();
    animateLayout();
    const baked = bakedFields(type, typeValues);
    const task = addTask({
      title: finalTitle,
      priority,
      difficulty: avoidsHere ? null : difficulty,
      ...baked,
      dueDate: dueDate?.toISOString() ?? null,
      deadline: deadline?.toISOString() ?? null,
      timeSegments,
      reminderTime: reminderTime?.toISOString() ?? null,
      ...(reminderTime ? {
        reminderKind: reminderSettings.kind,
        reminderOffsetDays: reminderSettings.offsetDays,
        reminderTimeAnchor: reminderSettings.anchor,
        reminderTracksVisibility: reminderSettings.tracksVisibility,
      } : {}),
      tags: resolveTags(),
      personIds,
      category: resolveCategory(),
      linkUrl: resolveLinkUrl(),
      phoneNumber: resolvePhoneNumber(),
      emailAddress: resolveEmailAddress(),
      // The project the sheet was opened in wins over one a title rule named:
      // a task typed on a project's own page belongs to that project.
      projectId: intoProjectId ?? projectId,
      // recurrenceType deliberately absent — it comes from `baked` above,
      // which is what turns a Target into a daily task.
      recurrenceInterval,
      recurrenceDays,
      recurrenceMonthDay,
      recurrenceWeekOrdinal,
      recurrenceEndDate,
      recurrenceCount,
      recurrenceFromCompletion,
      // Cleared with the repeat it depends on, the same reset the editor does
      // on save: a supply rides onto a successor, and a one-off spawns none.
      // `baked` is what decides recurrenceType here (a Target becomes daily),
      // so this reads the same source rather than the raw chip state.
      supplyCount: (baked.recurrenceType ?? 'none') !== 'none' ? supplyCount : null,
      supplyUnit: (baked.recurrenceType ?? 'none') !== 'none' && supplyCount !== null ? supplyUnit.trim() || null : null,
      // addTask takes both, and ignores sortOrder — a drop that also wants a
      // position splices it in afterwards, from onCreated.
      ...(seedActive && seed?.groupId ? { groupId: seed.groupId } : {}),
      ...(seedActive && seed?.pinned ? { pinned: true } : {}),
      ...(seedActive && seed?.windowStart ? { windowStart: seed.windowStart, windowEnd: seed.windowEnd ?? null } : {}),
      // After the seed's, so the title's own "after 3pm" wins over a drop.
      ...(titleWindowStart ? { windowStart: titleWindowStart, windowStartSun: titleWindowStartSun } : {}),
      ...(blockerIds.length > 0 ? blockerFields(blockerIds) : {}),
      ...(titleWindowEnd ? { windowEnd: titleWindowEnd, windowEndSun: titleWindowEndSun } : {}),
      ...(weatherWaitHere ? { weatherWait } : {}),
      ...(titleSlotIn && dueDate ? { slotIn: true } : {}),
      // Plain kind only, the editor's rule: every other kind is a way of
      // completing something, and an avoid-task is never completed.
      ...(avoidsHere ? { polarity: 'negative' as const, showStreak: true } : {}),
    // skipTitleRules: this sheet already resolved them, a keystroke at a time
    // and visibly — re-running them here would put back a category the ✕ on
    // the rule caption just took off.
    }, undefined, { skipTitleRules: true });
    // Counted from what the task was actually filed under, so the "#" and "+"
    // chips float the choices this sheet is used for (chipUses.ts). A project
    // the sheet was opened inside isn't a choice made here.
    const usedProject = intoProjectId ? null : liveProjects.find(p => p.id === projectId);
    useSettingsStore.getState().recordChipUses([
      ...(task.category ? [chipUseKey('category', task.category)] : []),
      ...task.tags.map(t => chipUseKey('tag', t)),
      ...(usedProject ? [chipUseKey('project', usedProject.title)] : []),
    ]);
    // A typed set of dates becomes a series around the row just made, through
    // the editor's own entry point, so it's the same N rows sharing a seriesId
    // any other set is (and the repeat, if one was also set, is stripped the
    // same way: a series never carries one).
    if (dueDate && seriesExtraDates.length > 0) applyTaskDates(task.id, [dueDate, ...seriesExtraDates]);
    else {
      const firstWeek = firstWeekPatch(task, firstWeekDayStart, weekStartsOn);
      if (firstWeek) updateTask(task.id, firstWeek);
    }
    // Subtasks hang off the first row only, the way the editor's draft
    // subtasks do (proceedWithSave): applyTaskDates has already run, so the
    // set's other dates don't get copies of them.
    subtaskTitles.forEach(t => addSubtask(task.id, t));
    // After every write above, and before the keepOpen return below, so a
    // shake takes this task back rather than whatever was done before it.
    registerTaskAdded(task.id);
    // Files the task exactly as before either way; the setting only decides
    // whether the sheet hands off straight into the full editor for it
    // (postCreateTask, rendered below) instead of just closing. Deferred
    // into dismiss's onDone, same as onCreated below: setting it before this
    // sheet's own Modal has closed left both Modals — and both screens'
    // NumberPadAccessory/TitleTokenAccessory InputAccessoryViews — mounted
    // at once for the ~120ms fade, which could leave an accessory bar
    // attached to the wrong window and stuck behind the keyboard.
    // "Add another" on: file it and stay, ready for the next one. `onCreated`
    // is deliberately not called — on Today it can switch the view mode and
    // flash the new row, which behind an open sheet is the background changing
    // under a sheet the user is still typing into, the very thing dismiss's
    // onDone exists to avoid. Each add says where it went in the sheet instead
    // (see the burst row below), which is where the user is already looking.
    //
    // A seeded sheet only takes this path for a section-only seed (see
    // keepOpen): any other drop chose a slot for one task, and positioning
    // that task is exactly what onCreated does. The section seed is put back
    // after the reset, so the next task joins the same section.
    if (keepOpen) {
      const keepSeed = seedActive && sectionOnlySeed;
      setBurstAdded(prev => [...prev, finalTitle]);
      resetDraft('', { keepProject: true });
      if (keepSeed) setSeedActive(true);
      if (keepSeed && seed?.tags?.length) setTags(seed.tags);
      inputRef.current?.focus();
      return;
    }
    dismiss(() => {
      if (newTaskDefaults.openEditorAfterQuickAdd) {
        setPostCreateTask(task);
      }
      onCreated?.(task, seedActive);
    });
  };

  // ==== the exits: add, or hand the draft to the full editor ====
  // A line starting "event:" is a calendar event, not a task: the rest goes
  // through QuickEventSheet's reader and is saved straight into the calendar
  // with the calendar, alert and Busy/Free the last event used; this closes
  // only once it is saved, and a failed save says so and keeps the line. Off in
  // a demo, where the event would reach the real calendar, so there the line is
  // an ordinary task.
  const eventText = isDemoModeActive() ? null : eventMarkerText(title);
  // "took ibuprofen 400mg" is a dose to record, not a task (see quickDose.ts
  // for how strict that reading is). Recorded through the same path the
  // Medications screen uses, so the limit is checked and a low supply offers
  // a refill. No demo gate: a dose only reaches the database, which in a demo
  // is the throwaway one.
  const medicationLogs = useMedicationStore(s => s.logs);
  const doseParse = useMemo(
    () => (eventText === null ? parseQuickDose(title, medicationVocabulary(medicationLogs)) : null),
    [eventText, title, medicationLogs],
  );
  // A bare "took sumatriptan" starts at the medication's usual amount, the same
  // as its search row, and the row under the input steps it before it's recorded.
  const medicationSettings = useMedicationStore(s => s.settings);
  const baseDose = useMemo(
    () => (doseParse ? withUsualAmount(doseParse, defaultUsualDose(prefsFor(medicationSettings, doseParse.name))) : null),
    [doseParse, medicationSettings],
  );
  const baseSteps = baseDose ? doseSteps(baseDose) : null;
  const [doseCount, setDoseCount] = useState(1);
  const doseBase = baseDose ? `${baseDose.name}|${baseDose.amount}|${baseDose.unit}` : '';
  // Typing a different dose or amount starts the stepper over, as the search row's does.
  useEffect(() => setDoseCount(baseSteps?.count ?? 1), [doseBase]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownDose = baseDose ? steppedDose(baseDose, doseCount) : null;
  const maxDoseCount = Math.max(MAX_DOSE_STEPS, baseSteps?.count ?? 1);
  const addAsDose = async (dose: MedicationDose): Promise<boolean> => {
    haptics.tap();
    if (!(await confirmWithinLimit(dose.name, new Date(), dose))) return false;
    if (!recordDose({ ...dose, asNeeded: true })) return false;
    haptics.success();
    dismiss();
    return true;
  };
  const addAsEvent = async (text: string): Promise<boolean> => {
    haptics.tap();
    const byId = new Map(people.map(p => [p.id, p]));
    // The same trailing clauses the event card reads. The calendar list is
    // read here, on Add, since the line is only resolved once.
    const calendars = (await getCalendarPermission()) === 'granted' ? await listWritableCalendars() : [];
    // A pasted ticket listing ("MOVIE: … DATE: …") brings its own fields.
    const event = readLabeledEvent(text, getLogicalToday(dayResetTime))?.event;
    const listing = event ? eventImportQuickSeed(event) : null;
    const read = parseQuickEvent(listing?.title ?? text, {
      plain: listing !== null,
      people,
      groups: groupTokens,
      nameOf: id => { const p = byId.get(id); return p ? displayNameOf(p) : null; },
      now: getLogicalNow(dayResetTime),
      today: getCurrentDayStart(),
      wallClock: new Date(),
      dayResetTime,
      travel: useSettingsStore.getState().travelTasks,
      originPlaces: originCandidates(readSavedPlaces()).map(p => ({ id: p.id, name: p.name })),
      calendars: calendars.map(c => ({ id: c.id, title: c.title })),
      availability: true,
      notes: true,
    });
    const draft = listing?.start
      ? { ...read, start: listing.start, timed: !listing.allDay, location: listing.location ?? null, notes: listing.notes }
      // The field takes a whole listing on an event line, so the title's limit is applied here.
      : { ...read, title: read.title.slice(0, TITLE_MAX_LENGTH) };
    const defaults = readQuickEventDefaults();
    const memory = readEventMemory();
    // Read once, here, rather than subscribed to: the line is only resolved on Add.
    const calendar = useCalendarStore.getState();
    const remembered = recallEvent(memory, draft.title);
    // A saved event outranks the memory, as in the event card. No calendar list
    // is read here, so its calendar comes from the memory or the default.
    const savedBefore = readSavedEvents();
    const savedEvent = findSavedEvent(savedBefore, draft.title);
    const fromLine = quickEventFromLine(draft, {
      recalled: savedEvent ? savedEventRecall(savedEvent, [], remembered?.calendarId ?? null) : remembered,
      defaults,
      freeSlotFor: minutes => {
        const d = draft.start;
        const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate());
        if (!calendarCovers(calendar.windowStart, calendar.windowEnd, dayStart, addDays(dayStart, 1))) return null;
        return firstFreeSlot(d, minutes, calendar.events, new Date());
      },
    });
    // A listing with a date and no time is all day, as in the event card.
    const input = listing?.allDay && listing.start
      ? { ...fromLine, allDay: true, start: listing.start, end: listing.end ?? fromLine.end }
      : fromLine;
    const saved = await useEventPeopleStore.getState().saveEvent(quickEventSaveFields(input), draft.personIds);
    if (!saved) {
      alertFailedWithSettings(
        "Couldn’t add the event",
        'Check that calendar access is on in Settings, then try again. The event is still here.'
      );
      return false;
    }
    if (draft.travelMode !== undefined || draft.arriveEarlyMinutes !== undefined || draft.travelOriginId !== undefined) {
      useSettingsStore.getState().setTravelEventPref(saved.id, {
        mode: draft.travelMode ?? null,
        arriveEarlyMinutes: draft.arriveEarlyMinutes ?? null,
        originPlaceId: draft.travelOriginId ?? null,
        skip: false,
      });
    }
    writeQuickEventDefaults({
      ...defaults,
      calendarId: saved.calendarId,
      alertMinutes: input.alertMinutes,
    });
    writeEventMemory(rememberEvent(memory, draft.title, {
      location: input.location ?? null,
      place: input.place ?? null,
      durationMinutes: input.durationMinutes,
      calendarId: saved.calendarId,
      alertMinutes: input.alertMinutes,
      availability: input.availability,
      at: Date.now(),
    }));
    const savedAfter = recordSavedEventUse(savedBefore, draft.title, {
      location: input.location ?? null,
      place: input.place ?? null,
      durationMinutes: input.durationMinutes,
      alertMinutes: input.alertMinutes,
      availability: input.availability,
      calendarTitle: savedEvent?.calendarTitle ?? null,
    }, input.start, Date.now());
    if (savedAfter !== savedBefore) {
      writeSavedEvents(savedAfter);
      useTaskStore.getState().checkBookEventTasks();
    }
    dismiss();
    return true;
  };

  // Return on the title field. In iPhone Mirroring (`mirroringMode`) a
  // hardware keyboard is the main way in, and reaching for the pointer to
  // click a suggestion's bubble breaks the typing, so Return accepts the
  // suggestion on show first and the next Return adds, the way autocomplete
  // behaves. Shift+Return would have been the natural chord, but a single-line
  // RN field reports no modifiers. Gated on `confirmVisible` rather than the
  // raw parses because `applyActiveParse` doesn't know about "Not that": a
  // dismissed suggestion must let Return add. Off the mode, Return adds as it
  // always has, since on the touch keyboard it's the Done key, and adding
  // takes whatever suggestion is on show (see handleAdd).
  const handleTitleSubmit = () => {
    if (mirroringMode && confirmVisible) {
      applyActiveParse();
      return;
    }
    handleAdd();
  };

  // Adding while a suggestion is on show takes it, as the tooltip's own tap
  // would. The phrase is highlighted and the bubble says what it becomes, so
  // pressing Add over it is the confirm the title rewrite needs, and "Not
  // that" is still how to keep the words. The suggestions come one at a time
  // ("fri 5pm", then "#home"), so each apply re-renders with the next one in
  // view, and the effect brings that render's handleAdd back here until none
  // is left. The signature stops the chain if an apply leaves its own phrase
  // showing, rather than applying it again for ever.
  const [addAfterApply, setAddAfterApply] = useState(0);
  const lastAppliedOnAdd = useRef<string | null>(null);
  useEffect(() => {
    if (addAfterApply > 0) handleAdd();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addAfterApply]);

  const handleAdd = () => {
    if (activePanel === 'link' && deferForLinkAnswer(savedLinks.saved, customLinkText, linkUrl, handleAdd)) return;
    if (eventText !== null) { void addingEvent.run(() => once.during(() => addAsEvent(eventText))); return; }
    if (shownDose !== null) { void once.during(() => addAsDose(shownDose)); return; }
    const applySignature = confirmVisible ? `${rawMatchSignature}|${soleMentionCandidate?.id ?? ''}` : null;
    if (applySignature !== null && applySignature !== lastAppliedOnAdd.current) {
      lastAppliedOnAdd.current = applySignature;
      applyActiveParse();
      setAddAfterApply(n => n + 1);
      return;
    }
    lastAppliedOnAdd.current = null;
    // A rule that strips takes its word out here rather than as you type —
    // rewriting the field under the cursor is the one way this feature would
    // be unusable. Nothing strips unless a rule asked to, and a strip that
    // would empty the title is refused (see stripMatchedKeywords).
    const finalTitle = (ruleFill?.cleanTitle ?? categoryTagsKept?.cleanTitle ?? title).trim();
    if (!finalTitle || !canSaveType(type, typeValues)) return;

    const archivedMatch = findArchivedMatch(useTaskStore.getState().archivedTasks(), finalTitle);
    if (archivedMatch) {
      Alert.alert(
        'Resume archived task?',
        `You archived “${archivedMatch.title}”. Resume it instead of creating a new one? History and stats carry over, but the streak restarts.`,
        [
          { text: 'Create new', onPress: () => createTask(finalTitle) },
          {
            text: 'Resume',
            style: 'default',
            onPress: () => {
              if (!once.claim()) return;
              haptics.success();
              // The day typed here (or none) is the answer, so it replaces the
              // old one outright rather than keeping a stale past date.
              unarchiveTask(archivedMatch.id, dueDate?.toISOString() ?? null);
              onResumed?.(archivedMatch);
              dismiss();
            },
          },
        ],
      );
      return;
    }

    createTask(finalTitle);
  };

  const handleOpenFull = () => {
    if (activePanel === 'link' && deferForLinkAnswer(savedLinks.saved, customLinkText, linkUrl, handleOpenFull)) return;
    const baked = bakedFields(type, typeValues);
    onOpenFull({
      title: (categoryTagsKept?.cleanTitle ?? title).trim(),
      priority,
      difficulty: avoidsHere ? null : difficulty,
      ...baked,
      dueDate,
      deadline,
      extraDates: seriesExtraDates,
      timeSegments,
      windowStart: titleWindowStart,
      windowStartSun: titleWindowStart ? titleWindowStartSun : null,
      weatherWait: weatherWaitHere ? weatherWait : null,
      slotIn: titleSlotIn && dueDate ? true : null,
      blockerIds,
      subtaskTitles,
      windowEnd: titleWindowEnd,
      windowEndSun: titleWindowEnd ? titleWindowEndSun : null,
      polarity: avoidsHere ? 'negative' : 'positive',
      reminderTime,
      ...(reminderTime ? {
        reminderKind: reminderSettings.kind,
        reminderOffsetDays: reminderSettings.offsetDays,
        reminderTimeAnchor: reminderSettings.anchor,
        reminderTracksVisibility: reminderSettings.tracksVisibility,
      } : {}),
      tags: resolveTags(),
      personIds,
      category: resolveCategory(),
      // The project picked here (or the one the sheet was opened in) rides
      // into the full editor too, rather than being dropped on the way.
      projectId: intoProjectId ?? projectId,
      linkUrl: resolveLinkUrl(),
      phoneNumber: resolvePhoneNumber(),
      emailAddress: resolveEmailAddress(),
      recurrenceInterval,
      recurrenceDays,
      recurrenceMonthDay,
      // Quick add has no month-of-year control for yearly rules (RecurrencePicker's
      // "In which month" group is TaskEditor/TemplateItemEditor-only, same scoping
      // as the day-of-month stepper below, which quick add also doesn't expose for
      // yearly) — always "same month as the due date" until edited in the full editor.
      recurrenceMonth: null,
      recurrenceWeekOrdinal,
      recurrenceFromCompletion,
      recurrenceEndDate: recurrenceEndDate ? new Date(recurrenceEndDate) : null,
      recurrenceCount,
      // Handed over as typed rather than cleared the way createTask clears it:
      // the editor is where a repeat can still be added, and dropping the
      // supply on the way in would lose it for someone who opened More details
      // precisely to finish setting one up. The editor applies the same rule
      // on its own save.
      supplyCount,
      supplyUnit: supplyUnit.trim() || null,
      // Same seed createTask applies (see its own groupId line) — dropped
      // here before, so opening "More details" off a stack-seeded quick add
      // silently lost the stack.
      ...(seedActive && seed?.groupId ? { groupId: seed.groupId } : {}),
    });
  };

  const togglePanel = (panel: ActivePanel) => {
    haptics.tap();
    setActivePanel(prev => prev === panel ? null : panel);
    if (panel === 'link' && linkUrl && !savedLinks.isChip(linkUrl)) {
      setCustomLinkText(linkUrl);
    }
    if (panel === 'link') {
      setLinkAppsOpen(!!linkUrl && savedLinks.isChip(linkUrl));
    }
    if (panel === 'phone') {
      setPhoneText(effectivePhone ?? '');
    }
    if (panel === 'email') {
      setEmailText(effectiveEmail ?? '');
    }
  };

  const toggleSegment = (seg: TimeOfDay) => {
    haptics.tap();
    setTimeSegments(prev => (prev.includes(seg) ? [] : [seg]));
  };

  const addTag = (tag: string) => {
    const t = tag.trim().toLowerCase();
    if (t && !tags.includes(t)) {
      haptics.tap();
      setTags(prev => [...prev, t]);
    }
    setTagInput('');
  };

  const removeTag = (tag: string) => {
    haptics.tap();
    setTags(prev => prev.filter(t => t !== tag));
  };

  const toggleExistingTag = (tag: string) => {
    haptics.tap();
    setTags(prev => prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]);
    // The suggestions narrow to what's typed, so a tap usually finishes a
    // half-typed name. Left in the field, resolveTags would add that fragment
    // as a tag of its own when the task is created.
    setTagInput('');
  };


  const customEffortActive = estimatedMinutes != null && !ESTIMATE_PRESET_MINUTES.includes(estimatedMinutes);

  const applyEstimatePreset = (minutes: number) => {
    haptics.tap();
    setCustomEffortText('');
    // Tapping the active preset clears the estimate.
    if (!customEffortActive && chosenEstimateMinutes({ estimatedMinutes, effort }) === minutes) {
      setEffort(0);
      setEstimatedMinutes(null);
    } else {
      const patch = estimatePatchForMinutes(minutes);
      setEffort(patch.effort);
      setEstimatedMinutes(patch.estimatedMinutes);
    }
  };

  const applyCustomEffort = (text: string) => {
    setCustomEffortText(text);
    const n = parseInt(text, 10);
    if (!Number.isFinite(n) || n <= 0) {
      setEstimatedMinutes(null);
      setEffort(0);
      return;
    }
    setEstimatedMinutes(n);
    setEffort(minutesToEffort(n));
  };


  const PRIORITY_LABELS_SHORT = ['None', 'Low', 'Med', 'High', 'Urgent'] as const;

  // The four monthly day-anchor modes as one closed set, so the row can be a
  // segmented control rather than four independently-computed pills. Mirrors
  // `RecurrencePicker`'s; both fold the same two nullable fields into one value.
  const monthAnchor: 'dueDate' | 'monthDay' | 'lastDay' | 'weekday' =
    recurrenceWeekOrdinal !== null ? 'weekday'
      : recurrenceMonthDay === -1 ? 'lastDay'
        : recurrenceMonthDay !== null && recurrenceMonthDay > 0 ? 'monthDay'
          : 'dueDate';

  const selectMonthAnchor = (anchor: 'dueDate' | 'monthDay' | 'lastDay' | 'weekday') => {
    switch (anchor) {
      case 'dueDate':
        setRecurrenceWeekOrdinal(null);
        setRecurrenceMonthDay(null);
        break;
      case 'monthDay':
        setRecurrenceWeekOrdinal(null);
        setRecurrenceMonthDay(
          recurrenceMonthDay && recurrenceMonthDay > 0 ? recurrenceMonthDay : (dueDate ?? getLogicalToday(dayResetTime)).getDate(),
        );
        break;
      case 'lastDay':
        setRecurrenceWeekOrdinal(null);
        setRecurrenceMonthDay(-1);
        break;
      case 'weekday':
        setRecurrenceMonthDay(null);
        setRecurrenceWeekOrdinal(recurrenceWeekOrdinal ?? 1);
        if (recurrenceDays.length === 0) setRecurrenceDays([(dueDate ?? getLogicalToday(dayResetTime)).getDay()]);
        break;
    }
  };

  const formatDate = (d: Date) => {
    const today = getLogicalToday(dayResetTime);
    const tomorrow = getLogicalTomorrow(dayResetTime);
    if (d.toDateString() === today.toDateString()) return 'Today';
    if (d.toDateString() === tomorrow.toDateString()) return 'Tomorrow';
    return format(d, 'MMM d');
  };

  /**
   * The attribute toolbar, as data.
   *
   * One descriptor per chip rather than ten near-identical blocks of JSX: they
   * differ only in icon, value and which panel they open, and keeping them as
   * copies is what let the resting label go missing from all ten at once.
   *
   * `value` is the whole state model — `null` is "unset", and everything else
   * (the accent tint, the label the chip reads, the overflow exemption)
   * follows from it.
   */
  const appliedLine = (icon: React.ComponentProps<typeof Ionicons>['name'], text: string, clearLabel: string, onClear: () => void) => (
    <View style={styles.reminderRow}>
      <Ionicons name={icon} size={13} color={colors.accent} />
      <Text style={styles.reminderText} numberOfLines={1}>{text}</Text>
      <HoverTouchable
        activeOpacity={interaction.activeOpacity}
        onPress={() => { haptics.tap(); animateLayout(); onClear(); }}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={clearLabel}
      >
        <Ionicons name="close-circle" size={15} color={colors.textTertiary} />
      </HoverTouchable>
    </View>
  );

  // Whether the date lands on an on-call stretch, as the task editor says under
  // its Date row. Time of the window's start when there is one, else any stretch that day.
  const onCallSpans = useOnCallStore(s => s.spans);
  const onCallWarning = useMemo(() => {
    if (!dueDate) return null;
    if (!windowStart) return onCallWarningForDay(onCallSpans, dueDate, dayResetTime, use24Hour);
    const start = onLogicalDay(getTaskDayStart(dueDate, dayResetTime), windowStart);
    return onCallWarningForTime(onCallSpans, start, new Date(start.getTime() + 60000), use24Hour);
  }, [dueDate, windowStart, onCallSpans, dayResetTime, use24Hour]);

  const chipDescriptors: ToolChipDescriptor[] = [
    {
      key: 'date', icon: 'calendar-outline',
      value: dueDate != null
        ? `${formatDate(dueDate)}${seriesExtraDates.length > 0 ? ` +${seriesExtraDates.length}` : ''}`
        : null,
      // Keyboard dismissed first for the reason the category chip gives:
      // WhenPicker takes no focus when it opens, so without this the title keeps
      // the keyboard behind it and comes back with its token bar gone.
      onPress: () => { Keyboard.dismiss(); setWhenPickerVisible(true); },
    },
    {
      key: 'repeat', icon: 'repeat', panel: 'repeat',
      // The suggestion pill says "after done" for a rule counted from
      // completion; the chip it turns into says the same, or "Weekly" reads as
      // a fixed schedule once applied.
      value: recurrenceType !== 'none'
        ? [RECURRENCE_LABELS[recurrenceType], scheduleHint({ recurrenceType, recurrenceFromCompletion })].filter(Boolean).join(' ')
        : null,
      wide: scheduleHint({ recurrenceType, recurrenceFromCompletion }) !== null,
    },
    {
      key: 'segment', panel: 'segment',
      icon: timeSegments.length > 0 ? SEGMENTS.find(s => s.key === timeSegments[0])!.icon : 'partly-sunny-outline',
      value: timeSegments.length > 0 ? SEGMENTS.find(s => s.key === timeSegments[0])!.label : null,
      // A segment keeps its own time-of-day colour rather than the generic
      // accent — it's the one attribute whose value is already colour-coded
      // everywhere else in the app.
      tint: timeSegments.length > 0 ? {
        morning: colors.timeMorning,
        afternoon: colors.timeAfternoon,
        evening: colors.timeEvening,
        night: colors.timeNight,
      }[timeSegments[0]] : undefined,
    },
    {
      key: 'reminder',
      icon: reminderTime ? 'notifications' : 'notifications-outline',
      value: reminderTime
        ? (reminderSettings.tracksVisibility ? 'When it shows' : formatTimeOfDay(reminderTime))
        : null,
      // Keyboard dismissed first, as the date chip does: the picker takes no
      // focus when it opens.
      onPress: () => { Keyboard.dismiss(); setReminderPickerVisible(true); },
    },
    {
      key: 'priority', panel: 'priority',
      value: priority > 0 ? PRIORITY_LABELS_SHORT[priority] : null,
      // Priority has no glyph anywhere in the app — it's a coloured dot, and
      // at rest it takes the same grey as the other chips' icons.
      dotColor: priority > 0 ? PRIORITY_COLORS[priority] : colors.textSecondary,
      tint: priority > 0 ? PRIORITY_COLORS[priority] : undefined,
    },
    {
      key: 'category', icon: 'folder-outline',
      value: category !== null ? categoryLabel(category, categories) : null,
      // Without this the title field's keyboard — and the InputAccessoryView
      // attached to it — stays up in this now-backgrounded Modal while the
      // picker's Modal becomes the topmost window. iOS then has nowhere
      // reliable to draw that accessory bar, which is what left it stuck
      // behind the keyboard once the picker closed and focus returned to the
      // title field. Dismissing first means there's nothing left attached to
      // lose track of. The picker's own search field then takes focus.
      onPress: () => { haptics.tap(); Keyboard.dismiss(); setCategoryPickerVisible(true); },
    },
    // Which project it goes into, a list's included, so a line can be added to
    // a list from anywhere. Not offered when the sheet was opened inside a
    // project, whose own id wins (intoProjectId). Keyboard dismissed first for
    // the reason the category chip gives.
    ...(intoProjectId ? [] : [{
      key: 'project' as const, icon: 'briefcase-outline' as const,
      value: projectId !== null ? projects.find(p => p.id === projectId)?.title ?? null : null,
      truncate: true,
      onPress: () => { haptics.tap(); Keyboard.dismiss(); setProjectPickerVisible(true); },
    }]),
    {
      key: 'effort', icon: 'barbell', panel: 'effort',
      value: effort > 0
        ? (estimatedMinutes != null ? formatDuration(estimatedMinutes) : effortTimeLabel(effort, ''))
        : null,
    },
    // Only while the coin rules that read it run, and not on an avoid-habit,
    // which earns nothing: the editor's own terms. Kept while a value is set
    // so a rating can't be stranded with no way back to it.
    ...((rewardsEnabled && !avoidsHere) || difficulty !== null ? [{
      key: 'difficulty' as const, icon: 'speedometer-outline' as const, panel: 'difficulty' as const,
      value: DIFFICULTY_SEGMENTS.find(d => d.value === difficulty)?.label ?? null,
    }] : []),
    {
      key: 'tags', icon: 'pricetag-outline', panel: 'tags',
      value: tags.length > 0 ? tags.slice(0, 2).join(', ') : null,
    },
    {
      key: 'link', icon: 'link-outline', panel: 'link',
      value: linkUrl !== null ? linkLabel(linkUrl, savedLinks.saved) : null, truncate: true,
    },
    {
      key: 'phone', icon: 'call-outline', panel: 'phone',
      value: effectivePhone, truncate: true,
    },
    {
      key: 'email', icon: 'mail-outline', panel: 'email',
      value: effectiveEmail, truncate: true,
    },
    // Only once there's a repeat to spend it, the same gate the tooltip and
    // the editor's own card live under: without one the field would be a
    // number that never moves. It stays visible with a supply already set, so
    // clearing the repeat can't strand a value with no way back to it.
    ...(recurrenceType !== 'none' || supplyCount !== null ? [{
      key: 'supply' as const, icon: 'cube-outline' as const, panel: 'supply' as const,
      value: supplyCount !== null ? formatSupplyLeft(supplyCount, supplyUnit) : null,
      truncate: true,
    }] : []),
  ];

  const chipOverflow = resolvePillOverflow(
    chipDescriptors
      .filter(c => isChipVisible(type, c.key))
      // "Show fewer fields" trims the toolbar to Date / Time of day / Repeat —
      // except for a chip that already carries a value, which the typed title
      // may well have set ("pay rent tmrw #home"). Hiding one of those would
      // hide a value that has already been applied, which is the one thing a
      // display preference must never do.
      .filter(c => isSimpleChip(c.key, simpleTaskForm) || c.value !== null)
      // Simplified mode takes Effort off the editor, so the chip that sets it
      // goes too. Same exemption for a chip already carrying a value.
      .filter(c => c.key !== 'effort'
        || featureShown('effortRating', simpleMode, c.value !== null))
      .map(c => ({
        ...c,
        label: QUICK_ADD_CHIP_LABELS[c.key],
        onPress: c.onPress ?? (() => togglePanel(c.panel!)),
        // What the cap exempts: a chip the typed title already filled in
        // ("pay rent tmrw #home") must not be the one that gets folded away.
        selected: c.value !== null,
      })),
    // No `query` — this is a fixed toolbar, not one of the searchable pill
    // grids the helper was written for, so it's used purely for the cap. The
    // rule is the same one and worth not writing twice.
    { limit: QUICK_ADD_CHIP_LIMIT, showAll: showAllChips },
  );
  const visibleChips = chipOverflow.visible;
  const hiddenChipCount = chipOverflow.hiddenCount;

  const suggestedTags = suggestExistingTags(allTags, tags, tagInput, chipUses, 8);

  // ⌘Return adds, the way the arrow button does: it has to refuse for the same reasons (nothing
  // typed, or a type that isn't filled in), not add around them.
  useCommitHandler(visible, handleAdd, title.trim().length > 0 && blocked === null);

  // ==== render. Everything below is JSX ====
  return (
    <>
    <SheetModal
      visible={visible}
      animationType="none"
      transparent
      onRequestClose={dismissKeepingDraft}
      // Opening this sheet can be held back a commit or more by SheetModal's
      // own sibling-Modal sequencing (e.g. right after FabMenu's popup closes)
      // — see SheetModal.tsx. Focusing off the `visible` prop races that: the
      // effect below fires the moment `visible` flips, which can be before the
      // native Modal has actually presented, so the focus call is a silent
      // no-op with nothing to retry it. `onShow` only fires once iOS confirms
      // the modal is up, which is the one signal that can't be early.
      onShow={() => inputRef.current?.focus()}
    >
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: backdropOpacity }]} pointerEvents="none">
        <SafeBlurView
          intensity={isDark ? 20 : 15}
          tint="dark"
          style={StyleSheet.absoluteFill}
        />
        <View style={[StyleSheet.absoluteFill, styles.backdropDim]} />
      </Animated.View>
      <SheetScrim onPress={dismissKeepingDraft} />
      {keyboardHeight > 0 && (
        <View
          pointerEvents="none"
          style={[styles.keyboardBacking, { height: keyboardHeight }]}
        />
      )}
      <View style={styles.centeredContainer} pointerEvents="box-none">
        <Animated.View style={[styles.sheet, shadows.sheet, { opacity: sheetOpacity, transform: [{ scale: scaleAnim }, { translateY: Animated.add(translateYAnim, keyboardOffsetAnim) }] }]}>
          {/* sheetMaxHeight bounds this view; with enough open panels or a
              long category grid the content below the title can outgrow it,
              which used to push the whole sheet — title input included —
              up past the top of the screen once the keyboard's offset was
              added on top. Scrolling the content keeps the title pinned at
              the top of a sheet that can no longer grow past the screen. */}
          <ScrollView
            style={styles.scrollBody}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            {...fade.scrollProps}
          >
          {/* Where the button was dropped. Removable: the drop chose a place,
              it didn't commit you to one. */}
          {seedActive && seedLabel ? (
            <View style={styles.seedRow}>
              <View style={styles.seedChip}>
                <Ionicons name="return-down-forward" size={13} color={colors.accent} />
                <Text style={styles.seedChipText} numberOfLines={1}>{seedLabel}</Text>
                <HoverTouchable
                  activeOpacity={interaction.activeOpacity}
                  onPress={() => {
                    haptics.tap();
                    if (seed?.category && category === seed.category) setCategory(null);
                    if (seed?.dueDate !== undefined && (dueDate?.toISOString() ?? null) === (seed.dueDate ?? null)) {
                      setDueDate(defaultDueDate());
                    }
                    if (seed?.timeSegments && timeSegments === seed.timeSegments) setTimeSegments([]);
                    if (seed?.tags?.length) setTags(cur => cur.filter(t => !seed.tags!.includes(t)));
                    setSeedActive(false);
                  }}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove placement ${seedLabel}`}
                >
                  <Ionicons name="close" size={13} color={colors.textSecondary} />
                </HoverTouchable>
              </View>
            </View>
          ) : null}

          {/* Title input row */}
          <View style={styles.row}>
            <View style={styles.inputWrap}>
              {hasOverlay && (
                <HighlightedText
                  text={title}
                  ranges={highlightRanges}
                  quietRanges={settledMentionRanges}
                  style={[styles.input, styles.inputOverlay]}
                  highlightStyle={styles.inputHighlight}
                  quietStyle={styles.inputMention}
                  pointerEvents="none"
                />
              )}
              <TextField
                ref={inputRef}
                style={[styles.input, hasOverlay && styles.inputHidden]}
                // e2e/maestro/ finds the field by this placeholder.
                placeholder="New task…"
                placeholderTextColor={colors.textTertiary}
                value={title}
                onChangeText={setTitle}
                onSubmitEditing={handleTitleSubmit}
                returnKeyType="done"
                // An "event:" line can have a whole ticket listing pasted onto it.
                maxLength={eventText !== null ? MAX_EVENT_TEXT_CHARS : TITLE_MAX_LENGTH}
                // iOS's own inline predictive-text completion draws its candidate
                // directly into the field, on top of (and misaligned with) the
                // schedule-phrase overlay above — it reads as our highlight
                // glitching. Only suppress it while that overlay is actually
                // showing; autocorrect stays on for ordinary typing.
                autoCorrect={!hasOverlay}
                // Spell check is a different signal than autocorrect — a red
                // squiggle, not a rewrite — so it never fights the overlay and
                // stays on unconditionally: a title is real prose, not one of
                // the opaque fields (link/phone/email) this pairing is off for.
                spellCheck
                blurOnSubmit={false}
                onLayout={e => setInputW(e.nativeEvent.layout.width)}
                keyboardAppearance={isDark ? 'dark' : 'light'}
                selection={titleCaret.selection}
                onSelectionChange={titleCaret.onSelectionChange}
                inputAccessoryViewID={Platform.OS === 'ios' ? TITLE_TOKEN_ACCESSORY_ID : undefined}
              />
              {/* Invisible mirrors of the input text — their widths locate the
                  highlighted phrase so the tooltip can point at it. */}
              {wantsOverlay && (
                <View style={[styles.measureWrap, styles.measureWide]} pointerEvents="none">
                  <Text style={[styles.measureText, styles.measureNatural]} onLayout={e => setTitleW(e.nativeEvent.layout.width)}>
                    {title}
                  </Text>
                </View>
              )}
              {shownMatch && (
                <View style={styles.measureWrap} pointerEvents="none">
                  <Text style={styles.measureText} onLayout={e => setPrefixW(e.nativeEvent.layout.width)}>
                    {title.slice(0, shownMatch.matchStart)}
                  </Text>
                  <Text style={styles.measureText} onLayout={e => setMatchW(e.nativeEvent.layout.width)}>
                    {title.slice(0, shownMatch.matchStart)}
                    <Text style={styles.inputHighlight}>{title.slice(shownMatch.matchStart, matchEnd)}</Text>
                  </Text>
                </View>
              )}
            </View>
            {/* The arrow moves into the footer as a named button while
                "Show fewer fields" is on — see the footer row below. */}
            {!simpleTaskForm && (
              <HoverTouchable
                activeOpacity={interaction.activeOpacity}
                style={[styles.addBtn, (!title.trim() || blocked !== null) && styles.addBtnDisabled]}
                onPress={handleAdd}
                disabled={!title.trim() || blocked !== null}
                accessibilityRole="button"
                accessibilityLabel={eventText !== null ? 'Add event' : doseParse !== null ? 'Record dose' : 'Add task'}
                accessibilityState={{ disabled: !title.trim() || blocked !== null || addingEvent.busy, busy: addingEvent.busy }}
              >
                {addingEvent.busy
                  ? <BusyIcon size={18} color={colors.onAccent} />
                  : <Ionicons name="arrow-up" size={18} color={!title.trim() || blocked !== null ? colors.textTertiary : colors.onAccent} />}
              </HoverTouchable>
            )}
          </View>

          {/* A line that reads as a dose: what Add will record, with a stepper for the amount. */}
          {shownDose !== null && (
            <View style={styles.doseRow}>
              <Ionicons name="medkit-outline" size={iconSize.sm} color={colors.accentText} />
              <Text style={styles.doseName} numberOfLines={1}>{`Record ${shownDose.name}`}</Text>
              {shownDose.amount !== null && shownDose.unit ? (
                <>
                  <View style={styles.doseStepper}>
                    <PressableScale
                      onPress={() => { haptics.tap(); setDoseCount(n => Math.max(1, n - 1)); }}
                      disabled={doseCount <= 1}
                      style={styles.doseStepButton}
                      hitSlop={DOSE_STEP_HIT_SLOP}
                      accessibilityLabel="Smaller dose"
                    >
                      <Ionicons name="remove" size={iconSize.sm} color={colors.text} style={doseCount <= 1 ? styles.doseStepOff : undefined} />
                    </PressableScale>
                    <Text style={styles.doseValue} accessibilityLabel={`Dose of ${shownDose.amount} ${doseUnitLabel(shownDose.amount, shownDose.unit)}`}>
                      {shownDose.amount}
                    </Text>
                    <PressableScale
                      onPress={() => { haptics.tap(); setDoseCount(n => Math.min(maxDoseCount, n + 1)); }}
                      disabled={doseCount >= maxDoseCount}
                      style={styles.doseStepButton}
                      hitSlop={DOSE_STEP_HIT_SLOP}
                      accessibilityLabel="Larger dose"
                    >
                      <Ionicons name="add" size={iconSize.sm} color={colors.text} style={doseCount >= maxDoseCount ? styles.doseStepOff : undefined} />
                    </PressableScale>
                  </View>
                  <Text style={styles.doseUnit}>{doseUnitLabel(shownDose.amount, shownDose.unit)}</Text>
                </>
              ) : (
                <Text style={styles.doseUnit}>no amount</Text>
              )}
            </View>
          )}

          {/* Autosuggest — previously-used titles matching the current input */}
          {suggestions.length > 0 && (
            <View style={styles.suggestionsBox}>
              {suggestions.map((s, i) => (
                <TouchableOpacity
                  key={s.title}
                  style={[styles.suggestionItem, i > 0 && styles.suggestionItemDivider]}
                  onPress={() => applySuggestion(s)}
                  activeOpacity={interaction.activeOpacity}
                  accessibilityRole="button"
                  accessibilityLabel={`Use previous task: ${s.title}${suggestionMeta.get(s.taskId)?.length ? `, with ${joinAnd(suggestionMeta.get(s.taskId)!)}` : ''}`}
                >
                  <Ionicons name="time-outline" size={15} color={colors.textSecondary} />
                  <View style={styles.suggestionBody}>
                    <HighlightedText
                      text={s.title}
                      ranges={s.ranges}
                      style={styles.suggestionTitle}
                      highlightStyle={styles.suggestionTitleHighlight}
                      numberOfLines={1}
                    />
                    {/* What picking it fills in, said before it's picked. */}
                    <FactRow style={styles.suggestionMeta} facts={suggestionMeta.get(s.taskId) ?? []} />
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* Schedule/link tooltip — points at the highlighted phrase; tap to apply */}
          {shownMatch && (
            <Animated.View
              style={[styles.tooltipRow, {
                opacity: tooltipAnim,
                transform: [
                  { translateY: tooltipAnim.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] }) },
                  { scale: tooltipAnim.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
                ],
              }]}
              onLayout={e => setTooltipRowW(e.nativeEvent.layout.width)}
            >
              <View style={[styles.tooltipAnchor, { marginLeft: bubbleLeft }]}>
                <View style={[styles.tooltipCaret, { marginLeft: caretLeft }]} />
                {ambiguousMention ? (
                  // More than one person answers to this token — a row of small
                  // pills, one per candidate, in place of the single "tap to
                  // set" bubble every other match uses. Full name (not just a
                  // nickname/first name) on each pill, since disambiguating is
                  // the entire point. See applyAmbiguousCandidate.
                  <View
                    style={styles.tooltipCandidateRow}
                    onLayout={e => setBubbleW(e.nativeEvent.layout.width)}
                  >
                    {ambiguousMention.candidates.map((candidate, i) => (
                      <PressableScale
                        key={candidate.id}
                        style={styles.tooltipCandidatePill}
                        haptic
                        onPress={() => applyAmbiguousCandidate(candidate.id)}
                        onLayout={e => setCandidateLayoutAt(i, { x: e.nativeEvent.layout.x, width: e.nativeEvent.layout.width })}
                      >
                        <Text style={styles.tooltipText} numberOfLines={1}>{candidate.name}</Text>
                      </PressableScale>
                    ))}
                  </View>
                ) : mentionSuggestion ? (
                  // A "@name" token still short of resolving (or ruling itself
                  // out) on its own — the same pill row, offered as suggestions
                  // to complete rather than as a disambiguation. See
                  // applyMentionSuggestion.
                  <View
                    style={styles.tooltipCandidateRow}
                    onLayout={e => setBubbleW(e.nativeEvent.layout.width)}
                  >
                    {mentionSuggestion.candidates.map((candidate, i) => (
                      <PressableScale
                        key={candidate.id}
                        style={styles.tooltipCandidatePill}
                        haptic
                        onPress={() => applyMentionSuggestion(candidate)}
                        onLayout={e => setCandidateLayoutAt(i, { x: e.nativeEvent.layout.x, width: e.nativeEvent.layout.width })}
                      >
                        <Text style={styles.tooltipText} numberOfLines={1}>{candidate.name}</Text>
                      </PressableScale>
                    ))}
                  </View>
                ) : (
                  <TitleSuggestionBanner
                    style={tooltipRowW > 0 ? { maxWidth: tooltipRowW } : undefined}
                    onLayout={e => setBubbleW(e.nativeEvent.layout.width)}
                    icon={
                          parsed
                            ? (parsed.schedule.recurrenceType !== 'none'
                                ? 'repeat'
                                : parsed.schedule.deadline ? 'flag-outline' : 'calendar-outline')
                            : categoryTagsParsed
                              ? (categoryTagsParsed.category ? 'pricetag-outline' : 'pricetags-outline')
                              : (titleSuggestionDescription?.icon ?? 'shield-checkmark-outline') as React.ComponentProps<typeof TitleSuggestionBanner>['icon']
                    }
                    label={
parsed
                          ? `${describeSchedule(parsed.schedule, getLogicalNow(dayResetTime))}${remindsFromTitle(parsed) ? ' with a reminder' : ''}`
                          : categoryTagsParsed
                            ? categoryTagsLabel(categoryTagsParsed, categories)
                            : (titleSuggestionDescription?.label ?? '')
                    }
                    hint={parsed ? scheduleHint(parsed.schedule) : null}
                    onApply={applyActiveParse}
                    onDismiss={dismissActiveParse}
                    dismissLabel="Not that"
                  />
                )}
              </View>
            </Animated.View>
          )}

          {/* A schedule chip that named a literal clock time offers turning
              it into an actual reminder — accepting or dismissing either way
              leaves the schedule chip's own dueDate/segment alone. See
              applyParse and ParsedSchedule.explicitClockTime. */}
          {!!reminderOffer && (
            <View style={styles.reminderRow}>
              <Ionicons name="notifications-outline" size={13} color={colors.textSecondary} />
              <Text style={styles.reminderText} numberOfLines={1}>
                Remind you at {formatTimeOfDay(reminderOffer)} too?
              </Text>
              <TouchableOpacity
                activeOpacity={interaction.activeOpacity}
                onPress={acceptReminderOffer}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`Remind me at ${formatTimeOfDay(reminderOffer)}`}
              >
                <Text style={styles.reminderAccept}>Remind me</Text>
              </TouchableOpacity>
              <HoverTouchable
                activeOpacity={interaction.activeOpacity}
                onPress={dismissReminderOffer}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Dismiss reminder suggestion"
              >
                <Ionicons name="close-circle" size={15} color={colors.textTertiary} />
              </HoverTouchable>
            </View>
          )}

          {/* The accepted reminder, with a way to take it back — the same
              row shape as the offer above, once the offer's own two actions
              have collapsed to one. */}
          {!!templateOffer && (
            <View style={styles.reminderRow}>
              <Ionicons name="copy-outline" size={13} color={colors.textSecondary} />
              <Text style={styles.reminderText} numberOfLines={1}>
                Use your “{templateOffer.name}” template?
              </Text>
              <TouchableOpacity
                activeOpacity={interaction.activeOpacity}
                onPress={openTemplateOffer}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`Use the ${templateOffer.name} template`}
              >
                <Text style={styles.reminderAccept}>Use template</Text>
              </TouchableOpacity>
              <HoverTouchable
                activeOpacity={interaction.activeOpacity}
                onPress={dismissTemplateOffer}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Dismiss template suggestion"
              >
                <Ionicons name="close-circle" size={15} color={colors.textTertiary} />
              </HoverTouchable>
            </View>
          )}


          {/* What a title tooltip set that has no chip of its own to show it.
              Same row as the reminder above, and the same way out. */}
          {!!deadline && appliedLine(
            'flag-outline',
            `Deadline ${formatDate(deadline)}`,
            'Remove the deadline',
            () => setDeadline(null),
          )}
          {!!titleWindowStart && appliedLine(
            'time-outline',
            titleWindowStartSun
              ? `Hidden until ${describeSunAnchor(parseSunAnchor(titleWindowStartSun)!).toLowerCase()} (${formatHHMM(titleWindowStart)} on its day)`
              : `Hidden until ${formatHHMM(titleWindowStart)}`,
            'Remove the start time',
            () => { setTitleWindowStart(null); setTitleWindowStartSun(null); },
          )}
          {weatherWaitHere && appliedLine(
            'partly-sunny-outline',
            `Waiting for a ${weatherWait} day`,
            'Stop waiting for weather',
            () => setWeatherWait(null),
          )}
          {blockerIds.length > 0 && appliedLine(
            'hourglass-outline',
            `Waiting on ${blockerIds.map(id => tasks.find(t => t.id === id)?.title ?? 'a task').join(', ')}`,
            'Stop waiting',
            () => setBlockerIds([]),
          )}
          {!!titleWindowEnd && appliedLine(
            'alarm-outline',
            titleWindowEndSun
              ? `Expires at ${describeSunAnchor(parseSunAnchor(titleWindowEndSun)!).toLowerCase()} (${formatHHMM(titleWindowEnd)} on its day)`
              : titleWindowEnd === '23:59' ? 'Expires at the end of its day' : `Expires at ${formatHHMM(titleWindowEnd)}`,
            'Remove the expiry',
            () => { setTitleWindowEnd(null); setTitleWindowEndSun(null); },
          )}
          {avoidsHere && appliedLine(
            'shield-checkmark-outline',
            'Avoid this: counts the days you go without it',
            'Make it a task to do',
            () => setPolarity('positive'),
          )}
          {subtaskTitles.length > 0 && appliedLine(
            'list-outline',
            `${subtaskTitles.length} subtasks: ${subtaskTitles.join(', ')}`,
            'Remove the subtasks',
            () => setSubtaskTitles([]),
          )}

          {/* What a title rule just filled in. Not a tooltip: the tooltips
              below offer a guess and wait to be tapped, while a rule has
              already applied — so this states it and offers the way out.
              Rendered after them so a rule can't displace the caret the
              schedule tooltip aims at its phrase. */}
          {!!ruleCaption && (
            <View style={styles.ruleRow}>
              <Ionicons name="funnel-outline" size={13} color={colors.textSecondary} />
              <Text style={styles.ruleText} numberOfLines={1}>{ruleCaption}</Text>
              <HoverTouchable
                activeOpacity={interaction.activeOpacity}
                onPress={() => { haptics.tap(); setRulesOptedOut(true); }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Don’t use title rules on this task"
              >
                <Ionicons name="close-circle" size={15} color={colors.textTertiary} />
              </HoverTouchable>
            </View>
          )}

          {/* What the chosen type decides for you, in one line. These modes
              have no other explanation anywhere in the app. */}
          {summary && (
            <View style={styles.typeSummaryRow}>
              <Text style={styles.typeSummary}>{summary}</Text>
            </View>
          )}

          {/* The type's defining control — inline rather than behind a chip,
              since it's the whole reason the mode was picked. */}
          {type === 'timed' && (
            <View style={styles.typeControl}>
              <View style={styles.presetRow}>
                {TIMED_MINUTE_OPTIONS.map(m => {
                  const active = timedMinutes === m;
                  return (
                    <HoverTouchable
                      key={m}
                      style={[styles.presetChip, active && styles.presetChipActive]}
                      onPress={() => {
                        haptics.tap();
                        setTimedMinutes(m);
                        setCustomTimedText('');
                      }}
                      activeOpacity={interaction.activeOpacity}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={`${m} minutes`}
                    >
                      <Text style={[styles.presetChipText, active && styles.presetChipTextActive]}>
                        {formatDuration(m)}
                      </Text>
                    </HoverTouchable>
                  );
                })}
                {/* A duration no preset names (typed, or "for two minutes" in
                    the title) gets a checked pill of its own, so it reads as
                    picked rather than as nothing being selected. */}
                {customTimedActive && timedMinutes != null && (
                  <HoverTouchable
                    style={[styles.presetChip, styles.presetChipCustom]}
                    onPress={() => { haptics.tap(); setTimedMinutes(null); setCustomTimedText(''); }}
                    activeOpacity={interaction.activeOpacity}
                    accessibilityRole="button"
                    accessibilityState={{ selected: true }}
                    accessibilityLabel={`Custom duration, ${formatDuration(timedMinutes)}. Tap to clear.`}
                  >
                    <View style={styles.presetChipCustomInner}>
                      <Ionicons name="checkmark" size={iconSize.sm} color={colors.accentText} />
                      <Text style={styles.presetChipCustomText}>{formatDuration(timedMinutes)}</Text>
                    </View>
                  </HoverTouchable>
                )}
                <TextField
                  style={[styles.inlineCustomInput, customTimedActive && customTimedText !== '' && styles.customInputActive]}
                  value={customTimedText}
                  onChangeText={applyCustomTimed}
                  keyboardType="number-pad"
                  placeholder="Custom"
                  placeholderTextColor={colors.textTertiary}
                  inputAccessoryViewID={Platform.OS === 'ios' ? NUMBER_PAD_ACCESSORY_ID : undefined}
                  accessibilityLabel="Custom duration in minutes"
                  keyboardAppearance={isDark ? 'dark' : 'light'}
                />
              </View>
            </View>
          )}

          {type === 'target' && (
            <View style={styles.typeControl}>
              <View style={styles.targetStepperRow}>
                <CountStepper
                  value={targetCount}
                  onChange={setTargetCount}
                  min={MIN_TARGET_COUNT}
                  max={MAX_TARGET_COUNT}
                  // No clearing here: in this mode the target is the task.
                  format={n => `${n}×`}
                  label={quotaPeriod === 'week' ? 'Weekly target' : 'Daily target'}
                  describeValue={n => `${n} ${targetUnit.trim() || 'times'} a ${quotaPeriod}`}
                />
                {/* Optional: what the count counts, so "5/12 8oz glasses" can
                    be read off the row without the title spelling it out. */}
                <TextField
                  style={styles.targetUnitInput}
                  value={targetUnit}
                  onChangeText={setTargetUnit}
                  placeholder="Units"
                  placeholderTextColor={colors.textTertiary}
                  maxLength={MAX_TARGET_UNIT_LENGTH}
                  autoCapitalize="none"
                  accessibilityLabel="Unit for the daily target, optional"
                  keyboardAppearance={isDark ? 'dark' : 'light'}
                />
                <Text style={styles.targetStepperCaption}>a {quotaPeriod}</Text>
              </View>
              {firstWeekCount !== null && (
                <Text style={[styles.targetStepperCaption, styles.firstWeekCaption]}>
                  {`${[firstWeekCount, normalizeTargetUnit(targetUnit)].filter(Boolean).join(' ')} this week, since ${firstWeekDaysLeft === 1 ? '1 day is' : `${firstWeekDaysLeft} days are`} left.`}
                </Text>
              )}
            </View>
          )}

          {type === 'chain' && (
            <View style={styles.typeControl}>
              {chainItems.length > 0 && (
                <ScrollView style={styles.stepList} keyboardShouldPersistTaps="handled">
                  {chainItems.map((item, i) => (
                    <View key={item.id} style={styles.stepRow}>
                      <View style={styles.stepDot}>
                        <Text maxFontSizeMultiplier={textScale.badge} style={styles.stepDotText}>{i + 1}</Text>
                      </View>
                      {editingStepId === item.id ? (
                        <TextField
                          style={[styles.stepTitle, styles.stepEditInput]}
                          value={editingStepTitle}
                          onChangeText={setEditingStepTitle}
                          onSubmitEditing={commitStepEdit}
                          onEndEditing={commitStepEdit}
                          maxLength={TITLE_MAX_LENGTH}
                          autoFocus
                          returnKeyType="done"
                          accessibilityLabel={`Edit step ${item.title}`}
                          keyboardAppearance={isDark ? 'dark' : 'light'}
                        />
                      ) : (
                        <TouchableOpacity
                          activeOpacity={interaction.activeOpacity}
                          style={styles.stepTitleTouch}
                          onPress={() => startEditStep(item)}
                          accessibilityRole="button"
                          accessibilityLabel={`Edit step ${item.title}`}
                        >
                          <Text style={styles.stepTitle} numberOfLines={1}>{item.title}</Text>
                        </TouchableOpacity>
                      )}
                      <HoverTouchable
                        activeOpacity={interaction.activeOpacity}
                        onPress={() => removeStep(item.id)}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove step ${item.title}`}
                      >
                        <Ionicons name="close" size={14} color={colors.textSecondary} />
                      </HoverTouchable>
                    </View>
                  ))}
                </ScrollView>
              )}
              <View style={styles.stepInputRow}>
                <View style={styles.stepDot}>
                  <Text maxFontSizeMultiplier={textScale.badge} style={styles.stepDotText}>{chainItems.length + 1}</Text>
                </View>
                <TextField
                  style={styles.stepInput}
                  value={newStepTitle}
                  onChangeText={setNewStepTitle}
                  onSubmitEditing={() => addStep(newStepTitle)}
                  placeholder={chainItems.length === 0 ? 'First step…' : 'Next step…'}
                  placeholderTextColor={colors.textTertiary}
                  maxLength={TITLE_MAX_LENGTH}
                  returnKeyType="next"
                  blurOnSubmit={false}
                  keyboardAppearance={isDark ? 'dark' : 'light'}
                />
                {pendingStep.length > 0 && (
                  <HoverTouchable
                    activeOpacity={interaction.activeOpacity}
                    onPress={() => addStep(newStepTitle)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Add step ${pendingStep}`}
                  >
                    <Ionicons name="add-circle" size={20} color={colors.accent} />
                  </HoverTouchable>
                )}
              </View>
              {blocked && <Text style={styles.typeBlocked}>{blocked}</Text>}
            </View>
          )}

          {/* Attribute toolbar. Every chip is gated on isChipVisible, so the
              table in utils/taskKinds is the only place that decides what
              a type takes off the toolbar — a chip left ungated here would
              silently ignore being listed there. */}
          <OnCallWarning text={onCallWarning} style={styles.onCallWarning} />
          <View style={styles.toolbar}>
            {visibleChips.map(chip => (
              <HoverTouchable
                key={chip.key}
                style={[
                  styles.toolChip,
                  chip.panel !== undefined && activePanel === chip.panel && styles.toolChipActive,
                  chip.value !== null && styles.toolChipSet,
                  chip.wide && styles.toolChipWide,
                ]}
                onPress={chip.onPress}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="button"
                // Same shape EditorRow uses — the label names the field and the
                // value follows it, rather than the two being alternatives.
                accessibilityLabel={`${chip.label}${chip.value !== null ? `: ${chip.value}` : ''}`}
              >
                {chip.dotColor !== undefined
                  ? <View style={[styles.priorityDot, { backgroundColor: chip.dotColor }]} />
                  : <Ionicons
                      name={chip.icon!}
                      size={iconSize.sm}
                      // A set chip takes the accent unless it carries a colour
                      // of its own; only a resting one is grey.
                      color={chip.tint ?? (chip.value !== null ? colors.accent : colors.textSecondary)}
                    />}
                <Text
                  style={[
                    styles.toolChipText,
                    chip.value !== null && styles.toolChipTextSet,
                    chip.value !== null && chip.tint !== undefined && { color: chip.tint },
                    chip.truncate && styles.toolChipTextTruncate,
                  ]}
                  numberOfLines={1}
                >
                  {chip.value ?? chip.label}
                </Text>
              </HoverTouchable>
            ))}

            {/* One disclosure for the rest, rather than four rows of pills
                above the keyboard. Never appears for a single chip, and never
                swallows one that's already set — see resolvePillOverflow. */}
            {hiddenChipCount > 0 && (
              <HoverTouchable
                style={styles.toolChip}
                onPress={() => { haptics.tap(); setShowAllChips(true); }}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="button"
                accessibilityLabel={`Show ${hiddenChipCount} more options`}
              >
                <Ionicons name="ellipsis-horizontal" size={iconSize.sm} color={colors.textSecondary} />
                <Text style={styles.toolChipText}>{hiddenChipCount} more</Text>
              </HoverTouchable>
            )}

          </View>

          {/* Inline panels */}
          {activePanel === 'segment' && (
            <View style={styles.panel}>
              <View style={styles.presetRow}>
                {SEGMENTS.map(seg => {
                  const active = timeSegments.includes(seg.key);
                  const segColor = {
                    morning: colors.timeMorning,
                    afternoon: colors.timeAfternoon,
                    evening: colors.timeEvening,
                    night: colors.timeNight,
                  }[seg.key];
                  return (
                    <HoverTouchable
                      key={seg.key}
                      style={[
                        styles.segmentChip,
                        active && styles.segmentChipActive,
                        active && { borderColor: segColor, backgroundColor: segColor + '22' },
                      ]}
                      onPress={() => toggleSegment(seg.key)}
                      activeOpacity={interaction.activeOpacity}
                    >
                      <Ionicons name={seg.icon} size={iconSize.sm} color={active ? segColor : colors.textSecondary} />
                      <Text style={[
                        styles.presetChipText,
                        active && styles.presetChipTextActive,
                        active && { color: segColor },
                      ]}>
                        {seg.label}
                      </Text>
                    </HoverTouchable>
                  );
                })}
              </View>
            </View>
          )}

          {activePanel === 'priority' && (
            <View style={styles.panel}>
              <View style={styles.segmentRow}>
                <SegmentedControl
                  label="Priority"
                  value={priority}
                  onChange={setPriority}
                  columns={3}
                  options={PRIORITY_SEGMENTS}
                />
              </View>
            </View>
          )}

          {activePanel === 'difficulty' && (
            <View style={styles.panel}>
              <View style={styles.segmentRow}>
                <SegmentedControl<Difficulty | null>
                  label="Difficulty"
                  value={difficulty}
                  onChange={setDifficulty}
                  options={DIFFICULTY_PICKER_SEGMENTS}
                />
              </View>
            </View>
          )}

          {activePanel === 'repeat' && (
            <View style={styles.panel}>
              <View style={styles.segmentRow}>
                <SegmentedControl
                  label="Repeats"
                  value={recurrenceType}
                  onChange={setRecurrenceType}
                  columns={3}
                  options={(['none', 'daily', 'weekly', 'monthly', 'yearly'] as RecurrenceType[])
                    .map(t => ({ value: t, label: RECURRENCE_LABELS[t] }))}
                />
              </View>
              {recurrenceType !== 'none' && (
                <View style={styles.intervalRow}>
                  <Text style={styles.intervalLabel}>Every</Text>
                  <CountStepper
                    value={recurrenceInterval}
                    onChange={n => setRecurrenceInterval(n ?? 1)}
                    min={1}
                    max={MAX_RECURRENCE_INTERVAL}
                    label="Repeat interval"
                  />
                  <Text style={styles.intervalLabel}>
                    {RECURRENCE_UNITS[recurrenceType][recurrenceInterval === 1 ? 0 : 1]}
                  </Text>
                </View>
              )}
              {recurrenceType === 'weekly' && (
                <View style={styles.weekdayRow}>
                  <WeekdaySelector
                    value={recurrenceDays}
                    onChange={setRecurrenceDays}
                  />
                </View>
              )}
              {recurrenceType === 'monthly' && (
                <View style={styles.segmentRow}>
                  <SegmentedControl
                    label="On which day"
                    value={monthAnchor}
                    onChange={selectMonthAnchor}
                    columns={2}
                    options={[
                      { value: 'dueDate' as const, label: 'Same day as due date' },
                      { value: 'monthDay' as const, label: 'On a day' },
                      { value: 'lastDay' as const, label: 'Last day' },
                      { value: 'weekday' as const, label: 'On a weekday' },
                    ]}
                  />
                </View>
              )}
              {recurrenceType === 'monthly' && recurrenceMonthDay !== null && recurrenceMonthDay > 0 && (
                <View style={styles.intervalRow}>
                  <Text style={styles.intervalLabel}>On the</Text>
                  <CountStepper
                    value={recurrenceMonthDay}
                    onChange={n => setRecurrenceMonthDay(n ?? 1)}
                    min={1}
                    max={31}
                    format={ordinal}
                    label="Day of month"
                  />
                </View>
              )}
              {recurrenceType === 'monthly' && recurrenceWeekOrdinal !== null && (
                <>
                  <View style={styles.segmentRow}>
                    <SegmentedControl
                      label="Which week"
                      value={recurrenceWeekOrdinal}
                      onChange={setRecurrenceWeekOrdinal}
                      options={ORDINAL_OPTIONS.map(({ value, label }) => ({
                        value,
                        label,
                        accessibilityLabel: `${label} week of the month`,
                      }))}
                    />
                  </View>
                  <View style={styles.weekdayRow}>
                    <WeekdaySelector value={recurrenceDays} onChange={onlyNewestWeekday(recurrenceDays, setRecurrenceDays)} />
                  </View>
                </>
              )}
              {recurrenceType !== 'none' && (
                <View style={styles.segmentRow}>
                  <SegmentedControl
                    label="Next due date"
                    value={recurrenceFromCompletion}
                    onChange={setRecurrenceFromCompletion}
                    options={[
                      { value: false, label: 'On schedule' },
                      { value: true, label: 'After completion' },
                    ]}
                  />
                </View>
              )}
            </View>
          )}

          {activePanel === 'supply' && (
            <View style={styles.panel}>
              <View style={styles.targetStepperRow}>
                <CountStepper
                  value={supplyCount}
                  onChange={setSupplyCount}
                  min={0}
                  max={MAX_SUPPLY_COUNT}
                  // The floor is 0 because being out of something is a real
                  // state; allowNull is what gets you back out of tracking a
                  // supply at all, so − at the bottom still has somewhere to go.
                  allowNull
                  emptyLabel="Off"
                  label="Supply"
                  describeValue={n => (n === null ? 'not a supply' : formatSupplyLeft(n, supplyUnit))}
                />
                {supplyCount !== null && (
                  <TextField
                    style={styles.targetUnitInput}
                    value={supplyUnit}
                    onChangeText={setSupplyUnit}
                    placeholder="e.g. filters"
                    placeholderTextColor={colors.textTertiary}
                    maxLength={MAX_TARGET_UNIT_LENGTH}
                    autoCapitalize="none"
                    accessibilityLabel="What the supply is counted in, optional"
                    keyboardAppearance={isDark ? 'dark' : 'light'}
                  />
                )}
              </View>
              {/* The rest of the supply — pack size, threshold, delivery time —
                  is deliberately only in the editor. They all have workable
                  defaults, and quick add exists to get the task down. */}
              <Text style={styles.targetStepperCaption}>
                {supplyCount === null
                  ? 'One is used each time this is done'
                  : `One is used per repeat. Set the rest in More details.`}
              </Text>
            </View>
          )}

          {activePanel === 'effort' && (
            <View style={styles.panel}>
              <View style={styles.presetRow}>
                {ESTIMATE_PRESET_MINUTES.map(mins => {
                  const active = !customEffortActive && chosenEstimateMinutes({ estimatedMinutes, effort }) === mins;
                  return (
                    <HoverTouchable
                      key={mins}
                      style={[styles.presetChip, active && styles.presetChipActive]}
                      onPress={() => applyEstimatePreset(mins)}
                      activeOpacity={interaction.activeOpacity}
                    >
                      <Text style={[styles.presetChipText, active && styles.presetChipTextActive]}>
                        {formatDuration(mins)}
                      </Text>
                    </HoverTouchable>
                  );
                })}
                {customEffortActive && estimatedMinutes != null && (
                  <HoverTouchable
                    style={[styles.presetChip, styles.presetChipCustom]}
                    onPress={() => applyCustomEffort('')}
                    activeOpacity={interaction.activeOpacity}
                    accessibilityRole="button"
                    accessibilityState={{ selected: true }}
                    accessibilityLabel={`Custom effort, ${formatDuration(estimatedMinutes)}. Tap to clear.`}
                  >
                    <View style={styles.presetChipCustomInner}>
                      <Ionicons name="checkmark" size={iconSize.sm} color={colors.accentText} />
                      <Text style={styles.presetChipCustomText}>{formatDuration(estimatedMinutes)}</Text>
                    </View>
                  </HoverTouchable>
                )}
              </View>
              <View style={styles.effortCustomRow}>
                <TextField
                  style={[styles.effortCustomInput, customEffortActive && customEffortText !== '' && styles.customInputActive]}
                  value={customEffortText}
                  onChangeText={applyCustomEffort}
                  keyboardType="number-pad"
                  placeholder="Custom min"
                  placeholderTextColor={colors.textTertiary}
                  inputAccessoryViewID={Platform.OS === 'ios' ? NUMBER_PAD_ACCESSORY_ID : undefined}
                  accessibilityLabel="Custom effort in minutes"
                  keyboardAppearance={isDark ? 'dark' : 'light'}
                  selectTextOnFocus
                />
              </View>
            </View>
          )}

          {activePanel === 'tags' && (
            <View style={styles.panel}>
              {/* Currently selected tags */}
              {tags.length > 0 && (
                <View style={styles.selectedTagsRow}>
                  {tags.map(tag => (
                    <HoverTouchable
                      key={tag}
                      style={[styles.selectedTagChip, { backgroundColor: tagColor(tag) + '33' }]}
                      onPress={() => removeTag(tag)}
                      activeOpacity={interaction.activeOpacity}
                    >
                      <View style={[styles.tagDot, { backgroundColor: tagColor(tag) }]} />
                      <Text style={[styles.selectedTagText, { color: tagColor(tag) }]}>{tag}</Text>
                      <Ionicons name="close" size={10} color={tagColor(tag)} />
                    </HoverTouchable>
                  ))}
                </View>
              )}
              {/* Tag input */}
              <View style={styles.tagInputRow}>
                <TextField
                  ref={tagInputRef}
                  style={styles.tagInput}
                  placeholder="Add tag…"
                  placeholderTextColor={colors.textTertiary}
                  value={tagInput}
                  onChangeText={setTagInput}
                  onSubmitEditing={() => { if (tagInput.trim()) addTag(tagInput); }}
                  returnKeyType="done"
                  blurOnSubmit={false}
                  autoCapitalize="none"
                  autoFocus
                  keyboardAppearance={isDark ? 'dark' : 'light'}
                />
                {tagInput.trim().length > 0 && (
                  <HoverTouchable
                    activeOpacity={interaction.activeOpacity}
                    onPress={() => addTag(tagInput)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Add tag ${tagInput}`}
                  >
                    <Ionicons name="add-circle" size={20} color={colors.accent} />
                  </HoverTouchable>
                )}
              </View>
              {/* Existing tag suggestions */}
              {suggestedTags.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.suggestionsScroll} keyboardShouldPersistTaps="handled">
                  <View style={styles.suggestionsRow}>
                    {suggestedTags.map(tag => (
                      <HoverTouchable
                        key={tag}
                        style={styles.suggestionChip}
                        onPress={() => toggleExistingTag(tag)}
                        activeOpacity={interaction.activeOpacity}
                      >
                        <View style={[styles.tagDot, { backgroundColor: tagColor(tag) }]} />
                        <Text style={styles.suggestionText}>{tag}</Text>
                      </HoverTouchable>
                    ))}
                  </View>
                </ScrollView>
              )}
            </View>
          )}

          {activePanel === 'link' && (
            <View style={styles.panel}>
              <View style={styles.linkCustomRow}>
                <Ionicons name="globe-outline" size={16} color={colors.textSecondary} />
                <TextField
                  style={styles.linkCustomInput}
                  value={customLinkText}
                  onChangeText={setCustomLinkText}
                  onSubmitEditing={commitCustomLink}
                  onBlur={commitCustomLink}
                  placeholder="e.g. https://... or app://"
                  placeholderTextColor={colors.textTertiary}
                  keyboardType="url"
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                  returnKeyType="done"
                  keyboardAppearance={isDark ? 'dark' : 'light'}
                />
                {linkUrl !== null && (
                  <HoverTouchable
                    activeOpacity={interaction.activeOpacity}
                    onPress={() => { haptics.tap(); setLinkUrl(null); setCustomLinkText(''); setActivePanel(null); }}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Clear link"
                  >
                    <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
                  </HoverTouchable>
                )}
              </View>
              <LinkFieldActions
                links={savedLinks}
                typed={customLinkText}
                current={linkUrl}
                onSet={commitCustomLink}
                style={styles.linkFieldActions}
              />
              <TouchableOpacity
                style={styles.linkAppsToggle}
                onPress={() => { haptics.tap(); animateLayout(); setLinkAppsOpen(v => !v); }}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="button"
                accessibilityLabel="Open an app"
                accessibilityState={{ expanded: linkAppsOpen }}
              >
                <Text style={styles.linkAppsToggleText}>Or open an app</Text>
                <RotatingChevron open={linkAppsOpen} size={iconSize.sm} color={colors.textSecondary} />
              </TouchableOpacity>
              {/* A horizontal scroll rather than a wrapping row: the chips (the
                  built-in apps plus however many links were saved) are long
                  enough that wrapping them full-width turned this panel into a
                  wall of pills before the URL input was even reached. One row keeps
                  the panel's height in line with every other quick-add panel. */}
              {linkAppsOpen && (
              <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.suggestionsScroll}>
                <View style={styles.linkAppRow}>
                  {savedLinks.chips.map(app => (
                    <TouchableOpacity
                      key={app.scheme}
                      style={[styles.linkAppChip, linkUrl === app.scheme && styles.linkAppChipActive]}
                      onPress={() => { haptics.tap(); setLinkUrl(app.scheme); setActivePanel(null); }}
                      onLongPress={app.saved ? () => savedLinks.manage(app) : undefined}
                      delayLongPress={interaction.delayLongPress}
                      activeOpacity={interaction.activeOpacity}
                    >
                      <Ionicons
                        name={app.icon as never}
                        size={iconSize.sm}
                        color={linkUrl === app.scheme ? colors.onAccent : colors.textSecondary}
                      />
                      <Text style={[styles.linkAppChipText, linkUrl === app.scheme && styles.linkAppChipTextActive]}>
                        {app.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </ScrollView>
              <SavedLinksHint links={savedLinks} />
              </>
              )}
            </View>
          )}

          {activePanel === 'phone' && (
            <View style={styles.panel}>
              <View style={styles.linkCustomRow}>
                <Ionicons name="call-outline" size={16} color={colors.textSecondary} />
                <TextField
                  style={styles.linkCustomInput}
                  value={phoneText}
                  onChangeText={t => setPhoneText(formatPhoneInput(t))}
                  onSubmitEditing={commitPhone}
                  onBlur={commitPhone}
                  placeholder="e.g. (555) 123-4567"
                  placeholderTextColor={colors.textTertiary}
                  keyboardType="phone-pad"
                  autoCorrect={false}
                  spellCheck={false}
                  keyboardAppearance={isDark ? 'dark' : 'light'}
                  // No return key on the iOS phone pad, and the only other way
                  // to blur this field is a tap outside — which in this sheet
                  // dismisses the whole thing, taking the number with it. So
                  // blur is still what saves, and the checkmark is what makes
                  // that reachable. Same pairing the editor's phone row uses,
                  // and the same accessory bar alongside it, so putting the
                  // keypad away doesn't mean aiming for the sheet's backdrop.
                  inputAccessoryViewID={Platform.OS === 'ios' ? NUMBER_PAD_ACCESSORY_ID : undefined}
                />
                <HoverTouchable
                  activeOpacity={interaction.activeOpacity}
                  onPress={commitPhone}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Confirm phone number"
                >
                  <Ionicons name="checkmark-circle" size={22} color={colors.accent} />
                </HoverTouchable>
                {effectivePhone !== null && (
                  <HoverTouchable
                    activeOpacity={interaction.activeOpacity}
                    onPress={() => { haptics.tap(); setPhoneNumber(null); setMentionContactOff(true); setPhoneText(''); setActivePanel(null); }}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Clear phone number"
                  >
                    <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
                  </HoverTouchable>
                )}
              </View>
            </View>
          )}

          {activePanel === 'email' && (
            <View style={styles.panel}>
              <View style={styles.linkCustomRow}>
                <Ionicons name="mail-outline" size={16} color={colors.textSecondary} />
                <TextField
                  style={styles.linkCustomInput}
                  value={emailText}
                  onChangeText={setEmailText}
                  onSubmitEditing={commitEmail}
                  onBlur={commitEmail}
                  placeholder="e.g. name@example.com"
                  placeholderTextColor={colors.textTertiary}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                  returnKeyType="done"
                  keyboardAppearance={isDark ? 'dark' : 'light'}
                />
                {effectiveEmail !== null && (
                  <HoverTouchable
                    activeOpacity={interaction.activeOpacity}
                    onPress={() => { haptics.tap(); setEmailAddress(null); setMentionContactOff(true); setEmailText(''); setActivePanel(null); }}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Clear email address"
                  >
                    <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
                  </HoverTouchable>
                )}
              </View>
            </View>
          )}

          {/* "Add another": the burst-capture switch. Its own row rather than
              squeezed into the footer, which in the simple form already holds
              three buttons — and so that the count beside it has somewhere to
              sit. Hidden for a seeded sheet, where the mode doesn't apply,
              except a section-only one (see keepOpen). */}
          {(!seedActive || sectionOnlySeed) && (
            <View style={styles.burstRow}>
              <HoverTouchable
                style={[styles.keepOpenChip, keepOpen && styles.keepOpenChipOn]}
                onPress={() => {
                  haptics.tap();
                  setNewTaskDefaults({ keepOpenAfterQuickAdd: !keepOpen });
                }}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="switch"
                accessibilityState={{ checked: keepOpen }}
                accessibilityLabel="Add another"
              >
                <Ionicons
                  name={keepOpen ? 'checkmark-circle' : 'ellipse-outline'}
                  size={15}
                  color={keepOpen ? colors.accent : colors.textSecondary}
                />
                <Text style={[styles.keepOpenText, keepOpen && styles.keepOpenTextOn]}>
                  Add another
                </Text>
              </HoverTouchable>
              {burstAdded.length > 0 && (
                <Text style={styles.burstCount}>
                  {burstAdded.length} added
                </Text>
              )}
            </View>
          )}

          {/* More details — and, with "Show fewer fields" on, the sheet's two
              named buttons. A bare accent arrow beside the field says what it
              looks like and nothing about what it does; naming the action is
              the half of the preference that isn't about hiding things.
              Cancel is what the backdrop tap already did, said out loud. */}
          {simpleTaskForm ? (
            <View style={styles.footerRow}>
              <TouchableOpacity
                style={styles.footerMore}
                onPress={handleOpenFull}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="button"
                accessibilityLabel="More details"
              >
                <Ionicons name="create-outline" size={15} color={colors.textSecondary} />
                <Text style={styles.moreBtnText}>More details</Text>
              </TouchableOpacity>
              <View style={styles.footerSpacer} />
              <TouchableOpacity
                style={styles.footerCancel}
                onPress={dismissDiscarding}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="button"
                accessibilityLabel={BUTTON_LABEL.cancel}
              >
                <Text style={styles.footerCancelText}>{BUTTON_LABEL.cancel}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.footerAdd, (!title.trim() || blocked !== null) && styles.footerAddDisabled]}
                onPress={handleAdd}
                disabled={!title.trim() || blocked !== null}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="button"
                accessibilityLabel={eventText !== null ? 'Add event' : doseParse !== null ? 'Record dose' : 'Add task'}
                accessibilityState={{ disabled: !title.trim() || blocked !== null || addingEvent.busy, busy: addingEvent.busy }}
              >
                {addingEvent.busy && (
                  <View style={[StyleSheet.absoluteFill, styles.footerAddBusy]}><BusyIcon size={iconSize.md} color={colors.onAccent} /></View>
                )}
                <Text style={[
                  styles.footerAddText,
                  (!title.trim() || blocked !== null) && styles.footerAddTextDisabled,
                  addingEvent.busy && { opacity: 0 },
                ]}>
                  {eventText !== null ? 'Add event' : doseParse !== null ? 'Record dose' : 'Add task'}
                </Text>
              </TouchableOpacity>
            </View>
          ) : (
            <HoverTouchable style={styles.moreBtn} onPress={handleOpenFull} activeOpacity={interaction.activeOpacity}>
              <Ionicons name="create-outline" size={15} color={colors.textSecondary} />
              <Text style={styles.moreBtnText}>More details</Text>
            </HoverTouchable>
          )}
          </ScrollView>
          <ScrollEdgeFade
            edge="bottom"
            opacity={fade.bottomOpacity}
            color={colors.bgSecondary}
            style={styles.scrollFade}
          />
        </Animated.View>
      </View>
      <WhenPicker
        visible={whenPickerVisible}
        allowPast={false}
        value={dueDate}
        timeSegments={timeSegments}
        projectAnchor={projectDateAnchor(projects.find(p => p.id === (intoProjectId ?? projectId)), getLogicalToday())}
        taskTitle={title}
        taskTags={tags}
        taskCategory={category}
        taskPriority={priority}
        taskEffort={effort}
        taskEstimatedMinutes={estimatedMinutes}
        onConfirm={(date, segs) => {
          setDueDate(date);
          setTimeSegments(segs);
          setWhenPickerVisible(false);
        }}
        onClear={() => {
          setDueDate(null);
          setTitleSlotIn(false);
          setTimeSegments([]);
          setWhenPickerVisible(false);
        }}
        onCancel={() => setWhenPickerVisible(false)}
      />
      <LazySheet open={reminderPickerVisible}>
        <RemindMePicker
          visible={visible && reminderPickerVisible}
          value={reminderTime ?? defaultReminderAt(
            dueDate ?? getLogicalToday(),
            timeSegments,
            segmentStarts,
            dayResetTime,
          )}
          kind={reminderSettings.kind}
          dueDate={dueDate}
          offsetDays={reminderSettings.offsetDays}
          anchor={reminderSettings.anchor}
          onConfirm={(date, kind, offsetDays, anchor) => {
            setReminderTime(date);
            setReminderSettings({ kind, offsetDays, anchor, tracksVisibility: false });
            setReminderOffer(null);
            setReminderPickerVisible(false);
            void askForReminderPermissionIfNeeded();
          }}
          onClear={reminderTime ? () => {
            setReminderTime(null);
            setReminderSettings(PLAIN_REMINDER);
            setReminderPickerVisible(false);
          } : undefined}
          onCancel={() => setReminderPickerVisible(false)}
        />
      </LazySheet>
      {/* Inside this sheet's own Modal, same as the date picker above — see
          TaskRelationPickerSheet, which the task editor opens the same way. */}
      <CategoryPickerSheet
        visible={categoryPickerVisible}
        value={category}
        onSelect={setCategory}
        onClose={() => setCategoryPickerVisible(false)}
      />
      <ProjectPickerSheet
        visible={projectPickerVisible}
        value={projectId}
        onSelect={pickProject}
        onClose={() => setProjectPickerVisible(false)}
      />
      {/* Inside this sheet's own Modal, like the pickers above: what is typed
          here has to survive a cancelled run. Applying closes both. */}
      <LazySheet open={templateToApply !== null}>
        <ApplyTemplateSheet
          visible={templateToApply !== null}
          template={templateToApply}
          projectId={intoProjectId ?? undefined}
          initialRunName={title.trim()}
          // What was already typed goes with it: a date picked or parsed here
          // is the run's start, and an "@name" is who every task is with. The
          // sheet's own default date isn't a choice, so it isn't passed: it
          // would override a project's away span with today.
          initialAnchors={dueDate && dueDate.getTime() !== defaultDueDate()?.getTime()
            ? { start: dueDate, end: null }
            : undefined}
          extraPersonIds={personIds.length > 0 ? personIds : undefined}
          onClose={() => setTemplateToApply(null)}
          onApplied={tasks => { if (tasks.length > 0) dismiss(); }}
        />
      </LazySheet>
      <NumberPadAccessory />
      <TitleTokenAccessory
        nativeID={TITLE_TOKEN_ACCESSORY_ID}
        tokens={QUICK_ADD_TITLE_TOKENS}
        chips={titleChips?.chips}
        onChip={applyTitleChip}
        onInsert={insertTitleToken}
        onConfirm={applyActiveParse}
        confirmVisible={confirmVisible}
        onHelp={() => { Keyboard.dismiss(); setPhrasesVisible(true); }}
      />
      <LazySheet open={phrasesVisible}>
        <QuickAddPhrasesSheet
          visible={visible && phrasesVisible}
          onClose={() => setPhrasesVisible(false)}
          // The keyboard went with the bar the "?" was on; this brings both back.
          onDismiss={() => { if (visible) inputRef.current?.focus(); }}
        />
      </LazySheet>
    </SheetModal>
    {/* newTaskDefaults.openEditorAfterQuickAdd hand-off — see createTask. A
        sibling of the sheet above rather than something rendered inside it,
        so it stays mounted (and visible) once the sheet has closed. Lazy: that
        setting is off for most people, and a closed task editor is the heaviest
        thing a host of quick add could be carrying. */}
    <LazySheet open={postCreateTask !== null}>
      <TaskEditor
        visible={postCreateTask !== null}
        task={postCreateTask}
        onClose={closePostCreateEditor}
      />
    </LazySheet>
    </>
  );
});

// The dose stepper's ± buttons are 36 by 32; this brings each to 44.
const DOSE_STEP_HIT_SLOP = { top: 6, bottom: 6, left: 4, right: 4 } as const;

const makeStyles = (colors: Colors, sheetMaxHeight: number, textScaleFactor = 1) => StyleSheet.create({
  backdropDim: { backgroundColor: colors.backdrop },
  keyboardBacking: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.bgSecondary,
  },
  centeredContainer: {
    flex: 1,
    justifyContent: 'center',
    // Capped and centered: on a Mac window the card is a dialog, not a banner
    // (and `toolChip`'s flexGrow then fills a 448pt line, as it was drawn for).
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
  },
  // Clears the sheet's own bottom padding — an absolute child is positioned
  // from the border box, so `bottom: 0` would sit under the last row rather
  // than over it. Spans the full width, padding included, which is what the
  // content dissolving into the sheet wants.
  scrollFade: { bottom: spacing.md },
  sheet: {
    ...overlayCard,
    backgroundColor: colors.bgSecondary,
    borderRadius: 20,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    maxHeight: sheetMaxHeight,
  },
  // Without this, the ScrollView's own flexShrink defaults to 0 and it won't
  // shrink to fit under the sheet's maxHeight — enough open panels (a
  // handful of set pills, each with its own inline panel) grow past the
  // screen instead of becoming scrollable, and the sheet is cut off at the
  // bottom with no way to reach what's below.
  scrollBody: { flexShrink: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  seedRow: {
    flexDirection: 'row',
    marginBottom: spacing.sm,
  },
  seedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
    backgroundColor: colors.accentTint + '1A',
    maxWidth: '100%',
  },
  seedChipText: {
    color: colors.accent,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    flexShrink: 1,
  },
  inputWrap: {
    flex: 1,
    position: 'relative',
  },
  input: {
    fontSize: font.md,
    color: colors.text,
    paddingVertical: spacing.sm,
  },
  // Positioned exactly over the real input; shows the highlighted phrase
  // while the actual TextInput's own text is made transparent, so the
  // native input stays purely controlled via `value` (no children).
  inputOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  inputHidden: {
    color: 'transparent',
  },
  // No fontWeight here: the real input underneath is regular weight, and a
  // bolder phrase is wider, so everything after it in the overlay drifts right
  // of where the input (and its caret) thinks that text is.
  inputHighlight: {
    color: colors.accent,
    backgroundColor: colors.accentSubtle,
  },
  // A settled @mention: the same ink and weight, without the fill.
  inputMention: {
    color: colors.accent,
  },
  doseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
    marginBottom: spacing.sm,
  },
  doseName: { flex: 1, color: colors.text, fontSize: font.md },
  doseStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.full,
    backgroundColor: colors.bgTertiary,
  },
  // 36 by 32 inside the pill; DOSE_STEP_HIT_SLOP brings each to 44, as the search row's does.
  doseStepButton: { width: 36, height: 32, alignItems: 'center', justifyContent: 'center' },
  doseStepOff: { opacity: 0.35 },
  doseValue: { minWidth: 20, textAlign: 'center', color: colors.text, fontSize: font.md, fontWeight: fontWeight.semibold },
  doseUnit: { color: colors.textSecondary, fontSize: font.sm },
  suggestionsBox: {
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.md,
    marginBottom: spacing.sm,
    overflow: 'hidden',
  },
  suggestionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  suggestionItemDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.separator,
  },
  suggestionBody: { flex: 1 },
  suggestionTitle: {
    fontSize: font.sm,
    color: colors.textSecondary,
  },
  suggestionMeta: { fontSize: font.xs, color: colors.textTertiary, marginTop: spacing.xxs },
  suggestionTitleHighlight: {
    color: colors.text,
    fontWeight: fontWeight.semibold,
  },
  // Offscreen mirrors of the input text used purely for width measurement.
  measureWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    opacity: 0,
  },
  measureText: {
    fontSize: font.md,
  },
  // Wide enough that the title never wraps while it's being measured, with the
  // text shrink-wrapped so its reported width is the line's own.
  measureWide: {
    width: 10000,
  },
  measureNatural: {
    alignSelf: 'flex-start',
  },
  addBtn: {
    width: interaction.pillHeight,
    height: interaction.pillHeight,
    borderRadius: interaction.pillHeight / 2,
    backgroundColor: colors.accentFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addBtnDisabled: {
    backgroundColor: colors.bgTertiary,
  },
  onCallWarning: { marginBottom: spacing.smd },
  toolbar: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginBottom: spacing.sm,
    flexWrap: 'wrap',
  },
  typeSummaryRow: {
    marginBottom: spacing.sm,
  },
  typeSummary: {
    color: colors.textSecondary,
    fontSize: font.xs,
    lineHeight: 16,
  },
  typeControl: {
    marginBottom: spacing.sm,
  },
  typeBlocked: {
    color: colors.textSecondary,
    fontSize: font.xs,
    marginTop: spacing.xs,
  },
  inlineCustomInput: {
    color: colors.text,
    fontSize: font.sm,
    fontWeight: fontWeight.medium,
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.full,
    paddingHorizontal: spacing.smd,
    // Matches presetChip's box so the custom field sits level with the pills.
    // Height rather than lineHeight — see the TextInput note in CLAUDE.md.
    minHeight: interaction.pillHeight,
    minWidth: 72,
    // Reserved so the active outline doesn't nudge the row.
    borderWidth: border.md,
    borderColor: 'transparent',
  },
  // Room for roughly four steps before the list scrolls, so a long chain
  // can't push the sheet past the screen.
  stepList: {
    maxHeight: Math.round(132 * textScaleFactor),
    marginBottom: spacing.xs,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 5,
  },
  stepDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.bgTertiary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepDotText: {
    color: colors.textSecondary,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
  },
  stepTitle: {
    flex: 1,
    color: colors.text,
    fontSize: font.sm,
  },
  stepTitleTouch: {
    flex: 1,
  },
  stepEditInput: {
    borderBottomWidth: 1,
    borderBottomColor: colors.accent,
    paddingVertical: 0,
  },
  stepInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  stepInput: {
    flex: 1,
    color: colors.text,
    fontSize: font.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.controlBorder,
    paddingVertical: 4,
  },
  toolChip: {
    flexDirection: 'row',
    alignItems: 'center',
    // Content is centred because these stretch (below): left-aligned, a chip
    // on a line that only fits two carries all its slack as a trailing gap
    // inside the pill, which is the ragged edge again one level down.
    justifyContent: 'center',
    gap: 5,
    // 10, where the sheet's other pills (`presetChip`, `segmentChip`) use 14.
    // Those sit three or four to a panel; this is the one row where six to
    // nine compete for a single line, and at 14 the widest three ran a few
    // points past the sheet's 294pt of inner width at 390pt — so only two
    // ever landed on a line and the toolbar stood three rows tall with a
    // third of its width unused. Don't put it back without rechecking that
    // arithmetic; the padding is what buys the third chip.
    paddingHorizontal: 10,
    // Grow to fill the line rather than leaving it ragged. Yoga lays each
    // wrapped line out on its own, so this hands whatever the line didn't use
    // to the chips on it: the right edge is flush at any sheet width, label
    // set or text size, and a line that only fits two still reads as
    // deliberate. Shrink covers the opposite case — a chip whose value alone
    // outgrows the line (a long category name) narrows and lets its label
    // ellipsize instead of running past the sheet.
    flexGrow: 1,
    flexShrink: 1,
    // Ceiling on that growth, because a line can hold one chip: tapping "2 more"
    // puts ten on the toolbar, which lands three-three-three-one, and the odd
    // one out grew into a full-width banner that read as a section header
    // rather than as the last pill in a row. Under half the line it stays a
    // pill. A percentage rather than a fixed width so it can't overflow — two
    // of them plus the 4pt gap still fit any sheet width.
    maxWidth: '48%',
    // Height rather than padding: these carry a mix of icons, coloured dots and
    // text, which don't share a natural line box, and a toolbar of pills at
    // three different heights reads as broken. 44 is the HIG touch minimum,
    // which none of these chips previously met (they stood about 25pt).
    minHeight: interaction.pillHeight,
    borderRadius: radius.full,
    backgroundColor: colors.bgTertiary,
  },
  toolChipActive: {
    backgroundColor: colors.bgQuaternary,
  },
  toolChipSet: {
    backgroundColor: colors.accentSubtle,
  },
  // Still shrinks (flexShrink above) when the value alone is wider than the row.
  toolChipWide: {
    maxWidth: '100%',
  },
  toolChipText: {
    color: colors.textSecondary,
    fontSize: font.sm,
    fontWeight: fontWeight.medium,
    // So the chip's own flexShrink reaches the label: a Text in a row keeps
    // its measured width otherwise, and `numberOfLines={1}` never ellipsizes.
    flexShrink: 1,
  },
  toolChipTextSet: {
    color: colors.accent,
  },
  toolChipTextTruncate: {
    maxWidth: 140,
  },
  priorityDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  ruleRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.xs,
    marginTop: spacing.xs, marginBottom: spacing.sm,
  },
  ruleText: { flex: 1, color: colors.textSecondary, fontSize: font.xs },
  reminderRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.xs,
    marginTop: spacing.xs, marginBottom: spacing.sm,
  },
  reminderText: { flex: 1, color: colors.textSecondary, fontSize: font.xs },
  reminderAccept: { color: colors.accent, fontSize: font.xs, fontWeight: fontWeight.semibold },
  // Zero height with the bubble overflowing it: a popover over what's below, not
  // a row that pushes it down.
  // No margin of its own: a margin here shifted everything below up by that
  // much whenever a tooltip appeared, so the bubble is nudged with `top` on the
  // anchor instead and the rows around it never move.
  tooltipRow: {
    height: 0,
    zIndex: 2,
    overflow: 'visible',
  },
  // Absolute so the bubble sizes itself rather than being laid out inside the
  // row's zero height, which squashed its content to a sliver.
  tooltipAnchor: {
    position: 'absolute',
    top: -4,
    left: 0,
  },
  tooltipCaret: {
    width: 0,
    height: 0,
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderBottomWidth: 6,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    // Matches the bubble's own fill (accentFill), not the plain `accent`
    // token — the two are different shades, so the caret was visibly a
    // different blue than the bubble it's supposed to be pointing out of.
    borderBottomColor: colors.accentFill,
    // Overlap the bubble by a hair so independent sub-pixel rounding of this
    // 0-height triangle and the bubble below it can never leave a seam.
    marginBottom: -1,
  },
  tooltipCandidateRow: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    gap: spacing.xsm,
  },
  tooltipCandidatePill: {
    paddingHorizontal: spacing.smd,
    paddingVertical: 7,
    borderRadius: radius.md,
    backgroundColor: colors.accentFill,
  },
  tooltipText: {
    color: colors.onAccent,
    fontSize: font.sm,
    fontWeight: fontWeight.semibold,
    // A pasted link's own URL is the value shown here, and unlike the other
    // parses (dates, priority, category) it has no natural ceiling on
    // length — without this the bubble grows past the sheet's width and
    // renders past its edge instead of ellipsizing. flexShrink lets it give
    // up space to the icon/dot/"Tap to set" hint that share the row rather
    // than growing the row past the bubble's own maxWidth.
    flexShrink: 1,
  },
  intervalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  intervalLabel: {
    color: colors.textSecondary,
    fontSize: font.sm,
  },
  weekdayRow: {
    marginTop: spacing.sm,
  },
  segmentRow: { marginTop: spacing.sm },
  panel: {
    marginBottom: spacing.sm,
    paddingTop: spacing.xs,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    alignItems: 'center',
  },
  targetStepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  targetUnitInput: {
    flex: 1,
    color: colors.text,
    fontSize: font.sm,
    fontWeight: fontWeight.medium,
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.full,
    paddingHorizontal: spacing.smd,
    // Matches inlineCustomInput / presetChip so it sits level with the stepper.
    // Height rather than lineHeight — see the TextInput note in CLAUDE.md.
    minHeight: interaction.pillHeight,
  },
  targetStepperCaption: {
    color: colors.textSecondary,
    fontSize: font.sm,
  },
  firstWeekCaption: {
    marginTop: spacing.sm,
  },
  presetChip: {
    paddingHorizontal: 14,
    minHeight: interaction.pillHeight,
    justifyContent: 'center',
    borderRadius: radius.full,
    backgroundColor: colors.bgTertiary,
    alignItems: 'center',
    // Fill the line, same as `toolChip` and for the same reason — six short
    // presets otherwise wrap four-then-two and leave the second line half
    // empty under a toolbar that is now flush. Only the single-choice rows
    // (timed minutes, effort) get this; see `segmentChip`. The cap matters
    // more here than on the toolbar: the minute row wraps to a lone "1h"
    // beside the custom field, and uncapped that one word filled the line.
    flexGrow: 1,
    flexShrink: 1,
    maxWidth: '48%',
  },
  presetChipActive: {
    backgroundColor: colors.accentFill,
  },
  presetChipText: {
    color: colors.textSecondary,
    fontSize: font.sm,
    fontWeight: fontWeight.medium,
  },
  presetChipTextActive: {
    color: colors.onAccent,
    fontWeight: fontWeight.semibold,
  },
  effortCustomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  effortCustomInput: {
    color: colors.text,
    fontSize: font.sm,
    fontWeight: fontWeight.medium,
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.smd,
    paddingVertical: 7,
    minWidth: 110,
    borderWidth: border.md,
    borderColor: 'transparent',
  },
  // A typed value that is the live one. Accent outline rather than the
  // presets' fill: a number in a box otherwise reads as a draft. Paired with
  // the checked pill (presetChipCustom) in the row above.
  customInputActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSubtle,
    color: colors.accentText,
  },
  presetChipCustom: {
    backgroundColor: colors.accentSubtle,
    borderWidth: border.md,
    borderColor: colors.accent,
    paddingHorizontal: 14 - border.md,
  },
  presetChipCustomInner: { flexDirection: 'row', alignItems: 'center', gap: spacing.xxs },
  presetChipCustomText: { color: colors.accentText, fontSize: font.sm, fontWeight: fontWeight.semibold },
  // The time-of-day chips, and only those since priority moved to a track: a
  // row of toggles rather than one field, so it stays pills — and the tint is
  // the segment's own colour, which a raised grey segment would drop.
  segmentChip: {
    // Deliberately not filling its line the way `presetChip` does. Time of day
    // is multi-select, and a row of pills stretched into one full-width band
    // is how this app draws "pick exactly one of a closed set"
    // (`SegmentedControl`) — the ragged edge is what says these toggle
    // independently. Consistency with the rows above it isn't worth saying the
    // wrong thing about the control.
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    minHeight: interaction.pillHeight,
    borderRadius: radius.full,
    backgroundColor: colors.bgTertiary,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  segmentChipActive: {
    backgroundColor: colors.bgQuaternary,
  },
  selectedTagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  selectedTagChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  tagDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  selectedTagText: {
    fontSize: font.xs,
    fontWeight: fontWeight.medium,
  },
  tagInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  tagInput: {
    flex: 1,
    color: colors.text,
    fontSize: font.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.controlBorder,
    paddingVertical: 4,
  },
  suggestionsScroll: {
    marginTop: spacing.xxs,
  },
  suggestionsRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    paddingBottom: spacing.xxs,
  },
  suggestionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
    backgroundColor: colors.bgTertiary,
  },
  suggestionText: {
    color: colors.textSecondary,
    fontSize: font.xs,
  },
  // The "Add another" row. A chip rather than a Switch: it sits in a dense
  // sheet beside text buttons, and a full switch reads as a settings row.
  burstRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    // Both sides: the footer below brings only its own spacing.xs, and this
    // chip is bgTertiary like the "More details" button under it, so at 4pt
    // apart the two read as one stack of buttons rather than a switch and a
    // separate action.
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  keepOpenChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.bgTertiary,
  },
  keepOpenChipOn: {
    backgroundColor: colors.accentTint + '22',
  },
  keepOpenText: {
    color: colors.textSecondary,
    fontSize: font.sm,
  },
  keepOpenTextOn: {
    color: colors.accent,
    fontWeight: fontWeight.semibold,
  },
  burstCount: {
    color: colors.textSecondary,
    fontSize: font.sm,
  },

  moreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xsm,
    paddingVertical: 10,
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.md,
    marginTop: spacing.xs,
  },
  moreBtnText: {
    color: colors.textSecondary,
    fontSize: font.sm,
    fontWeight: fontWeight.medium,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  footerSpacer: { flex: 1 },
  footerMore: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xsm,
    paddingVertical: 10,
    paddingHorizontal: spacing.sm,
  },
  footerCancel: {
    minHeight: interaction.pillHeight,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  footerCancelText: {
    color: colors.textSecondary,
    fontSize: font.md,
  },
  footerAdd: {
    minHeight: interaction.pillHeight,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.accentFill,
  },
  footerAddDisabled: { backgroundColor: colors.bgTertiary },
  footerAddBusy: { alignItems: 'center', justifyContent: 'center' },
  footerAddText: {
    color: colors.onAccent,
    fontSize: font.md,
    fontWeight: fontWeight.semibold,
  },
  footerAddTextDisabled: { color: colors.textTertiary },
  linkAppsToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
  },
  linkAppsToggleText: { color: colors.textSecondary, fontSize: font.sm, fontWeight: fontWeight.medium },
  linkAppRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    paddingBottom: spacing.xxs,
  },
  linkAppChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
    backgroundColor: colors.bgTertiary,
  },
  linkAppChipActive: {
    backgroundColor: colors.accentFill,
  },
  linkAppChipText: {
    color: colors.textSecondary,
    fontSize: font.sm,
    fontWeight: fontWeight.medium,
  },
  linkAppChipTextActive: {
    color: colors.onAccent,
    fontWeight: fontWeight.semibold,
  },
  linkCustomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  linkFieldActions: { marginTop: spacing.sm },
  linkCustomInput: {
    flex: 1,
    color: colors.text,
    fontSize: font.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.accent,
    paddingVertical: 4,
  },
});
