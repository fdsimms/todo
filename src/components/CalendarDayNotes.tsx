import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColors } from '../theme/ThemeContext';
import { font, iconSize, interaction, radius, spacing, type Colors } from '../theme';
import { haptics } from '../utils/haptics';

/** One fact about a day that isn't an event on the calendar: a trip, a meal, a birthday, a deadline. */
export interface DayNote {
  key: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  text: string;
  /** Where it leads, for a line with somewhere to go. */
  onPress?: () => void;
  label?: string;
}

/** A day's notes above its agenda: a card of their own, or rows of the day's section card (`onCard`). */
export function CalendarDayNotes({ lines, onCard = false }: { lines: DayNote[]; onCard?: boolean }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <View style={onCard ? styles.onCard : styles.card}>
      {lines.map((line, i) => {
        const body = (
          <>
            <Ionicons name={line.icon} size={iconSize.sm} color={colors.textSecondary} />
            <Text style={styles.text} numberOfLines={1}>{line.text}</Text>
            {line.onPress && <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />}
          </>
        );
        const rowStyle = [styles.row, i > 0 && styles.divided];
        return line.onPress ? (
          <TouchableOpacity
            key={line.key}
            style={rowStyle}
            activeOpacity={interaction.activeOpacity}
            onPress={() => { haptics.tap(); line.onPress!(); }}
            accessibilityRole="button"
            accessibilityLabel={line.label}
          >
            {body}
          </TouchableOpacity>
        ) : (
          <View key={line.key} style={rowStyle}>{body}</View>
        );
      })}
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  card: {
    marginHorizontal: spacing.md,
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.smd,
  },
  onCard: { paddingHorizontal: spacing.md },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.smd,
  },
  divided: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.separator,
  },
  text: {
    flex: 1,
    color: colors.text,
    fontSize: font.md,
  },
});
