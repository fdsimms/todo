import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { PressableScale } from './PressableScale';
import { FactLines } from './FactLines';
import { useColors } from '../theme/ThemeContext';
import { border, font, fontWeight, iconSize, radius, spacing, type Colors } from '../theme';

/**
 * The two pieces of "mark an exercise done" in workout mode, kept out of the page's own file.
 * `MarkDoneButton` closes an exercise's card (a superset's last card, for the whole pair), and
 * `WorkoutDoneRow` is what it becomes in the Done list: its name, what was logged, and Reopen.
 */

interface ButtonProps {
  /** "Mark done", or "Mark superset done" under a superset's last card. */
  label: string;
  onPress: () => void;
}

export function MarkDoneButton({ label, onPress }: ButtonProps) {
  const colors = useColors();
  const styles = makeStyles(colors);
  return (
    <View style={styles.buttonWrap}>
      <PressableScale style={styles.button} onPress={onPress} haptic accessibilityLabel={label}>
        <View style={styles.badge}>
          <Ionicons name="checkmark" size={iconSize.xs} color={colors.onDone} />
        </View>
        <Text style={styles.buttonLabel}>{label}</Text>
      </PressableScale>
    </View>
  );
}

interface RowProps {
  name: string;
  /** What was logged, e.g. "2 of 2 sets done" and "25 × 10 each". */
  facts: string[];
  onReopen: () => void;
}

export function WorkoutDoneRow({ name, facts, onReopen }: RowProps) {
  const colors = useColors();
  const styles = makeStyles(colors);
  return (
    <View style={styles.row} accessible accessibilityLabel={`${name}, done. ${facts.join(', ')}`}>
      <View style={styles.badge}>
        <Ionicons name="checkmark" size={iconSize.xs} color={colors.onDone} />
      </View>
      <View style={styles.text}>
        <Text style={styles.name}>{name}</Text>
        <FactLines style={styles.summary} numberOfLines={3} facts={facts} />
      </View>
      <PressableScale
        style={styles.reopen}
        onPress={onReopen}
        haptic
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        accessibilityLabel={`Reopen ${name}`}
      >
        <Text style={styles.reopenLabel}>Reopen</Text>
      </PressableScale>
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  buttonWrap: { paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  button: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
    minHeight: 44, borderRadius: radius.md, backgroundColor: colors.bgTertiary,
  },
  buttonLabel: { color: colors.text, fontSize: font.lg, fontWeight: fontWeight.semibold },
  badge: {
    width: 18, height: 18, borderRadius: 9, backgroundColor: colors.done, borderWidth: border.sm, borderColor: colors.doneEdge,
    alignItems: 'center', justifyContent: 'center',
  },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.smd,
    backgroundColor: colors.bgSecondary, borderRadius: radius.md,
    paddingVertical: spacing.smd, paddingHorizontal: spacing.md, marginTop: spacing.xsm,
  },
  text: { flex: 1 },
  name: { color: colors.text, fontSize: font.lg, fontWeight: fontWeight.semibold },
  summary: { color: colors.textSecondary, fontSize: font.sm, marginTop: spacing.xxs },
  reopen: { paddingVertical: spacing.xs },
  reopenLabel: { color: colors.accentText, fontSize: font.md, fontWeight: fontWeight.semibold },
});
