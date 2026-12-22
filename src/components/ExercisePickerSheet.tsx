import React, { useCallback, useMemo, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SheetModal } from './SheetModal';
import { FactLines } from './FactLines';
import { SheetHeader } from './SheetHeader';
import { SheetHeaderButton } from './SheetHeaderButton';
import { SearchField } from './SearchField';
import { HighlightedText } from './HighlightedText';
import { InlineAction } from './InlineAction';
import { PressableScale } from './PressableScale';
import { SelectionDot } from './SelectionDot';
import { Toggle } from './Toggle';
import { SegmentedControl, type SegmentOption } from './SegmentedControl';
import { PillGroup } from './PillGroup';
import { HelpText } from './HelpText';
import { TextField } from './TextField';
import { EmptyNote } from './EmptyNote';
import { EditorRow } from './EditorRow';
import { ExerciseFilterBar, useExerciseFilters } from './ExerciseFilterBar';
import type { ComplexPart, ExerciseEquipment, ExerciseKind, MuscleGroup } from '../types';
import { ComplexPartsEditor } from './ComplexPartsEditor';
import { useWorkoutStore } from '../store/useWorkoutStore';
import { useFilterField } from '../hooks/useFilterField';
import { useKeyboardInsetScroll } from '../hooks/useKeyboardInsetScroll';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, interaction, radius, spacing, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { blankPart } from '../utils/workoutComplex';
import { setFieldsFor } from '../utils/workoutSession';
import { mostUsedExerciseIds } from '../utils/exerciseUsage';
import type { GapSuggestion } from '../utils/workoutGaps';
import { confirmDiscard } from '../utils/confirmDiscard';
import { catalogExercise, exerciseFacts, exerciseName, searchExercises, type ExerciseSearchResult } from '../utils/exerciseCatalog';
import {
  EQUIPMENT_LABELS, EXERCISE_EQUIPMENT, MUSCLE_GROUPS, MUSCLE_LABELS, WORKOUT_NAME_MAX_LENGTH, cleanWorkoutName
} from '../utils/workoutData';
import { BUTTON_LABEL } from '../copy/shared';

interface Props {
  visible: boolean;
  onClose: () => void;
  /** Called with the exercise picked, or the one just made. The sheet closes itself after. */
  onPick: (exerciseId: string) => void;
  /** Exercises already in the routine or the workout: shown, but not offered twice. */
  addedIds?: readonly string[];
  /** What the list says they are already in: "In routine", "In workout". */
  addedLabel?: string;
  /** Exercises to list first while nothing is typed, in order: what a swap offers in place of the one shown. */
  suggestedIds?: readonly string[];
  /**
   * Exercises for muscles the workout isn't hitting, each with the reason, listed first under "Fills a gap"
   * while nothing is typed or filtered. A proposal like a swap's list: a tap picks one the usual way.
   */
  gaps?: readonly GapSuggestion[];
  /**
   * Turns the list into a multi-select: a tap stages the exercise instead of
   * picking it, and a footer button adds everything staged in one go, in the
   * order it was tapped. `superset` is true when two or more were staged and
   * the person left "Make a superset" on. Without it a tap picks one and closes
   * (a swap, a choice for one imported name), so a caller whose list can't hold
   * a superset passes only `onPick`.
   */
  onPickMany?: (exerciseIds: string[], superset: boolean) => void;
  /** Leaves complexes out of the list: a part can't be one (`partsProblem`), and a swap or a past workout has no way to carry a round's parts. */
  hideComplexes?: boolean;
}

/** What a set records, as the create form and the exercise editor offer it. */
export const KIND_OPTIONS: SegmentOption<ExerciseKind>[] = [
  { value: 'weight_reps', label: 'Weight and reps' },
  { value: 'bodyweight_reps', label: 'Reps only' },
  { value: 'assisted_reps', label: 'Assisted' },
  { value: 'duration', label: 'Time' },
  { value: 'distance', label: 'Distance' },
  { value: 'weight_distance', label: 'Weight, distance' },
];

/** The create form's choices: what a set records, or a complex, which is a list of other exercises. */
const CREATE_KIND_OPTIONS: SegmentOption<ExerciseKind>[] = [...KIND_OPTIONS, { value: 'complex', label: 'Complex' }];

/** What a refused name means, in the sheet's own words. */
const NAME_REFUSED: Record<string, string> = {
  blank: 'Give the exercise a name.',
  taken: 'That name is taken. Go back and search for the exercise instead.',
  badParts: 'A complex needs at least two parts, and a part can’t be another complex.',
};

