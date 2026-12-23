import React, { useEffect, useMemo, useRef } from 'react';
import { StyleSheet, Text, type StyleProp, type TextStyle } from 'react-native';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, interaction, spacing, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { registerCommit } from '../utils/keyActions';
import { HoverTouchable } from './HoverTouchable';

interface Props {
  label: string;
  onPress: () => void;
  /**
   * `confirm` is the action that finishes the sheet (Save / Done / Add): the
   * gold of finishing with ink on it, the one filled thing in the row.
   * `cancel` is the way out, in plain text.
   */
  role?: 'confirm' | 'cancel';
  disabled?: boolean;
  accessibilityLabel?: string;
  /**
   * Reserves a matching width on the lighter side of the header so the title
   * stays optically centered when the two buttons have different labels.
   */
  minWidth?: number;
  style?: StyleProp<TextStyle>;
}

/**
 * The button in a sheet's header: Cancel, Save, Done, Add.
 *
 * It exists as a component because the same button had been written out in
 * twelve files, in three sizes and two colors.
 */
export function SheetHeaderButton({
  label,
  onPress,
  role = 'confirm',
  disabled = false,
  accessibilityLabel,
  minWidth,
  style,
}: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  // A form's confirm button is what ⌘Return presses (`registerCommit`). Registered
  // once for as long as it is mounted, with the latest press and disabled state read
  // through a ref: re-registering on each render would move it to the top of the
  // stack every time it re-rendered, and a Save under a picker would then answer for
  // the picker. Mount order is what puts the frontmost form's button on top.
  const latest = useRef({ onPress, disabled });
  latest.current = { onPress, disabled };
  useEffect(() => {
    if (role !== 'confirm') return;
    return registerCommit(() => latest.current.onPress(), () => !latest.current.disabled);
  }, [role]);

  const confirm = role === 'confirm';
  // A disabled button still takes the press, to say no: a Save that does
  // nothing when tapped reads as the app not noticing. It never calls onPress,
  // and it doesn't dim on press, since nothing happened.
  return (
    <HoverTouchable
      onPress={disabled ? refuse : onPress}
      hitSlop={8}
      style={confirm && [styles.pill, minWidth !== undefined && { minWidth }, disabled && styles.disabled]}
      activeOpacity={disabled ? 1 : interaction.activeOpacity}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
    >
      <Text
        style={[
          styles.label,
          confirm ? styles.confirm : disabled && styles.disabled,
          !confirm && minWidth !== undefined && { minWidth },
          style,
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </HoverTouchable>
  );
}

const PILL_HEIGHT = 36;

function refuse() {
  haptics.error();
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  label: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.medium },
  // Taller than the line of text the row was sized for, so it takes the
  // difference back out of the row's padding and no header grows.
  pill: {
    minHeight: PILL_HEIGHT, marginVertical: -(PILL_HEIGHT - 18) / 2,
    paddingHorizontal: spacing.md, borderRadius: 12,
    backgroundColor: colors.done, alignItems: 'center', justifyContent: 'center',
  },
  confirm: { color: colors.onDone, fontWeight: fontWeight.bold },
  disabled: { opacity: 0.4 },
});
