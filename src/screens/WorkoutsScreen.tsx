// The Workouts area: an overview (next workout, this week, records), history (with Health's workouts mixed in), routines,
// programs and the exercise library (see the file note under the imports and
// docs/arch/workouts.md). One component of ~800 lines, so grep a landmark:
//
//   ==== <name> ====        the section banners through the logic half
//   makeStyles              styles, at the bottom
import React, { useCallback, useMemo, useState } from 'react';
import { Alert, FlatList, StyleSheet, Text, TouchableOpacity, View, type GestureResponderEvent } from 'react-native';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { format } from 'date-fns/format';
import type { WorkoutProgram, WorkoutRoutine, WorkoutSession } from '../types';
import { FactLines } from '../components/FactLines';
import { ScreenHeader } from '../components/ScreenHeader';
import { EmptyState } from '../components/EmptyState';
import { SearchField } from '../components/SearchField';
import { ExerciseFilterBar, useExerciseFilters } from '../components/ExerciseFilterBar';
import { SegmentedControl } from '../components/SegmentedControl';
import { useFilterField } from '../hooks/useFilterField';
import { useKeyboardInsetScroll } from '../hooks/useKeyboardInsetScroll';
import { usePullToSearch } from '../hooks/usePullToSearch';
import { useSheetSubject } from '../hooks/useSheetSubject';
import { useWorkoutStore } from '../store/useWorkoutStore';
import { useWorkoutModeStore } from '../store/useWorkoutModeStore';
import { startWorkout as startWorkoutNow, type StartWorkoutInput } from '../utils/startWorkout';
import { InlineAction } from '../components/InlineAction';
import { Fab, useFabClearance } from '../components/Fab';
import { RoutineEditorSheet } from '../components/RoutineEditorSheet';
import { GroupNameSheet } from '../components/GroupNameSheet';
import { ReorderableList } from '../components/ReorderableList';
import { RoutineSwipeRow } from '../components/RoutineSwipeRow';
import { SectionCardRow } from '../components/SectionCard';
import { SectionHeading } from '../components/SectionHeading';
import { ProgramEditorSheet } from '../components/ProgramEditorSheet';
import { ProgramLibrarySheet } from '../components/ProgramLibrarySheet';
import { EmptyNote } from '../components/EmptyNote';
import { HelpText } from '../components/HelpText';
import { ExerciseDetailSheet } from '../components/ExerciseDetailSheet';
import { WorkoutOverview } from '../components/WorkoutOverview';
import { WorkoutDetailSheet } from '../components/WorkoutDetailSheet';
import { LazySheet } from '../components/LazySheet';
import { SheetFlow } from '../components/SheetFlow';
import { ActionMenu } from '../components/ActionMenu';
import type { CardAnchor } from '../components/CardSheet';
import { CsvExportSheet } from '../components/CsvExportSheet';
import { WorkoutImportSheet } from '../components/WorkoutImportSheet';
import type { ImportedSession } from '../utils/workoutCsv';
import { LogPastWorkoutSheet } from '../components/LogPastWorkoutSheet';
import { GymsSheet } from '../components/GymsSheet';
import { useSettingsStore } from '../store/useSettingsStore';
import { pickBackupFile } from '../utils/backupFile';
import { afterSheetsDismissed } from '../utils/sheetModal';
import {
  parseWorkoutCsv,
  workoutExportCsv,
  workoutExportFileName,
  workoutExportSummary,
  type ExportedWorkout,
} from '../utils/workoutCsv';
import { dayKeyOf } from '../utils/dateUtils';
import { PageColors, useCardColors, useColors } from '../theme/ThemeContext';
import { border, font, fontWeight, iconSize, interaction, lineHeight, radius, sectionCard, spacing, type Colors } from '../theme';
import { rowMeta, rowTitle } from '../theme/textStyles';
import { haptics } from '../utils/haptics';
import { openHealthApp } from '../utils/healthBridge';
import { BUTTON_LABEL } from '../copy/shared';
import { catalogExercise, exerciseFacts, searchExercises, type CatalogExercise } from '../utils/exerciseCatalog';
import { routineFacts } from '../utils/workoutRoutine';
import { placementsFromList, routineSections, type FlatRoutineRow } from '../utils/routineGroups';
import { cardEdgesByKey, MIDDLE_ROW, rowEdges } from '../utils/sectionCards';
import { routineGroupColorOf } from '../utils/sectionColor';
import { confirmDelete } from '../utils/confirmDelete';
import { animateLayout } from '../utils/layoutAnimation';
import { useGymStore } from '../store/useGymStore';
import { describeRoutineFit, routineFit, startingGymId } from '../utils/gyms';
import { GymLine } from '../components/GymWorkoutParts';
import { currentProgram, programFacts, isRunnableProgram, nextCycleStart, programProgress } from '../utils/workoutProgram';
import { trainingMaxRaises } from '../utils/workoutProgression';
import { formatWeightNumber } from '../utils/workoutData';
import { withThousands } from '../utils/workoutRecordText';
import { kgToUnit, type WeightUnit } from '../utils/weightLog';
import { formatTimeOfDay } from '../utils/dateUtils';
import { sessionMinutes } from '../utils/workoutSession';
import { useHealthWorkoutHistory } from '../hooks/useHealthWorkoutHistory';
import {
  healthWorkoutFacts,
  healthWorkoutSource,
  healthWorkoutTitle,
  interleaveHistory,
  type WorkoutHistoryRow,
} from '../utils/workoutHistory';
import { HoverTouchable } from '../components/HoverTouchable';

/**
 * The Workouts area opens on an Overview (`WorkoutOverview`): the next workout to start, this week, and the
 * weekly bars, muscles and records Stats draws. It then holds the workouts logged so far, the routines to start one
 * from, and the exercise library. See docs/arch/workouts.md; the routine list
 * and the in-progress card are mocked in the phase 2 PR.
 *
 * A workout in progress shows above every view as a card with Resume, since
 * workout mode can be closed without ending it and this is the way back. A
 * routine starts with one tap on its row's Start; tapping the row edits it.
 * A program's card starts its next routine (derived from its sessions,
 * `programProgress`) and, when a percentage program has just finished a
 * cycle, offers the raised training maxes for the next one: a proposal shown
 * in full, written only on the tap.
 *
 * The library search matches a name, a muscle or the equipment ("dumbbell
 * chest"). Tapping an exercise opens its page (`ExerciseDetailSheet`): the
 * chart, the personal records and every session that did it. Behind its own switch (`workoutsEnabled`, off by default), with
 * a menu row of its own after Groceries & meals (it was a Health hub pill until it outgrew the logs there).
 *
 * Tapping a finished workout in History opens its page (`WorkoutDetailSheet`):
 * its times, records, sets, effort and notes, and the way to delete it. The
 * one still in progress opens workout mode instead, as Resume does.
 *
 * The History view also lists workouts other apps recorded in Health, between
 * the sessions by date and marked "From Health" with the app that recorded
 * them (`useHealthWorkoutHistory`, `workoutHistory.ts`). They are read for the
 * window the list shows and never stored or counted: the header's count is
 * the app's own workouts, and records, Stats and the mood contrast never see
 * them. An empty read adds nothing, not a prompt to connect Health, since a
 * refused read and no workouts look the same.
 */

