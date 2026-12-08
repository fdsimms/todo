import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CountStepper } from './CountStepper';
import { HelpText } from './HelpText';
import { InlineAction } from './InlineAction';
import type { ComplexPart } from '../types';
import { useWorkoutStore } from '../store/useWorkoutStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, iconSize, interaction, radius, spacing, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { catalogExercise, exerciseName } from '../utils/exerciseCatalog';
import { COMPLEX_PARTS_MAX, withPart } from '../utils/workoutComplex';
import { setFieldsFor } from '../utils/workoutSession';
import { distanceFromDisplay, distanceMax, distanceStep, distanceToDisplay, formatDistance } from '../utils/distanceUnit';
import { formatRestSeconds } from '../utils/workoutData';

interface Props {
  parts: ComplexPart[];
  onChange: (next: ComplexPart[]) => void;
  /** Opens the host's exercise picker; the host adds the exercise it returns with `blankPart`. */
  onAddPart: () => void;
}

/**
 * The parts of a complex, in the order they are done: each is an exercise and
 * what one round asks of it (reps, a time or a distance; the weight is
 * written in workout mode, each round). The same list in the create form and
 * the exercise editor, which both own the picker it opens, since a sheet
 * can't open a second one beside itself (`ui-sheets-and-lists.md`).
 * Rules: docs/arch/workouts.md, "Complexes".
 */
export function ComplexPartsEditor({ parts, onChange, onAddPart }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const exercises = useWorkoutStore(s => s.exercises);
  const distanceUnit = useSettingsStore(s => s.workoutDistanceUnit);

  const move = (from: number, to: number) => {
    if (to < 0 || to >= parts.length) return;
    haptics.tap();
    const next = [...parts];
    const [part] = next.splice(from, 1);
    next.splice(to, 0, part);
    onChange(next);
  };

  return (
    <View>
      <View style={styles.card}>
        {parts.length === 0 && <Text style={styles.empty}>No parts yet.</Text>}
        {parts.map((part, i) => {
          const kind = catalogExercise(exercises, part.exerciseId)?.kind ?? 'weight_reps';
          const field = setFieldsFor(kind).find(f => f !== 'weight') ?? 'reps';
          const name = exerciseName(exercises, part.exerciseId);
          return (
            <View key={`${i}-${part.exerciseId}`} style={[styles.part, i > 0 && styles.partBorder]}>
              <View style={styles.partTop}>
                <Text style={styles.letter}>{String.fromCharCode(65 + i)}</Text>
                <Text style={styles.name} numberOfLines={2}>{name}</Text>
              </View>
              <View style={styles.partBottom}>
                {field === 'reps' && (
                  <CountStepper
                    value={part.reps} min={1} max={200} start={10}
                    onChange={n => onChange(withPart(parts, i, { reps: n }))}
                    label={`${name} reps`} format={n => `${n} reps`}
                  />
                )}
                {field === 'duration' && (
                  <CountStepper
                    value={part.durationSeconds} min={5} max={3600} step={5} start={30}
                    onChange={n => onChange(withPart(parts, i, { durationSeconds: n }))}
                    label={`${name} time`} format={n => formatRestSeconds(n)}
                  />
                )}
                {field === 'distance' && (
                  <CountStepper
                    // Stepped in the unit shown and stored in meters (`distanceUnit.ts`).
                    value={part.distanceM === null ? null : distanceToDisplay(part.distanceM, distanceUnit)}
                    min={distanceStep(distanceUnit)} max={Math.min(distanceMax(distanceUnit), distanceToDisplay(10000, distanceUnit))}
                    step={distanceStep(distanceUnit)} start={distanceToDisplay(20, distanceUnit)}
                    onChange={n => onChange(withPart(parts, i, { distanceM: n === null ? null : distanceFromDisplay(n, distanceUnit) }))}
                    label={`${name} distance`} format={n => formatDistance(distanceFromDisplay(n, distanceUnit), distanceUnit)}
                  />
                )}
                <View style={styles.actions}>
                  <TouchableOpacity
                    onPress={() => move(i, i - 1)} disabled={i === 0} activeOpacity={interaction.activeOpacity}
                    style={[styles.iconBtn, i === 0 && styles.iconBtnOff]} accessibilityRole="button"
                    accessibilityLabel={`Move ${name} up`} hitSlop={spacing.xs}
                  >
                    <Ionicons name="chevron-up" size={iconSize.md} color={colors.textSecondary} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => move(i, i + 1)} disabled={i === parts.length - 1} activeOpacity={interaction.activeOpacity}
                    style={[styles.iconBtn, i === parts.length - 1 && styles.iconBtnOff]} accessibilityRole="button"
                    accessibilityLabel={`Move ${name} down`} hitSlop={spacing.xs}
                  >
                    <Ionicons name="chevron-down" size={iconSize.md} color={colors.textSecondary} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => { haptics.tap(); onChange(parts.filter((_, j) => j !== i)); }}
                    activeOpacity={interaction.activeOpacity} style={styles.iconBtn} accessibilityRole="button"
                    accessibilityLabel={`Remove ${name}`} hitSlop={spacing.xs}
                  >
                    <Ionicons name="close" size={iconSize.md} color={colors.redText} />
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          );
        })}
      </View>
      {parts.length < COMPLEX_PARTS_MAX && (
        <View style={styles.add}>
          <InlineAction icon="add" label="Add a part" surface="page" onPress={onAddPart} />
        </View>
      )}
      <HelpText style={styles.hint}>
        Each round does the parts in order and is checked off once. The same exercise can be a part twice.
      </HelpText>
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  card: { backgroundColor: colors.bgSecondary, borderRadius: radius.lg, paddingHorizontal: spacing.md },
  empty: { color: colors.textSecondary, fontSize: font.sm, paddingVertical: spacing.md },
  part: { paddingVertical: spacing.smd },
  partBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
  partTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.smd },
  letter: { width: 18, color: colors.textTertiary, fontSize: font.xs, fontWeight: fontWeight.semibold, paddingTop: 3 },
  name: { flex: 1, color: colors.text, fontSize: font.md, fontWeight: fontWeight.semibold },
  partBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.xsm, paddingLeft: 18 + spacing.smd },
  actions: { flexDirection: 'row', alignItems: 'center' },
  iconBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  iconBtnOff: { opacity: 0.3 },
  add: { marginTop: spacing.smd, alignItems: 'flex-start' },
  hint: { marginTop: spacing.xsm },
});
