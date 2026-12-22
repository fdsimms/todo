// Workout mode: the live session, one exercise at a time, with the rest in
// a floating banner at the bottom, then a summary to save it from. One component of ~1,000 lines, so
// grep a landmark rather than reading it start to finish:
//
//   ==== <name> ====        the section banners through the logic half
//   SuggestionCard          the progression's proposal on the exercise's card
//   SessionClock            the header's elapsed time and start time, its own tick
//   RestStrip               the floating rest banner: countdown and its three buttons
//   ScreenAwake             the keep-awake helper
//   makeStyles              styles, at the bottom
//
// The rules (what's next, what a tick does, what finishing writes) live in
// src/utils/workoutSession.ts, the suggested next load in
// src/utils/workoutProgression.ts; the design in docs/arch/workouts.md, the mocks
// in docs/arch/workouts-mocks/workout-mode.png.
import { REST_BANNER_CLEARANCE } from '../utils/restBannerLayout';
import { lowerFirst } from '../utils/capitalize';
import { FactLines } from '../components/FactLines';
import { distanceToDisplay, formatDistance, type DistanceUnit } from '../utils/distanceUnit';
import { format } from 'date-fns/format';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, Keyboard, ScrollView, StyleProp, StyleSheet, Text, TextStyle, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Swipeable } from 'react-native-gesture-handler';
import { useKeepAwake } from 'expo-keep-awake';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SheetHeaderButton } from '../components/SheetHeaderButton';
import { WorkoutVolumePill } from '../components/WorkoutVolumePill';
import { ActionMenu } from '../components/ActionMenu';
import { PressableScale } from '../components/PressableScale';
import { CardSheet, type CardAnchor } from '../components/CardSheet';
import { WorkoutTimesSheet } from '../components/WorkoutTimesSheet';
import { RecordsCard } from '../components/RecordsCard';
import { CountStepper } from '../components/CountStepper';
import { CheckPop } from '../components/CheckPop';
import { RecordPop } from '../components/RecordPop';
import { InlineAction } from '../components/InlineAction';
import { MarkDoneButton, WorkoutDoneRow } from '../components/WorkoutDoneRow';
import { ProgressBar } from '../components/ProgressBar';
import { EmptyNote } from '../components/EmptyNote';
import { TextField } from '../components/TextField';
import { HelpText } from '../components/HelpText';
import { ExercisePickerSheet } from '../components/ExercisePickerSheet';
import { DescribeWorkoutSheet } from '../components/DescribeWorkoutSheet';
import { ExerciseDetailSheet } from '../components/ExerciseDetailSheet';
import { ExercisePhotos } from '../components/ExercisePhotos';
import { MuscleDiagram } from '../components/MuscleDiagram';
import { PlateLine } from '../components/PlateLine';
import { SelectionDot } from '../components/SelectionDot';
import { SortableList } from '../components/SortableList';
import { WorkoutRecordsCard } from '../components/WorkoutRecordsCard';
import { WorkoutStatTiles } from '../components/WorkoutStatTiles';
import { WorkoutCompleteHero } from '../components/WorkoutCompleteHero';
import type { ComplexPart, ExerciseKind, ProgressionScheme, WorkoutSet, WorkoutSetKind } from '../types';
import { useWorkoutStore } from '../store/useWorkoutStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useDemoStore } from '../store/useDemoStore';
import { useStepTimerStore } from '../store/useStepTimerStore';
import { useTaskStore } from '../store/useTaskStore';
import { useWorkoutModeStore } from '../store/useWorkoutModeStore';
import { useRestTimer } from '../hooks/useRestTimer';
import { ExerciseRestSheet } from '../components/ExerciseRestSheet';
import { ManualRestSheet } from '../components/ManualRestSheet';
import { RepRangeSheet, REP_RANGE_DEFAULT } from '../components/RepRangeSheet';
import { useAiRoute } from '../hooks/useOnDeviceAi';
import { useKeyboardInsetScroll } from '../hooks/useKeyboardInsetScroll';
import { useKeyboardLift } from '../hooks/useKeyboardLift';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, iconSize, interaction, lineHeight, radius, shadow, spacing, type Colors } from '../theme';
import { confirmDiscardWorkout } from '../utils/confirmDiscardWorkout';
import { haptics } from '../utils/haptics';
import { animateLayout } from '../utils/layoutAnimation';
import { RotatingChevron } from '../components/RotatingChevron';
import { formatTimeOfDay, getCurrentDayStart } from '../utils/dateUtils';
import { formatStopwatch } from '../utils/effort';
import { linkedTaskLine, rotationPickFor, workoutTaskEffect } from '../utils/workoutTask';
import { displayTitleFor } from '../utils/visibilityUtils';
import { catalogExercise } from '../utils/exerciseCatalog';
import { useWorkoutGaps } from '../hooks/useWorkoutGaps';
import { withCreatedExercises } from '../utils/describedExercises';
import type { RoutineDraft } from '../utils/workoutDraft';
import { swapCandidates, swappableSets } from '../utils/exerciseSwap';
import { GymChip, GymNoteBox, GymUnavailableBanner } from '../components/GymWorkoutParts';
import { LastTimeElsewhere } from '../components/LastTimeElsewhere';
import { GymsSheet } from '../components/GymsSheet';
import { useGymStore } from '../store/useGymStore';
import {
  describeLastLoad, exerciseIdsDoneAt, gymIncrementKg, gymSettingFor, gymSwapCandidates, unavailableExerciseIds, withGymBar,
} from '../utils/gyms';
import { lastTimeGym, lastTimeSplit } from '../utils/lastTimeGym';
import { lastTimeNotes } from '../utils/lastTimeNotes';
import { parseSetCell, typedTickValues } from '../utils/workoutCell';
import { weightHeadingSuffix, weightScale } from '../utils/dumbbellLoad';
import { exerciseDayNote, exerciseDayNotePatches } from '../utils/exerciseDayNote';
import { applyRoutineChanges, describeRoutineChange, rivalOf, routineChanges } from '../utils/routineUpdate';
import { currentRoutineVersion, finishVersionText, progressionHome, routineVersionsOf, sessionPlan, versionNumber } from '../utils/routineVersions';
import { barKgFor, effectivePlateInventory, isPlateLoaded, plateLoad } from '../utils/plateMath';
import { liftVolumeKg, liveSetRecords, sessionRecordSummary } from '../utils/workoutRecords';
import { sessionBodyweightVolumeKg } from '../utils/bodyweightLoad';
import { recordLines } from '../utils/workoutRecordText';
import { proposalActionLabel, proposalApplied, proposalHeadline, hasRepTarget, schemeFor, schemesOffered, workingSetLogged, type Proposal } from '../utils/workoutProgression';
import { PROGRESSION_EXPLAINERS, PROGRESSION_LABELS } from '../utils/workoutRoutine';
import { exerciseProposal, type ExerciseProposal } from '../utils/workoutProposal';
import { applyProposal, liveProposal } from '../utils/workoutProposalApply';
import {
  MUSCLE_LABELS, WEIGHT_PLACES, WEIGHT_STEP, WORKOUT_EFFORT, formatRestSeconds, formatWeightNumber, weightFromDisplay,
  weightToDisplay,
} from '../utils/workoutData';
import {
  REST_NUDGE_BACK_SECONDS, REST_NUDGE_FORWARD_SECONDS, isStepTimerReady, stepTimerOverSeconds, stepTimerProgress,
  stepTimerRemaining,
} from '../utils/stepTimers';
import {
  finishPlan, formatSetLine, collapsedSetFacts, exerciseBlocks, matchPreviousByPosition, movedExerciseOrder, movedUpNextOrder, movedWithinSuperset, nextSet, previousBadge,
  columnLabel, fieldLabel, sessionExercises, sessionSummary, setBadge, setFieldsFor, setLabels, setName, valuesFromLastDone,
  type SetField,
  ALL_RESTS_OFF_KEY, partitionDone, withGroupDone, restSecondsFor, restsAreOff, supersetColor, supersetColorIndexes, supersetGroup,
} from '../utils/workoutSession';
import { tickSet, type TickValues } from '../utils/workoutTick';
import type { SessionExercise } from '../utils/workoutSession';

// The four kinds of set, in the order the set-type popover offers them. Each row
// leads with the letter the set's row shows (W, D, F; a dot for a working set,
// which has none), so the popover reads as the same thing as the badge.
// `amrap` is "Failure" to match the F badge and `setName`'s "To failure".
/** Width of the set column: the set button, and the header and plate line that line up with it. */
const SET_COL_WIDTH = 34;
/** The muscle diagram beside an exercise's muscle names: small enough not to push the sets down. */
const EX_MUSCLE_DIAGRAM_HEIGHT = 48;

const SET_KIND_ORDER: { value: WorkoutSetKind; label: string }[] = [
  { value: 'working', label: 'Working' },
  { value: 'warmup', label: 'Warm-up' },
  { value: 'drop', label: 'Drop' },
  { value: 'amrap', label: 'Failure' },
];

/** One line under each type in the popover saying what it does. Counting follows `countsForRecords`. */
const SET_KIND_HELP: Record<WorkoutSetKind, string> = {
  working: 'Counts toward records and volume.',
  warmup: 'Left out of records and volume.',
  drop: 'A lighter set right after a working set. Counts toward records and volume.',
  amrap: 'To failure. Counts toward records and volume.',
};

/**
 * An exercise name that shrinks its box to its widest line once it wraps. A wrapped `Text` otherwise
 * keeps the full available width, which strands the chevron after it at the far edge of the row.
 */
function ExerciseName({ name, style }: { name: string; style: StyleProp<TextStyle> }) {
  const [width, setWidth] = useState<number | null>(null);
  return (
    <Text
      style={[style, width !== null && { width, maxWidth: '100%' }]}
      onTextLayout={e => {
        const widest = Math.ceil(Math.max(...e.nativeEvent.lines.map(l => l.width), 0)) + 1;
        setWidth(prev => (prev === widest ? prev : widest));
      }}
    >
      {name}
    </Text>
  );
}

function SetKindBadge({ kind }: { kind: WorkoutSetKind }) {
  const colors = useColors();
  const badge = setBadge(kind);
  return (
    <View
      style={{
        width: 20, height: 20, borderRadius: 6, alignItems: 'center', justifyContent: 'center',
        backgroundColor: badge ? colors.orangeText + '26' : colors.textSecondary + '26',
      }}
    >
      {badge ? (
        <Text style={{ color: colors.orangeText, fontSize: font.xs, fontWeight: fontWeight.bold }}>{badge}</Text>
      ) : (
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.textSecondary }} />
      )}
    </View>
  );
}

import type { WeightUnit } from '../utils/weightLog';
import { workoutSpanWritable } from '../utils/healthWorkoutSync';
import { sameMinute } from '../utils/workoutTimes';
import { BUTTON_LABEL } from '../copy/shared';
import { HoverTouchable } from '../components/HoverTouchable';
import { ComplexRoundRow } from '../components/ComplexRoundRow';
import { isComplexKind } from '../utils/workoutComplex';
import { taskById } from '../utils/taskRows';

/** "today" is this workout's note on the exercise, "always" the exercise's own. */
type NoteKind = 'today' | 'always';

const NOTE_HELP: Record<NoteKind, string> = {
  today: 'Only this workout. Shows as "Last time" next session.',
  always: 'Saved on the exercise and shown every time.',
};
const NO_COLLAPSED: ReadonlySet<string> = new Set();

const NOTE_PLACEHOLDER: Record<NoteKind, string> = {
  today: 'e.g. Left shoulder felt tight',
  always: 'e.g. Use the dumbbell press if the bench is taken',
};

/**
 * Workout mode, modelled on cook mode: the screen kept awake, one exercise at
 * a time, the controls that matter in reach without aiming.
 *
 * - **A tick is the only thing that moves the session.** Checking a set logs
 *   it, may turn the card to a superset partner, and starts the rest
 *   (`tickSet`, which the Lock Screen's "Done set" calls too). The rest running
 *   out chimes and counts up; it never moves anything on.
 * - **Rows are the sets.** Planned sets are rows with no `completedAt`; the
 *   expanded row (the first open one, unless another is tapped) takes the
 *   steppers, and every change is written as it is made, so leaving the page
 *   mid-set loses nothing.
 * - **Leaving is not ending.** "End" asks: close and keep it running, or
 *   discard it. Finish opens the summary, and Save there ends the session,
 *   drops the planned sets never checked and completes the linked task
 *   through `completeTask`.
 * - **Weights are stored in kg** and stepped in `workoutUnit`, converted at
 *   the steppers and nowhere else.
 */