interface RoutineHeaderItem { kind: 'header'; key: string; name: string; count: number; open: boolean }
interface RoutineArchivedHeaderItem { kind: 'archivedHeader'; key: string; count: number; open: boolean }
/** The New routine button an empty group shows. */
interface RoutineEmptyItem { kind: 'empty'; key: string; group: string }
/** `first` is the top row of its group, which has no hairline over it. */
interface RoutineRowItem { kind: 'routine'; key: string; routine: WorkoutRoutine }
type RoutineListItem = RoutineHeaderItem | RoutineArchivedHeaderItem | RoutineEmptyItem | RoutineRowItem;

type View_ = 'overview' | 'history' | 'routines' | 'programs' | 'exercises';

const VIEW_OPTIONS = [
  { value: 'overview' as const, label: 'Overview' },
  { value: 'history' as const, label: 'History' },
  { value: 'routines' as const, label: 'Routines' },
  { value: 'programs' as const, label: 'Programs' },
  { value: 'exercises' as const, label: 'Exercises' },
];


/** One figure on a History row: "55" beside "min". A row in progress has only the words. */
interface SessionStat { value: string | null; unit: string }

/**
 * What a History row says about a session: its date, and its figures (minutes,
 * sets, volume) drawn apart from it. The set count is every set row the session
 * has (`setCounts`), the minutes are `sessionMinutes`, and the volume is
 * `liftVolumeKg`: the workout page's tiles read the same, so the row and the
 * page agree. A session with no weighted sets reads 0, so every row has the same three figures; the estimated bodyweight volume
 * (`bodyweightVolumeKg`) is a fourth, shown only on a session that has one.
 */
function sessionFigures(
  session: WorkoutSession,
  sets: number,
  volumeKg: number | undefined,
  bodyweightVolumeKg: number | undefined,
  unit: WeightUnit,
): { date: string; stats: SessionStat[] } {
  const stats: SessionStat[] = [];
  if (session.endedAt === null) {
    stats.push({ value: null, unit: 'In progress' });
  } else {
    const minutes = sessionMinutes(session);
    if (minutes > 0) stats.push({ value: String(minutes), unit: 'min' });
  }
  stats.push({ value: String(sets), unit: sets === 1 ? 'set' : 'sets' });
  stats.push({ value: withThousands(kgToUnit(volumeKg ?? 0, unit)), unit });
  // An estimate, kept as its own figure and only when the workout has one.
  if (bodyweightVolumeKg) stats.push({ value: withThousands(kgToUnit(bodyweightVolumeKg, unit)), unit: `${unit} bodyweight` });
  return { date: format(new Date(session.startedAt), 'EEE, MMM d'), stats };
}

/** The figures as one spoken line: "Tue, Oct 14, 52 min, 17 sets, 8,200 lb". */
const figuresLabel = (date: string, stats: SessionStat[]) =>
  [date, ...stats.map(s => (s.value === null ? s.unit : `${s.value} ${s.unit}`))].join(', ');

