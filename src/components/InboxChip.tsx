import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { PressableScale } from './PressableScale';
import { AnimatedNumber } from './AnimatedNumber';
import { useColors } from '../theme/ThemeContext';
import { spacing, font, fontWeight, radius, border, iconSize, textScale, type Colors } from '../theme';

interface Props {
  /** Tasks and suggestions waiting to be sorted. The chip is not drawn at zero, by its host. */
  count: number;
  onPress: () => void;
}

/**
 * The chip at the front of Today's glance strip while the Inbox has something in
 * it. It is the only chip that goes somewhere instead of opening a card, which
 * is why it is not one of `GlanceChip`s: the strip's ring and cards belong to the
 * chips that open. Its count is the Inbox's red badge, the same one the
 * menu under the title uses, so the two read as one thing.
 */
export function InboxChip({ count, onPress }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <PressableScale
      onPress={onPress}
      style={styles.chip}
      accessibilityRole="button"
      accessibilityLabel={`Inbox, ${count} to sort`}
      accessibilityHint="Opens the Inbox"
    >
      <Ionicons name="file-tray-outline" size={iconSize.xs} color={colors.accent} />
      <Text style={styles.label} numberOfLines={1}>Inbox</Text>
      <View style={styles.badge}>
        <AnimatedNumber
          text={String(count)}
          value={count}
          style={styles.badgeText}
          maxFontSizeMultiplier={textScale.badge}
        />
      </View>
    </PressableScale>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xsm,
    minHeight: 36,
    paddingHorizontal: spacing.smd,
    borderRadius: radius.full,
    borderWidth: border.sm,
    borderColor: 'transparent',
    backgroundColor: colors.accentSubtle,
  },
  label: { fontSize: font.sm, fontWeight: fontWeight.semibold, color: colors.text },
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
