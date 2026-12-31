import React, { useMemo, useState } from 'react';
import { Text, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ActionMenu } from './ActionMenu';
import type { CardAnchor } from './CardSheet';
import { PressableScale } from './PressableScale';
import { useHeaderColors } from '../theme/ThemeContext';
import { spacing, font, fontWeight, iconSize, radius, border, textScale, type Colors } from '../theme';
import { haptics } from '../utils/haptics';

export type CalendarViewMode = 'day' | 'threeDay' | 'week' | 'month' | 'schedule';

const VIEWS: { key: CalendarViewMode; label: string }[] = [
  { key: 'day', label: 'Day' },
  { key: 'threeDay', label: '3 Day' },
  { key: 'week', label: 'Week' },
  { key: 'month', label: 'Month' },
  { key: 'schedule', label: 'Schedule' },
];

/**
 * The Calendar header's view switcher: the view's name on a pill, opening the
 * five of them. Picking the one already showing goes to its top.
 */
export function CalendarViewMenu({ view, onSelect }: { view: CalendarViewMode; onSelect: (view: CalendarViewMode) => void }) {
  const colors = useHeaderColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<CardAnchor | null>(null);
  const label = VIEWS.find(v => v.key === view)!.label;

  return (
    <>
      <PressableScale
        style={styles.pill}
        hitSlop={{ top: spacing.sm, bottom: spacing.sm }}
        onPress={e => {
          haptics.tap();
          setAnchor({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });
          setOpen(true);
        }}
        accessibilityLabel={`${label} view`}
        accessibilityHint="Changes the calendar view."
      >
        <Text style={styles.label} numberOfLines={1} maxFontSizeMultiplier={textScale.badge}>{label}</Text>
        <Ionicons name="chevron-down" size={iconSize.xs} color={colors.text} />
      </PressableScale>
      <ActionMenu
        visible={open}
        title="View"
        actions={VIEWS.map(v => ({ key: v.key, label: v.label, checked: v.key === view, onPress: () => onSelect(v.key) }))}
        anchor={anchor}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
    minHeight: 30,
    paddingHorizontal: spacing.sm,
    marginRight: spacing.xxs,
    borderRadius: radius.full,
    borderWidth: border.sm,
    borderColor: colors.controlBorder,
  },
  label: {
    color: colors.text,
    fontSize: font.sm,
    fontWeight: fontWeight.semibold,
  },
});