export function WorkoutsScreen() {
  // ==== environment ====
  const pullSearch = usePullToSearch();
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const fabClearance = useFabClearance();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const cardColors = useCardColors();
  const cardStyles = useMemo(() => makeCardStyles(cardColors), [cardColors]);

  // ==== store reads and the gym you are at ====
  const sessions = useWorkoutStore(s => s.sessions);
  const setCounts = useWorkoutStore(s => s.setCounts);
  const volumeKgBySession = useWorkoutStore(s => s.volumeKgBySession);
  const bodyweightVolumeKgBySession = useWorkoutStore(s => s.bodyweightVolumeKgBySession);
  const exercises = useWorkoutStore(s => s.exercises);
  const routines = useWorkoutStore(s => s.routines);
  const routineGroups = useWorkoutStore(s => s.routineGroups);
  const programs = useWorkoutStore(s => s.programs);
  const live = useWorkoutStore(s => s.sessions.find(x => x.endedAt === null) ?? null);
  const liveSets = useWorkoutStore(s => (live ? s.setsBySession[live.id] : undefined));
  // The gym a workout would start at, so a routine that needs what it lacks says so before Start.
  // `pickedGym` is the person's choice from the gym line (null is "no gym", undefined is no pick). It
  // holds for the next workout started from this screen, then the default or last-used gym applies again.
  const gyms = useGymStore(s => s.gyms);
  const defaultGymId = useSettingsStore(s => s.defaultGymId);
  const [pickedGym, setPickedGym] = useState<string | null | undefined>(undefined);
  const [gymPickerOpen, setGymPickerOpen] = useState(false);
  // A picked gym that was archived or deleted since reads as no pick.
  const pick = useMemo(
    () => (pickedGym && !gyms.some(g => g.id === pickedGym && !g.archived) ? undefined : pickedGym),
    [pickedGym, gyms],
  );
  const fitGym = useMemo(() => {
    const id = pick !== undefined ? pick : startingGymId(defaultGymId, gyms, sessions);
    return gyms.find(g => g.id === id) ?? null;
  }, [pick, defaultGymId, gyms, sessions]);
  const startWorkout = useCallback((input: StartWorkoutInput = {}) => {
    const result = startWorkoutNow(pick === undefined ? input : { ...input, gymId: pick });
    if (result === 'started') setPickedGym(undefined);
  }, [pick]);
  // ==== local state (editors, group sheet, row menus, folds) ====
  // Which routine the editor is on (null for a new one), kept through the
  // close so the sheet doesn't retitle itself while it slides away.
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorRoutineId, setEditorRoutineId] = useState<string | null>(null);
  // A past workout described in words, reviewed in the import sheet in place of a file.
  const [describedWorkout, setDescribedWorkout] = useState<ImportedSession | null>(null);
  // The same for the program editor, and the library it can be opened from.
  const [programEditorOpen, setProgramEditorOpen] = useState(false);
  const [editorProgramId, setEditorProgramId] = useState<string | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  // The group sheet: a routine to move, or null for "New group". The id is kept
  // through the close so the sheet doesn't switch modes while it slides away.
  const [groupSheetOpen, setGroupSheetOpen] = useState(false);
  const [groupSheetRenaming, setGroupSheetRenaming] = useState<string | null>(null);
  // The "•••" menus: one on a group's heading, one on a routine row (iPhone Mirroring only).
  const [headerMenu, setHeaderMenu] = useState<{ name: string; anchor: CardAnchor } | null>(null);
  const [rowMenu, setRowMenu] = useState<{ routine: WorkoutRoutine; anchor: CardAnchor } | null>(null);
  const [editorNewInGroup, setEditorNewInGroup] = useState<string | null>(null);
  const mirroringMode = useSettingsStore(s => s.mirroringMode);
  // Headings the person has folded, by name, and whether Archived is open.
  // Session only: a fold is a view, not data. Archived starts shut.
  const [foldedGroups, setFoldedGroups] = useState<string[]>([]);
  const [archivedOpen, setArchivedOpen] = useState(false);

  // ==== local state (header menu, import, export, gyms, log past) ====
  // The menu off the header's "…", the file picked to import (kept through the
  // sheet's close so it doesn't empty while it slides away) and the export sheet.
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<CardAnchor | null>(null);
  const [importText, setImportText] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [gymsOpen, setGymsOpen] = useState(false);
  const [logPastOpen, setLogPastOpen] = useState(false);
  const workoutUnit = useSettingsStore(s => s.workoutUnit);
  const loadSets = useWorkoutStore(s => s.loadSets);

  // ==== the view, and searching the library ====
  const [view, setView] = useState<View_>('overview');
  // Only the library has a field, so only its list listens for the keyboard.
  const keyboardScroll = useKeyboardInsetScroll<FlatList>({
    refreshing: pullSearch.pulling,
    listMounted: view === 'exercises',
  });
  // The exercise whose page is open, kept through the close so the sheet
  // doesn't retitle itself while it slides away.
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const search = useFilterField();
  const filter = useExerciseFilters();
  const found = useMemo(() => searchExercises(exercises, search.query, filter.filters), [exercises, search.query, filter.filters]);
  const results = useMemo(() => found.map(r => r.exercise), [found]);
  // Which results the search reached by another name, so their row can say so.
  const viaOtherName = useMemo(() => new Map(found.flatMap(r => (r.viaOtherName ? [[r.exercise.id, r.viaOtherName] as const] : []))), [found]);

  const openExercise = useCallback((id: string) => {
    haptics.tap();
    setDetailId(id);
    setDetailOpen(true);
  }, []);

  // ==== history ====
  // The workout whose page is open. Its sets are read before the page opens,
  // so it never draws a frame without them.
  const [openSessionId, setOpenSessionId] = useState<string | null>(null);
  const shownSessionId = useSheetSubject(openSessionId);
  const openSession = useCallback((session: WorkoutSession) => {
    haptics.tap();
    if (session.endedAt === null) {
      useWorkoutModeStore.getState().show();
      return;
    }
    useWorkoutStore.getState().loadSets(session.id);
    setOpenSessionId(session.id);
  }, []);

  const health = useHealthWorkoutHistory(sessions, view === 'history');
  // The Overview's Recent card: the newest finished workouts, drawn as History draws them.
  const recentSessions = useMemo(() => sessions.filter(x => x.endedAt !== null).slice(0, 3), [sessions]);
  const historyRows = useMemo(
    () => interleaveHistory(sessions, health.workouts, health.windowStart),
    [sessions, health.workouts, health.windowStart],
  );

  const historyRow = useCallback((item: WorkoutHistoryRow) => {
    if (item.kind === 'session') {
      const { date, stats } = sessionFigures(item.session, setCounts[item.session.id] ?? 0, volumeKgBySession[item.session.id], bodyweightVolumeKgBySession[item.session.id], workoutUnit);
      const line = figuresLabel(date, stats);
      return (
        <TouchableOpacity
          style={[cardStyles.row, cardStyles.inline]}
          activeOpacity={interaction.activeOpacity}
          onPress={() => openSession(item.session)}
          accessibilityRole="button"
          accessibilityLabel={`${item.session.title}, ${line}`}
          accessibilityHint={item.session.endedAt === null ? 'Opens the workout in progress' : 'Opens its times, records and sets'}
        >
          <View style={cardStyles.flex}>
            <Text style={cardStyles.title}>{item.session.title}</Text>
            <Text style={cardStyles.detail}>{date}</Text>
            <View style={cardStyles.statRow}>
              {stats.map(stat => (
                <Text key={stat.unit} style={cardStyles.statUnit}>
                  {stat.value !== null && <Text style={cardStyles.statValue}>{`${stat.value} `}</Text>}
                  {stat.unit}
                </Text>
              ))}
            </View>
          </View>
          <Ionicons name="chevron-forward" size={iconSize.sm} color={colors.textTertiary} />
        </TouchableOpacity>
      );
    }
    // A reading, not an entry: it names the app that recorded it and what kind
    // of workout it says it was. Its tap opens the Health app: Apple publishes
    // no link to a single workout, so that is as close as a row can get.
    const source = healthWorkoutSource(item.workout);
    const title = healthWorkoutTitle(item.workout);
    const facts = healthWorkoutFacts(item.workout);
    return (
      <TouchableOpacity
        style={[cardStyles.row, cardStyles.inline]}
        activeOpacity={interaction.activeOpacity}
        onPress={() => { haptics.tap(); void openHealthApp(); }}
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${facts.join(', ')}. ${source}`}
        accessibilityHint="Opens the Health app"
      >
        <View style={cardStyles.flex}>
          <View style={cardStyles.healthTagRow}>
            <Ionicons name="heart" size={iconSize.xs} color={colors.textSecondary} />
            <Text style={cardStyles.healthTag} numberOfLines={1}>{source}</Text>
          </View>
          <Text style={cardStyles.title}>{title}</Text>
          <FactLines style={cardStyles.detail} facts={facts} />
        </View>
        <Ionicons name="open-outline" size={iconSize.sm} color={colors.textTertiary} />
      </TouchableOpacity>
    );
  }, [cardStyles, setCounts, volumeKgBySession, bodyweightVolumeKgBySession, workoutUnit, colors, openSession]);
  const renderHistoryRow = useCallback(({ item, index }: { item: WorkoutHistoryRow; index: number }) => (
    <SectionCardRow {...rowEdges(index, historyRows.length, false)} lineInset={spacing.md}>{historyRow(item)}</SectionCardRow>
  ), [historyRow, historyRows.length]);

  // ==== exercise rows ====
  const renderExercise = useCallback(({ item, index }: { item: CatalogExercise; index: number }) => (
    <SectionCardRow {...rowEdges(index, results.length, false)} lineInset={spacing.md}>
    <TouchableOpacity
      style={[cardStyles.row, cardStyles.inline]}
      activeOpacity={interaction.activeOpacity}
      onPress={() => openExercise(item.id)}
      accessibilityRole="button"
      accessibilityLabel={`${item.name}. ${exerciseFacts(item).join(', ')}`}
      accessibilityHint="Opens its history and records"
    >
      <View style={cardStyles.flex}>
        <Text style={cardStyles.title}>{item.name}</Text>
        <FactLines style={cardStyles.detail} numberOfLines={2} facts={exerciseFacts(item, viaOtherName.get(item.id))} />
      </View>
      <Ionicons name="chevron-forward" size={iconSize.sm} color={colors.textTertiary} />
    </TouchableOpacity>
    </SectionCardRow>
  ), [cardStyles, colors, openExercise, viaOtherName, results.length]);

  // Clears the start button floating in the corner, so the last row can scroll out from under it.
  const listBottom = { paddingBottom: tabBarHeight + fabClearance };

  // ==== routine and group actions ====
  const openEditor = useCallback((routineId: string | null, newInGroup: string | null = null) => {
    haptics.tap();
    setEditorRoutineId(routineId);
    setEditorNewInGroup(newInGroup);
    setEditorOpen(true);
  }, []);

  // The past-workout sheet hands to the review inside one `SheetFlow`, so the
  // two flags flip in the same commit and neither handler waits on the other.
  const openDescribedWorkout = useCallback((session: ImportedSession) => {
    setImportText('');
    setDescribedWorkout(session);
    setLogPastOpen(false);
    setImportOpen(true);
  }, []);

  const openGroupSheet = useCallback((renaming: string | null) => {
    haptics.tap();
    setGroupSheetRenaming(renaming);
    setGroupSheetOpen(true);
  }, []);

  const deleteGroup = useCallback((name: string, count: number) => {
    confirmDelete({
      title: 'Delete this group?',
      message: count > 0
        ? `The ${count === 1 ? 'routine in it stays' : `${count} routines in it stay`}, with no group.`
        : 'It has no routines in it.',
      onConfirm: () => {
        useWorkoutStore.getState().deleteRoutineGroup(name);
        haptics.success();
      },
    });
  }, []);

  const archiveRoutine = useCallback((routine: WorkoutRoutine) => {
    useWorkoutStore.getState().updateRoutine(routine.id, { archived: !routine.archived });
    haptics.success();
  }, []);

  const deleteRoutine = useCallback((routine: WorkoutRoutine) => {
    confirmDelete({
      title: 'Delete this routine?',
      message: 'Workouts already logged from it stay in your history. Tasks linked to it stop offering it.',
      onConfirm: () => {
        useWorkoutStore.getState().deleteRoutine(routine.id);
        haptics.success();
      },
    });
  }, []);

  // ==== the routine list ====
  const sections = useMemo(() => routineSections(routines, routineGroups), [routines, routineGroups]);
  const routineItems = useMemo<RoutineListItem[]>(() => {
    const out: RoutineListItem[] = sections.ungrouped.map(routine => ({ kind: 'routine', key: routine.id, routine }));
    for (const g of sections.groups) {
      const folded = foldedGroups.includes(g.name);
      out.push({ kind: 'header', key: `group:${g.name}`, name: g.name, count: g.routines.length, open: !folded });
      if (folded) continue;
      if (g.routines.length === 0) out.push({ kind: 'empty', key: `empty:${g.name}`, group: g.name });
      g.routines.forEach(routine => out.push({ kind: 'routine', key: routine.id, routine }));
    }
    return out;
  }, [sections, foldedGroups]);

  // Archived sits under the buttons, outside the draggable list: it is rarely
  // opened and its rows are never dragged.
  const archivedItems = useMemo<RoutineListItem[]>(() => {
    if (sections.archived.length === 0) return [];
    const out: RoutineListItem[] = [
      { kind: 'archivedHeader', key: 'archived', count: sections.archived.length, open: archivedOpen },
    ];
    if (archivedOpen) sections.archived.forEach(routine => out.push({ kind: 'routine', key: routine.id, routine }));
    return out;
  }, [sections.archived, archivedOpen]);

  const toggleHeader = useCallback((item: RoutineHeaderItem | RoutineArchivedHeaderItem) => {
    haptics.tap();
    animateLayout();
    if (item.kind === 'archivedHeader') setArchivedOpen(o => !o);
    else setFoldedGroups(f => (f.includes(item.name) ? f.filter(n => n !== item.name) : [...f, item.name]));
  }, []);

  // A drop: each live routine takes the group of the nearest heading above it.
  // Archived rows sit under their own heading and are never dragged.
  const commitArrangement = useCallback((next: RoutineListItem[]) => {
    const flat: FlatRoutineRow[] = next.map(item => (
      item.kind === 'header' ? { kind: 'header', name: item.name }
        : item.kind === 'routine' && !item.routine.archived ? { kind: 'routine', id: item.routine.id }
        : { kind: 'other' }
    ));
    useWorkoutStore.getState().arrangeRoutines(placementsFromList(flat));
  }, []);

  const fitLine = useCallback(
    (routine: WorkoutRoutine) => (fitGym ? describeRoutineFit(routineFit(fitGym, routine, exercises), fitGym.name) : null),
    [fitGym, exercises],
  );

  const renderRoutine = useCallback(({ item: entry, drag }: { item: RoutineListItem; drag: () => void }) => {
    if (entry.kind === 'header' || entry.kind === 'archivedHeader') {
      const name = entry.kind === 'header' ? entry.name : 'Archived';
      const tone = entry.kind === 'header' ? routineGroupColorOf(entry.name) : 'gray';
      return (
        <SectionHeading
          title={name}
          tone={tone}
          alone={!entry.open}
          count={entry.count}
          collapsed={!entry.open}
          onPress={() => toggleHeader(entry)}
          accessibilityLabel={`${name}, ${entry.count} ${entry.count === 1 ? 'routine' : 'routines'}`}
          right={entry.kind === 'header' ? (
            <HoverTouchable
              hitSlop={8}
              activeOpacity={interaction.activeOpacity}
              onPress={e => {
                haptics.tap();
                setHeaderMenu({ name: entry.name, anchor: { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY } });
              }}
              accessibilityRole="button"
              accessibilityLabel={`${name} group options`}
              style={styles.groupMenu}
            >
              <Ionicons name="ellipsis-horizontal" size={iconSize.md} color={colors.sections[tone].ink} />
            </HoverTouchable>
          ) : undefined}
        />
      );
    }
    if (entry.kind === 'empty') {
      return (
        <View style={cardStyles.emptyGroup}>
          <InlineAction
            icon="add"
            label="New routine"
            surface="page"
            onPress={() => openEditor(null, entry.group)}
            accessibilityLabel={`Add a new routine to ${entry.group}`}
          />
        </View>
      );
    }
    const item = entry.routine;
    return (
      <RoutineSwipeRow
        name={item.name}
        archived={item.archived}
        onArchive={() => archiveRoutine(item)}
        onDelete={() => deleteRoutine(item)}
      >
        <TouchableOpacity
          style={[cardStyles.row, cardStyles.inline, item.archived && cardStyles.archivedRow]}
          activeOpacity={interaction.activeOpacity}
          onPress={() => openEditor(item.id)}
          onLongPress={item.archived ? undefined : drag}
          delayLongPress={interaction.delayLongPress}
          accessibilityRole="button"
          accessibilityLabel={`Edit ${item.name}`}
        >
          <View style={cardStyles.flex}>
            <Text style={cardStyles.title}>{item.name}</Text>
            <FactLines
              style={cardStyles.detail}
              numberOfLines={2}
              facts={routineFacts(item.items, id => catalogExercise(exercises, id)?.primaryMuscles ?? [])}
            />
            {!item.archived && !!fitLine(item) && <Text style={cardStyles.fitDetail}>{fitLine(item)}</Text>}
          </View>
          {item.archived ? (
            <InlineAction
              label="Restore"
              variant="neutral"
              surface="page"
              onPress={() => archiveRoutine(item)}
              accessibilityLabel={`Restore ${item.name}`}
            />
          ) : (
            <InlineAction
              label="Start"
              surface="page"
              onPress={() => startWorkout({ routineId: item.id })}
              accessibilityLabel={`Start a workout from ${item.name}`}
            />
          )}
          {mirroringMode && (
            <HoverTouchable
              activeOpacity={interaction.activeOpacity}
              hitSlop={8}
              style={cardStyles.rowMenuButton}
              onPress={e => {
                haptics.tap();
                setRowMenu({ routine: item, anchor: { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY } });
              }}
              accessibilityRole="button"
              accessibilityLabel={`More options for ${item.name}`}
            >
              <Ionicons name="ellipsis-horizontal" size={iconSize.sm} color={colors.textSecondary} />
            </HoverTouchable>
          )}
        </TouchableOpacity>
      </RoutineSwipeRow>
    );
  }, [styles, colors, exercises, openEditor, startWorkout, fitLine, toggleHeader, archiveRoutine, deleteRoutine, mirroringMode]);

  // Two lists, each with cards of its own: Archived is outside the one that is dragged.
  const routineEdges = useMemo(() => {
    const edgesOf = (items: RoutineListItem[]) => cardEdgesByKey(
      items,
      item => item.key,
      item => (item.kind === 'header' || item.kind === 'archivedHeader' ? 'heading' : 'row'),
    );
    return new Map([...edgesOf(routineItems), ...edgesOf(archivedItems)]);
  }, [routineItems, archivedItems]);

  const renderRoutineItem = ({ item, drag, isActive }: { item: RoutineListItem; drag: () => void; isActive: boolean }) => {
    if (item.kind === 'header' || item.kind === 'archivedHeader') return renderRoutine({ item, drag });
    return (
      <SectionCardRow {...(routineEdges.get(item.key) ?? MIDDLE_ROW)} lifted={isActive} lineInset={spacing.md}>
        {renderRoutine({ item, drag })}
      </SectionCardRow>
    );
  };

  // ==== programs ====
  const openProgram = useCallback((programId: string | null) => {
    haptics.tap();
    setEditorProgramId(programId);
    setProgramEditorOpen(true);
  }, []);

  const routineName = useCallback((id: string) => routines.find(r => r.id === id)?.name ?? null, [routines]);
  const currentProgramId = useSettingsStore(s => s.currentProgramId);
  const current = useMemo(() => currentProgram(programs, currentProgramId), [programs, currentProgramId]);
  // The current program leads the list. "Current" only means something with
  // more than one to choose between, so a lone program shows no badge.
  const livePrograms = useMemo(() => {
    const live = programs.filter(p => !p.archived);
    return current ? [current, ...live.filter(p => p.id !== current.id)] : live;
  }, [programs, current]);
  const choosesProgram = useMemo(() => programs.filter(isRunnableProgram).length > 1, [programs]);

  // A program with a routine due next: the start button asks which to run
  // rather than assuming an empty workout. With none, it starts one at once.
  const [startMenuOpen, setStartMenuOpen] = useState(false);
  const startChoices = useMemo(() => livePrograms.flatMap(p => {
    const next = programProgress(p, sessions, routines).nextRoutineId;
    const name = next ? routineName(next) : null;
    return name ? [{ program: p, routine: name }] : [];
  }), [livePrograms, sessions, routines, routineName]);

  const renderProgramRow = useCallback(({ item, index }: { item: WorkoutProgram; index: number }) => {
    const progress = programProgress(item, sessions, routines);
    const next = progress.nextRoutineId ? routineName(progress.nextRoutineId) : null;
    // The raised maxes for the next cycle of a percentage program, offered
    // through the first week after one ends; starting the next cycle writes
    // them and counts the weeks again from that week's first workout.
    const raises = progress.cycleDone && item.scheme === 'percent'
      ? trainingMaxRaises(item, id => catalogExercise(exercises, id)?.primaryMuscles ?? [], workoutUnit)
      : [];
    const startNextCycle = () => {
      useWorkoutStore.getState().updateProgram(item.id, {
        trainingMaxes: raises.map(r => ({ exerciseId: r.exerciseId, kg: r.toKg })),
        startedAt: nextCycleStart(progress),
      });
      haptics.success();
    };
    const canMakeCurrent = choosesProgram && current?.id !== item.id && isRunnableProgram(item);
    return (
      <SectionCardRow {...rowEdges(index, livePrograms.length, false)} lineInset={spacing.md}>
      <TouchableOpacity
        style={cardStyles.row}
        activeOpacity={interaction.activeOpacity}
        onPress={() => openProgram(item.id)}
        accessibilityRole="button"
        accessibilityLabel={`Edit ${item.name}`}
      >
        {choosesProgram && current?.id === item.id && <Text style={cardStyles.currentTag}>Current</Text>}
        <Text style={cardStyles.title}>{item.name}</Text>
        <FactLines style={cardStyles.detail} numberOfLines={2} facts={programFacts(item, progress, routineName)} />
        {raises.length > 0 && (
          <View style={cardStyles.notice}>
            <Text style={cardStyles.noticeText}>Raise the training maxes for the next cycle:</Text>
            {raises.map(r => (
              <View key={r.exerciseId} style={cardStyles.noticeLine}>
                <Text style={cardStyles.noticeName}>{catalogExercise(exercises, r.exerciseId)?.name ?? 'Unknown exercise'}</Text>
                <Text style={cardStyles.noticeValue}>
                  {`${formatWeightNumber(r.fromKg, workoutUnit)} → ${formatWeightNumber(r.toKg, workoutUnit)} ${workoutUnit}`}
                </Text>
              </View>
            ))}
          </View>
        )}
        {(next || raises.length > 0 || canMakeCurrent) && (
          <View style={[styles.actions, cardStyles.programActions]}>
            {raises.length > 0 && <InlineAction label="Start again" surface="page" onPress={startNextCycle} />}
            {next && (
              <InlineAction
                icon="play"
                label={`Start ${next}`}
                variant={raises.length > 0 ? 'neutral' : undefined}
                surface="page"
                onPress={() => startWorkout({ programId: item.id })}
                accessibilityLabel={`Start ${next}, the next workout of ${item.name}`}
              />
            )}
            {canMakeCurrent && (
              <InlineAction
                label="Make current"
                variant="neutral"
                surface="page"
                onPress={() => { haptics.tap(); useSettingsStore.getState().setCurrentProgramId(item.id); }}
                accessibilityLabel={`Make ${item.name} the current program`}
              />
            )}
          </View>
        )}
      </TouchableOpacity>
      </SectionCardRow>
    );
  }, [cardStyles, styles, sessions, routines, routineName, exercises, workoutUnit, openProgram, startWorkout, choosesProgram, current, livePrograms.length]);

  const programActions = (
    <View style={styles.listActions}>
      <View style={styles.actions}>
        <InlineAction icon="add" label="New program" surface="page" onPress={() => openProgram(null)} />
        <InlineAction label="From the library" variant="neutral" surface="page" onPress={() => { haptics.tap(); setLibraryOpen(true); }} />
      </View>
      <HelpText style={styles.footHint}>
        A program is routines done in turn. A week is one pass through them, so a week off waits for you.
      </HelpText>
    </View>
  );

  // ==== CSV import and export ====
  // Reads the file before opening the review sheet, so a file that isn't a
  // Strong or Hevy export is told so here, with what to do, rather than as an
  // empty sheet. In demo mode the import writes to the demo database like any
  // other change there, and is thrown away with it.
  const startImport = useCallback(async () => {
    let text: string | null;
    try {
      // Raised from the "…" menu, which is still leaving: iOS refuses to
      // present the picker over it.
      await afterSheetsDismissed();
      text = await pickBackupFile();
    } catch {
      Alert.alert('Couldn’t read the file', 'The file couldn’t be opened. Pick it again, or export it again from the app.');
      return;
    }
    if (text === null) return;
    const result = parseWorkoutCsv(text);
    if (!result.ok) {
      if (result.reason === 'unknown') {
        Alert.alert('Not a Strong or Hevy export', 'In Strong or Hevy, export your workouts as a CSV file, then pick that file here.');
      } else if (result.reason === 'empty') {
        Alert.alert('That file is empty', 'Export your workouts again and pick the new file.');
      } else {
        Alert.alert('No workouts found', 'The file has the right columns but no workouts with sets in them.');
      }
      return;
    }
    setDescribedWorkout(null);
    setImportText(text);
    setImportOpen(true);
  }, []);

  const selectForExport = useCallback((from: string | null): ExportedWorkout[] =>
    sessions
      .filter(s => s.endedAt !== null && (from === null || dayKeyOf(new Date(s.startedAt)) >= from))
      .map(session => ({ session, sets: loadSets(session.id) })),
  [sessions, loadSets]);

  // ==== the live workout card ====
  const liveDone = (liveSets ?? []).filter(x => x.completedAt !== null).length;
  const liveCard = live ? (
    <View style={cardStyles.liveCard}>
      <View>
        <Text style={cardStyles.liveTag}>In progress</Text>
        <Text style={cardStyles.title} numberOfLines={2}>{live.title}</Text>
        <FactLines
          style={cardStyles.detail}
          facts={[
            `${liveDone} of ${(liveSets ?? []).length} sets done`,
            `Started at ${formatTimeOfDay(new Date(live.startedAt))}`,
          ]}
        />
      </View>
      <View style={styles.actions}>
        <InlineAction
          label="Resume"
          onPress={() => { haptics.tap(); useWorkoutModeStore.getState().show(); }}
          accessibilityLabel={`Resume ${live.title}`}
        />
      </View>
    </View>
  ) : null;

  const routineActions = (
    <PageColors>
      <View style={[styles.actions, styles.listActions]}>
        <InlineAction icon="add" label="New routine" surface="page" onPress={() => openEditor(null)} />
        <InlineAction icon="folder-open-outline" label="New group" variant="neutral" surface="page" onPress={() => openGroupSheet(null)} />
      </View>
      {archivedItems.map(entry => (
        <React.Fragment key={entry.key}>{renderRoutineItem({ item: entry, drag: () => {}, isActive: false })}</React.Fragment>
      ))}
    </PageColors>
  );

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <ScreenHeader
        title="Workouts"
        subtitle={sessions.length > 0 ? `${sessions.length} ${sessions.length === 1 ? 'workout' : 'workouts'}` : undefined}
        actions={[{
          icon: 'ellipsis-horizontal' as const,
          onPress: (e: GestureResponderEvent) => {
            haptics.tap();
            setMenuAnchor({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });
            setMenuOpen(true);
          },
          accessibilityLabel: 'More workout options',
        }]}
      />
      <PageColors>
      <View style={styles.segments}>
        <SegmentedControl
          options={VIEW_OPTIONS}
          value={view}
          onChange={setView}
          label="Show"
          surface="page"
        />
      </View>

      {gyms.some(g => !g.archived) && (
        <View style={styles.gymLine}>
          <GymLine name={fitGym?.name ?? null} onChoose={() => setGymPickerOpen(true)} />
        </View>
      )}

      {liveCard}

      {view === 'programs' ? (
        <FlatList
          data={livePrograms}
          keyExtractor={p => p.id}
          renderItem={renderProgramRow}
          refreshControl={pullSearch.refreshControl}
          contentContainerStyle={listBottom}
          ListHeaderComponent={livePrograms.length === 0 ? (
            <EmptyNote icon="calendar-outline" style={styles.emptyNote}>
              No programs yet. Add one from the library, or make your own from your routines.
            </EmptyNote>
          ) : null}
          ListFooterComponent={programActions}
          showsVerticalScrollIndicator={false}
        />
      ) : view === 'routines' ? (
        routines.length === 0 && routineGroups.length === 0 ? (
          <EmptyState
            icon="list-outline"
            title="No routines yet"
            subtitle="A routine is a list of exercises with the sets you plan for each. Start a workout from it with one tap."
            actionLabel="New routine"
            onAction={() => openEditor(null)}
            bottomOffset={tabBarHeight}
          />
        ) : (
          <ReorderableList
            data={routineItems}
            keyExtractor={r => r.key}
            renderItem={renderRoutineItem}
            onReorder={commitArrangement}
            placeholderStyle={styles.dropSlot}
            refreshControl={pullSearch.refreshControl}
            contentContainerStyle={listBottom}
            ListFooterComponent={routineActions}
          />
        )
      ) : view === 'overview' ? (
        sessions.length === 0 && routines.length === 0 ? (
          <EmptyState
            icon="barbell-outline"
            title="No workouts yet"
            subtitle="Your week, records and next workout show here. Start one from a routine, or start an empty one and add exercises as you go."
            actionLabel={live ? undefined : 'Start a workout'}
            onAction={live ? undefined : () => startWorkout()}
            bottomOffset={tabBarHeight}
          />
        ) : (
          <WorkoutOverview
            live={live !== null}
            onSeeAll={() => setView('history')}
            onOpenRoutine={routineId => openEditor(routineId)}
            refreshControl={pullSearch.refreshControl}
            bottomPadding={listBottom.paddingBottom}
            recent={recentSessions.map(session => (
              <React.Fragment key={session.id}>
                {historyRow({ kind: 'session', key: session.id, session })}
              </React.Fragment>
            ))}
          />
        )
      ) : view === 'history' ? (
        sessions.length === 0 ? (
          <EmptyState
            icon="barbell-outline"
            title="No workouts yet"
            subtitle="Workouts you log show here, newest first. Start one from a routine, or start an empty one and add exercises as you go."
            actionLabel={live ? undefined : 'Start a workout'}
            onAction={live ? undefined : () => startWorkout()}
            bottomOffset={tabBarHeight}
          />
        ) : (
          <FlatList
            data={historyRows}
            keyExtractor={r => r.key}
            renderItem={renderHistoryRow}
            refreshControl={pullSearch.refreshControl}
            contentContainerStyle={listBottom}
            showsVerticalScrollIndicator={false}
          />
        )
      ) : (
        <>
          <SearchField
            field={search}
            placeholder="Search exercises"
            style={styles.search}
            accessibilityLabel="Search exercises by name, muscle or equipment"
          />
          <ExerciseFilterBar state={filter} exercises={exercises} />
          {results.length === 0 ? (
            <EmptyState
              icon="search-outline"
              title="Nothing matches"
              subtitle={filter.narrowed ? 'No exercise matches these filters. Remove one to see more.' : `No exercise matches “${search.query.trim()}”. Try a muscle or a piece of equipment.`}
              bottomOffset={tabBarHeight}
            />
          ) : (
            <FlatList
              data={results}
              keyExtractor={e => e.id}
              renderItem={renderExercise}
              refreshControl={pullSearch.refreshControl}
              contentContainerStyle={listBottom}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              {...keyboardScroll.props}
              ref={keyboardScroll.ref}
            />
          )}
        </>
      )}
      </PageColors>
      {pullSearch.sheet}
      <Fab
        icon="play"
        accessibilityLabel={live ? `Resume ${live.title}` : 'Start an empty workout'}
        onPress={() => {
          if (live) useWorkoutModeStore.getState().show();
          else if (startChoices.length > 0) setStartMenuOpen(true);
          else startWorkout();
        }}
      />
      <LazySheet open={startMenuOpen}>
        <ActionMenu
          visible={startMenuOpen}
          title="Start a workout"
          onClose={() => setStartMenuOpen(false)}
          actions={[
            ...startChoices.map(c => ({
              key: c.program.id,
              label: startChoices.length > 1 ? `${c.program.name}: ${c.routine}` : `Next in ${c.program.name}: ${c.routine}`,
              icon: 'play-outline' as const,
              onPress: () => startWorkout({ programId: c.program.id }),
            })),
            { key: 'empty', label: 'Empty workout', icon: 'add-outline' as const, onPress: () => startWorkout() },
          ]}
        />
      </LazySheet>
      <LazySheet open={menuOpen}>
        <ActionMenu
          visible={menuOpen}
          title="Workouts"
          anchor={menuAnchor}
          onClose={() => setMenuOpen(false)}
          actions={[
            ...(live ? [] : [{ key: 'startEmpty', label: 'Start empty workout', icon: 'add-outline' as const, onPress: () => startWorkout() }]),
            { key: 'logPast', label: 'Log a past workout', icon: 'time-outline', onPress: () => setLogPastOpen(true) },
            { key: 'gyms', label: 'Gyms', icon: 'location-outline', onPress: () => setGymsOpen(true) },
            { key: 'import', label: 'Import from Strong or Hevy', icon: 'download-outline', onPress: () => { void startImport(); } },
            ...(sessions.some(s => s.endedAt !== null)
              ? [{ key: 'export', label: 'Export as CSV', icon: 'share-outline' as const, onPress: () => setExportOpen(true) }]
              : []),
          ]}
        />
      </LazySheet>
      {/* Logging a past workout, then reviewing the one it described, is one
          sheet that crossfades. The describe sheet is raised from inside the
          log sheet, so it slides over the host and away as an ordinary sheet
          while the review is already underneath. The import sheet is also
          opened alone for a Strong or Hevy file, a flow of one. See `SheetFlow`. */}
      <LazySheet open={logPastOpen || importOpen}>
        <SheetFlow name="Log a workout" visible={logPastOpen || importOpen}>
          <LogPastWorkoutSheet visible={logPastOpen} onClose={() => setLogPastOpen(false)} onDescribed={openDescribedWorkout} />
          <WorkoutImportSheet visible={importOpen} onClose={() => setImportOpen(false)} fileText={importText} described={describedWorkout} />
        </SheetFlow>
      </LazySheet>
      <LazySheet open={gymsOpen}>
        <GymsSheet visible={gymsOpen} onClose={() => setGymsOpen(false)} />
      </LazySheet>
      <LazySheet open={gymPickerOpen}>
        <GymsSheet
          visible={gymPickerOpen}
          onClose={() => setGymPickerOpen(false)}
          currentId={fitGym?.id ?? null}
          onPick={setPickedGym}
        />
      </LazySheet>
      <LazySheet open={exportOpen}>
        <CsvExportSheet
          visible={exportOpen}
          onClose={() => setExportOpen(false)}
          hint={`A spreadsheet of your finished workouts, one row per set: date, workout, exercise, weight in ${workoutUnit}, reps, distance, time and notes.`}
          dialogTitle="Share your workouts"
          select={selectForExport}
          toCsv={rows => workoutExportCsv(rows, exercises, workoutUnit)}
          fileName={workoutExportFileName}
          summary={workoutExportSummary}
        />
      </LazySheet>
      <LazySheet open={detailOpen}>
        <ExerciseDetailSheet visible={detailOpen} exerciseId={detailId} onClose={() => setDetailOpen(false)} />
      </LazySheet>
      {shownSessionId && (
        <WorkoutDetailSheet
          visible={openSessionId !== null}
          sessionId={shownSessionId}
          onClose={() => setOpenSessionId(null)}
          // One sheet down and the editor up in the same commit: SheetModal
          // holds the open until the close has landed.
          onOpenRoutine={id => { setOpenSessionId(null); openEditor(id); }}
        />
      )}
      <LazySheet open={libraryOpen}>
        <ProgramLibrarySheet
          visible={libraryOpen}
          onClose={() => setLibraryOpen(false)}
          onAdded={id => {
            // One sheet down and the next up in the same commit: SheetModal
            // holds the open until the close has landed.
            setLibraryOpen(false);
            setEditorProgramId(id);
            setProgramEditorOpen(true);
          }}
        />
      </LazySheet>
      <LazySheet open={programEditorOpen}>
        <ProgramEditorSheet
          visible={programEditorOpen}
          programId={editorProgramId}
          onClose={() => setProgramEditorOpen(false)}
        />
      </LazySheet>
      <LazySheet open={groupSheetOpen}>
        <GroupNameSheet
          visible={groupSheetOpen}
          renaming={groupSheetRenaming}
          onClose={() => setGroupSheetOpen(false)}
        />
      </LazySheet>
      <LazySheet open={headerMenu !== null}>
        <ActionMenu
          visible={headerMenu !== null}
          title={headerMenu?.name ?? ""}
          anchor={headerMenu?.anchor ?? null}
          onClose={() => setHeaderMenu(null)}
          actions={headerMenu ? [
            { key: 'rename', label: 'Rename group', icon: 'create-outline', onPress: () => openGroupSheet(headerMenu.name) },
            { key: 'add', label: 'Add routine', icon: 'add-circle-outline', onPress: () => openEditor(null, headerMenu.name) },
            {
              key: 'delete', label: 'Delete group', icon: 'trash-outline', destructive: true,
              onPress: () => deleteGroup(
                headerMenu.name,
                routines.filter(r => r.groupName?.trim().toLowerCase() === headerMenu.name.trim().toLowerCase()).length,
              ),
            },
          ] : []}
        />
      </LazySheet>
      <LazySheet open={rowMenu !== null}>
        <ActionMenu
          visible={rowMenu !== null}
          title={rowMenu?.routine.name ?? ""}
          anchor={rowMenu?.anchor ?? null}
          onClose={() => setRowMenu(null)}
          actions={rowMenu ? [
            {
              key: 'archive', label: rowMenu.routine.archived ? 'Restore' : 'Archive',
              icon: rowMenu.routine.archived ? 'arrow-undo-outline' : 'archive-outline',
              onPress: () => archiveRoutine(rowMenu.routine),
            },
            { key: 'delete', label: BUTTON_LABEL.delete, icon: 'trash-outline', destructive: true, onPress: () => deleteRoutine(rowMenu.routine) },
          ] : []}
        />
      </LazySheet>
      <LazySheet open={editorOpen}>
        <RoutineEditorSheet
          visible={editorOpen}
          routineId={editorRoutineId}
          newInGroup={editorNewInGroup}
          onClose={() => setEditorOpen(false)}
        />
      </LazySheet>
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.page },
  segments: { paddingHorizontal: sectionCard.inset, marginTop: spacing.sm },
  gymLine: { paddingHorizontal: spacing.md, marginTop: spacing.sm },
  search: { backgroundColor: colors.card, marginHorizontal: sectionCard.inset, marginTop: spacing.sm, marginBottom: spacing.sm },
  // What sits under a list's cards.
  listActions: { paddingHorizontal: sectionCard.inset, paddingTop: spacing.smd },
  emptyNote: { marginHorizontal: sectionCard.inset, marginTop: sectionCard.gap },
  // Level with the first line of the heading beside it.
  groupMenu: { minHeight: lineHeight.xl, justifyContent: 'center' },
  // The card's own color around the gap a dragged row leaves, so the card doesn't come apart.
  dropSlot: { marginHorizontal: sectionCard.inset, borderWidth: spacing.xs, borderColor: colors.card, backgroundColor: colors.bgTertiary },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  footHint: { color: colors.textTertiary, fontSize: font.xs, marginTop: spacing.sm },
});

/** What is inside a section's card, from `useCardColors`. */
const makeCardStyles = (colors: Colors) => StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: spacing.smd },
  archivedRow: { opacity: 0.75 },
  emptyGroup: { flexDirection: 'row', paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  rowMenuButton: { paddingLeft: spacing.xs },
  liveCard: {
    gap: spacing.smd,
    marginHorizontal: sectionCard.inset, marginTop: sectionCard.gap,
    backgroundColor: colors.bg, borderRadius: sectionCard.radius,
    borderWidth: border.md, borderColor: colors.accent,
    paddingHorizontal: spacing.md, paddingVertical: spacing.smd,
  },
  liveTag: {
    color: colors.accentText,
    fontSize: font.xxs,
    fontWeight: fontWeight.semibold,
    marginBottom: spacing.xxs,
  },
  programActions: { marginTop: spacing.md },
  // Opaque: a routine's row slides over its swipe panels and floats while it is dragged.
  row: { backgroundColor: colors.bg, minHeight: 56, paddingHorizontal: spacing.md, paddingVertical: spacing.smd },
  title: { ...rowTitle(colors) },
  notice: { backgroundColor: colors.bgSecondary, borderRadius: radius.md, paddingHorizontal: spacing.smd, paddingVertical: spacing.sm, marginTop: spacing.smd, gap: spacing.xs },
  noticeText: { color: colors.text, fontSize: font.sm },
  noticeLine: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.sm },
  noticeName: { flex: 1, color: colors.textSecondary, fontSize: font.sm },
  noticeValue: { color: colors.text, fontSize: font.sm, fontWeight: fontWeight.semibold, fontVariant: ['tabular-nums'] },
  detail: { ...rowMeta(colors) },
  statRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.md },
  statUnit: { ...rowMeta(colors) },
  statValue: { color: colors.text, fontWeight: fontWeight.semibold, fontVariant: ['tabular-nums'] },
  fitDetail: { ...rowMeta(colors), color: colors.orangeText },
  currentTag: { ...rowMeta(colors), color: colors.accentText, fontWeight: fontWeight.semibold },
  healthTagRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginBottom: spacing.xxs },
  healthTag: {
    flexShrink: 1,
    color: colors.textSecondary,
    fontSize: font.xxs,
    fontWeight: fontWeight.semibold,
  },
});
