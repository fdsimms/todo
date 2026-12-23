import { distanceToDisplay, type DistanceUnit } from '../utils/distanceUnit';
import React, { useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View, type GestureResponderEvent } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CheckPop } from './CheckPop';
import { HoverTouchable } from './HoverTouchable';
import { TextField } from './TextField';
import type { ComplexPart, Exercise, ExerciseKind, WorkoutSet } from '../types';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, interaction, radius, spacing, type Colors } from '../theme';
import type { WeightUnit } from '../utils/weightLog';
import { catalogExercise } from '../utils/exerciseCatalog';
import { weightScale } from '../utils/dumbbellLoad';
import { parseSetCell } from '../utils/workoutCell';
import { formatSetLine, setFieldsFor, setBadge, type SetField } from '../utils/workoutSession';
import { formatRestSeconds, formatWeightNumber } from '../utils/workoutData';
import { matchesPlan, withPart } from '../utils/workoutComplex';

export const ROUND_COL_WIDTH = 34;

interface Props {
  set: WorkoutSet;
  /** The round's number, from `setLabels`. */
  label: string;
  /** The exercise's parts, which a round is read against. */
  plan: readonly ComplexPart[];
  /** The same round of the last workout, or undefined. */
  previous: WorkoutSet | undefined;
  unit: WeightUnit;
  distanceUnit: DistanceUnit;
  dumbbellEntry: 'each' | 'pair';
  exerciseRows: readonly Exercise[];
  /** Writes the parts the person changed. */
  onEdit: (parts: ComplexPart[]) => void;
  /** Ticks the round, first writing the parts as typed so a tick tapped before a field blurs keeps them. */
  onToggle: (parts: ComplexPart[]) => void;
  onMenu: (event: GestureResponderEvent) => void;
  onDrag: () => void;
  menuOpen: boolean;
}

const FIELD_KEY = { weight: 'weightKg', reps: 'reps', duration: 'durationSeconds', distance: 'distanceM' } as const;

function cellText(part: ComplexPart, field: SetField, unit: WeightUnit, distanceUnit: DistanceUnit, scale: number): string {
  const v = part[FIELD_KEY[field]];
  if (v === null) return '';
  if (field === 'weight') return formatWeightNumber(v * scale, unit);
  if (field === 'reps') return String(v);
  if (field === 'duration') return formatRestSeconds(v);
  return String(distanceToDisplay(v, distanceUnit));
}

/**
 * One round of a complex in workout mode: the parts stacked in the order they are done, each with
 * the cells its own exercise records (a squat's weight and reps, a carry's weight and distance),
 * and one check for the whole round, which starts the rest. Drafts are held here until a cell
 * blurs (the reason is on `SetInput` in `WorkoutModeScreen`), so a tick tapped first writes them.
 * Rules: docs/arch/workouts.md, "Complexes".
 */