export function WorkoutModeScreen() {
  // ==== store bindings and derived data ====
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const session = useWorkoutStore(s => s.sessions.find(x => x.endedAt === null) ?? null);
  const cachedSets = useWorkoutStore(s => (session ? s.setsBySession[session.id] : undefined));
  const routines = useWorkoutStore(s => s.routines);
  const routineVersions = useWorkoutStore(s => s.routineVersions);
  const programs = useWorkoutStore(s => s.programs);
  const exerciseRows = useWorkoutStore(s => s.exercises);
  const sessionsList = useWorkoutStore(s => s.sessions);
  const gyms = useGymStore(s => s.gyms);
  const gymSettings = useGymStore(s => s.settings);
  const unit = useSettingsStore(s => s.workoutUnit);
  const distanceUnit = useSettingsStore(s => s.workoutDistanceUnit);
  const defaultRestSeconds = useSettingsStore(s => s.defaultRestSeconds);
  const dumbbellEntry = useSettingsStore(s => s.dumbbellEntry);
  const plateInventory = useSettingsStore(s => s.plateInventory);
  const dayResetTime = useSettingsStore(s => s.dayResetTime);
  // Whether Save also writes the workout to Health (`workoutHealthWriteOn`,
  // read reactively here so the summary says so). Demo mode never writes.
  const healthWriteOn = useSettingsStore(s => s.healthWriteEnabled && s.workoutHealthWrite && s.workoutsEnabled);
  const demoActive = useDemoStore(s => s.active);
  const writesToHealth = healthWriteOn && !demoActive;
  const linkedTask = useTaskStore(s => (session?.taskId ? taskById(s.tasks, session.taskId) ?? null : null));
  const sets = useMemo(() => cachedSets ?? [], [cachedSets]);
  const routine = session?.routineId ? routines.find(r => r.id === session.routineId) ?? null : null;
  // The version the workout was started on, which its rests and suggestions are read from (`sessionPlan`).
  const startedPlan = useMemo(() => (session ? sessionPlan(session, routines, routineVersions) : null), [session, routines, routineVersions]);
  // Which version of the routine this workout is on, and the current one's
  // number. A workout started from an older version (History's "Start a
  // workout from it") is measured against that version, and its summary
  // offers to make it current again.
  const versionInfo = useMemo(() => {
    if (!session || !routine) return null;
    const list = routineVersionsOf(routine, routineVersions);
    const current = currentRoutineVersion(routine, list);
    const own = session.routineVersionId ? list.find(v => v.id === session.routineVersionId) : undefined;
    return {
      currentNumber: versionNumber(list, current.id),
      old: own && own.id !== current.id ? { version: own, number: versionNumber(list, own.id) } : null,
    };
  }, [session, routine, routineVersions]);
  const oldVersion = versionInfo?.old ?? null;
  const exercises = useMemo(() => sessionExercises(sets), [sets]);
  const supersetColorIdx = useMemo(() => supersetColorIndexes(exercises.map(e => e.supersetKey)), [exercises]);
  // Numbered within each exercise: its working sets read 1, 2, 3.
  const labels = useMemo(
    () => new Map(exercises.flatMap(e => [...setLabels(e.sets).entries()])),
    [exercises],
  );

  useEffect(() => {
    if (session && !cachedSets) useWorkoutStore.getState().loadSets(session.id);
  }, [session, cachedSets]);

  // ==== the gym: which one, and what it can't do ====
  const gym = session?.gymId ? gyms.find(g => g.id === session.gymId) ?? null : null;
  // Exercises the gym can't do and that still have sets to do: one with every
  // set ticked is a record, and a swap would have nothing to move.
  const unavailableIds = useMemo(
    () => unavailableExerciseIds(gym, exerciseRows, exercises.filter(e => swappableSets(e.sets, e.exerciseId).length > 0).map(e => e.exerciseId)),
    [gym, exerciseRows, exercises],
  );
  const doneHere = useMemo(
    () => (gym && unavailableIds.length > 0
      ? exerciseIdsDoneAt(gym.id, sessionsList, useWorkoutStore.getState().allSets())
      : new Set<string>()),
    [gym, unavailableIds.length, sessionsList],
  );
  // The routine's own alternate for an exercise, which a swap offers first.
  const alternateOf = (exerciseId: string): string | null =>
    startedPlan?.items.find(i => i.exerciseId === exerciseId)?.alternateId ?? null;
  const candidatesFor = (exerciseId: string, taken: readonly string[] = exercises.map(e => e.exerciseId)) =>
    gymSwapCandidates(exerciseRows, exerciseId, gym, taken, doneHere, alternateOf(exerciseId));

  // ==== screen state: which exercise is shown, which set is open ====
  const [viewedId, setViewedId] = useState<string | null>(null);
  // The set whose type popover is open, and where it opens from (the set button's touch).
  const [openSetId, setOpenSetId] = useState<string | null>(null);
  // The set whose record badge plays its entrance: the one just ticked into a record (RecordPop).
  const [recordPopId, setRecordPopId] = useState<string | null>(null);
  const [setMenuAnchor, setSetMenuAnchor] = useState<CardAnchor | null>(null);
  // The header's "•••" menu, which holds Discard so it never sits beside Finish.
  const [headerMenuAnchor, setHeaderMenuAnchor] = useState<CardAnchor | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [effort, setEffort] = useState<number | null>(null);
  const [sessionNotes, setSessionNotes] = useState('');
  // What the exercise picker is for: adding one, or swapping the shown one out.
  const [picking, setPicking] = useState<'add' | 'swap' | null>(null);
  // Exercises described in words (`DescribeWorkoutSheet` with `into`). Claude only, so no key or a switched-off feature means no button.
  const [describing, setDescribing] = useState(false);
  const canDescribe = useAiRoute('workoutDraft') !== 'unavailable';
  // The notes editor, open on one exercise at a time across all cards, with both
  // fields at once (see `exerciseDayNote` for "today"; "always" is
  // `Exercise.notes`). `focus` is the field that takes the keyboard, and the two
  // drafts are what is typed in them.
  const [noteEdit, setNoteEdit] = useState<{ exerciseId: string; focus: NoteKind } | null>(null);
  const [todayDraft, setTodayDraft] = useState('');
  // The gym's own notice and note. "Keep" dismisses a notice for this workout
  // only and is not stored. The gym note is edited on one exercise at a time.
  const [gymPickerOpen, setGymPickerOpen] = useState(false);
  const [keptIds, setKeptIds] = useState<ReadonlySet<string>>(new Set());
  const [gymNoteEdit, setGymNoteEdit] = useState<string | null>(null);
  const [gymNoteDraft, setGymNoteDraft] = useState('');
  const [alwaysDraft, setAlwaysDraft] = useState('');
  // The compact list the exercises are dragged in, instead of their cards, and
  // whether a row of it is in the air (which switches the page's scroll off).
  const [reordering, setReordering] = useState(false);
  const [dragging, setDragging] = useState(false);
  // The routine changes ticked on the summary. Nothing starts ticked.
  const [accepted, setAccepted] = useState<ReadonlySet<string>>(new Set());
  const [detailOpen, setDetailOpen] = useState(false);
  // Exercises whose form photos are open. Session-only and per exercise: every
  // exercise is a card on the page, so one flag for all of them opened the photos
  // on the cards above too and pushed the tapped card off screen.
  const [photosOpenIds, setPhotosOpenIds] = useState<ReadonlySet<string>>(new Set());
  // The exercise the detail sheet is on, kept through its close so it doesn't retitle while it slides away.
  const [detailId, setDetailId] = useState<string | null>(null);
  // Exercises folded down to their title and a one-line summary. Per exercise
  // and kept for the whole session, through leaving this page and coming back
  // (the page unmounts, so it lives in `useWorkoutModeStore`); it starts over
  // for a different session. Only the chevron folds a card; finishing its last
  // set leaves it open.
  const collapsed = useWorkoutModeStore(s => s.collapsed);
  const collapsedIds = session && collapsed?.sessionId === session.id ? collapsed.ids : NO_COLLAPSED;
  // Exercises marked done by hand, listed apart from the ones still being worked. Kept like the
  // folded cards: for the whole session, in the store, and never saved with the workout.
  const doneMarks = useWorkoutModeStore(s => s.done);
  const doneIds = session && doneMarks?.sessionId === session.id ? doneMarks.ids : NO_COLLAPSED;
  const { active: activeExercises, done: doneExercises } = useMemo(() => partitionDone(exercises, doneIds), [exercises, doneIds]);
  const keyboardScroll = useKeyboardInsetScroll<ScrollView>();
  // Whether this workout has a rest on screen, so the list leaves room under the floating banner.
  const restRunning = useStepTimerStore(s => s.timers.some(t => t.kind === 'rest' && t.sessionId === session?.id));

  useEffect(() => {
    setViewedId(nextSet(sets)?.exerciseId ?? exercises[0]?.exerciseId ?? null);
    setOpenSetId(null);
    setFinishing(false);
    setEffort(session?.effort ?? null);
    setSessionNotes(session?.notes ?? '');
    setPicking(null);
    setDescribing(false);
    setReordering(false);
    setNoteEdit(null);
    setGymNoteEdit(null);
    setGymPickerOpen(false);
    setKeptIds(new Set());
    setAccepted(new Set());
    setDetailOpen(false);
    // On open only: a tick re-derives the view through its own handler.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id]);

  // A tick made outside the sheet (the Lock Screen's "Done set") turns the card
  // the way a tick here does. After the open effect above, so on a cold open it
  // is the one that decides.
  const viewRequest = useWorkoutModeStore(s => s.viewRequest);
  useEffect(() => {
    if (!viewRequest) return;
    setViewedId(viewRequest.exerciseId);
    setOpenSetId(null);
  }, [viewRequest]);

  const viewIndex = Math.max(0, exercises.findIndex(e => e.exerciseId === viewedId));
  const viewed = exercises[viewIndex] ?? null;
  // The picker's "Fills a gap" rows: muscles this workout isn't hitting that the person usually does.
  const pickerGaps = useWorkoutGaps({
    open: picking !== null, session: session ?? null, sets, routineName: routine?.name ?? null, gym,
    swapping: picking === 'swap' && viewed ? viewed.exerciseId : null,
  });
  const program = session?.programId ? programs.find(p => p.id === session.programId) ?? null : null;

  // ==== writing a set ====
  const edit = useCallback((setId: string, patch: Partial<WorkoutSet>) => {
    if (!session) return;
    useWorkoutStore.getState().editSet(session.id, setId, patch);
  }, [session]);

  // What each set's cells hold while they are being typed in, so a tick
  // tapped before the field loses focus writes the typed number rather than
  // the dimmed one (`typedTickValues`). Cleared when a cell commits or its
  // set is ticked.
  const typedRef = useRef(new Map<string, Partial<Record<SetField, string>>>());
  const noteTyping = useCallback((setId: string, field: SetField, text: string | null) => {
    const row = { ...typedRef.current.get(setId) };
    if (text === null) delete row[field];
    else row[field] = text;
    if (Object.keys(row).length === 0) typedRef.current.delete(setId);
    else typedRef.current.set(setId, row);
  }, []);

  // The summary's effort and notes are written as they change, the way the
  // workout page writes them, so Close (which keeps the workout running), the
  // back gesture or the app being closed doesn't lose them before Save.
  const saveEffort = (n: number | null) => {
    setEffort(n);
    if (session) useWorkoutStore.getState().updateSession(session.id, { effort: n });
  };
  const saveNotes = () => {
    if (session && sessionNotes.trim() !== session.notes) useWorkoutStore.getState().updateSession(session.id, { notes: sessionNotes });
  };

  const toggleCollapsed = (exerciseId: string) => {
    haptics.tap();
    animateLayout();
    if (!session) return;
    const next = new Set(collapsedIds);
    if (!next.delete(exerciseId)) next.add(exerciseId);
    useWorkoutModeStore.getState().setCollapsed(session.id, next);
  };

  // Marking a superset's last card moves the whole pair, and Reopen moves it back to its planned place.
  const setMarkedDone = (exerciseId: string, done: boolean) => {
    if (!session) return;
    haptics.tap();
    animateLayout();
    useWorkoutModeStore.getState().setDone(session.id, withGroupDone(exercises, exerciseId, doneIds, done));
    setOpenSetId(null);
  };

  const toggleSet = (set: WorkoutSet, exercise: SessionExercise) => {
    if (!session) return;
    if (set.completedAt !== null) {
      haptics.tap();
      setRecordPopId(null);
      edit(set.id, { completedAt: null });
      return;
    }
    haptics.impactMedium();
    // The write, the rest it starts and where the card goes are `tickSet`'s,
    // shared with the Lock Screen's "Done set".
    // A field left empty is done at the dimmed number the row showed in it,
    // and one still being typed in at what was typed.
    const scale = weightScale(catalogExercise(exerciseRows, exercise.exerciseId), dumbbellEntry);
    const values = typedTickValues(ghostFill(set, exercise), typedRef.current.get(set.id) ?? {}, unit, distanceUnit, scale);
    typedRef.current.delete(set.id);
    const next = tickSet(session.id, set.id, new Date(), values);
    if (!next) return;
    // A tick that sets a record is worth a different buzz than an ordinary one.
    const records = liveSetRecords(
      session.id,
      exercise.exerciseId,
      catalogExercise(exerciseRows, exercise.exerciseId)?.kind ?? 'weight_reps',
      useWorkoutStore.getState().exerciseHistory(exercise.exerciseId),
      sessionsList,
      dayResetTime,
    );
    if (records.has(set.id)) {
      haptics.success();
      setRecordPopId(set.id);
    }
    if (next.showExerciseId !== viewedId) animateLayout();
    setViewedId(next.showExerciseId);
    setOpenSetId(null);
  };

  /** A complex's round is ticked after its parts, as typed, are written: one check for the whole round. */
  const toggleRound = (set: WorkoutSet, exercise: SessionExercise, parts: ComplexPart[]) => {
    if (set.completedAt === null) edit(set.id, { parts });
    toggleSet(set, exercise);
  };

  const openSetMenu = (set: WorkoutSet, anchor: CardAnchor) => {
    haptics.tap();
    setSetMenuAnchor(anchor);
    setOpenSetId(set.id);
  };

  const addSet = (exercise: SessionExercise) => {
    if (!session) return;
    haptics.tap();
    animateLayout();
    useWorkoutStore.getState().addPlannedSet(session.id, exercise.exerciseId);
  };

  const removeSet = (set: WorkoutSet, exercise: SessionExercise) => {
    if (!session) return;
    haptics.tap();
    animateLayout();
    // The exercise's note rides on its first set, so removing that set hands it to the next.
    const keep = exerciseDayNote(exercise.sets);
    useWorkoutStore.getState().deleteSet(session.id, set.id);
    if (keep) for (const p of exerciseDayNotePatches(exercise.sets.filter(x => x.id !== set.id), keep)) edit(p.setId, { note: p.note });
    setOpenSetId(null);
  };

  // A set dragged to a new place within its exercise (long-press its number).
  const dropSets = (exercise: SessionExercise, next: WorkoutSet[]) => {
    if (!session) return;
    useWorkoutStore.getState().reorderSets(session.id, exercise.exerciseId, next.map(x => x.id));
  };

  // Last time's numbers written into a set: the Previous column, tapped.
  const fillFromPrevious = (set: WorkoutSet, prev: WorkoutSet | null | undefined) => {
    if (!prev) return;
    haptics.tap();
    edit(set.id, { weightKg: prev.weightKg, reps: prev.reps, durationSeconds: prev.durationSeconds, distanceM: prev.distanceM });
  };

  // A whole session's sets from last time written into the sets not checked off yet, by position:
  // a row of `LastTimeElsewhere`, tapped. Logged sets are left as they are.
  const fillFromSets = (exercise: SessionExercise, from: readonly WorkoutSet[]) => {
    const open = exercise.sets.filter(s => s.completedAt === null);
    const matched = matchPreviousByPosition(open, from);
    haptics.tap();
    for (const s of open) {
      const prev = matched.get(s.id);
      if (prev) edit(s.id, { weightKg: prev.weightKg, reps: prev.reps, durationSeconds: prev.durationSeconds, distanceM: prev.distanceM });
    }
  };

  // The plates for a set's weight, for a barbell, EZ bar or trap bar: a dumbbell or a machine
  // has nothing to load. A pound lifter who never set an inventory gets the pound default
  // (`effectivePlateInventory`).
  const plateOf = (exercise: SessionExercise, s: WorkoutSet) => {
    const info = catalogExercise(exerciseRows, exercise.exerciseId);
    if (!info || !isPlateLoaded(info.equipment) || info.kind !== 'weight_reps' || !s.weightKg) return null;
    const inventory = effectivePlateInventory(plateInventory, unit);
    const gymSetting = gymSettingFor(gymSettings, gym?.id, exercise.exerciseId);
    return plateLoad(s.weightKg, barKgFor(withGymBar(info, gymSetting).barKg, inventory, info.equipment, unit), inventory, unit);
  };

  const changeKind = (set: WorkoutSet, next: WorkoutSetKind) => {
    if (next === set.kind) return;
    haptics.tap();
    edit(set.id, { kind: next });
  };

  // "Use 82.5 kg": the proposal written onto the planned working sets, and a
  // ramp's planned warm-ups worked out again from the new weight
  // (`applyProposal`, which the watch's Use goes through too). Each is an
  // ordinary edit, as if typed, and every one stays editable.
  const useProposal = (exerciseId: string, shown: ExerciseProposal | null) => {
    if (!session || !shown) return;
    haptics.success();
    applyProposal(session.id, exerciseId, { proposal: shown });
  };

  const toggleReordering = () => {
    haptics.tap();
    animateLayout();
    setOpenSetId(null);
    setNoteEdit(null);
    setReordering(v => !v);
  };

  // One draggable row per block (a superset is one), so a drop never splits a pair.
  const reorderRows = useMemo(
    () => exerciseBlocks(sets).map(block => ({ id: block[0].exerciseId, block })),
    [sets],
  );
  const dropReorder = (next: typeof reorderRows) => {
    if (!session) return;
    useWorkoutStore.getState().reorderExercises(session.id, next.flatMap(r => r.block.map(e => e.exerciseId)));
  };

  const addExercise = (exerciseId: string) => {
    if (!session) return;
    const added = useWorkoutStore.getState().addSessionExercise(session.id, exerciseId);
    if (typeof added === 'string') return;
    setViewedId(exerciseId);
    setOpenSetId(null);
  };

  // Several picked at once, in tap order. A superset is made by joining each to the
  // first, which puts every partner right below the group, so the order is kept.
  const addExercises = (exerciseIds: string[], asSuperset: boolean) => {
    if (!session) return;
    const store = useWorkoutStore.getState();
    const added = exerciseIds.filter(id => typeof store.addSessionExercise(session.id, id) !== 'string');
    if (added.length === 0) return;
    if (asSuperset) for (const id of added.slice(1)) store.joinSessionSuperset(session.id, added[0], id);
    animateLayout();
    setViewedId(added[0]);
    setOpenSetId(null);
  };

  // Described exercises are added after what is there, and the view goes to
  // the first new one. A `new:` exercise is made here, on confirm.
  const addDescribed = (draft: RoutineDraft) => {
    if (!session) return;
    const items = withCreatedExercises(draft.items, draft.newExercises);
    const result = items ? useWorkoutStore.getState().addRoutineItems(session.id, items) : 'notFound';
    if (typeof result === 'string') {
      haptics.warning();
      Alert.alert('Couldn’t add the exercises', 'Something went wrong while adding them. Nothing was changed, so you can try again.');
      return;
    }
    haptics.success();
    animateLayout();
    setDescribing(false);
    if (result.added.length > 0) { setViewedId(result.added[0]); setOpenSetId(null); }
    if (result.skipped.length > 0) {
      const names = result.skipped.map(id => catalogExercise(useWorkoutStore.getState().exercises, id)?.name ?? 'An exercise');
      Alert.alert(
        result.added.length > 0 ? 'Some exercises were left out' : 'Nothing was added',
        `${names.join(', ')} ${names.length === 1 ? 'is' : 'are'} already in this workout.`,
      );
    }
  };

  // ==== the exercise's "•••" menu: supersets ====
  // The exercise whose rest the Rest chip's card is open on.
  const [restFor, setRestFor] = useState<string | null>(null);
  // The header's timer card, for a rest no set started.
  const [timerOpen, setTimerOpen] = useState(false);
  // This workout's rest timers are turned off (`restsAreOff`): no rest starts, and the Rest chips are hidden.
  const restsOff = restsAreOff(session?.restOverrides);
  // `open` names a list inside the menu to start on (the Set progression chip opens the schemes directly); no anchor centers the card.
  const [exerciseMenu, setExerciseMenu] = useState<{ exerciseId: string; anchor: CardAnchor | null; open?: string } | null>(null);
  // ==== progression: how an exercise moves on, set from inside the workout ====
  // Any weight and reps exercise of a live workout can have one set. Where it is
  // kept is the store's call (`progressionHome`): on the routine when this
  // workout is on its current version, else on the workout alone.
  const canSetProgression = (exerciseId: string) =>
    !!session && session.endedAt === null
    && (catalogExercise(exerciseRows, exerciseId)?.kind ?? 'weight_reps') === 'weight_reps';
  const itemOf = (exerciseId: string) => startedPlan?.items.find(i => i.exerciseId === exerciseId) ?? null;
  // The scheme moving the exercise on in this workout, whoever set it.
  const schemeOfExercise = (exerciseId: string) =>
    session?.progressionOverrides?.[exerciseId] ?? schemeFor(itemOf(exerciseId), program);
  // The exercise and scheme the Rep range card is open for: Rep range and
  // Linear need a rep target, and an exercise with none is asked for one.
  const [repRangeFor, setRepRangeFor] = useState<{ exerciseId: string; scheme: 'double' | 'linear' } | null>(null);
  const chooseProgression = (exerciseId: string, scheme: ProgressionScheme | null, repRange?: { repsMin: number; repsMax: number }) => {
    if (!session) return;
    const done = useWorkoutStore.getState().setExerciseProgression(session.id, exerciseId, scheme, repRange);
    if (done === true) { haptics.success(); return; }
    Alert.alert(
      'Couldn’t set the progression',
      'This workout has already finished. Set it from the routine’s editor instead.',
    );
  };
  // The schemes as the exercise's "…" menu lists them. A scheme already chosen
  // for the exercise is ticked and does nothing when tapped. The last row takes
  // the exercise's own choice back, and shows only while there is one.
  const progressionChoices = (exerciseId: string) => {
    if (!session) return [];
    const store = useWorkoutStore.getState();
    const onRoutine = progressionHome(session, store.routines, store.routineVersions, exerciseId) === 'routine';
    const item = itemOf(exerciseId);
    const override = session.progressionOverrides?.[exerciseId] ?? null;
    const own = override ?? item?.progression?.scheme ?? null;
    // What applies once this workout's own choice is taken back.
    const without = schemeFor(item, program);
    const needsRange = !hasRepTarget(item);
    const choices = schemesOffered(program !== null, own)
      .map(s => ({
        key: s,
        label: PROGRESSION_LABELS[s],
        detail: PROGRESSION_EXPLAINERS[s],
        checked: own === s,
        onPress: () => {
          // Asked again for a scheme already chosen, so its range can be changed.
          if ((s === 'double' || s === 'linear') && needsRange) setRepRangeFor({ exerciseId, scheme: s });
          else if (own !== s) chooseProgression(exerciseId, s);
        },
      }));
    const clearable = onRoutine ? item?.progression != null : override !== null;
    if (!clearable) return choices;
    const fallback = onRoutine ? (program?.scheme ?? null) : without;
    return [...choices, {
      key: 'none',
      label: !onRoutine && without ? `Back to ${PROGRESSION_LABELS[without]}` : 'None',
      detail: fallback
        ? (onRoutine ? 'Use the program’s choice.' : 'Undo the choice made in this workout.')
        : 'No weight suggestions for this exercise.',
      checked: false,
      onPress: () => chooseProgression(exerciseId, null),
    }];
  };
  // The header clock's menu, and the card that moves the running workout's start.
  const [clockMenu, setClockMenu] = useState<CardAnchor | null>(null);
  const [startOpen, setStartOpen] = useState(false);
  // The trophy's card keeps the lines it was opened with, so it reads the same while it fades.
  const [recordCard, setRecordCard] = useState<{ lines: ReturnType<typeof recordLines>; anchor: CardAnchor } | null>(null);
  const joinSuperset = (exerciseId: string, partnerId: string) => {
    if (!session) return;
    if (!useWorkoutStore.getState().joinSessionSuperset(session.id, exerciseId, partnerId)) return;
    haptics.success();
    animateLayout();
  };
  // The view stays on the exercise that moved: `viewIndex` follows its id.
  // In a superset, `wholeBlock` false swaps it with its partner and leaves the
  // superset where it is; true moves the superset past its neighbour.
  const moveExercise = (exerciseId: string, direction: 'up' | 'down', wholeBlock = true) => {
    if (!session) return;
    const store = useWorkoutStore.getState();
    if (wholeBlock) {
      if (!store.moveSessionExercise(session.id, exerciseId, direction)) return;
    } else {
      const order = movedWithinSuperset(sets, exerciseId, direction);
      if (!order) return;
      store.reorderExercises(session.id, order);
    }
    haptics.tap();
    animateLayout();
  };
  // Puts the exercise (its whole superset) right after the one being done now.
  const moveUpNext = (exerciseId: string) => {
    if (!session) return;
    const order = movedUpNextOrder(sets, exerciseId);
    if (!order) return;
    useWorkoutStore.getState().reorderExercises(session.id, order);
    haptics.tap();
    animateLayout();
  };
  const leaveSuperset = (exerciseId: string) => {
    if (!session) return;
    if (!useWorkoutStore.getState().leaveSessionSuperset(session.id, exerciseId)) return;
    haptics.tap();
    animateLayout();
  };

  const swapExercise = (toExerciseId: string, fromExerciseId: string | undefined = viewed?.exerciseId) => {
    if (!session || !fromExerciseId) return;
    const moved = useWorkoutStore.getState().swapSessionExercise(session.id, fromExerciseId, toExerciseId);
    if (typeof moved === 'string') return;
    haptics.success();
    animateLayout();
    setViewedId(toExerciseId);
    setOpenSetId(null);
    setNoteEdit(null);
  };

  const removeExercise = (exercise: SessionExercise, name: string) => {
    if (!session) return;
    const run = () => {
      const index = exercises.findIndex(e => e.exerciseId === exercise.exerciseId);
      const neighbor = exercises[index + 1] ?? exercises[index - 1];
      if (useWorkoutStore.getState().removeSessionExercise(session.id, exercise.exerciseId) !== true) return;
      haptics.success();
      animateLayout();
      setViewedId(neighbor?.exerciseId ?? null);
      setOpenSetId(null);
      setNoteEdit(null);
    };
    // Nothing logged on it, nothing lost: a planned exercise goes without asking.
    if (!exercise.sets.some(s => s.completedAt !== null)) { run(); return; }
    haptics.tap();
    Alert.alert(
      `Remove ${name}?`,
      'The sets you logged on it will be deleted from this workout.',
      [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: run },
      ],
    );
  };

  // ==== the clock ====
  // The elapsed time is "now minus the start", so changing it is changing the
  // start. A finished workout's times are edited on its own page.
  const changeStart = (next: Date) => {
    if (!session || sameMinute(next, new Date(session.startedAt))) return;
    useWorkoutStore.getState().updateSession(session.id, { startedAt: next.toISOString() });
    haptics.success();
  };
  const restartClock = () => {
    if (!session) return;
    haptics.tap();
    Alert.alert(
      'Restart the timer?',
      'The workout will show as started now. Sets you already logged stay in it.',
      [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        { text: 'Restart', style: 'destructive', onPress: () => { useWorkoutStore.getState().updateSession(session.id, { startedAt: new Date().toISOString() }); haptics.success(); } },
      ],
    );
  };

  // ==== the exercise's two notes ====
  const savedNote = (exercise: SessionExercise, k: NoteKind) => (
    k === 'always' ? catalogExercise(exerciseRows, exercise.exerciseId)?.notes ?? '' : exerciseDayNote(exercise.sets)
  );
  const openNote = (exercise: SessionExercise, focus: NoteKind) => {
    haptics.tap();
    animateLayout();
    setTodayDraft(savedNote(exercise, 'today'));
    setAlwaysDraft(savedNote(exercise, 'always'));
    setNoteEdit({ exerciseId: exercise.exerciseId, focus });
  };
  // Each field saves on its own blur, so one never waits on the other.
  const commitNote = (exercise: SessionExercise, k: NoteKind) => {
    if (!session) return;
    const draft = k === 'always' ? alwaysDraft : todayDraft;
    if (savedNote(exercise, k).trim() === draft.trim()) return;
    if (k === 'always') {
      useWorkoutStore.getState().updateExercise(exercise.exerciseId, { notes: draft });
      return;
    }
    for (const p of exerciseDayNotePatches(exercise.sets, draft)) edit(p.setId, { note: p.note });
  };
  const closeNote = (exercise: SessionExercise) => {
    commitNote(exercise, 'today');
    commitNote(exercise, 'always');
    animateLayout();
    setNoteEdit(null);
  };

  // ==== the gym's note, and swapping what it lacks ====
  const openGymNote = (exerciseId: string, current: string) => {
    haptics.tap();
    animateLayout();
    setGymNoteDraft(current);
    setGymNoteEdit(exerciseId);
  };
  const commitGymNote = (exerciseId: string, current: string) => {
    if (gym && current.trim() !== gymNoteDraft.trim()) {
      useGymStore.getState().setGymExercise(gym.id, exerciseId, { notes: gymNoteDraft });
    }
  };
  // Swap every flagged exercise for the gym's best match for it, one at a time
  // so two never take the same replacement. Each is the same swap as the one
  // on its card, and one with no match is left for the person.
  const swapAllUnavailable = () => {
    if (!session) return;
    haptics.success();
    animateLayout();
    const taken = exercises.map(e => e.exerciseId);
    for (const id of unavailableIds) {
      const best = candidatesFor(id, taken)[0];
      if (!best) continue;
      const moved = useWorkoutStore.getState().swapSessionExercise(session.id, id, best);
      if (typeof moved !== 'string') taken.push(best);
    }
    setOpenSetId(null);
  };

  // ==== leaving, finishing ====
  const close = () => {
    Keyboard.dismiss();
    useWorkoutModeStore.getState().hide();
  };

  // Leaving the page is not ending the workout: it keeps running and
  // `WorkoutBar` is the way back, so this asks nothing. Throwing it away is
  // the trash can beside it.
  const minimize = () => {
    haptics.tap();
    close();
  };

  const plan = useMemo(() => finishPlan(sets), [sets]);
  // What saving does to the task the workout was started from: what its own
  // checkbox would do (`workoutTaskEffect`). A question is asked by the host
  // once this page is down, so the store is told to leave that task alone.
  const weekStartsOn = useSettingsStore(s => s.weekStartsOn);
  const pickMember = rotationPickFor(linkedTask, session ?? {}, getCurrentDayStart(), weekStartsOn);
  const taskEffect = workoutTaskEffect(linkedTask, pickMember);
  const askFirst = taskEffect === 'ask';
  const summary = useMemo(
    () => (finishing && session ? sessionSummary(session, sets) : null),
    [finishing, session, sets],
  );

  // What this workout changed from its routine, offered on the summary one
  // change at a time. Read off the routine and the done sets while it is open.
  const routineDiff = useMemo(
    () => {
      if (!finishing || !session || !routine) return [];
      return routineChanges({
        items: oldVersion?.version.items ?? routine.items,
        sets,
        kindOf: id => catalogExercise(exerciseRows, id)?.kind ?? 'weight_reps',
        // A load taken from the suggestion is the plan working, not a change to it.
        suggestedKg: id => liveProposal(session.id, id)?.proposal.sets.find(x => x.kind !== 'warmup')?.weightKg ?? null,
        restOverrides: session.restOverrides,
        progressionOverrides: session.progressionOverrides,
        repTargetOverrides: session.repTargetOverrides,
        defaultRestSeconds,
      });
    },
    [finishing, session, routine, sets, exerciseRows, oldVersion, defaultRestSeconds],
  );
  const exerciseName = (id: string) => catalogExercise(exerciseRows, id)?.name ?? 'Unknown exercise';
  // On a workout from an old version a change is to that version, so taking
  // one takes the restore with it, and letting the restore go lets them go.
  const toggleChange = (id: string) => {
    haptics.tap();
    setAccepted(prev => {
      const next = new Set(prev);
      if (next.delete(id)) {
        if (id === RESTORE_CHANGE) return new Set();
      } else {
        next.add(id);
        // A swap and the alternate saved for it are two answers to one question.
        const rival = routineDiff.find(c => c.id === id);
        const rivalId = rival ? rivalOf(rival) : null;
        if (rivalId) next.delete(rivalId);
        if (oldVersion) next.add(RESTORE_CHANGE);
      }
      return next;
    });
  };
  const acceptedCount = routineDiff.filter(c => accepted.has(c.id)).length;
  const restoring = oldVersion !== null && accepted.has(RESTORE_CHANGE);
  // An alternate is the other way to take its swap, so it adds nothing to the count and Select all leaves it out.
  const selectableDiff = routineDiff.filter(c => c.kind !== 'alternate');
  const changeTotal = selectableDiff.length + (oldVersion ? 1 : 0);
  const selectedTotal = acceptedCount + (restoring ? 1 : 0);

  // What this workout beat, against everything before it. Read from each
  // exercise's own history (the live session's sets are in the database as
  // they are edited), and only while the summary is up. The workout page
  // reads the same helper, so the two say the same about one workout.
  const sessionRecords = useMemo(() => {
    if (!finishing || !session) return [];
    return sessionRecordSummary(
      session.id,
      exercises.map(e => e.exerciseId),
      id => catalogExercise(exerciseRows, id)?.kind ?? 'weight_reps',
      id => useWorkoutStore.getState().exerciseHistory(id),
      sessionsList,
      dayResetTime,
    );
    // `sets`: an edit made before finishing changes what the records are.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finishing, session, sets, exercises, exerciseRows, sessionsList, dayResetTime]);

  const save = () => {
    if (!session) return;
    const finished = useWorkoutStore.getState().finishSession(session.id, {
      effort,
      notes: sessionNotes,
      completeLinkedTask: !askFirst,
    });
    if (typeof finished === 'string') return;
    // The ticked changes go into the routine as it is now, as a new version:
    // this workout was done on the current one, which stays as it was. On a
    // workout from an old version they go onto that version, restored as the
    // newest. A routine that has since been deleted or refuses the edit
    // leaves the saved workout alone.
    const picked = routineDiff.filter(c => accepted.has(c.id));
    const store = useWorkoutStore.getState();
    const current = routine ? store.routines.find(r => r.id === routine.id) : undefined;
    if (current && oldVersion && restoring) {
      store.updateRoutine(
        current.id,
        { items: applyRoutineChanges(oldVersion.version.items, picked), notes: oldVersion.version.notes },
        { version: 'new', source: 'restore' },
      );
    } else if (current && !oldVersion && picked.length > 0) {
      store.updateRoutine(current.id, { items: applyRoutineChanges(current.items, picked) }, { version: 'new', source: 'workout' });
    }
    haptics.success();
    // The question is raised once this page has finished leaving (the host
    // waits for the pop to end), so it is handed over before the pop starts.
    if (askFirst && linkedTask) useWorkoutModeStore.getState().askAfterClose(linkedTask.id);
    close();
  };

  const discardEmpty = () => {
    haptics.tap();
    useWorkoutStore.getState().discardSession();
    close();
  };

  // ==== render. Everything below is JSX ====
  const headerTitle = session?.title ?? 'Workout';
  // Lifted so far, in a pill under the header. Left off until a weighted set is logged.
  const liveVolumeKg = liftVolumeKg(sets, id => catalogExercise(exerciseRows, id)?.kind ?? 'weight_reps') || null;
  const liveBodyweightVolumeKg = sessionBodyweightVolumeKg(sets, exerciseRows, session?.bodyweightKg) || null;
  return (
    <>
      <ScreenAwake />
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <PressableScale
            style={styles.headerCircle}
            onPress={minimize}
            accessibilityRole="button"
            accessibilityLabel="Back"
            accessibilityHint="The workout keeps running"
          >
            <Ionicons name="chevron-back" size={iconSize.md} color={colors.accentText} />
          </PressableScale>
          {/* One line between the buttons. A long routine name shrinks a step
              (`adjustsFontSizeToFit`) before it truncates. */}
          <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>{headerTitle}</Text>
          {!finishing && session && (
            <View style={styles.headerRight}>
              <PressableScale
                style={styles.headerCircle}
                onPress={() => { haptics.tap(); Keyboard.dismiss(); setTimerOpen(true); }}
                accessibilityRole="button"
                accessibilityLabel={restsOff ? 'Timer, rest timers are off' : 'Start a timer'}
              >
                <Ionicons name="timer-outline" size={iconSize.md} color={restsOff ? colors.textTertiary : colors.accentText} />
                {restsOff && <View style={styles.headerIconSlash} pointerEvents="none" />}
              </PressableScale>
              <PressableScale
                style={styles.headerCircle}
                onPress={e => { haptics.tap(); Keyboard.dismiss(); setHeaderMenuAnchor({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY }); }}
                accessibilityRole="button"
                accessibilityLabel="More workout options"
              >
                <Ionicons name="ellipsis-horizontal" size={iconSize.md} color={colors.textSecondary} />
              </PressableScale>
              <SheetHeaderButton filled label="Finish" onPress={() => { if (plan.loggedCount > 0) haptics.chainFinish(); else haptics.tap(); Keyboard.dismiss(); setFinishing(true); }} />
            </View>
          )}
        </View>
        {session && (
          <View style={styles.titleBlock}>
            <View style={styles.metaRow}>
              {finishing ? (
                <View style={styles.clockChip}>
                  <SessionClock startedAt={session.startedAt} elapsedStyle={styles.elapsed} />
                </View>
              ) : (
                <PressableScale
                  style={styles.clockChip}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  onPress={e => {
                    haptics.tap();
                    Keyboard.dismiss();
                    setClockMenu({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Change workout time"
                  accessibilityHint="Change the start time or restart the timer"
                >
                  <SessionClock startedAt={session.startedAt} elapsedStyle={styles.elapsed} />
                </PressableScale>
              )}
              <Text style={styles.subtitle} numberOfLines={1}>{`Started ${formatTimeOfDay(new Date(session.startedAt))}`}</Text>
              {!finishing && (gym || gyms.length > 0) && (
                <GymChip name={gym?.name ?? null} onChoose={() => setGymPickerOpen(true)} />
              )}
            </View>
          </View>
        )}

        {session && !finishing && restsOff && (
          <View style={styles.restsOffBanner}>
            <Text style={styles.restsOffText}><Text style={styles.restsOffBold}>Rest timers off</Text> for this workout</Text>
            <InlineAction
              label="Turn on"
              variant="neutral"
              accessibilityLabel="Turn rest timers back on"
              onPress={() => { haptics.tap(); useWorkoutStore.getState().setSessionRest(session.id, ALL_RESTS_OFF_KEY, null); }}
            />
          </View>
        )}
        {session && !finishing && <WorkoutVolumePill volumeKg={liveVolumeKg} bodyweightVolumeKg={liveBodyweightVolumeKg} unit={unit} />}

        {!session ? (
          <View style={styles.emptyWrap}>
            <EmptyNote icon="barbell-outline">No workout is in progress. Start one from a routine on the Workouts screen, or from a task.</EmptyNote>
          </View>
        ) : finishing && summary ? (
          // Keyed: both branches are a ScrollView in this spot, so without it
          // the summary opens at the scroll offset the live list was left at.
          <ScrollView
            key="summary"
            style={styles.flex}
            contentContainerStyle={[styles.scroll, { paddingBottom: spacing.xl }]}
            keyboardShouldPersistTaps="handled"
            {...keyboardScroll.props}
            ref={keyboardScroll.ref}
          >
            {plan.loggedCount > 0 && session ? (
              <WorkoutCompleteHero facts={[`Started at ${formatTimeOfDay(new Date(session.startedAt))}`, `${summary.minutes} min`]} records={sessionRecords.length} />
            ) : (
              <Text style={styles.summaryTitle}>Workout summary</Text>
            )}
            <WorkoutStatTiles
              compact={plan.loggedCount > 0}
              minutes={summary.minutes}
              exercises={summary.exercises.length}
              sets={summary.setsDone}
              volumeKg={liftVolumeKg(sets, id => catalogExercise(exerciseRows, id)?.kind ?? 'weight_reps')}
              bodyweightVolumeKg={liveBodyweightVolumeKg}
              unit={unit}
              style={styles.stats}
            />
            {summary.exercises.length > 0 && (
              <>
                {sessionRecords.length > 0 && (
                  <>
                    <Text style={styles.groupLabel}>Personal records</Text>
                    <WorkoutRecordsCard records={sessionRecords} exercises={exerciseRows} unit={unit} distanceUnit={distanceUnit} />
                  </>
                )}
                <Text style={styles.groupLabel}>Exercises</Text>
                <View style={styles.card}>
                  {summary.exercises.map((e, i) => {
                    const info = catalogExercise(exerciseRows, e.exerciseId);
                    const heaviest = e.heaviest && info ? heaviestLine(e.heaviest, info.kind, unit, distanceUnit, weightScale(info, dumbbellEntry)) : null;
                    return (
                      <View key={e.exerciseId} style={[styles.summaryRow, i > 0 && styles.rowSep]}>
                        <Text style={styles.summaryName}>{info?.name ?? 'Unknown exercise'}</Text>
                        <FactLines
                          style={styles.summaryMeta}
                          facts={[`${e.sets} ${e.sets === 1 ? 'set' : 'sets'}`, ...(heaviest ? [`Heaviest ${heaviest}`] : [])]}
                        />
                      </View>
                    );
                  })}
                </View>
                <Text style={styles.groupLabel}>How it went</Text>
                <View style={styles.card}>
                  <View style={styles.kv}>
                    <Text style={styles.kvLabel}>Effort</Text>
                    <CountStepper
                      value={effort}
                      onChange={saveEffort}
                      min={WORKOUT_EFFORT.min}
                      max={WORKOUT_EFFORT.max}
                      start={WORKOUT_EFFORT.start}
                      allowNull
                      emptyLabel="Not set"
                      label="Effort"
                      describeValue={n => (n === null ? 'not set' : `${n} out of ${WORKOUT_EFFORT.max}`)}
                    />
                  </View>
                  <View style={styles.rowSep} />
                  <Text style={styles.notesLabel}>Notes</Text>
                  <TextField
                    style={styles.notesInput}
                    value={sessionNotes}
                    onChangeText={setSessionNotes}
                    onBlur={saveNotes}
                    placeholder="e.g. Shoulder felt fine on the last set"
                    placeholderTextColor={colors.textTertiary}
                    multiline
                    accessibilityLabel="Notes on this workout"
                  />
                </View>
              </>
            )}
            {routine && versionInfo && (routineDiff.length > 0 || oldVersion) && (
              <>
                <Text style={styles.groupLabel}>{`Update ${routine.name}?`}</Text>
                <View style={styles.card}>
                  {oldVersion && (
                    <TouchableOpacity
                      style={styles.changeRow}
                      onPress={() => toggleChange(RESTORE_CHANGE)}
                      activeOpacity={interaction.activeOpacity}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: restoring }}
                      accessibilityLabel={`Make version ${oldVersion.number} current again`}
                    >
                      <View style={styles.flex}>
                        <Text style={styles.changeTitle}>{`Make version ${oldVersion.number} current again`}</Text>
                        <Text style={styles.changeDetail}>
                          {`This workout was done on it. Version ${versionInfo.currentNumber} stays in History.`}
                        </Text>
                      </View>
                      <SelectionDot selected={restoring} onPress={() => toggleChange(RESTORE_CHANGE)} />
                    </TouchableOpacity>
                  )}
                  {routineDiff.map((c, i) => {
                    const text = describeRoutineChange(c, exerciseName, unit);
                    const on = accepted.has(c.id);
                    return (
                      <TouchableOpacity
                        key={c.id}
                        style={[styles.changeRow, (i > 0 || oldVersion !== null) && styles.rowSep]}
                        onPress={() => toggleChange(c.id)}
                        activeOpacity={interaction.activeOpacity}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: on }}
                        accessibilityLabel={`${text.title}. ${text.detail}`}
                      >
                        <View style={styles.flex}>
                          <Text style={styles.changeTitle}>{text.title}</Text>
                          <Text style={styles.changeDetail}>{text.detail}</Text>
                        </View>
                        <SelectionDot selected={on} onPress={() => toggleChange(c.id)} />
                      </TouchableOpacity>
                    );
                  })}
                  <View style={[styles.changeFooter, styles.rowSep]}>
                    <InlineAction
                      label={selectedTotal === changeTotal ? 'Clear all' : 'Select all'}
                      variant="neutral"
                      surface="tray"
                      onPress={() => {
                        haptics.tap();
                        setAccepted(selectedTotal === changeTotal
                          ? new Set()
                          : new Set([...selectableDiff.map(c => c.id), ...(oldVersion ? [RESTORE_CHANGE] : [])]));
                      }}
                    />
                    <Text style={styles.changeCount}>{`${selectedTotal} of ${changeTotal} selected`}</Text>
                  </View>
                </View>
                <Text style={styles.consequence}>
                  {finishVersionText({
                    current: versionInfo.currentNumber,
                    old: oldVersion?.number ?? null,
                    restoring,
                    changes: acceptedCount,
                    inProgram: routine.programId !== null,
                  })}
                </Text>
              </>
            )}
            <Text style={styles.consequence}>
              {[
                plan.loggedCount === 0
                  ? 'No sets are checked yet, so there is nothing to save.'
                  : plan.dropSetIds.length > 0
                    ? `${plan.dropSetIds.length} planned ${plan.dropSetIds.length === 1 ? 'set wasn’t' : 'sets weren’t'} checked and won’t be saved.`
                    : null,
                plan.loggedCount > 0 && linkedTask && !linkedTask.completed && !linkedTask.archived
                  ? linkedTaskLine(taskEffect, displayTitleFor(linkedTask), pickMember?.title)
                  : null,
                // Only for a span the write would accept: Save ends the
                // session now, so a workout left running past a day is saved
                // here and refused by Health's write, and the line would
                // promise something that doesn't happen.
                plan.loggedCount > 0 && writesToHealth && session
                  && workoutSpanWritable({ startedAt: session.startedAt, endedAt: new Date().toISOString() })
                  ? 'Saving also writes it to Apple Health as a strength workout.'
                  : null,
              ].filter(Boolean).join(' ')}
            </Text>
          </ScrollView>
        ) : (
          <ScrollView
            key="live"
            style={styles.flex}
            contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + spacing.xl + (restRunning ? REST_BANNER_CLEARANCE : 0) }]}
            keyboardShouldPersistTaps="handled"
            scrollEnabled={!dragging}
            {...keyboardScroll.props}
            ref={keyboardScroll.ref}
          >
            {unavailableIds.length >= 2 && (
              <View style={styles.swapAllRow}>
                <InlineAction label={`Swap all unavailable (${unavailableIds.length})`} surface="page" onPress={swapAllUnavailable} />
              </View>
            )}
            {exercises.length > 0 && (
              <View style={styles.position}>
                <Text style={styles.positionText}>{`${exercises.length} exercises`}</Text>
                <View style={styles.flex} />
                {exercises.length > 1 && (
                  <InlineAction
                    icon={reordering ? undefined : 'reorder-three-outline'}
                    label="Reorder"
                    variant={reordering ? 'accent' : 'neutral'}
                    surface="page"
                    onPress={toggleReordering}
                    accessibilityLabel={reordering ? 'Done reordering exercises' : 'Reorder exercises'}
                  />
                )}
              </View>
            )}

            {/* One card per shown exercise: the one the sheet is on, or every one in All. The param keeps the name `viewed`, so the card body reads as it always has. */}
            {reordering && (
              <>
                <Text style={styles.reorderHint}>Touch and hold, then drag to reorder</Text>
                <View style={styles.reorderCard}>
                  <SortableList
                    data={reorderRows}
                    onDragStateChange={setDragging}
                    onReorder={dropReorder}
                    renderItem={(row, index, drag, isActive) => {
                      const names = row.block.map(e => catalogExercise(exerciseRows, e.exerciseId)?.name ?? 'Unknown exercise');
                      const all = row.block.flatMap(e => e.sets);
                      const done = all.filter(s => s.completedAt !== null).length;
                      const reorderColor = row.block.length > 1 ? supersetColor(colors.tagPalette, supersetColorIdx[exercises.findIndex(e => e.exerciseId === row.block[0].exerciseId)]) : null;
                      const detail = [`${done} of ${all.length} sets done`, ...(row.block.length > 1 ? ['Superset'] : [])];
                      return (
                        <TouchableOpacity
                          style={[styles.reorderRow, index > 0 && styles.reorderRowSep, row.block.length > 1 && styles.reorderSuperset, row.block.length > 1 && reorderColor !== null && { borderLeftColor: reorderColor }, isActive && styles.reorderActive]}
                          onLongPress={drag}
                          delayLongPress={interaction.delayLongPress}
                          activeOpacity={interaction.activeOpacity}
                          accessibilityRole="button"
                          accessibilityLabel={`Reorder ${names.join(' and ')}`}
                          accessibilityHint="Touch and hold, then drag"
                        >
                          <Ionicons name="reorder-two-outline" size={iconSize.md} color={colors.textTertiary} />
                          <View style={styles.flex}>
                            <Text style={styles.reorderName}>{names.join(' + ')}</Text>
                            <FactLines style={styles.reorderDetail} facts={detail} />
                          </View>
                          <View style={[styles.reorderDot, done === all.length && styles.reorderDotDone]} />
                        </TouchableOpacity>
                      );
                    }}
                  />
                </View>
              </>
            )}
            {(reordering ? [] : activeExercises).map((viewed, cardIndex) => {
              const viewedInfo = catalogExercise(exerciseRows, viewed.exerciseId);
              const kind: ExerciseKind = viewedInfo?.kind ?? 'weight_reps';
              const fields = setFieldsFor(kind);
              // The set whose type popover is open: only one tapped by hand, none by default.
              const openSet = viewed.sets.find(s => s.id === openSetId) ?? null;
              const gymSetting = gymSettingFor(gymSettings, gym?.id, viewed.exerciseId);
              // A pair total reads each stored dumbbell weight doubled (`dumbbellLoad.ts`).
              const scale = weightScale(viewedInfo, dumbbellEntry);
              const noteFocus = noteEdit?.exerciseId === viewed.exerciseId ? noteEdit.focus : null;
              const todayNote = exerciseDayNote(viewed.sets);
              const collapsed = collapsedIds.has(viewed.exerciseId);
              const doneSets = viewed.sets.filter(s => s.completedAt !== null);
              const collapsedFacts = collapsedSetFacts(doneSets.map(s => formatSetLine(s, kind, unit, distanceUnit, false, scale)), viewed.sets.length);

              // The first set not yet checked off shows its plates under its row without a tap, so
              // the line is found by use rather than by knowing the set button opens a popover.
              // The popover carries its own copy for the set it is open on, so it isn't drawn twice.
              const nextSet = viewed.sets.find(s => s.completedAt === null) ?? null;
              const nextPlate = nextSet && nextSet.id !== openSet?.id ? plateOf(viewed, nextSet) : null;

              // Last time, for this exercise: one read per exercise shown, not per row. PREVIOUS
              // prefers this gym's last session; a newer one at another gym that did something
              // different is offered beside it (`LastTimeElsewhere`).
              const lastSplit = session
                ? lastTimeSplit(useWorkoutStore.getState().exerciseHistory(viewed.exerciseId), sessionsList, gyms, session.id, session.gymId ?? null)
                : null;
              const previous = lastSplit?.previous ?? [];
              const previousBySet = matchPreviousByPosition(viewed.sets, previous);
              // What was written on this exercise's sets last time, read before the first set.
              const lastNotes = lastTimeNotes(previous);
              // Which gym those sets were at, named only when it isn't this workout's gym.
              const lastGym = lastTimeGym(previous, sessionsList, gyms, session?.gymId ?? null);
              // The records this workout has set on the exercise so far, by the set holding each.
              const liveRecords = session && viewed.sets.some(s => s.completedAt !== null)
                ? liveSetRecords(
                  session.id,
                  viewed.exerciseId,
                  kind,
                  useWorkoutStore.getState().exerciseHistory(viewed.exerciseId),
                  sessionsList,
                  dayResetTime,
                )
                : null;
              // The rest comes after the round, so a superset's earlier exercises have none of their own.
              const viewedGroup = supersetGroup(exercises, viewed.exerciseId);
              // Where this card sits in its superset: partners close up into one accent-edged block.
              const pairPos = viewedGroup.length > 1 ? viewedGroup.findIndex(e => e.exerciseId === viewed.exerciseId) : -1;
              const pairColor = pairPos >= 0 ? supersetColor(colors.tagPalette, supersetColorIdx[exercises.findIndex(e => e.exerciseId === viewed.exerciseId)]) : null;
              const restChip = session && !restsOff && viewedGroup[viewedGroup.length - 1]?.exerciseId === viewed.exerciseId
                ? {
                    seconds: restSecondsFor(startedPlan, viewed.exerciseId, defaultRestSeconds, session.restOverrides),
                    overridden: session.restOverrides?.[viewed.exerciseId] !== undefined,
                  }
                : null;

              // ==== the suggestion: the next load, proposed and never applied unasked ====
              // The routine the workout follows and the program it belongs to decide
              // which scheme moves this exercise on (`exerciseProposal`, shared with
              // the Apple Watch's suggestion).
              const shownProposal: ExerciseProposal | null = session ? exerciseProposal({
                exerciseId: viewed.exerciseId,
                exercises: exerciseRows,
                routine: startedPlan,
                program,
                sessions: sessionsList,
                routines,
                history: useWorkoutStore.getState().exerciseHistory(viewed.exerciseId),
                exceptSessionId: session.id,
                plateInventory,
                unit,
                gymBarKg: gymSetting?.barKg ?? null,
                gymIncrementKg: gymIncrementKg(gymSetting),
                gymDumbbells: gym?.dumbbells ?? null,
                dumbbellEntry,
                progressionOverrides: session.progressionOverrides,
                repTargetOverrides: session.repTargetOverrides,
              }) : null;
              const proposal = shownProposal?.proposal ?? null;

              return (
              <View
                key={viewed.exerciseId}
                style={[
                  styles.card,
                  cardIndex > 0 && (pairPos > 0 ? styles.cardPaired : styles.cardStacked),
                  pairPos >= 0 && styles.cardSuperset,
                  pairColor !== null && { borderLeftColor: pairColor },
                  pairPos > 0 && styles.cardSupersetJoinedTop,
                  pairPos >= 0 && pairPos < viewedGroup.length - 1 && styles.cardSupersetJoinedBottom,
                ]}
              >
                <View style={[styles.exHead, collapsed && styles.exHeadCollapsed]}>
                  {pairPos >= 0 && (
                    <View style={styles.supersetTag} accessible accessibilityLabel={`Superset, exercise ${pairPos + 1} of ${viewedGroup.length}`}>
                      <Ionicons name="repeat" size={iconSize.sm} color={pairColor ?? colors.accent} />
                      <Text style={[styles.supersetTagText, pairColor !== null && { color: pairColor }]}>{`Superset: ${pairPos + 1} of ${viewedGroup.length}`}</Text>
                    </View>
                  )}
                  <View style={styles.exTitleRow}>
                  <TouchableOpacity
                    style={styles.exNameRow}
                    onPress={() => { haptics.tap(); setDetailId(viewed.exerciseId); setDetailOpen(true); }}
                    activeOpacity={interaction.activeOpacity}
                    accessibilityRole="button"
                    accessibilityLabel={`${viewedInfo?.name ?? 'Unknown exercise'}, open its history and records`}
                  >
                    <ExerciseName name={viewedInfo?.name ?? 'Unknown exercise'} style={styles.exName} />
                    <Ionicons name="chevron-forward" size={iconSize.sm} color={colors.textTertiary} />
                  </TouchableOpacity>
                  <View style={styles.exTitleSpacer} />
                  <HoverTouchable
                    style={styles.exMenuButton}
                    hitSlop={8}
                    onPress={() => toggleCollapsed(viewed.exerciseId)}
                    activeOpacity={interaction.activeOpacity}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: !collapsed }}
                    accessibilityLabel={`${collapsed ? 'Show' : 'Hide'} the sets of ${viewedInfo?.name ?? 'this exercise'}`}
                  >
                    <RotatingChevron open={!collapsed} size={iconSize.md} color={colors.textSecondary} />
                  </HoverTouchable>
                  <HoverTouchable
                    style={styles.exMenuButton}
                    hitSlop={8}
                    onPress={e => {
                      haptics.tap();
                      setExerciseMenu({ exerciseId: viewed.exerciseId, anchor: { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY } });
                    }}
                    activeOpacity={interaction.activeOpacity}
                    accessibilityRole="button"
                    accessibilityLabel={`More options for ${viewedInfo?.name ?? 'this exercise'}`}
                  >
                    <Ionicons name="ellipsis-horizontal" size={iconSize.md} color={colors.textSecondary} />
                  </HoverTouchable>
                  </View>
                  {collapsed && (
                    <FactLines style={styles.exMuscles} facts={collapsedFacts} />
                  )}
                  {!collapsed && (!!viewedInfo?.cue || (!!viewedInfo && viewedInfo.primaryMuscles.length > 0)) && (
                    <View style={styles.exMusclesRow}>
                      <View style={styles.exMusclesText}>
                        {!!viewedInfo && viewedInfo.primaryMuscles.length > 0 && (
                          <View style={styles.exMuscleLabelRow}>
                            <View style={styles.exMuscleDot} />
                            <Text style={styles.exMuscleLabel}>
                              {viewedInfo.primaryMuscles.map(m => MUSCLE_LABELS[m]).join(', ')}
                            </Text>
                          </View>
                        )}
                        {!!viewedInfo?.cue && <Text style={styles.exMuscles}>{viewedInfo.cue}</Text>}
                      </View>
                      {!!viewedInfo && viewedInfo.primaryMuscles.length > 0 && (
                        <MuscleDiagram
                          primary={viewedInfo.primaryMuscles}
                          secondary={viewedInfo.secondaryMuscles}
                          height={EX_MUSCLE_DIAGRAM_HEIGHT}
                          edge={colors.bg}
                        />
                      )}
                    </View>
                  )}
                  {!collapsed && (<>
                  {gym && unavailableIds.includes(viewed.exerciseId) && !keptIds.has(viewed.exerciseId) && (() => {
                    const best = candidatesFor(viewed.exerciseId)[0] ?? null;
                    return (
                      <GymUnavailableBanner
                        gymName={gym.name}
                        candidateName={best ? catalogExercise(exerciseRows, best)?.name ?? null : null}
                        candidateIsAlternate={!!best && best === alternateOf(viewed.exerciseId)}
                        candidateDetail={best && session ? describeLastLoad(useWorkoutStore.getState().lastTimeFor(best, session.id, session.gymId ?? null), unit) : null}
                        onSwap={() => { if (best) swapExercise(best, viewed.exerciseId); }}
                        onOther={() => { haptics.tap(); setViewedId(viewed.exerciseId); setPicking('swap'); }}
                        onKeep={() => { haptics.tap(); setKeptIds(prev => new Set(prev).add(viewed.exerciseId)); }}
                      />
                    );
                  })()}
                  <ExercisePhotos
                    exerciseId={viewed.exerciseId}
                    name={viewedInfo?.name ?? 'this exercise'}
                    open={photosOpenIds.has(viewed.exerciseId)}
                    onToggle={() => setPhotosOpenIds(prev => {
                      const next = new Set(prev);
                      if (!next.delete(viewed.exerciseId)) next.add(viewed.exerciseId);
                      return next;
                    })}
                  />
                  <View style={styles.exActions}>
                    {restChip && (
                      <InlineAction
                        icon="timer-outline"
                        label={`Rest ${restChip.seconds === 0 ? 'none' : formatRestSeconds(restChip.seconds)}`}
                        variant={restChip.overridden ? undefined : 'neutral'}
                        onPress={() => { haptics.tap(); setRestFor(viewed.exerciseId); }}
                        accessibilityLabel={`Rest between sets of ${viewedInfo?.name ?? 'this exercise'}, ${restChip.seconds === 0 ? 'none' : formatRestSeconds(restChip.seconds)}`}
                      />
                    )}
                    {!noteFocus && (!viewedInfo?.notes || !todayNote) && (
                      <InlineAction
                        icon="create-outline"
                        label="Add note"
                        variant="neutral"
                        onPress={() => openNote(viewed, !todayNote ? 'today' : 'always')}
                        accessibilityLabel={`Add a note on ${viewedInfo?.name ?? 'this exercise'}`}
                      />
                    )}
                    {canSetProgression(viewed.exerciseId) && schemeOfExercise(viewed.exerciseId) === null && (
                      <InlineAction
                        icon="trending-up-outline"
                        label="Set progression"
                        variant="neutral"
                        onPress={() => { haptics.tap(); setExerciseMenu({ exerciseId: viewed.exerciseId, anchor: null, open: 'progression' }); }}
                        accessibilityLabel={`Set how ${viewedInfo?.name ?? 'this exercise'} moves on, so workout mode suggests the next weight`}
                      />
                    )}
                    {gym && gymNoteEdit !== viewed.exerciseId && (
                      <InlineAction
                        icon="location-outline"
                        label={gymSetting?.notes ? 'Edit gym note' : 'Add gym note'}
                        variant="neutral"
                        onPress={() => openGymNote(viewed.exerciseId, gymSetting?.notes ?? '')}
                        accessibilityLabel={`${gymSetting?.notes ? 'Edit' : 'Add'} the note on ${viewedInfo?.name ?? 'this exercise'} at ${gym.name}`}
                      />
                    )}
                  </View>
                  {gym && (
                    <GymNoteBox
                      gymName={gym.name}
                      note={gymSetting?.notes ?? ''}
                      editing={gymNoteEdit === viewed.exerciseId}
                      draft={gymNoteDraft}
                      onChangeDraft={setGymNoteDraft}
                      onCommit={() => { commitGymNote(viewed.exerciseId, gymSetting?.notes ?? ''); setGymNoteEdit(null); }}
                    />
                  )}
                  {(!!noteFocus || !!viewedInfo?.notes || !!todayNote || !!lastNotes) && (
                    <View style={styles.noteCard}>
                      {noteFocus ? (
                        <View style={styles.noteEditor}>
                          {(['today', 'always'] as const).map(k => (
                            <View key={k} style={styles.noteField}>
                              <Text style={styles.noteLabel}>{k === 'today' ? 'Today' : 'Notes'}</Text>
                              <HelpText style={styles.noteHelp}>{NOTE_HELP[k]}</HelpText>
                              <TextField
                                style={styles.noteInput}
                                value={k === 'today' ? todayDraft : alwaysDraft}
                                onChangeText={k === 'today' ? setTodayDraft : setAlwaysDraft}
                                onBlur={() => commitNote(viewed, k)}
                                placeholder={NOTE_PLACEHOLDER[k]}
                                placeholderTextColor={colors.textTertiary}
                                multiline
                                autoFocus={noteFocus === k}
                                accessibilityLabel={`${k === 'today' ? 'Note for today on' : 'Notes on'} ${viewedInfo?.name ?? 'this exercise'}`}
                              />
                            </View>
                          ))}
                          <View style={styles.noteEditorActions}>
                            <InlineAction label={BUTTON_LABEL.done} onPress={() => closeNote(viewed)} />
                          </View>
                        </View>
                      ) : (
                        <>
                          {!!viewedInfo?.notes && (
                            <TouchableOpacity
                              style={styles.noteRow}
                              onPress={() => openNote(viewed, 'always')}
                              activeOpacity={interaction.activeOpacity}
                              accessibilityRole="button"
                              accessibilityLabel={`Edit the exercise notes: ${viewedInfo.notes}`}
                            >
                              <Text style={styles.noteLabel}>Notes</Text>
                              <Text style={styles.noteText}>{viewedInfo.notes}</Text>
                            </TouchableOpacity>
                          )}
                          {!!todayNote && (
                            <TouchableOpacity
                              style={styles.noteRow}
                              onPress={() => openNote(viewed, 'today')}
                              activeOpacity={interaction.activeOpacity}
                              accessibilityRole="button"
                              accessibilityLabel={`Edit today’s note: ${todayNote}`}
                            >
                              <Text style={styles.noteLabel}>Today</Text>
                              <Text style={styles.noteText}>{todayNote}</Text>
                            </TouchableOpacity>
                          )}
                        </>
                      )}
                      {lastNotes && (
                        <View style={styles.noteRow}>
                          <Text style={[styles.noteLabel, styles.noteLabelLast]}>{`Last time on ${format(new Date(lastNotes.at), 'MMM d')}`}</Text>
                          {lastNotes.notes.map((n, i) => (
                            <Text key={i} style={styles.noteText}>{lastNotes.notes.length > 1 ? `${n.where}: ${n.text}` : n.text}</Text>
                          ))}
                        </View>
                      )}
                    </View>
                  )}
                  {proposal && (
                    <SuggestionCard
                      proposal={proposal}
                      unit={unit}
                      scale={scale}
                      sets={viewed.sets}
                      // Offered until a working set is logged or the plan
                      // already asks for it; after that it is shown plainly,
                      // as the target being worked to.
                      offer={!workingSetLogged(viewed.sets) && !proposalApplied(viewed.sets, proposal, unit)}
                      onUse={() => useProposal(viewed.exerciseId, shownProposal)}
                      styles={styles}
                    />
                  )}
                  </>)}
                </View>

                {!collapsed && (<>
                {lastGym && (
                  <View style={styles.lastGymLine} accessible accessibilityLabel={`Last time was at ${lastGym.name}, ${format(new Date(lastGym.at), 'MMM d')}`}>
                    <Ionicons name="location-outline" size={iconSize.xs} color={colors.textSecondary} />
                    <Text style={styles.lastGymText} numberOfLines={1}>
                      {`Last time on ${format(new Date(lastGym.at), 'MMM d')} at `}
                      <Text style={styles.lastGymName}>{lastGym.name}</Text>
                    </Text>
                  </View>
                )}
                {lastSplit?.elsewhere && lastSplit.hereAt && !isComplexKind(kind) && (
                  <LastTimeElsewhere
                    here={{ gymName: gym?.name ?? null, at: lastSplit.hereAt, lines: previous.map(p => formatSetLine(p, kind, unit, distanceUnit, false, scale) ?? '').filter(Boolean) }}
                    elsewhere={{ gymName: lastSplit.elsewhere.gymName, at: lastSplit.elsewhere.at, lines: lastSplit.elsewhere.sets.map(p => formatSetLine(p, kind, unit, distanceUnit, false, scale) ?? '').filter(Boolean) }}
                    onFill={which => fillFromSets(viewed, which === 'here' ? previous : lastSplit.elsewhere?.sets ?? [])}
                  />
                )}
                <View style={styles.setHead} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  <Text style={[styles.headCell, styles.colSet]}>{isComplexKind(kind) ? 'Round' : 'Set'}</Text>
                  <Text style={[styles.headCell, styles.colPrev]}>{isComplexKind(kind) ? 'Parts' : 'Previous'}</Text>
                  {fields.map(f => (
                    <Text key={f} style={[styles.headCell, styles.colValue]}>{f === 'distance' ? `Dist (${distanceUnit})` : columnLabel(f, kind, unit, weightHeadingSuffix(viewedInfo, dumbbellEntry))}</Text>
                  ))}
                  <View style={styles.colCheck} />
                </View>

                <SortableList
                  data={viewed.sets}
                  onDragStateChange={setDragging}
                  onReorder={next => dropSets(viewed, next)}
                  renderItem={(set, _index, drag) => {
                  const isOpen = openSet?.id === set.id;
                  const done = set.completedAt !== null;
                  const prev = previousBySet.get(set.id);
                  const prevLine = prev ? formatSetLine(prev, kind, unit, distanceUnit, false, scale) : null;
                  const prevMark = prev ? previousBadge(prev) : null;
                  const label = labels.get(set.id) ?? '';
                  const setRecords = done ? liveRecords?.get(set.id) ?? [] : [];
                  const lines = recordLines(setRecords, kind, unit, distanceUnit, scale);
                  if (isComplexKind(kind)) {
                    return (
                      <DeletableSet label={`Round ${label}`} onDelete={() => removeSet(set, viewed)} styles={styles}>
                        <ComplexRoundRow
                          set={set}
                          label={label}
                          plan={viewedInfo?.parts ?? []}
                          previous={prev ?? undefined}
                          unit={unit}
                          distanceUnit={distanceUnit}
                          dumbbellEntry={dumbbellEntry}
                          exerciseRows={exerciseRows}
                          onEdit={parts => edit(set.id, { parts })}
                          onToggle={parts => toggleRound(set, viewed, parts)}
                          onMenu={e => openSetMenu(set, { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY })}
                          onDrag={drag}
                          menuOpen={isOpen}
                        />
                      </DeletableSet>
                    );
                  }
                  return (
                    <DeletableSet
                      label={setName(set.kind, labels.get(set.id) ?? '')}
                      onDelete={() => removeSet(set, viewed)}
                      styles={styles}
                    >
                      <View style={styles.setRow}>
                        <HoverTouchable
                          activeOpacity={interaction.activeOpacity}
                          style={styles.setButton}
                          onPress={e => openSetMenu(set, { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY })}
                          onLongPress={drag}
                          delayLongPress={interaction.delayLongPress}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 4 }}
                          accessibilityRole="button"
                          accessibilityState={{ expanded: isOpen }}
                          accessibilityLabel={`${setName(set.kind, label)}, set type`}
                          accessibilityHint="Changes the set type. Touch and hold, then drag to move the set"
                        >
                          <Text style={setBadge(set.kind) ? styles.setBadge : styles.setNumber}>{label}</Text>
                        </HoverTouchable>
                        {prev ? (
                          <TouchableOpacity
                            activeOpacity={interaction.activeOpacity}
                            style={styles.colPrev}
                            onPress={() => fillFromPrevious(set, prev)}
                            hitSlop={{ top: 8, bottom: 8, left: 4, right: 8 }}
                            accessibilityRole="button"
                            accessibilityLabel={`Use last time’s ${prevLine}${prevMark ? ` (${setName(prev!.kind, '')})` : ''} for ${setName(set.kind, label)}`}
                          >
                            <Text style={styles.prevText} numberOfLines={1}>
                              {prevLine}
                              {prevMark ? <Text style={styles.prevMark}>{`  ${prevMark}`}</Text> : null}
                            </Text>
                          </TouchableOpacity>
                        ) : (
                          <Text style={[styles.colPrev, styles.prevText]} numberOfLines={1}>–</Text>
                        )}
                        {lines.length > 0 && (
                          <RecordPop celebrate={recordPopId === set.id}>
                          <HoverTouchable
                            style={styles.recordPill}
                            activeOpacity={interaction.activeOpacity}
                            hitSlop={{ top: 12, bottom: 12, left: 6, right: 6 }}
                            onPress={e => {
                              haptics.tap();
                              setRecordCard({ lines, anchor: { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY } });
                            }}
                            accessibilityRole="button"
                            accessibilityLabel={`Personal record. ${lines.map(l => l.label).join(', ')}`}
                            accessibilityHint="Shows what it was for"
                          >
                            <Ionicons name="trophy" size={iconSize.xs} color={colors.accentText} />
                          </HoverTouchable>
                          </RecordPop>
                        )}
                        {fields.map(f => (
                          <SetInput
                            key={f}
                            set={set}
                            field={f}
                            unit={unit}
                            distanceUnit={distanceUnit}
                            scale={scale}
                            done={done}
                            ghost={ghostText(set, viewed, f, unit, distanceUnit, scale)}
                            onEdit={patch => edit(set.id, patch)}
                            onTyping={text => noteTyping(set.id, f, text)}
                            styles={styles}
                            placeholderColor={colors.textTertiary}
                            accessibilityLabel={`${setName(set.kind, label)} ${fieldLabel(f, kind)}`}
                          />
                        ))}
                        <HoverTouchable
                          activeOpacity={interaction.activeOpacity}
                          style={styles.colCheck}
                          onPress={() => toggleSet(set, viewed)}
                          hitSlop={{ top: 10, bottom: 10, left: 12, right: 12 }}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: done }}
                          accessibilityLabel={`${setName(set.kind, label)} done`}
                        >
                          <CheckPop checked={done} style={styles.check} checkedStyle={styles.checkDone}>
                            <Ionicons name="checkmark" size={14} color={colors.onDone} />
                          </CheckPop>
                        </HoverTouchable>
                      </View>
                      {!!nextPlate && nextSet?.id === set.id && (
                        <View style={styles.nextPlates}>
                          <PlateLine load={nextPlate} unit={unit} />
                        </View>
                      )}
                    </DeletableSet>
                  );
                  }}
                />

                <View style={styles.adds}>
                  <InlineAction icon="add" label={isComplexKind(kind) ? 'Add round' : 'Add set'} onPress={() => addSet(viewed)} />
                </View>
                {viewedGroup[viewedGroup.length - 1]?.exerciseId === viewed.exerciseId
                  && viewedGroup.every(e => e.sets.every(s => s.completedAt !== null)) && (
                  <MarkDoneButton
                    label={viewedGroup.length > 1 ? 'Mark superset done' : 'Mark done'}
                    onPress={() => setMarkedDone(viewed.exerciseId, true)}
                  />
                )}
                </>)}
              </View>
              );
            })}
            {!reordering && doneExercises.length > 0 && (
              <View>
                <Text style={styles.groupLabel}>{`Done: ${doneExercises.length} of ${exercises.length}`}</Text>
                {doneExercises.map(e => {
                  const info = catalogExercise(exerciseRows, e.exerciseId);
                  const doneKind: ExerciseKind = info?.kind ?? 'weight_reps';
                  const doneScale = weightScale(info, dumbbellEntry);
                  const logged = e.sets.filter(x => x.completedAt !== null);
                  return (
                    <WorkoutDoneRow
                      key={e.exerciseId}
                      name={info?.name ?? 'Unknown exercise'}
                      facts={collapsedSetFacts(logged.map(x => formatSetLine(x, doneKind, unit, distanceUnit, false, doneScale)), e.sets.length)}
                      onReopen={() => setMarkedDone(e.exerciseId, false)}
                    />
                  );
                })}
              </View>
            )}
            {exercises.length === 0 && (
              <View style={styles.emptyWrap}>
                <EmptyNote icon="barbell-outline">No exercises yet. Add the first one to start logging sets.</EmptyNote>
              </View>
            )}

            <View style={styles.addExercise}>
              <InlineAction icon="add" label="Add exercise" variant="neutral" surface="page" onPress={() => { haptics.tap(); setPicking('add'); }} />
              {canDescribe && (
                <InlineAction icon="sparkles-outline" label="Describe" surface="page" onPress={() => { haptics.tap(); setDescribing(true); }} />
              )}
            </View>
          </ScrollView>
        )}

        {session && finishing ? (
          <View style={[styles.footer, styles.footRow, { paddingBottom: insets.bottom + spacing.smd }]}>
            <HoverTouchable
              style={[styles.footButton, styles.footSecondary]}
              onPress={() => { haptics.tap(); setFinishing(false); }}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="button"
              accessibilityLabel="Back to the workout"
            >
              <Ionicons name="chevron-back" size={iconSize.sm} color={colors.accentText} />
              <Text style={styles.footSecondaryText}>Back</Text>
            </HoverTouchable>
            {plan.loggedCount === 0 ? (
              <HoverTouchable style={[styles.footButton, styles.footDanger]} onPress={discardEmpty} activeOpacity={interaction.activeOpacity} accessibilityRole="button">
                <Text style={styles.footDangerText}>Discard workout</Text>
              </HoverTouchable>
            ) : (
              <HoverTouchable style={[styles.footButton, styles.footPrimary]} onPress={save} activeOpacity={interaction.activeOpacity} accessibilityRole="button">
                <Text style={styles.footPrimaryText}>Save workout</Text>
              </HoverTouchable>
            )}
          </View>
        ) : null}

        {/* Floats over the bottom of the page and rides up with the keyboard, so
            the countdown is in view while a set is being typed. */}
        {session && !finishing && <RestStrip sessionId={session.id} bottomInset={insets.bottom} styles={styles} />}
      </View>
      {(() => {
        const menuExercise = exercises.find(e => e.sets.some(x => x.id === openSetId)) ?? null;
        const menuSet = menuExercise?.sets.find(x => x.id === openSetId) ?? null;
        const menuPlate = menuExercise && menuSet ? plateOf(menuExercise, menuSet) : null;
        return (
          <CardSheet
            name="SetKindCard"
            visible={menuSet !== null}
            onClose={() => setOpenSetId(null)}
            anchor={setMenuAnchor}
            popoverWidth={290}
            scrimLabel="Close"
          >
            {close => (
              <>
                <Text style={styles.kindLabel}>Set type</Text>
                {SET_KIND_ORDER.map(o => {
                  const selected = menuSet?.kind === o.value;
                  return (
                    <TouchableOpacity
                      key={o.value}
                      activeOpacity={interaction.activeOpacity}
                      style={styles.kindRow}
                      onPress={() => { if (menuSet) changeKind(menuSet, o.value); close(); }}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`${o.label}. ${SET_KIND_HELP[o.value]}`}
                    >
                      <SetKindBadge kind={o.value} />
                      <View style={styles.kindText}>
                        <Text style={styles.kindName}>{o.label}</Text>
                        <HelpText style={styles.kindHelp}>{SET_KIND_HELP[o.value]}</HelpText>
                      </View>
                      {selected && <Ionicons name="checkmark" size={iconSize.sm} color={colors.accentText} />}
                    </TouchableOpacity>
                  );
                })}
                {!!menuPlate && (
                  <View style={styles.kindPlates}>
                    <PlateLine load={menuPlate} unit={unit} />
                  </View>
                )}
              </>
            )}
          </CardSheet>
        );
      })()}
      <RecordsCard
        visible={recordCard !== null}
        lines={recordCard?.lines ?? []}
        anchor={recordCard?.anchor ?? null}
        onClose={() => setRecordCard(null)}
      />
      <ActionMenu
        visible={headerMenuAnchor !== null}
        title="Workout"
        anchor={headerMenuAnchor}
        onClose={() => setHeaderMenuAnchor(null)}
        actions={[
          { key: 'discard', label: 'Discard workout', icon: 'trash-outline', destructive: true, onPress: () => confirmDiscardWorkout(close) },
        ]}
      />
      {(() => {
        const menuId = exerciseMenu?.exerciseId ?? null;
        const menuExercise = menuId ? exercises.find(e => e.exerciseId === menuId) ?? null : null;
        const group = menuId ? supersetGroup(exercises, menuId) : [];
        const partners = exercises.filter(e => !group.some(g => g.exerciseId === e.exerciseId));
        const nameOf = (id: string) => catalogExercise(exerciseRows, id)?.name ?? 'Unknown exercise';
        return (
          <ActionMenu
            visible={exerciseMenu !== null}
            title={menuId ? nameOf(menuId) : ''}
            anchor={exerciseMenu?.anchor ?? null}
            startOpen={exerciseMenu?.open ?? null}
            onClose={() => setExerciseMenu(null)}
            actions={menuId && menuExercise ? [
              ...(group.length > 1 ? (['up', 'down'] as const)
                .filter(direction => movedWithinSuperset(sets, menuId, direction) !== null)
                .map(direction => ({
                  key: `move-in-${direction}`,
                  label: direction === 'up' ? 'Move up' : 'Move down',
                  icon: (direction === 'up' ? 'arrow-up-outline' : 'arrow-down-outline') as 'arrow-up-outline',
                  onPress: () => moveExercise(menuId, direction, false),
                })) : []),
              ...(['up', 'down'] as const)
                .filter(direction => movedExerciseOrder(sets, menuId, direction) !== null)
                .map(direction => ({
                  key: `move-${direction}`,
                  label: group.length > 1 ? (direction === 'up' ? 'Move superset up' : 'Move superset down') : (direction === 'up' ? 'Move up' : 'Move down'),
                  icon: (direction === 'up' ? 'arrow-up-outline' : 'arrow-down-outline') as 'arrow-up-outline',
                  onPress: () => moveExercise(menuId, direction),
                })),
              ...(movedUpNextOrder(sets, menuId) !== null ? [{
                key: 'up-next',
                label: 'Move to up next',
                icon: 'play-skip-forward-outline' as const,
                onPress: () => moveUpNext(menuId),
              }] : []),
              ...(partners.length > 0 ? [{
                key: 'superset',
                label: 'Superset with…',
                icon: 'link-outline' as const,
                choices: partners.map(p => ({ key: p.exerciseId, label: nameOf(p.exerciseId), onPress: () => joinSuperset(menuId, p.exerciseId) })),
              }] : []),
              ...(menuExercise.supersetKey && group.length > 1 ? [{
                key: 'leave',
                label: 'Leave superset',
                icon: 'unlink-outline' as const,
                onPress: () => leaveSuperset(menuId),
              }] : []),
              // A round's parts belong to the complex, so there is nothing to swap it for.
              ...(swappableSets(menuExercise.sets, menuId).length > 0 && catalogExercise(exerciseRows, menuId)?.kind !== 'complex' ? [{
                key: 'swap',
                label: 'Swap',
                icon: 'swap-horizontal' as const,
                onPress: () => { setViewedId(menuId); setPicking('swap'); },
              }] : []),
              ...(canSetProgression(menuId) ? [{
                key: 'progression',
                label: 'Progression…',
                icon: 'trending-up-outline' as const,
                choices: progressionChoices(menuId),
              }] : []),
              {
                key: 'remove',
                label: 'Remove from workout',
                icon: 'trash-outline' as const,
                destructive: true,
                onPress: () => removeExercise(menuExercise, nameOf(menuId)),
              },
            ] : []}
          />
        );
      })()}
      <ActionMenu
        visible={clockMenu !== null}
        title="Workout time"
        anchor={clockMenu}
        onClose={() => setClockMenu(null)}
        actions={[
          { key: 'start', label: 'Change start time', icon: 'time-outline', onPress: () => setStartOpen(true) },
          { key: 'restart', label: 'Restart timer', icon: 'refresh-outline', onPress: restartClock },
        ]}
      />
      <WorkoutTimesSheet
        visible={startOpen && session !== null}
        live
        start={session ? new Date(session.startedAt) : new Date(0)}
        end={new Date(0)}
        initial="start"
        healthLimited={writesToHealth}
        onConfirm={start => changeStart(start)}
        onClose={() => setStartOpen(false)}
      />
      <ManualRestSheet
        visible={timerOpen && session !== null}
        initialSeconds={defaultRestSeconds}
        restsOn={!restsOff}
        onRestsOnChange={on => {
          if (!session) return;
          useWorkoutStore.getState().setSessionRest(session.id, ALL_RESTS_OFF_KEY, on ? null : 0);
          // Turning them off also drops the rest that is counting down.
          if (!on) {
            const running = useStepTimerStore.getState().restFor(session.id);
            if (running) useStepTimerStore.getState().remove(running.id);
          }
        }}
        onStart={seconds => {
          if (!session) return;
          // exerciseId and label are empty: no set started this one, and an empty
          // label reads as plain "Rest" in the strip and on the Lock Screen.
          useStepTimerStore.getState().startRest({ sessionId: session.id, exerciseId: '', sessionTitle: session.title, label: '', durationSeconds: seconds });
        }}
        onClose={() => setTimerOpen(false)}
      />
      <ExerciseRestSheet
        visible={restFor !== null && session !== null}
        exerciseName={restFor ? catalogExercise(exerciseRows, restFor)?.name ?? 'This exercise' : ''}
        seconds={session && restFor ? restSecondsFor(startedPlan, restFor, defaultRestSeconds, session.restOverrides) : 0}
        fallbackSeconds={restFor ? restSecondsFor(startedPlan, restFor, defaultRestSeconds) : 0}
        overridden={!!session && !!restFor && session.restOverrides?.[restFor] !== undefined}
        onChange={seconds => { if (session && restFor) useWorkoutStore.getState().setSessionRest(session.id, restFor, seconds); }}
        onClose={() => setRestFor(null)}
      />
      <RepRangeSheet
        visible={repRangeFor !== null && session !== null}
        scheme={repRangeFor?.scheme ?? 'double'}
        initial={(repRangeFor && session?.repTargetOverrides?.[repRangeFor.exerciseId]) || REP_RANGE_DEFAULT}
        onUse={(scheme, range) => { if (repRangeFor) chooseProgression(repRangeFor.exerciseId, scheme, range); }}
        onClose={() => setRepRangeFor(null)}
      />
      <ExercisePickerSheet
        visible={picking !== null}
        onClose={() => setPicking(null)}
        onPick={picking === 'swap' ? swapExercise : addExercise}
        onPickMany={picking === 'swap' ? undefined : addExercises}
        addedIds={exercises.map(e => e.exerciseId)}
        addedLabel="In workout"
        hideComplexes={picking === 'swap'}
        gaps={pickerGaps}
        suggestedIds={picking === 'swap' && viewed ? (gym ? candidatesFor(viewed.exerciseId) : swapCandidates(exerciseRows, viewed.exerciseId, exercises.map(e => e.exerciseId), alternateOf(viewed.exerciseId))) : undefined}
      />
      <DescribeWorkoutSheet
        visible={describing}
        onClose={() => setDescribing(false)}
        mode="routine"
        into={{ target: 'workout', onAdd: addDescribed, have: [...new Set(sets.map(s => s.exerciseId))] }}
      />
      <GymsSheet
        visible={gymPickerOpen}
        onClose={() => setGymPickerOpen(false)}
        currentId={gym?.id ?? null}
        onPick={gymId => { if (session) useWorkoutStore.getState().updateSession(session.id, { gymId }); }}
      />
      <ExerciseDetailSheet visible={detailOpen} exerciseId={detailId} onClose={() => setDetailOpen(false)} />
    </>
  );
}

