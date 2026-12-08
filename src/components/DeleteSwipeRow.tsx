import React, { useMemo, useRef } from 'react';
import { StyleSheet, Text, TouchableOpacity, View, type StyleProp, type ViewStyle } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Swipeable } from 'react-native-gesture-handler';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, iconSize, spacing, interaction, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { BUTTON_LABEL } from '../copy/shared';

/** The width of the revealed panel, the same 80 `SwipeableRow` uses. */
const PANEL_WIDTH = 80;

interface Props {
  /** Runs on a tap of the panel. The caller asks first (`confirmDelete`). */
  onDelete: () => void;
  /** The panel's word. Defaults to Delete; a row that offers a choice says Remove. */
  label?: string;
  /** Spoken label of the panel, e.g. `Delete the 8:00 AM alarm`. */
  accessibilityLabel: string;
  /** Turns the gesture off without unmounting the row (an alarm whose mission is owed). */
  enabled?: boolean;
  /** The card's margins and radius. The row inside is flush, as `SwipeableRow` asks. */
  style?: StyleProp<ViewStyle>;
  /** Solid face the row slides on, so the panel never shows through it. */
  faceColor: string;
  children: React.ReactNode;
}

/**
 * A row whose only swipe is a red Delete panel behind a left swipe, for a list
 * with no bulk mode and nothing else to offer (the alarms on Alarms & Reminders).
 *
 * Like `RoutineSwipeRow`, **nothing commits on a swipe**: the panel stays open
 * and deletes on a tap, because a full swipe that deletes by accident is what
 * `SwipeableRow`'s "nothing destructive on a swipe" rule is there to prevent.
 * That is also why this is not a `SwipeableRow`, whose panels run on release.
 */
export function DeleteSwipeRow({ onDelete, label = BUTTON_LABEL.delete, accessibilityLabel, enabled = true, style, faceColor, children }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const ref = useRef<Swipeable>(null);

  const renderRight = () => (
    <TouchableOpacity
      activeOpacity={interaction.activeOpacity}
      style={styles.panel}
      onPress={() => {
        haptics.tap();
        ref.current?.close();
        onDelete();
      }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      <Ionicons name="trash-outline" size={iconSize.md} color={colors.onFill} />
      <Text style={styles.label}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={[styles.clip, style]}>
      <Swipeable
        ref={ref}
        renderRightActions={renderRight}
        overshootRight={false}
        friction={2}
        enabled={enabled}
        childrenContainerStyle={{ backgroundColor: faceColor }}
      >
        {children}
      </Swipeable>
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  clip: { overflow: 'hidden' },
  panel: {
    width: PANEL_WIDTH,
    backgroundColor: colors.redFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xxs,
  },
  label: { color: colors.onFill, fontSize: font.xs, fontWeight: fontWeight.semibold },
});