export function ComplexRoundRow({
  set, label, plan, previous, unit, distanceUnit, dumbbellEntry, exerciseRows, onEdit, onToggle, onMenu, onDrag, menuOpen,
}: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const done = set.completedAt !== null;
  // A round whose parts no longer match the plan (the complex was edited after it was laid out) is
  // shown as it was recorded, and its cells still edit.
  const parts = set.parts && set.parts.length > 0 ? set.parts : plan.map(p => ({ ...p }));
  const drafts = useRef(new Map<string, string>());
  const [, bump] = useState(0);
  const kindOf = (id: string): ExerciseKind => catalogExercise(exerciseRows, id)?.kind ?? 'weight_reps';
  const nameOf = (id: string) => catalogExercise(exerciseRows, id)?.name ?? 'Unknown exercise';
  const scaleOf = (id: string) => weightScale(catalogExercise(exerciseRows, id), dumbbellEntry);

  /** The parts with every draft not yet written folded in. */
  const withDrafts = (): ComplexPart[] => {
    let next = [...parts];
    drafts.current.forEach((text, key) => {
      const [i, field] = key.split(':');
      const index = Number(i);
      const part = next[index];
      if (!part) return;
      const patch = parseSetCell(field as SetField, text, unit, distanceUnit, scaleOf(part.exerciseId));
      if (patch) next = withPart(next, index, patch as Partial<Omit<ComplexPart, 'exerciseId'>>);
    });
    return next;
  };

  const commit = (index: number, field: SetField) => {
    const key = `${index}:${field}`;
    const text = drafts.current.get(key);
    if (text === undefined) return;
    drafts.current.delete(key);
    const part = parts[index];
    const patch = part ? parseSetCell(field, text, unit, distanceUnit, scaleOf(part.exerciseId)) : undefined;
    if (patch) onEdit(withPart(parts, index, patch as Partial<Omit<ComplexPart, 'exerciseId'>>));
    bump(n => n + 1);
  };

  const prevParts = previous?.parts && matchesPlan(previous.parts, plan) ? previous.parts : null;
  const roundName = `Round ${label}`;

  return (
    <View style={styles.row}>
      <HoverTouchable
        activeOpacity={interaction.activeOpacity}
        style={styles.badgeButton}
        onPress={onMenu}
        onLongPress={onDrag}
        delayLongPress={interaction.delayLongPress}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 4 }}
        accessibilityRole="button"
        accessibilityState={{ expanded: menuOpen }}
        accessibilityLabel={`${roundName}, round type`}
        accessibilityHint="Touch and hold, then drag to move the round"
      >
        <Text style={setBadge(set.kind) ? styles.badge : styles.number}>{label}</Text>
      </HoverTouchable>

      <View style={styles.parts}>
        {parts.map((part, i) => {
          const kind = kindOf(part.exerciseId);
          const fields = setFieldsFor(kind);
          const scale = scaleOf(part.exerciseId);
          const prevLine = prevParts ? formatSetLine(prevParts[i], kind, unit, distanceUnit, false, scale) : null;
          return (
            <View key={`${i}-${part.exerciseId}`} style={styles.part}>
              <View style={styles.partTop}>
                <Text style={styles.letter}>{String.fromCharCode(65 + i)}</Text>
                <Text style={styles.partName} numberOfLines={2}>{nameOf(part.exerciseId)}</Text>
              </View>
              <View style={styles.cells}>
                {fields.map(f => {
                  const key = `${i}:${f}`;
                  const stored = cellText(part, f, unit, distanceUnit, scale);
                  const draft = drafts.current.get(key);
                  return (
                    <View key={f} style={styles.cellWrap}>
                      <TextField
                        style={[styles.cell, !done && styles.cellPlanned]}
                        value={draft ?? stored}
                        onChangeText={t => { drafts.current.set(key, t); }}
                        onBlur={() => commit(i, f)}
                        onSubmitEditing={() => commit(i, f)}
                        onFocus={() => { drafts.current.set(key, stored); }}
                        placeholder="–"
                        placeholderTextColor={colors.textTertiary}
                        keyboardType={f === 'weight' || f === 'distance' ? 'decimal-pad' : f === 'duration' ? 'numbers-and-punctuation' : 'number-pad'}
                        selectTextOnFocus
                        returnKeyType="done"
                        textAlign="center"
                        accessibilityLabel={`${roundName}, ${nameOf(part.exerciseId)} ${f === 'weight' ? 'weight' : f === 'reps' ? 'reps' : f === 'duration' ? 'time' : 'distance'}`}
                      />
                      <Text style={styles.unit}>{f === 'weight' ? unit : f === 'reps' ? 'reps' : f === 'duration' ? 'time' : distanceUnit}</Text>
                    </View>
                  );
                })}
              </View>
              {prevLine !== null && prevLine !== '' && (
                <TouchableOpacity
                  activeOpacity={interaction.activeOpacity}
                  onPress={() => onEdit(withPart(parts, i, {
                    weightKg: prevParts![i].weightKg, reps: prevParts![i].reps,
                    durationSeconds: prevParts![i].durationSeconds, distanceM: prevParts![i].distanceM,
                  }))}
                  hitSlop={{ top: 4, bottom: 4, left: 4, right: 8 }}
                  accessibilityRole="button"
                  accessibilityLabel={`Use last time’s ${prevLine} for ${nameOf(part.exerciseId)}`}
                >
                  <Text style={styles.prev}>{`Last time ${prevLine}`}</Text>
                </TouchableOpacity>
              )}
            </View>
          );
        })}
      </View>

      <HoverTouchable
        activeOpacity={interaction.activeOpacity}
        style={styles.checkCol}
        onPress={() => onToggle(withDrafts())}
        hitSlop={{ top: 10, bottom: 10, left: 12, right: 12 }}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: done }}
        accessibilityLabel={`${roundName} done`}
      >
        <CheckPop checked={done} style={styles.check} checkedStyle={styles.checkDone}>
          <Ionicons name="checkmark" size={14} color={colors.onDone} />
        </CheckPop>
      </HoverTouchable>
    </View>
  );
}


const makeStyles = (colors: Colors) => StyleSheet.create({
  row: {
    flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm,
    paddingHorizontal: spacing.md, paddingVertical: spacing.smd,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator,
  },
  badgeButton: {
    width: ROUND_COL_WIDTH, minHeight: 32, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.bgTertiary, borderRadius: radius.sm,
  },
  number: { color: colors.textSecondary, fontSize: font.md, fontWeight: fontWeight.semibold },
  badge: { color: colors.orangeText, fontSize: font.md, fontWeight: fontWeight.bold },
  parts: { flex: 1, gap: spacing.smd },
  part: { gap: spacing.xs },
  partTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  letter: { width: 14, color: colors.textTertiary, fontSize: font.xs, fontWeight: fontWeight.semibold, paddingTop: 3 },
  partName: { flex: 1, color: colors.text, fontSize: font.md, fontWeight: fontWeight.semibold },
  cells: { flexDirection: 'row', gap: spacing.sm, paddingLeft: 14 + spacing.sm },
  cellWrap: { alignItems: 'center', gap: 2 },
  cell: {
    width: 64, minHeight: 32, borderRadius: radius.sm, backgroundColor: colors.bgTertiary,
    color: colors.text, fontSize: font.md, fontVariant: ['tabular-nums'], paddingVertical: 0,
  },
  cellPlanned: { color: colors.textTertiary },
  unit: { color: colors.textTertiary, fontSize: font.xxs },
  prev: { color: colors.textTertiary, fontSize: font.sm, paddingLeft: 14 + spacing.sm, fontVariant: ['tabular-nums'] },
  checkCol: { width: 28, alignItems: 'center', paddingTop: 4 },
  check: {
    width: 24, height: 24, borderRadius: 8, borderWidth: 1.5, borderColor: colors.controlBorder,
    alignItems: 'center', justifyContent: 'center',
  },
  checkDone: { backgroundColor: colors.done, borderColor: colors.doneEdge },
});
