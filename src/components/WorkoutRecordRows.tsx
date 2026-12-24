import type { DistanceUnit } from '../utils/distanceUnit';
import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { Exercise } from '../types';
import { useColors } from '../theme/ThemeContext';
import { fontWeight, spacing, type Colors } from '../theme';
import { rowMeta, rowTitle } from '../theme/textStyles';
import { RecordBadge } from './RecordBadge';
import { catalogExercise } from '../utils/exerciseCatalog';
import type { ExerciseRecordsSummary } from '../utils/workoutRecords';
import { formatRecordChange, recordLabel } from '../utils/workoutRecordText';
import { weightScale } from '../utils/dumbbellLoad';
import { useSettingsStore } from '../store/useSettingsStore';
import type { WeightUnit } from '../utils/weightLog';

interface Props {
  /** What the workout beat, from `sessionRecordSummary`. */
  records: readonly ExerciseRecordsSummary[];
  /** The exercise rows, to name each exercise and read what kind it is. */
  exercises: readonly Exercise[];
  unit: WeightUnit;
  distanceUnit: DistanceUnit;
}

/**
 * The records one workout set, one block per exercise: its name, then each
 * record as "Estimated 1RM   102 kg → 104.5 kg". Workout mode's finish summary
 * and the workout page both draw it, so a record reads the same on both; the
 * caller draws the section label above it and hides the section when there
 * are none.
 */
export function WorkoutRecordRows({ records, exercises, unit, distanceUnit }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const dumbbellEntry = useSettingsStore(st => st.dumbbellEntry);
  return (
    <View>
      {records.map((r, i) => {
        const info = catalogExercise(exercises, r.exerciseId);
        const kind = info?.kind ?? 'weight_reps';
        const name = info?.name ?? 'Unknown exercise';
        const scale = weightScale(info, dumbbellEntry);
        return (
          <View
            key={r.exerciseId}
            style={[styles.row, i > 0 && styles.rowSep]}
            accessible
            accessibilityLabel={`${name}. ${r.records.map(e => {
              const change = formatRecordChange(e, kind, unit, distanceUnit, scale);
              return `${recordLabel(e.type, kind, e.reps)}, up from ${change.before} to ${change.after}`;
            }).join('. ')}`}
          >
            <View style={styles.head}>
              <RecordBadge />
              <Text style={styles.name}>{name}</Text>
            </View>
            {r.records.map(e => {
              const change = formatRecordChange(e, kind, unit, distanceUnit, scale);
              return (
                <View key={`${e.type}-${e.reps ?? 0}`} style={styles.line}>
                  <Text style={styles.label}>{recordLabel(e.type, kind, e.reps)}</Text>
                  <Text style={styles.value}>
                    <Text style={styles.before}>{`${change.before} → `}</Text>
                    {change.after}
                  </Text>
                </View>
              );
            })}
          </View>
        );
      })}
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  row: { paddingVertical: spacing.smd },
  rowSep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.smd },
  name: { ...rowTitle(colors), flex: 1, minWidth: 0 },
  line: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.smd, marginTop: spacing.xs },
  label: { ...rowMeta(colors), flex: 1 },
  value: { ...rowMeta(colors), flexShrink: 0, color: colors.text, fontWeight: fontWeight.semibold, fontVariant: ['tabular-nums'], textAlign: 'right' },
  before: { color: colors.textSecondary, fontWeight: fontWeight.regular },
});
