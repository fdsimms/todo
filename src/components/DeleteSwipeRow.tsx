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
  /**
   * Runs when a swipe passes halfway and lets go, and on a tap of the panel.
   * The caller must ask first (`confirmDelete`): a swipe reaches it directly.
   */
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
 * **A swipe past halfway runs `onDelete` on release**, the way a row on Today
 * enters selection mode, and the row springs straight back (`springBackOnOpen`).
 * That is safe only because every caller's `onDelete` is a question
 * (`confirmDelete`), never the deletion itself; it is also why a panel left
 * open to be tapped is no longer needed. It is not a `SwipeableRow`, whose
 * panels are fixed actions that don't include a red Delete.
 */
export function DeleteSwipeRow({ onDelete, label = BUTTON_LABEL.delete, accessibilityLabel, enabled = true, style, faceColor, children }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const ref = useRef<Swipeable>(null);
  // One ask per swipe: Swipeable can report the open more than once.
  const committed = useRef(false);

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
        onSwipeableOpenStartDrag={() => { committed.current = false; }}
        // `direction` names the panel that would open, so 'right' is a left swipe.
        // The ask runs a frame after the release so the spring back starts first
        // (see `commitAfterFrame` in SwipeableRow).
        onSwipeableWillOpen={() => {
          if (committed.current) return;
          committed.current = true;
          haptics.impactLight();
          requestAnimationFrame(onDelete);
        }}
        springBackOnOpen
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
