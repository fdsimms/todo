import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, radius, spacing, type Colors } from '../theme';
import { mergedBadgeLabel } from '../utils/mergeCalendarEvents';

/**
 * The mark on a timeline block that stands for one event on several calendars
 * (`mergeDuplicateEvents`): "3 calendars" in its own row at the foot of a block with
 * room for it (`MERGED_BADGE_ROW_HEIGHT`, which the callers take off the lines
 * left for the address), a short "×3" at the right edge of one without. Shared by the Day and
 * 3 Day timelines so the two can't word it differently. Draws over the block
 * and takes no touches, so a tap still opens the event.
 */
export function MergedCalendarsBadge({ calendarCount, blockHeight }: { calendarCount: number; blockHeight: number }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { text, compact } = mergedBadgeLabel(calendarCount, blockHeight);
  return (
    <View pointerEvents="none" style={[styles.pill, compact ? styles.pillCompact : styles.pillFull]}>
      <Text style={styles.text} numberOfLines={1}>{text}</Text>
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  pill: {
    alignSelf: 'flex-end',
    paddingHorizontal: spacing.xsm,
    borderRadius: radius.full,
    backgroundColor: colors.bgSunken,
  },
  pillFull: { marginTop: 'auto' },
  pillCompact: { position: 'absolute', right: spacing.xs, top: spacing.xxs },
  text: {
    fontSize: font.xxs,
    fontWeight: fontWeight.semibold,
    color: colors.textSecondary,
  },
});
