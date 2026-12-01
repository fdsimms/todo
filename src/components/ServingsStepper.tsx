import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { PressableScale } from './PressableScale';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, iconSize, radius, spacing, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { canStep, stepCount } from '../utils/stepper';
import { describeServings, SERVINGS_RANGE, SERVINGS_STEP } from '../utils/savedMealScale';

interface Props {
  servings: number;
  onChange: (servings: number) => void;
  /** The saved meal's name, for the keys' accessibility labels. */
  meal: string;
  /** Draws the pill but ignores presses, while the row is finishing its completion. */
  disabled?: boolean;
}

/**
 * The `− 2 servings +` pill on a task row that logs a saved meal. It stands in
 * for the "Logs to food log" chip, the way `DoseStepper` stands in for a dose's,
 * and is built the same way: 24pt keys on a row's meta line, 44pt of touch area
 * through `hitSlop`. Unlike a dose there is no sheet behind the label, since a
 * saved meal has no unit to change.
 */
export function ServingsStepper({ servings, onChange, meal, disabled = false }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const step = (delta: number) => {
    const next = stepCount(servings, delta, SERVINGS_RANGE);
    if (next === null || next === servings) return;
    haptics.tap();
    onChange(next);
  };

  const key = (delta: number, icon: 'remove' | 'add', verb: string) => {
    const enabled = !disabled && canStep(servings, delta, SERVINGS_RANGE);
    return (
      <PressableScale
        style={[styles.key, !enabled && styles.keyDisabled]}
        onPress={() => step(delta)}
        disabled={!enabled}
        hitSlop={{ top: 8, bottom: 8, left: delta < 0 ? 8 : 0, right: delta > 0 ? 8 : 0 }}
        accessibilityLabel={`${verb} servings of ${meal}`}
        accessibilityState={{ disabled: !enabled }}
      >
        <Ionicons name={icon} size={iconSize.xs} color={colors.accentText} />
      </PressableScale>
    );
  };

  return (
    <View style={styles.wrap}>
      {key(-SERVINGS_STEP, 'remove', 'Decrease')}
      <Text style={styles.label} numberOfLines={1} accessibilityLabel={`Logs ${describeServings(servings)} of ${meal}`}>
        {describeServings(servings)}
      </Text>
      {key(SERVINGS_STEP, 'add', 'Increase')}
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