// ==== the cells and their steppers ====

/** The finish summary's row that makes an old version current again; not a `RoutineChange`, so it has its own id. */
const RESTORE_CHANGE = 'restore-version';

function valueText(set: WorkoutSet, field: SetField, unit: WeightUnit, distanceUnit: DistanceUnit, scale = 1): string | null {
  if (field === 'weight') return set.weightKg !== null ? formatWeightNumber(set.weightKg * scale, unit) : null;
  if (field === 'reps') return set.reps !== null ? String(set.reps) : null;
  if (field === 'duration') return set.durationSeconds !== null ? formatRestSeconds(set.durationSeconds) : null;
  return set.distanceM !== null ? formatDistance(set.distanceM, distanceUnit) : null;
}

/**
 * What an empty cell of a not-yet-done set shows dimmed: the number from the
 * done set nearest above (`valuesFromLastDone`). Null for a done set, a cell
 * that has its own value, or when nothing above is done.
 */
function ghostText(set: WorkoutSet, exercise: SessionExercise, field: SetField, unit: WeightUnit, distanceUnit: DistanceUnit, scale = 1): string | null {
  if (set.completedAt !== null) return null;
  const values = valuesFromLastDone(exercise.sets, set.id);
  return values ? valueText({ ...set, ...values }, field, unit, distanceUnit, scale) : null;
}

