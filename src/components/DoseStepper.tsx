import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { PressableScale } from './PressableScale';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, iconSize, interaction, radius, spacing, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { canStep, stepCount, type StepRange } from '../utils/stepper';
import { DOSE_UNITS, formatDose } from '../utils/medicationLog';

/**
 * A counted dose (tablets, sprays) is one whole number: at least 1, and no more
 * than a bottle's worth. A measured one (g, mg) steps by `step` and keeps two
 * places, so an amount typed as 2.5 g steps to 3.5 rather than rounding to 4.
 */
function doseRange(unit: string, step: number): StepRange {
  const counted = DOSE_UNITS.some(u => u.value === unit && u.plural !== null);
  return counted ? { min: 1, max: 99 } : { min: step, max: 9999, step, places: 2 };
}

interface Props {
  amount: number;
  unit: string;
  /** How far one press moves the amount: 1 for a counted unit, `doseStep` for a measured one. */
  step: number;
  onChange: (amount: number) => void;
  /** Tapping the amount opens the full dose sheet, where the unit can change too. */
  onOpenSheet: () => void;
  medication: string;
  /** Draws the pill but ignores presses, while the row is finishing its completion. */
  disabled?: boolean;
}

/**
 * The `− 2 sprays +` pill on a task row that logs a dose of its own medicine.
 * It replaces the "Logs 2 sprays" chip, which hid the amount behind a dropdown
 * and repeated what the title often already says. The unit sits inside the pill,
 * so no "Logs" word is needed.
 *
 * Deliberately smaller than `CountStepper` (44pt keys), which is built for an
 * editor row: this lives in a row's meta line next to 11pt chips, so the keys
 * are 24pt wide and reach 44pt of touch area through `hitSlop` instead.
 * A counted unit steps by 1; a measured one (g, mg, ml) by `doseStep`
 * (`completionLogChips`' `stepper`).
 */
export function DoseStepper({ amount, unit, step: stepSize, onChange, onOpenSheet, medication, disabled = false }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const label = formatDose({ amount, unit, strength: null }) ?? `${amount} ${unit}`;

  const range = doseRange(unit, stepSize);
  const step = (delta: number) => {
    const next = stepCount(amount, delta * stepSize, range);
    if (next === null || next === amount) return;
    haptics.tap();
    onChange(next);
  };

  const key = (delta: number, icon: 'remove' | 'add', verb: string) => {
    const enabled = !disabled && canStep(amount, delta * stepSize, range);
    return (
      <PressableScale
        style={[styles.key, !enabled && styles.keyDisabled]}
        onPress={() => step(delta)}
        disabled={!enabled}
        hitSlop={{ top: 8, bottom: 8, left: delta < 0 ? 8 : 0, right: delta > 0 ? 8 : 0 }}
        accessibilityLabel={`${verb} ${medication} dose`}
        accessibilityState={{ disabled: !enabled }}
      >
        <Ionicons name={icon} size={iconSize.xs} color={colors.accentText} />
      </PressableScale>
    );
  };

  return (
    <View style={styles.wrap}>
      {key(-1, 'remove', 'Decrease')}
      <TouchableOpacity
        onPress={() => { haptics.tap(); onOpenSheet(); }}
        disabled={disabled}
        activeOpacity={interaction.activeOpacity}
        accessibilityRole="button"
        accessibilityLabel={`Logs ${label}. Change the unit`}
      >
        <Text style={styles.label} numberOfLines={1}>{label}</Text>
      </TouchableOpacity>
      {key(1, 'add', 'Increase')}
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    backgroundColor: colors.accentSubtle,
    borderRadius: radius.full,
  },
  key: {
    width: 28,
    paddingVertical: spacing.xsm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyDisabled: { opacity: 0.4 },
  label: {
    color: colors.accentText,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    fontVariant: ['tabular-nums'],
  },
});
