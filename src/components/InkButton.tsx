import React, { useMemo } from 'react';
import { StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import { PressableScale } from './PressableScale';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, spacing, type Colors } from '../theme';

interface Props {
  label: string;
  onPress: () => void;
  /**
   * `solid` is a section's one main action ("End fast"). `outline` is the same
   * action offered on each of several rows ("Log" beside every planned meal),
   * where a column of filled buttons would outweigh the names they act on.
   */
  variant?: 'solid' | 'outline';
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * The button for the one thing a section or a row is there to do, sitting at
 * the end of the line it acts on. `InlineAction` is the quieter one, for adding
 * to a list or for the actions beside this.
 */
export function InkButton({ label, onPress, variant = 'solid', accessibilityLabel, style }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const outline = variant === 'outline';
  return (
    <PressableScale
      style={[styles.button, outline && styles.outline, style]}
      onPress={onPress}
      hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
      accessibilityLabel={accessibilityLabel ?? label}
    >
      <Text style={[styles.label, outline && styles.labelOutline]} numberOfLines={1}>{label}</Text>
    </PressableScale>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  button: {
    minHeight: 40,
    paddingHorizontal: spacing.md + 2,
    paddingVertical: spacing.sm,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accentFill,
  },
  outline: {
    minHeight: 36,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.controlBorder,
    backgroundColor: 'transparent',
  },
  label: { color: colors.onAccent, fontSize: font.md, fontWeight: fontWeight.bold },
  labelOutline: { color: colors.text },
});