/**
 * Pick an exercise from the library and the person's own, or make a new one.
 * See the mock at docs/arch/workouts-mocks (exercise picker).
 *
 * **Picking commits on the tap**, so the list has nothing staged to lose. The
 * create form does stage what it is typed into, so it is the half the swipe
 * and the Cancel guard ask about (`confirmDiscard`), the pageSheet rule in
 * CLAUDE.md. It is a second view of the same sheet rather than a sheet over
 * this one, because two sheets up at once is the thing iOS refuses.
 *
 * Search is `searchExercises`, so "dumbbell chest" means dumbbell exercises for
 * the chest. The field's own text is offered as the new exercise's name, the
 * way a `PillGroup`'s filter offers to create what it can't find.
 */
export function ExercisePickerSheet({ visible, onClose, onPick, addedIds = [], addedLabel = 'Added', suggestedIds, gaps, onPickMany, hideComplexes = false }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const exercises = useWorkoutStore(s => s.exercises);
  const addExercise = useWorkoutStore(s => s.addExercise);
  const search = useFilterField();
  const added = useMemo(() => new Set(addedIds), [addedIds]);
  const filter = useExerciseFilters();
  const narrowed = filter.narrowed;
  // Whether the list is open to pick an exercise to copy, in place of picking one to add.
  const [choosingLike, setChoosingLike] = useState(false);
  // Whether that list is picking a complex's part (see `openPart`), which hides the complexes.
  const [choosingPart, setChoosingPart] = useState(false);
  const sessions = useWorkoutStore(s => s.sessions);
  const allSets = useWorkoutStore(s => s.allSets);
  // What the person does most, read only while the sheet is up. Keyed on `sessions`, which changes whenever a workout's sets can.
  const usedIds = useMemo(
    () => (visible ? mostUsedExerciseIds(allSets(), new Date()) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visible, sessions, allSets],
  );
  const hasSuggestions = !!suggestedIds && suggestedIds.length > 0;
  const results = useMemo(() => {
    if (!visible) return [];
    const all = searchExercises(exercises, search.query, filter.filters);
    // A part can't be a complex, so the list picking one doesn't offer them (`partsProblem`).
    const found = choosingPart || hideComplexes ? all.filter(r => r.exercise.kind !== 'complex') : all;
    if (!suggestedIds || suggestedIds.length === 0 || search.query.trim() !== '' || narrowed) return found;
    const rank = new Map(suggestedIds.map((id, i) => [id, i]));
    // Suggested first, in the order given; the rest keep the catalog's.
    return [
      ...found.filter(r => rank.has(r.exercise.id)).sort((a, b) => rank.get(a.exercise.id)! - rank.get(b.exercise.id)!),
      ...found.filter(r => !rank.has(r.exercise.id)),
    ];
  }, [visible, exercises, search.query, suggestedIds, filter.filters, narrowed, choosingPart, hideComplexes]);

  // "Fills a gap" tops the plain list only, like "Most used": nothing typed and no filter. A row it lists is taken out of the sections below.
  const gapRows = useMemo(() => {
    if (!gaps || gaps.length === 0 || choosingLike || narrowed || search.query.trim() !== '') return [];
    const byId = new Map(results.map(r => [r.exercise.id, r]));
    return gaps.flatMap(g => {
      const item = byId.get(g.exerciseId);
      return item && !added.has(g.exerciseId) ? [{ item, reason: g.reason }] : [];
    });
  }, [gaps, results, choosingLike, narrowed, search.query, added]);

  // "Most used" tops the plain list only: nothing typed, no filter, and no swap suggestions already leading it.
  const { popular, rest } = useMemo(() => {
    const gapIds = new Set(gapRows.map(g => g.item.exercise.id));
    const without = (list: ExerciseSearchResult[]) => (gapIds.size === 0 ? list : list.filter(r => !gapIds.has(r.exercise.id)));
    if (choosingLike || hasSuggestions || narrowed || search.query.trim() !== '' || usedIds.length === 0) return { popular: [], rest: without(results) };
    const rank = new Map(usedIds.map((id, i) => [id, i]));
    return {
      popular: without(results.filter(r => rank.has(r.exercise.id))).sort((a, b) => rank.get(a.exercise.id)! - rank.get(b.exercise.id)!),
      rest: without(results.filter(r => !rank.has(r.exercise.id))),
    };
  }, [results, usedIds, choosingLike, hasSuggestions, narrowed, search.query, gapRows]);

  // The multi-select's staged exercises in tap order, and the superset switch.
  const [staged, setStaged] = useState<string[]>([]);
  const [superset, setSuperset] = useState(false);
  const multi = onPickMany !== undefined;

  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<ExerciseKind>('weight_reps');
  const [equipment, setEquipment] = useState<ExerciseEquipment>('barbell');
  const [muscles, setMuscles] = useState<MuscleGroup[]>([]);
  const [helpingMuscles, setHelpingMuscles] = useState<MuscleGroup[]>([]);
  // A complex's parts, and whether the list is open to pick one in place of an exercise to copy.
  const [parts, setParts] = useState<ComplexPart[]>([]);
  // The exercise the new one was copied from, and whether the list is open to pick one.
  // A third view of this sheet rather than a sheet over it (two can't present at once),
  // and the form's staged state stays put underneath it.
  const [likeId, setLikeId] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const keyboardScroll = useKeyboardInsetScroll<ScrollView>({ ownsSheet: true });
  // The results sit under the search field, so without this the keyboard
  // covers the last of them with no room to scroll them clear (the hook's
  // `fieldAbove` note, and the same list in MergeItemSheet).
  const pickerScroll = useKeyboardInsetScroll<FlatList>({ ownsSheet: true, fieldAbove: true });

  const resetForm = () => {
    setCreating(false);
    setName('');
    setKind('weight_reps');
    setEquipment('barbell');
    setMuscles([]);
    setHelpingMuscles([]);
    setParts([]);
    setChoosingPart(false);
    setLikeId(null);
    setChoosingLike(false);
    setRefusal(null);
  };

  const close = () => {
    resetForm();
    setStaged([]);
    setSuperset(false);
    search.clear();
    filter.clear();
    onClose();
  };

  const formDirty = creating && (cleanWorkoutName(name) !== '' || muscles.length > 0 || helpingMuscles.length > 0 || likeId !== null || parts.length > 0);
  const handleCancel = () => {
    if (choosingLike) { closeLike(); return; }
    if (formDirty) {
      confirmDiscard(close, { title: 'Discard this exercise?', message: 'It hasn’t been saved yet. If you leave now, it will be lost.' });
      return;
    }
    if (staged.length > 0) {
      confirmDiscard(close, { title: 'Discard your selection?', message: 'The exercises you picked haven’t been added yet. If you leave now, they won’t be.' });
      return;
    }
    close();
  };

  const pick = (id: string) => {
    haptics.tap();
    if (multi) {
      setStaged(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
      return;
    }
    onPick(id);
    close();
  };

  const addStaged = () => {
    if (!onPickMany || staged.length === 0) return;
    haptics.success();
    onPickMany(staged, superset && staged.length > 1);
    close();
  };

  const openLike = () => {
    haptics.tap();
    search.clear();
    filter.clear();
    setChoosingPart(false);
    setChoosingLike(true);
  };

  /** The same list as "Copy from", picking a part for the complex instead. */
  const openPart = () => {
    haptics.tap();
    search.clear();
    filter.clear();
    setChoosingPart(true);
    setChoosingLike(true);
  };

  const closeLike = () => {
    search.clear();
    filter.clear();
    setChoosingLike(false);
    setChoosingPart(false);
  };

  /** Copies what the exercise is: what a set records, the equipment and both muscle lists. Each stays editable. */
  const pickLike = (id: string) => {
    const like = catalogExercise(exercises, id);
    if (!like) return;
    if (choosingPart) {
      // A part can't be a complex: a round would then have no flat list of figures (`partsProblem`).
      if (like.kind === 'complex') return;
      haptics.tap();
      const field = setFieldsFor(like.kind).find(f => f !== 'weight') ?? 'reps';
      setParts(prev => [...prev, {
        ...blankPart(id),
        ...(field === 'reps' ? { reps: 10 } : field === 'duration' ? { durationSeconds: 30 } : { distanceM: 20 }),
      }]);
      setRefusal(null);
      closeLike();
      return;
    }
    haptics.tap();
    setKind(like.kind);
    setParts(like.parts ? [...like.parts] : []);
    setEquipment(like.equipment);
    setMuscles([...like.primaryMuscles]);
    setHelpingMuscles(like.secondaryMuscles.filter(m => !like.primaryMuscles.includes(m)));
    setLikeId(id);
    setRefusal(null);
    closeLike();
  };

  const openCreate = () => {
    haptics.tap();
    setName(search.query.trim());
    setCreating(true);
  };

  const save = () => {
    const result = addExercise({
      name, kind, equipment, primaryMuscles: muscles, secondaryMuscles: helpingMuscles.filter(m => !muscles.includes(m)),
      ...(kind === 'complex' ? { parts } : {}),
    });
    if (typeof result === 'string') {
      haptics.warning();
      setRefusal(NAME_REFUSED[result] ?? 'This exercise could not be saved.');
      return;
    }
    haptics.success();
    if (multi) {
      // Staged with the rest, so a new exercise can join a superset before anything is added.
      setStaged(prev => [...prev, result.id]);
      resetForm();
      search.clear();
      filter.clear();
      return;
    }
    onPick(result.id);
    close();
  };

  const renderRow = useCallback(({ item, reason }: { item: ExerciseSearchResult; reason?: string }) => {
    const e = item.exercise;
    const isAdded = !choosingLike && added.has(e.id);
    const isStaged = !choosingLike && multi && staged.includes(e.id);
    return (
      <TouchableOpacity
        style={[styles.row, isAdded && styles.rowAdded]}
        onPress={() => (choosingLike ? pickLike(e.id) : pick(e.id))}
        disabled={isAdded}
        activeOpacity={interaction.activeOpacity}
        accessibilityRole="button"
        accessibilityState={{ disabled: isAdded, ...(multi && !choosingLike ? { selected: isStaged } : {}) }}
        accessibilityLabel={`${e.name}, ${exerciseFacts(e).join(', ')}${reason ? `, ${reason}` : ''}${isAdded ? `, ${addedLabel.toLowerCase()}` : ''}`}
      >
        <View style={styles.rowText}>
          <HighlightedText text={e.name} ranges={item.nameMatches} style={styles.rowName} highlightStyle={styles.rowNameHit} numberOfLines={2} />
          <FactLines style={styles.rowMeta} facts={exerciseFacts(e, item.viaOtherName)} />
          {reason !== undefined && <Text style={styles.rowReason} numberOfLines={2}>{reason}</Text>}
        </View>
        {isAdded && <Text style={styles.addedTag}>{addedLabel}</Text>}
        {multi && !choosingLike && !isAdded && <SelectionDot selected={isStaged} onPress={() => pick(e.id)} />}
      </TouchableOpacity>
    );
    // `pick` closes over onPick and the field, which are stable for a render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [styles, added, addedLabel, onPick, choosingLike, exercises, multi, staged]);

  const typed = search.query.trim();

  return (
    <SheetModal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={handleCancel} name="ExercisePickerSheet">
      <View style={styles.root}>
        {creating && !choosingLike ? (
          <>
            <SheetHeader
              title="New exercise"
              left={<SheetHeaderButton label="Back" role="cancel" onPress={() => (formDirty ? confirmDiscard(resetForm, { title: 'Discard this exercise?', message: 'It hasn’t been saved yet. If you go back now, it will be lost.' }) : resetForm())} minWidth={64} />}
              right={<SheetHeaderButton label={BUTTON_LABEL.save} onPress={save} minWidth={64} />}
            />
            <ScrollView
              style={styles.flex}
              contentContainerStyle={styles.form}
              keyboardShouldPersistTaps="handled"
              {...keyboardScroll.props}
              ref={keyboardScroll.ref}
            >
              <TextField
                style={styles.nameInput}
                value={name}
                onChangeText={t => { setName(t); setRefusal(null); }}
                placeholder="Exercise name"
                placeholderTextColor={colors.textTertiary}
                maxLength={WORKOUT_NAME_MAX_LENGTH}
                autoFocus
                returnKeyType="done"
                accessibilityLabel="Exercise name"
              />
              {refusal && <Text style={styles.refusal}>{refusal}</Text>}
              {kind !== 'complex' && <Text style={styles.label}>Most like</Text>}
              {kind !== 'complex' && <View style={styles.card}>
                <EditorRow
                  icon="copy-outline"
                  label={likeId ? 'Copied from' : 'Copy from an exercise'}
                  hint="Fills in what a set records, the equipment and the muscles from one you already have."
                  value={likeId ? exerciseName(exercises, likeId) : undefined}
                  caption="You can still change any of it below."
                  onPress={openLike}
                />
              </View>}
              <Text style={styles.label}>What a set records</Text>
              <SegmentedControl options={CREATE_KIND_OPTIONS} value={kind} onChange={setKind} columns={3} label="What a set records" surface="page" />
              {kind === 'complex' ? (
                <>
                  <Text style={styles.label}>Parts</Text>
                  <ComplexPartsEditor parts={parts} onChange={setParts} onAddPart={openPart} />
                </>
              ) : (
              <>
              <Text style={styles.label}>Equipment</Text>
              <PillGroup
                noun="piece of equipment"
                pluralNoun="pieces of equipment"
                surface="page"
                filterPlaceholder="Find equipment…"
                options={EXERCISE_EQUIPMENT.map(q => ({
                  key: q,
                  label: EQUIPMENT_LABELS[q],
                  selected: q === equipment,
                  onPress: () => { haptics.tap(); setEquipment(q); },
                }))}
              />
              <Text style={styles.label}>Main muscles</Text>
              <PillGroup
                noun="muscle"
                surface="page"
                options={MUSCLE_GROUPS.map(m => ({
                  key: m,
                  label: MUSCLE_LABELS[m],
                  selected: muscles.includes(m),
                  onPress: () => {
                    haptics.tap();
                    setMuscles(prev => (prev.includes(m) ? prev.filter(x => x !== m) : [...prev, m]));
                  },
                }))}
              />
              <Text style={styles.label}>Helping muscles</Text>
              <PillGroup
                noun="muscle"
                surface="page"
                options={MUSCLE_GROUPS.map(m => ({
                  key: m,
                  label: MUSCLE_LABELS[m],
                  selected: helpingMuscles.includes(m),
                  onPress: () => {
                    haptics.tap();
                    setHelpingMuscles(prev => (prev.includes(m) ? prev.filter(x => x !== m) : [...prev, m]));
                  },
                }))}
              />
              <HelpText style={styles.hint}>A main muscle counts a whole set toward its weekly sets on Stats, a helping one half.</HelpText>
              </>
              )}
            </ScrollView>
          </>
        ) : (
          <>
            <SheetHeader
              title={choosingLike ? (choosingPart ? 'Add a part' : 'Most like') : 'Add exercise'}
              left={<SheetHeaderButton label={choosingLike ? 'Back' : BUTTON_LABEL.cancel} role="cancel" onPress={handleCancel} minWidth={64} />}
              right={multi && !choosingLike && staged.length > 0
                ? <SheetHeaderButton label={`Add ${staged.length}`} onPress={addStaged} minWidth={64} accessibilityLabel={`Add ${staged.length} ${staged.length === 1 ? 'exercise' : 'exercises'}`} />
                : <View style={styles.headerSpacer} />}
            />
            <SearchField
              field={search}
              placeholder="Search by name, muscle or equipment"
              style={styles.search}
              accessibilityLabel="Search exercises"
            />
            <ExerciseFilterBar
              state={filter}
              exercises={exercises}
              leading={choosingLike ? undefined : (
                <InlineAction
                  icon="add"
                  label={typed ? `Create “${typed.length > 28 ? `${typed.slice(0, 27)}…` : typed}”` : 'Create an exercise'}
                  variant="neutral"
                  surface="page"
                  onPress={openCreate}
                />
              )}
            />
            <FlatList
              {...pickerScroll.props}
              ref={pickerScroll.ref}
              data={rest}
              keyExtractor={r => r.exercise.id}
              renderItem={renderRow}
              style={styles.flex}
              contentContainerStyle={results.length === 0 ? styles.emptyList : styles.list}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              initialNumToRender={20}
              ListHeaderComponent={gapRows.length > 0 || popular.length > 0 ? (
                <View>
                  {gapRows.length > 0 && <Text style={styles.sectionLabel}>Fills a gap</Text>}
                  {gapRows.map(g => <React.Fragment key={g.item.exercise.id}>{renderRow(g)}</React.Fragment>)}
                  {popular.length > 0 && <Text style={styles.sectionLabel}>Most used</Text>}
                  {popular.map(item => <React.Fragment key={item.exercise.id}>{renderRow({ item })}</React.Fragment>)}
                  {rest.length > 0 && <Text style={styles.sectionLabel}>{hasSuggestions && popular.length === 0 ? 'Swap options' : 'All exercises'}</Text>}
                </View>
              ) : null}
              ListEmptyComponent={results.length > 0 ? null : (
                <EmptyNote icon="search-outline">
                  {narrowed
                    ? 'No exercise matches these filters. Remove one to see more.'
                    : choosingLike
                      ? `No exercise matches “${typed}”.`
                      : `No exercise matches “${typed}”. Create it with the button above.`}
                </EmptyNote>
              )}
            />
            {multi && !choosingLike && staged.length > 0 && (
              <View style={styles.footer}>
                {staged.length > 1 && (
                  <TouchableOpacity
                    style={styles.supersetRow}
                    onPress={() => { haptics.tap(); setSuperset(v => !v); }}
                    activeOpacity={interaction.activeOpacity}
                    accessibilityRole="switch"
                    accessibilityState={{ checked: superset }}
                    accessibilityLabel="Make a superset"
                  >
                    <View style={styles.rowText}>
                      <Text style={styles.supersetLabel}>Make a superset</Text>
                      <HelpText style={styles.supersetHint}>Alternate sets between these {staged.length} exercises.</HelpText>
                    </View>
                    <Toggle value={superset} />
                  </TouchableOpacity>
                )}
                <PressableScale
                  style={styles.addButton}
                  onPress={addStaged}
                  accessibilityLabel={`Add ${staged.length} ${staged.length === 1 ? 'exercise' : 'exercises'}`}
                >
                  <Text style={styles.addLabel}>Add {staged.length} {staged.length === 1 ? 'exercise' : 'exercises'}</Text>
                </PressableScale>
              </View>
            )}
          </>
        )}
      </View>
    </SheetModal>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  headerSpacer: { minWidth: 64 },
  search: { marginHorizontal: spacing.md, marginTop: spacing.sm, marginBottom: spacing.sm },
  list: { paddingHorizontal: spacing.md, paddingBottom: spacing.xl },
  emptyList: { paddingHorizontal: spacing.md, paddingTop: spacing.md },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.smd,
    backgroundColor: colors.bgSecondary, paddingHorizontal: spacing.md, paddingVertical: spacing.smd,
    minHeight: 52, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
  },
  sectionLabel: {
    color: colors.textSecondary, fontSize: font.xs, fontWeight: fontWeight.semibold,
    textTransform: 'uppercase', letterSpacing: 0.8, marginTop: spacing.md, marginBottom: spacing.sm, marginHorizontal: spacing.xs,
  },
  rowAdded: { opacity: 0.6 },
  rowText: { flex: 1 },
  rowName: { color: colors.text, fontSize: font.md },
  rowNameHit: { color: colors.accentText, fontWeight: fontWeight.semibold },
  rowMeta: { color: colors.textSecondary, fontSize: font.sm, marginTop: spacing.xxs },
  rowReason: { color: colors.accentText, fontSize: font.sm, marginTop: spacing.xxs },
  addedTag: { color: colors.textTertiary, fontSize: font.sm },
  footer: {
    paddingHorizontal: spacing.md, paddingTop: spacing.smd, paddingBottom: spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator, backgroundColor: colors.bg,
  },
  supersetRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.smd, marginBottom: spacing.smd },
  supersetLabel: { color: colors.text, fontSize: font.md },
  supersetHint: { color: colors.textSecondary, fontSize: font.sm, marginTop: spacing.xxs },
  addButton: {
    backgroundColor: colors.accentFill, borderRadius: radius.lg,
    alignItems: 'center', justifyContent: 'center', minHeight: 48, paddingVertical: spacing.smd,
  },
  addLabel: { color: colors.onAccent, fontSize: font.lg, fontWeight: fontWeight.semibold },
  form: { padding: spacing.md, paddingBottom: spacing.xl },
  nameInput: {
    backgroundColor: colors.bgSecondary, borderRadius: radius.md, color: colors.text,
    fontSize: font.lg, paddingHorizontal: spacing.md, minHeight: 48,
  },
  refusal: { color: colors.redText, fontSize: font.sm, marginTop: spacing.sm, marginHorizontal: spacing.xs },
  label: {
    color: colors.textSecondary, fontSize: font.xs, fontWeight: fontWeight.semibold,
    textTransform: 'uppercase', letterSpacing: 0.8, marginTop: spacing.lg, marginBottom: spacing.sm, marginHorizontal: spacing.xs,
  },
  hint: { color: colors.textTertiary, fontSize: font.xs, marginTop: spacing.sm, marginHorizontal: spacing.xs },
  card: { backgroundColor: colors.bgSecondary, borderRadius: radius.md, overflow: 'hidden' },
});
