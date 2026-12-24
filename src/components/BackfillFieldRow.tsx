import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColors } from '../theme/ThemeContext';
import { iconSize, interaction, spacing, type Colors } from '../theme';
import { rowMeta, rowTitle } from '../theme/textStyles';
import { NamedIcon } from './CoinIcon';

interface Props {
  /** An Ionicons name, or one of the drawn icons `NamedIcon` knows. */
  icon: string;
  label: string;
  /** What the field is for, in a sentence. */
  hint: string;
  /** How many are missing it, or that none are. */
  count: string;
  /** Nothing is missing it, so the count is dimmed. */
  done?: boolean;
  accessibilityLabel: string;
  /** Skips the hairline under the row. Set on the last of the list. */
  last?: boolean;
  onPress: () => void;
}

/** One field on the Backfill screen's list, whichever pool it belongs to. */
export function BackfillFieldRow({ icon, label, hint, count, done, accessibilityLabel, last, onPress }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <TouchableOpacity
      style={[styles.row, !last && styles.rule]}
      onPress={onPress}
      activeOpacity={interaction.activeOpacity}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      <NamedIcon name={icon} size={iconSize.lg} color={colors.text} />
      <View style={styles.body}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.meta}>{hint}</Text>
        <Text style={done ? styles.countDone : styles.count}>{count}</Text>
      </View>
      <Ionicons name="chevron-forward" size={iconSize.sm} color={colors.textTertiary} />
    </TouchableOpacity>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.smd,
  },
  rule: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator },
  body: { flex: 1, minWidth: 0 },
  label: { ...rowTitle(colors) },
  meta: { ...rowMeta(colors) },
  count: { ...rowMeta(colors), color: colors.text, marginTop: spacing.xxs },
  countDone: { ...rowMeta(colors), color: colors.textTertiary, marginTop: spacing.xxs },
});
