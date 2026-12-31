import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CardSheet, useCardSheet } from './CardSheet';
import { CountStepper } from './CountStepper';
import { HelpText } from './HelpText';
import { InlineAction } from './InlineAction';
import { SheetHeaderButton } from './SheetHeaderButton';
import { useColors } from '../theme/ThemeContext';
import { spacing, font, fontWeight, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { BUTTON_LABEL } from '../copy/shared';
import type { ProgressionScheme } from '../types';
import { PROGRESSION_LABELS } from '../utils/workoutRoutine';

export const REP_RANGE_MIN = 1;
export const REP_RANGE_MAX = 100;
/** Where the stepper starts for an exercise with no range yet. */
export const REP_RANGE_DEFAULT = { repsMin: 8, repsMax: 12 };

interface Props {
  visible: boolean;
  /** The scheme being chosen. Rep range asks for a range, Linear for one number. */
  scheme: 'double' | 'linear';
  /** Where the steppers start each time the card opens: the range kept for the exercise, else the default. */
  initial: { repsMin: number; repsMax: number };
  /** True when the choice can't be saved to a routine (`progressionHome`), which the card says. */
  workoutOnly: boolean;
  /** Takes the choice and the range. The card closes after it. */
  onUse: (scheme: ProgressionScheme, range: { repsMin: number; repsMax: number }) => void;
  onClose: () => void;
}

/**
 * The rep target a Rep range or Linear choice needs, asked for in workout mode
 * when the exercise has none. It is saved with the scheme: to the routine, or
 * on the workout alone (`WorkoutSession.repTargetOverrides`).
 */
export function RepRangeSheet({ visible, scheme, initial, workoutOnly, onUse, onClose }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const card = useCardSheet();
  const dismiss = () => card.close(onClose);
  const [min, setMin] = useState(initial.repsMin);
  const [max, setMax] = useState(initial.repsMax);
  // Reseed on each opening, so a range from the last exercise doesn't linger.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) { setMin(initial.repsMin); setMax(initial.repsMax); }
  }
  const single = scheme === 'linear';
  const label = PROGRESSION_LABELS[scheme];

  return (
    <CardSheet name="RepRangeSheet" visible={visible} controller={card} onRequestClose={dismiss}>
      <View style={styles.card}>
        <View style={styles.headerRow}>
          <SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={dismiss} minWidth={56} />
          <Text style={styles.heading}>{label}</Text>
          <View style={styles.headerSpacer} />
        </View>
        <HelpText style={styles.sub}>
          {single
            ? 'Add weight after each workout where every set reaches this many reps.'
            : 'Add weight once every set reaches the most reps.'}
        </HelpText>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>{single ? 'Reps per set' : 'Fewest reps'}</Text>
          <CountStepper
            value={min}
            onChange={n => {
              const next = n ?? REP_RANGE_MIN;
              setMin(next);
              if (single || next > max) setMax(next);
            }}
            min={REP_RANGE_MIN}
            max={REP_RANGE_MAX}
            label={single ? 'Reps per set' : 'Fewest reps'}
          />
        </View>
        {!single && (
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Most reps</Text>
            <CountStepper
              value={max}
              onChange={n => {
                const next = n ?? REP_RANGE_MIN;
                setMax(next);
                if (next < min) setMin(next);
              }}
              min={REP_RANGE_MIN}
              max={REP_RANGE_MAX}
              label="Most reps"
            />
          </View>
        )}
        {workoutOnly && <HelpText style={styles.note}>Used for this workout only.</HelpText>}
        <View style={styles.actions}>
          <InlineAction
            label={`Use ${label}`}
            onPress={() => { haptics.tap(); card.close(() => { onUse(scheme, { repsMin: min, repsMax: single ? min : max }); onClose(); }); }}
            accessibilityLabel={`Use ${label} with ${single ? `${min} reps` : `${min} to ${max} reps`}`}
          />
        </View>
      </View>
    </CardSheet>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  card: { paddingBottom: spacing.md },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
  },
  headerSpacer: { minWidth: 56 },
  heading: {
    flex: 1,
    textAlign: 'center',
    color: colors.text,
    fontSize: font.lg,
    fontWeight: fontWeight.semibold,
  },
  sub: { color: colors.textTertiary, fontSize: font.xs, paddingHorizontal: spacing.md, paddingTop: spacing.smd, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, paddingHorizontal: spacing.md, paddingTop: spacing.md, minHeight: 44 },
  rowLabel: { flexShrink: 1, color: colors.text, fontSize: font.md, fontWeight: fontWeight.semibold },
  note: { color: colors.textSecondary, fontSize: font.sm, paddingHorizontal: spacing.md, paddingTop: spacing.smd, textAlign: 'center' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, paddingHorizontal: spacing.md, paddingTop: spacing.md },
});
