import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { FactLines } from './FactLines';
import { useColors } from '../theme/ThemeContext';
import { border, checkboxRadius, iconSize, interaction, spacing, type Colors } from '../theme';
import { rowMeta, rowTitle } from '../theme/textStyles';

interface Props {
  name: string;
  /** What was logged, e.g. "2 of 2 sets done" and "25 × 10 each". */
  facts: string[];
  onReopen: () => void;
}

/** An exercise in workout mode's Done list: the checked box, what was logged, and a tap to reopen it. */
export function WorkoutDoneRow({ name, facts, onReopen }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <TouchableOpacity
      style={styles.row}
      onPress={onReopen}
      activeOpacity={interaction.activeOpacity}
      accessibilityRole="button"
      accessibilityLabel={`${name}, done. ${facts.join(', ')}`}
      accessibilityHint="Reopens it"
    >
      <View style={styles.box}>
        <Ionicons name="checkmark" size={iconSize.sm} color={colors.onDone} />
      </View>
      <View style={styles.text}>
        <Text style={styles.name}>{name}</Text>
        <FactLines style={styles.detail} numberOfLines={3} facts={facts} />
      </View>
    </TouchableOpacity>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  row: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.smd,
    minHeight: interaction.minTouchTarget, paddingVertical: spacing.smd,
  },
  box: {
    width: iconSize.lg, height: iconSize.lg, borderRadius: checkboxRadius(iconSize.lg),
    backgroundColor: colors.done, borderWidth: border.sm, borderColor: colors.doneEdge,
    alignItems: 'center', justifyContent: 'center',
  },
  text: { flex: 1, minWidth: 0 },
  name: { ...rowTitle(colors) },
  detail: { ...rowMeta(colors), marginTop: spacing.xxs },
});
