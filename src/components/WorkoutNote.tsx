import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useColors } from '../theme/ThemeContext';
import { interaction, spacing, type Colors } from '../theme';
import { rowMeta } from '../theme/textStyles';

/**
 * A note on the open exercise: what it is over what it says, beside a rule that
 * sets it apart from the suggestion's rows. Tapped to edit where `onPress` is
 * given.
 */
export function WorkoutNote({ label, text, onPress, accessibilityLabel }: {
  label: string;
  text: string;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const body = (
    <>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.text}>{text}</Text>
    </>
  );
  if (!onPress) return <View style={styles.note} accessible>{body}</View>;
  return (
    <TouchableOpacity
      style={styles.note}
      onPress={onPress}
      activeOpacity={interaction.activeOpacity}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      {body}
    </TouchableOpacity>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  note: { marginTop: spacing.smd, paddingLeft: spacing.smd, borderLeftWidth: 3, borderLeftColor: colors.separator },
  label: { ...rowMeta(colors) },
  text: { ...rowMeta(colors), color: colors.text },
});