/** The numbers ticking `set` writes for its empty cells: the ones `ghostText` showed. */
function ghostFill(set: WorkoutSet, exercise: SessionExercise): TickValues {
  const values = valuesFromLastDone(exercise.sets, set.id);
  if (!values) return {};
  const out: TickValues = {};
  if (set.weightKg === null && values.weightKg !== null) out.weightKg = values.weightKg;
  if (set.reps === null && values.reps !== null) out.reps = values.reps;
  if (set.durationSeconds === null && values.durationSeconds !== null) out.durationSeconds = values.durationSeconds;
  if (set.distanceM === null && values.distanceM !== null) out.distanceM = values.distanceM;
  return out;
}

/** "82.5 kg × 8": the heaviest set, with its unit, for the summary. */
function heaviestLine(set: WorkoutSet, kind: ExerciseKind, unit: WeightUnit, distanceUnit: DistanceUnit, scale = 1): string | null {
  if (set.weightKg === null) return null;
  const w = `${formatWeightNumber(set.weightKg * scale, unit)} ${unit}`;
  if (kind === 'weight_distance' && set.distanceM !== null) return `${w} × ${formatDistance(set.distanceM, distanceUnit)}`;
  return set.reps !== null ? `${w} × ${set.reps}` : w;
}

/**
 * One value cell of a set row, typed in place. The text is a draft held here
 * until the field loses focus, because `TextField` takes a `value` only when it
 * differs from what the field last reported, so writing each keystroke through
 * the store would turn "10." into "10" under the person's finger. A planned
 * value reads dim and a done one reads full, as the cells did before they
 * became fields.
 */
