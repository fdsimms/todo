import React, { useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CardSheet, type CardAnchor } from './CardSheet';
import { AnimatedNumber } from './AnimatedNumber';
import { useColors } from '../theme/ThemeContext';
import { spacing, font, fontWeight, radius, border, iconSize, interaction, textScale, type Colors } from '../theme';
import { haptics } from '../utils/haptics';

export interface TodayListMenuRow {
  id: string;
  label: string;
  /** How many tasks the list holds, when that is worth saying (the two lists of tasks nobody has placed). Zero draws nothing. */
  count: number;
  /** Draws the count as a filled badge instead of plain text: the Inbox, which is the one to act on. */
  badge?: boolean;
  /** What a screen reader says after the label when `count` is above zero ("to sort"). */
  countSpoken?: string;
}

interface Props {
  visible: boolean;
  onClose: () => void;
  rows: readonly TodayListMenuRow[];
  /** The list on screen, ticked. */
  selectedId: string;
  onSelect: (id: string) => void;
  /** Where the title was tapped, so the menu opens from it. See `CardSheet`. */
  anchor?: CardAnchor | null;
}

/**
 * The menu under Today's title: Today, Later, Unscheduled and Inbox, one row
 * each. It replaced a row of pills under the header, which cost a line of
 * screen for a switch most days never use. The Inbox is the list that gets new
 * things on its own, so it is the one whose count is a badge; the glance strip
 * shows the same count as a chip while it is above zero.
 */
export function TodayListMenu({ visible, onClose, rows, selectedId, onSelect, anchor }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <CardSheet
      name="TodayListMenu"
      visible={visible}
      onClose={onClose}
      anchor={anchor}
      popoverWidth={260}
      scrimLabel="Close menu"
    >
      <View>
        {rows.map((row, i) => {
          const selected = row.id === selectedId;
          return (
            <React.Fragment key={row.id}>
              {i > 0 && <View style={styles.sep} />}
              <TouchableOpacity
                style={styles.row}
                onPress={() => {
                  haptics.tap();
                  onSelect(row.id);
                }}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={
                  row.count > 0 && row.countSpoken ? `${row.label}, ${row.count} ${row.countSpoken}` : row.label
                }
              >
                <Text style={[styles.label, selected && styles.labelSelected]} numberOfLines={1}>{row.label}</Text>
                {row.count > 0 && (row.badge ? (
                  <View style={styles.badge}>
                    <AnimatedNumber
                      text={String(row.count)}
                      value={row.count}
                      style={styles.badgeText}
                      maxFontSizeMultiplier={textScale.badge}
                    />
                  </View>
                ) : (
                  <Text style={styles.count}>{row.count}</Text>
                ))}
                {selected && <Ionicons name="checkmark" size={iconSize.md} color={colors.accentText} />}
              </TouchableOpacity>
            </React.Fragment>
          );
        })}
      </View>
    </CardSheet>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    minHeight: 52,
  },
  sep: { height: border.hairline, backgroundColor: colors.separator, marginLeft: spacing.md },
  label: { flex: 1, fontSize: font.md, fontWeight: fontWeight.medium, color: colors.text },
  labelSelected: { fontWeight: fontWeight.semibold },
  count: { fontSize: font.sm, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  badge: {
    minWidth: 20,
    paddingHorizontal: spacing.xsm,
    paddingVertical: spacing.xxs,
    borderRadius: radius.full,
    backgroundColor: colors.redFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontSize: font.xxs, fontWeight: fontWeight.bold, color: colors.onFill },
});