function SetInput({ set, field, unit, distanceUnit, scale, done, ghost, onEdit, onTyping, styles, placeholderColor, accessibilityLabel }: {
  set: WorkoutSet;
  field: SetField;
  unit: WeightUnit;
  distanceUnit: DistanceUnit;
  scale: number;
  done: boolean;
  /** The last done set's number, shown dimmed in an empty cell. */
  ghost: string | null;
  onEdit: (patch: Partial<WorkoutSet>) => void;
  /** The text while it is being typed, and null once it is written or dropped. */
  onTyping: (text: string | null) => void;
  styles: ReturnType<typeof makeStyles>;
  placeholderColor: string;
  accessibilityLabel: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  // Only text typed since focus is written: focusing an empty cell and then
  // ticking the set wrote the dimmed number, and the blur after it wrote the
  // untouched empty draft over it.
  const typed = useRef(false);
  const shown = valueText(set, field, unit, distanceUnit, scale) ?? '';
  // Distance is typed in the unit shown; the row's own read-back says "1.2 km".
  const stored = field === 'distance' && set.distanceM !== null ? String(distanceToDisplay(set.distanceM, distanceUnit)) : shown;
  // A tick takes what the cell held (`typedTickValues`), so the draft is spent.
  useEffect(() => {
    typed.current = false;
    setDraft(null);
  }, [set.completedAt]);
  const commit = () => {
    if (draft === null) return;
    const wasTyped = typed.current;
    typed.current = false;
    setDraft(null);
    onTyping(null);
    if (!wasTyped) return;
    const patch = parseSetCell(field, draft, unit, distanceUnit, scale);
    if (patch) onEdit(patch);
  };
  return (
    <View style={styles.colValue}>
      <TextField
        style={[styles.cellInput, !done && styles.valuePlanned]}
        value={draft ?? stored}
        onChangeText={t => { typed.current = true; setDraft(t); onTyping(t); }}
        onBlur={commit}
        onSubmitEditing={commit}
        onFocus={() => { typed.current = false; setDraft(stored); }}
        placeholder={ghost ?? '–'}
        placeholderTextColor={placeholderColor}
        keyboardType={field === 'weight' || field === 'distance' ? 'decimal-pad' : field === 'duration' ? 'numbers-and-punctuation' : 'number-pad'}
        selectTextOnFocus
        returnKeyType="done"
        textAlign="center"
        accessibilityLabel={accessibilityLabel}
      />
    </View>
  );
}

/**
 * The proposal for the shown exercise, as the mock draws it: "Today 3 × 6–8 at
 * 82.5 kg." in bold, then the reason, and a "Use 82.5 kg" button while it is
 * on offer. A proposal with nothing to propose yet (a percentage set with no
 * training max) shows only what is missing.
 */
/**
 * A set row that swipes left to reveal Delete. The swipe only opens the panel:
 * the set goes when Delete is tapped, so a stray drag can't take a logged set
 * away. It is the one destructive swipe in the app, and it stays inside this
 * sheet because a full-swipe commit is too easy to trigger for something the
 * app can't take back.
 */
function DeletableSet({ label, onDelete, children, styles }: {
  label: string;
  onDelete: () => void;
  children: React.ReactNode;
  styles: ReturnType<typeof makeStyles>;
}) {
  const ref = useRef<Swipeable>(null);
  return (
    <Swipeable
      ref={ref}
      friction={2}
      overshootRight={false}
      // The panel is laid out behind the whole row, so the row has to be
      // opaque or the red shows through around the inputs as it slides.
      childrenContainerStyle={styles.setFace}
      renderRightActions={() => (
        <TouchableOpacity
          style={styles.deletePanel}
          onPress={() => { ref.current?.close(); onDelete(); }}
          activeOpacity={interaction.activeOpacity}
          accessibilityRole="button"
          accessibilityLabel={`Delete ${label}`}
        >
          <Ionicons name="trash-outline" size={iconSize.sm} color={styles.deleteText.color} />
          <Text style={styles.deleteText}>{BUTTON_LABEL.delete}</Text>
        </TouchableOpacity>
      )}
    >
      {children}
    </Swipeable>
  );
}

function SuggestionCard({ proposal, unit, scale, sets, offer, onUse, styles }: {
  proposal: Proposal;
  sets: readonly WorkoutSet[];
  unit: WeightUnit;
  scale: number;
  offer: boolean;
  onUse: () => void;
  styles: ReturnType<typeof makeStyles>;
}) {
  const headline = proposalHeadline(proposal, unit, scale);
  const goal = proposal.goal;
  return (
    <View style={styles.suggest}>
      {goal ? (
        // The weight is staying, and why is last time's sets against the reps
        // that would raise it: one chip each, so a set not done shows as a gap.
        <View accessible accessibilityLabel={`${headline ?? ''} ${proposal.reason}`.trim()}>
          <Text style={styles.suggestText}>
            {headline && <Text style={styles.suggestHead}>{`${headline} `}</Text>}
            Same weight.
          </Text>
          <View style={styles.goalRow}>
            <Text style={styles.goalKey}>Last time</Text>
            <View style={styles.goalChips}>
              {goal.lastSets.map((s, i) => (
                <View
                  key={i}
                  style={[styles.goalChip, s.state === 'missing' && styles.goalChipMissing, s.state === 'short' && styles.goalChipShort]}
                >
                  <Text style={[styles.goalChipText, s.state === 'missing' && styles.goalChipTextMissing]}>
                    {s.reps ?? '–'}
                  </Text>
                  {s.state === 'hit' && <Ionicons name="checkmark" size={iconSize.xs} color={styles.goalCheck.color} />}
                </View>
              ))}
            </View>
          </View>
          <View style={styles.goalRow}>
            <Text style={styles.goalKey}>To go up</Text>
            <Text style={styles.suggestText}>{goal.toGoUp}</Text>
          </View>
        </View>
      ) : (
        <Text style={styles.suggestText}>
          {headline && <Text style={styles.suggestHead}>{`${headline} `}</Text>}
          {proposal.reason}
        </Text>
      )}
      {offer && headline && (
        <View style={styles.suggestActions}>
          <InlineAction
            label={proposalActionLabel(proposal, unit, scale, sets)}
            onPress={onUse}
            accessibilityLabel={`${proposalActionLabel(proposal, unit, scale, sets)} on the sets not done yet`}
          />
        </View>
      )}
    </View>
  );
}

/**
 * The header's running time, large and in the primary text color so it can be
 * read at a glance mid-set. Moves once a second. Its own component so the tick
 * re-renders this line and not the whole sheet.
 */
function SessionClock({ startedAt, elapsedStyle }: {
  startedAt: string;
  elapsedStyle: object;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);
  const elapsed = formatStopwatch((now - new Date(startedAt).getTime()) / 1000);
  return <Text style={elapsedStyle} numberOfLines={1} accessibilityLabel={`Workout time ${elapsed}`}>{elapsed}</Text>;
}

/**
 * The rest after the last set: how long is left, how long it was, and −15,
 * +30 and Skip, in a banner floating at the bottom that rides above the keyboard.
 * Once it runs out it says so and counts up, and stays until it is dismissed
 * or the next set starts another: nothing moves on by itself. Absent while
 * there is no rest. Its own component, for the per-second tick.
 */
function RestStrip({ sessionId, bottomInset, styles }: {
  sessionId: string | undefined;
  bottomInset: number;
  styles: ReturnType<typeof makeStyles>;
}) {
  const colors = useColors();
  const { rest, now } = useRestTimer(sessionId);
  const { height: keyboardHeight, offset } = useKeyboardLift(rest !== null);
  // The banner sits `bottomInset` above the screen's edge, and the keyboard covers that inset, so the
  // lift is the keyboard's height less the inset. Interpolated against the last height seen, so it
  // still lands on 0 while the keyboard is leaving (the state is already 0 then, the spring is not).
  const lastKeyboard = useRef(0);
  if (keyboardHeight > 0) lastKeyboard.current = keyboardHeight;
  const span = Math.max(lastKeyboard.current, 1);
  const lift = offset.interpolate({ inputRange: [-span, 0], outputRange: [-Math.max(span - bottomInset, 0), 0] });
  if (rest === null) return null;
  const store = useStepTimerStore.getState();
  const over = isStepTimerReady(rest, now);
  const overText = over ? `+${formatStopwatch(stepTimerOverSeconds(rest, now))}` : '';
  return (
    <Animated.View style={[styles.restFloat, { bottom: bottomInset + spacing.sm, transform: [{ translateY: lift }] }]} pointerEvents="box-none">
    <View style={[styles.restStrip, over && styles.restStripOver]}>
      <View style={styles.restBody}>
        <View style={styles.restText}>
          {over ? (
            <>
              <Text style={[styles.restTime, styles.restOnDone]} accessibilityLabel={`Rest over ${stepTimerOverSeconds(rest, now)} seconds ago`}>
                Rest over
              </Text>
              <Text style={[styles.restLabel, styles.restOnDone]} numberOfLines={1}>
                {rest.label ? `${overText} ${lowerFirst(rest.label)}` : overText}
              </Text>
            </>
          ) : (
            <>
              <Text style={styles.restTime} accessibilityLabel={`${Math.ceil(stepTimerRemaining(rest, now))} seconds of rest left`}>
                {formatStopwatch(Math.ceil(stepTimerRemaining(rest, now)))}
              </Text>
              <Text style={styles.restLabel} numberOfLines={1}>
                {`${formatRestSeconds(rest.durationSeconds)} rest${rest.label ? ` ${lowerFirst(rest.label)}` : ''}`}
              </Text>
            </>
          )}
        </View>
        <View style={styles.restButtons}>
          {!over && (
            <InlineAction
              label={`−${REST_NUDGE_BACK_SECONDS}`}
              variant="neutral"
              style={styles.restButton}
              accessibilityLabel={`${REST_NUDGE_BACK_SECONDS} seconds less rest`}
              onPress={() => { haptics.impactLight(); store.addTime(rest.id, -REST_NUDGE_BACK_SECONDS); }}
            />
          )}
          <InlineAction
            label={`+${REST_NUDGE_FORWARD_SECONDS}`}
            variant={over ? 'accent' : 'neutral'}
            tint={over ? colors.onDone : undefined}
            style={styles.restButton}
            accessibilityLabel={`${REST_NUDGE_FORWARD_SECONDS} seconds more rest`}
            onPress={() => { haptics.impactLight(); store.addTime(rest.id, REST_NUDGE_FORWARD_SECONDS); }}
          />
          <InlineAction
            label={over ? 'Dismiss' : 'Skip'}
            tint={over ? colors.onDone : undefined}
            style={styles.restButton}
            accessibilityLabel={over ? 'Dismiss rest' : 'Skip rest'}
            onPress={() => { haptics.tap(); store.remove(rest.id); }}
          />
        </View>
      </View>
      {!over && <ProgressBar progress={stepTimerProgress(rest, now)} height={3} decorative style={styles.restBar} />}
    </View>
    </Animated.View>
  );
}

/**
 * Holds the screen awake for exactly as long as the page is mounted.
 */
function ScreenAwake() {
  useKeepAwake();
  return null;
}


const makeStyles = (colors: Colors) => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md, paddingTop: spacing.sm, paddingBottom: spacing.xsm, gap: spacing.sm },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  headerCircle: { width: 36, height: 36, borderRadius: radius.full, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' },
  // The slash across the timer icon while rest timers are off.
  headerIconSlash: { position: 'absolute', width: 22, height: 2, borderRadius: 1, backgroundColor: colors.orangeText, transform: [{ rotate: '-45deg' }] },
  restsOffBanner: { marginHorizontal: spacing.md, marginBottom: spacing.smd, backgroundColor: colors.bgSecondary, borderRadius: radius.md, paddingLeft: spacing.md, paddingRight: spacing.sm, paddingVertical: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: spacing.smd },
  restsOffText: { flex: 1, minWidth: 0, color: colors.textSecondary, fontSize: font.sm },
  restsOffBold: { color: colors.orangeText, fontWeight: fontWeight.semibold },
  titleBlock: { paddingHorizontal: spacing.md + spacing.xs, paddingTop: spacing.xs, paddingBottom: spacing.smd },
  title: { flex: 1, minWidth: 0, paddingLeft: spacing.xs, color: colors.text, fontSize: font.xl, lineHeight: lineHeight.xl, fontWeight: fontWeight.bold },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  clockChip: { backgroundColor: colors.bgSecondary, borderRadius: radius.full, paddingHorizontal: spacing.smd, paddingVertical: spacing.xs },
  swapAllRow: { alignSelf: 'flex-start', marginBottom: spacing.sm },
  elapsed: { color: colors.accentText, fontSize: font.md, fontWeight: fontWeight.bold, fontVariant: ['tabular-nums'] },
  subtitle: { color: colors.textSecondary, fontSize: font.sm, fontVariant: ['tabular-nums'] },
  scroll: { paddingHorizontal: spacing.md, paddingBottom: spacing.lg },
  emptyWrap: { padding: spacing.md },
  position: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginHorizontal: spacing.xs, marginBottom: spacing.smd },
  positionText: { color: colors.textSecondary, fontSize: font.md },
  card: { backgroundColor: colors.bgSecondary, borderRadius: radius.md, overflow: 'hidden' },
  cardStacked: { marginTop: spacing.md },
  cardPaired: { marginTop: spacing.xs },
  cardSuperset: { borderLeftWidth: 4, borderLeftColor: colors.accent },
  cardSupersetJoinedTop: { borderTopLeftRadius: 0, borderTopRightRadius: 0 },
  cardSupersetJoinedBottom: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  supersetTag: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginBottom: spacing.xs },
  supersetTagText: {
    color: colors.accent, fontSize: font.xs, fontWeight: fontWeight.semibold, textTransform: 'uppercase', letterSpacing: 0.8,
  },
  reorderHint: {
    color: colors.textSecondary, fontSize: font.xs, fontWeight: fontWeight.semibold, textTransform: 'uppercase',
    letterSpacing: 0.8, marginHorizontal: spacing.xs, marginBottom: spacing.sm,
  },
  reorderCard: { backgroundColor: colors.bgSecondary, borderRadius: radius.md, overflow: 'hidden' },
  reorderRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.smd, paddingHorizontal: spacing.md, paddingVertical: spacing.smd, backgroundColor: colors.bgSecondary },
  reorderRowSep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
  reorderSuperset: { borderLeftWidth: 3, borderLeftColor: colors.accent },
  reorderActive: { backgroundColor: colors.bgTertiary },
  reorderName: { color: colors.text, fontSize: font.lg, fontWeight: fontWeight.semibold },
  reorderDetail: { color: colors.textSecondary, fontSize: font.sm },
  reorderDot: { width: 14, height: 14, borderRadius: 4, borderWidth: 2, borderColor: colors.controlBorder },
  reorderDotDone: { backgroundColor: colors.done, borderColor: colors.done },
  exHead: { paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.xs },
  // Collapsed, the summary line is the last thing in the card, so the bottom padding matches the top.
  exHeadCollapsed: { paddingBottom: spacing.md },
  exTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  exNameRow: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  exTitleSpacer: { flex: 1 },
  exMenuButton: { padding: spacing.xs },
  exName: { flexShrink: 1, color: colors.text, fontSize: font.xl, fontWeight: fontWeight.bold },
  exActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.smd },
  noteCard: { marginTop: spacing.smd, borderRadius: radius.sm, backgroundColor: colors.bgTertiary, overflow: 'hidden' },
  noteRow: { padding: spacing.smd, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
  noteLabel: {
    color: colors.textSecondary, fontSize: font.xs, fontWeight: fontWeight.semibold, textTransform: 'uppercase',
    letterSpacing: 0.8, marginBottom: spacing.xxs,
  },
  noteLabelLast: { color: colors.warningText },
  lastGymLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.smd, paddingTop: spacing.sm },
  lastGymText: { flex: 1, color: colors.textSecondary, fontSize: font.xs },
  lastGymName: { color: colors.accentText, fontWeight: fontWeight.semibold },
  noteText: { color: colors.text, fontSize: font.sm },
  noteEditor: { padding: spacing.smd, gap: spacing.smd },
  noteField: { gap: spacing.xs },
  noteHelp: { color: colors.textSecondary, fontSize: font.xs },
  noteInput: {
    color: colors.text, fontSize: font.md, minHeight: 40,
    paddingHorizontal: spacing.smd, paddingVertical: spacing.sm, backgroundColor: colors.bgSecondary, borderRadius: radius.sm,
  },
  noteEditorActions: { flexDirection: 'row', justifyContent: 'flex-end' },
  changeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.smd, paddingHorizontal: spacing.md, paddingVertical: spacing.smd },
  changeTitle: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.semibold },
  changeDetail: { color: colors.textSecondary, fontSize: font.sm, marginTop: spacing.xxs },
  changeFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  changeCount: { color: colors.textSecondary, fontSize: font.sm },
  exMusclesRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md },
  exMusclesText: { flex: 1 },
  exMuscles: { color: colors.textSecondary, fontSize: font.sm, marginTop: spacing.xs },
  // The dot is the diagram's color, tying the names to it. The words stay `text`:
  // accent text reads as something to tap.
  exMuscleLabelRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xsm, marginTop: spacing.xs },
  exMuscleDot: { width: spacing.sm, height: spacing.sm, borderRadius: radius.full, backgroundColor: colors.accent },
  exMuscleLabel: { flexShrink: 1, color: colors.text, fontSize: font.sm, fontWeight: fontWeight.semibold },
  suggest: { backgroundColor: colors.bgTertiary, borderRadius: radius.md, padding: spacing.smd, marginTop: spacing.smd, gap: spacing.sm },
  suggestText: { color: colors.text, fontSize: font.sm },
  suggestHead: { fontWeight: fontWeight.semibold },
  goalRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.smd },
  goalKey: { width: 76, color: colors.textSecondary, fontSize: font.xxs, fontWeight: fontWeight.semibold, letterSpacing: 0.8, textTransform: 'uppercase' },
  goalChips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xsm, flex: 1 },
  goalChip: { flexDirection: 'row', alignItems: 'center', gap: spacing.xxs, minWidth: 28, justifyContent: 'center', paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.sm, backgroundColor: colors.bgQuaternary },
  goalChipShort: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: colors.done },
  goalChipMissing: { backgroundColor: 'transparent', borderWidth: 1, borderStyle: 'dashed', borderColor: colors.textSecondary },
  goalChipText: { color: colors.text, fontSize: font.sm, fontWeight: fontWeight.semibold },
  goalChipTextMissing: { color: colors.textSecondary, fontWeight: fontWeight.regular },
  goalCheck: { color: colors.done },
  suggestActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  setHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingTop: spacing.smd, paddingBottom: spacing.xsm },
  headCell: {
    color: colors.textSecondary, fontSize: font.xxs, fontWeight: fontWeight.semibold, letterSpacing: 0.8, textTransform: 'uppercase',
  },
  colSet: { width: SET_COL_WIDTH, textAlign: 'center' },
  colPrev: { flex: 1 },
  colValue: { width: 64 },
  cellInput: {
    color: colors.text, fontSize: font.md, fontVariant: ['tabular-nums'], textAlign: 'center',
    paddingVertical: spacing.xsm, paddingHorizontal: spacing.xs, backgroundColor: colors.bgTertiary, borderRadius: radius.sm, minHeight: 36,
  },
  colCheck: { width: 28, alignItems: 'center' },
  setRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 46,
    paddingHorizontal: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator,
  },
  // The set number as a button: a tile like the value cells.
  setButton: {
    width: SET_COL_WIDTH, minHeight: 32, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.bgTertiary, borderRadius: radius.sm,
  },
  setNumber: { color: colors.textSecondary, fontSize: font.md, fontWeight: fontWeight.semibold },
  setBadge: { color: colors.orangeText, fontSize: font.md, fontWeight: fontWeight.bold },
  recordPill: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.xxs, minHeight: 22, paddingHorizontal: spacing.sm,
    borderRadius: radius.full, backgroundColor: colors.accentSubtle,
  },
  prevMark: { color: colors.orangeText, fontSize: font.sm, fontWeight: fontWeight.bold },
  prevText: { color: colors.textTertiary, fontSize: font.md, fontVariant: ['tabular-nums'] },
  valuePlanned: { color: colors.textTertiary },
  check: {
    width: 24, height: 24, borderRadius: 8, borderWidth: 1.5, borderColor: colors.controlBorder,
    alignItems: 'center', justifyContent: 'center',
  },
  checkDone: { backgroundColor: colors.done, borderColor: colors.done },
  kindLabel: {
    color: colors.textSecondary, fontSize: font.xs, fontWeight: fontWeight.semibold,
    textTransform: 'uppercase', letterSpacing: 0.8,
    paddingHorizontal: spacing.md, paddingTop: spacing.smd, paddingBottom: spacing.xsm,
  },
  kindRow: {
    flexDirection: 'row', alignItems: 'flex-start', gap: spacing.smd,
    paddingHorizontal: spacing.md, paddingVertical: spacing.smd,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator,
  },
  kindText: { flex: 1 },
  kindName: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.semibold },
  kindHelp: { color: colors.textSecondary, fontSize: font.sm, marginTop: spacing.xxs },
  kindPlates: { paddingHorizontal: spacing.md, paddingVertical: spacing.smd, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
  // Lines up under the "Previous" column, past the set number's column.
  nextPlates: { paddingLeft: spacing.md + SET_COL_WIDTH + spacing.sm, paddingRight: spacing.md, paddingBottom: spacing.smd },
  setFace: { backgroundColor: colors.bgSecondary },
  deletePanel: { width: 88, alignSelf: 'stretch', backgroundColor: colors.redFill, alignItems: 'center', justifyContent: 'center', gap: spacing.xxs },
  deleteText: { color: colors.onFill, fontSize: font.sm, fontWeight: fontWeight.semibold },
  adds: {
    flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, padding: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator,
  },
  groupLabel: {
    color: colors.textSecondary, fontSize: font.xs, fontWeight: fontWeight.semibold, textTransform: 'uppercase',
    letterSpacing: 0.8, marginTop: spacing.lg, marginBottom: spacing.sm, marginHorizontal: spacing.xs,
  },
  addExercise: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md },
  footer: {
    backgroundColor: colors.bgSecondary, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator,
    paddingHorizontal: spacing.md, paddingTop: spacing.smd,
  },
  // The shadow is on this wrapper because the strip clips its progress bar with overflow hidden, which clips a shadow too.
  restFloat: { position: 'absolute', left: spacing.smd, right: spacing.smd, ...shadow.fab },
  restStrip: { backgroundColor: colors.bgSecondary, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.separator, overflow: 'hidden' },
  restBody: { flexDirection: 'row', alignItems: 'center', gap: spacing.smd, paddingLeft: spacing.md, paddingRight: spacing.sm, paddingTop: spacing.sm, paddingBottom: spacing.smd },
  restText: { flex: 1, minWidth: 0 },
  restLabel: { color: colors.textSecondary, fontSize: font.xs },
  // A hero number, read from a bench at arm's length: a literal size, which
  // the scale isn't for (see the font scale note in CLAUDE.md).
  restTime: { color: colors.text, fontSize: 28, fontWeight: fontWeight.bold, fontVariant: ['tabular-nums'] },
  // Once the rest ends the whole strip fills with the finished gold, so it
  // reads as a different state from across a bench, not a recolored number.
  restStripOver: { backgroundColor: colors.done },
  restOnDone: { color: colors.onDone },
  restBar: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  restButtons: { flexDirection: 'row', gap: spacing.xsm },
  restButton: { minWidth: 48, justifyContent: 'center', minHeight: 44 },
  summaryTitle: { color: colors.text, fontSize: font.xxl, fontWeight: fontWeight.bold, marginTop: spacing.xs, marginHorizontal: spacing.xs },
  stats: { marginTop: spacing.smd },
  summaryRow: { paddingHorizontal: spacing.md, paddingVertical: spacing.smd },
  rowSep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
  summaryName: { color: colors.text, fontSize: font.md },
  summaryMeta: { color: colors.textSecondary, fontSize: font.sm, marginTop: spacing.xxs },
  kv: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  kvLabel: { color: colors.text, fontSize: font.md },
  notesLabel: { color: colors.text, fontSize: font.md, paddingHorizontal: spacing.md, paddingTop: spacing.smd },
  notesInput: { color: colors.text, fontSize: font.md, paddingHorizontal: spacing.md, paddingTop: spacing.xs, paddingBottom: spacing.md, minHeight: 120, textAlignVertical: 'top' },
  consequence: { color: colors.textSecondary, fontSize: font.sm, marginTop: spacing.smd, marginHorizontal: spacing.xs },
  footRow: { flexDirection: 'row', gap: spacing.sm },
  footButton: { flex: 1, flexDirection: 'row', gap: spacing.xs, alignItems: 'center', justifyContent: 'center', minHeight: 48, borderRadius: radius.md },
  footSecondary: { backgroundColor: colors.bgTertiary },
  footSecondaryText: { color: colors.accentText, fontSize: font.md, fontWeight: fontWeight.semibold },
  footPrimary: { backgroundColor: colors.accentFill },
  footPrimaryText: { color: colors.onAccent, fontSize: font.md, fontWeight: fontWeight.semibold },
  footDanger: { backgroundColor: colors.bgTertiary },
  footDangerText: { color: colors.redText, fontSize: font.md, fontWeight: fontWeight.semibold },
});
