import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColors } from '../../theme/ThemeContext';
import { spacing, font, fontWeight, iconSize, interaction, type Colors } from '../../theme';
import { HelpText } from '../../components/HelpText';
import { InlineAction } from '../../components/InlineAction';
import { CALENDAR_COLOR_CHOICES } from '../../utils/calendarColors';
import { animateLayout } from '../../utils/layoutAnimation';
import { haptics } from '../../utils/haptics';

export interface CalendarColorOption {
  id: string;
  title: string;
  /** The color the device gives the calendar, which a reset goes back to. */
  deviceColor: string;
}

interface Props {
  calendars: readonly CalendarColorOption[];
  /** The colors the person picked, by calendar id. */
  overrides: Readonly<Record<string, string>>;
  onPick: (calendarId: string, color: string | null) => void;
}

const SWATCH = 30;

/**
 * The choices under Settings' "Calendar colors" row: one row per calendar
 * being read, and the one tapped opens a row of swatches under it. Built like
 * `SettingsChoiceTray` (a `bgSunken` region under its row), but a calendar
 * here is not selected, it is edited, so only one is open at a time.
 */
export function CalendarColorsTray({ calendars, overrides, onPick }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <View style={styles.tray}>
      <HelpText style={styles.caption}>Tap a calendar to change its color</HelpText>
      {calendars.map(calendar => {
        const picked = overrides[calendar.id];
        const shown = picked ?? calendar.deviceColor;
        const open = openId === calendar.id;
        return (
          <View key={calendar.id}>
            <TouchableOpacity
              style={styles.option}
              activeOpacity={interaction.activeOpacity}
              onPress={() => {
                haptics.tap();
                animateLayout();
                setOpenId(open ? null : calendar.id);
              }}
              accessibilityRole="button"
              accessibilityState={{ expanded: open }}
              accessibilityLabel={`${calendar.title} color`}
            >
              <View style={[styles.dot, { backgroundColor: shown || colors.textTertiary }]} />
              <Text style={styles.optionText} numberOfLines={1}>{calendar.title}</Text>
              <Ionicons
                name={open ? 'chevron-up' : 'chevron-down'}
                size={iconSize.sm}
                color={colors.textTertiary}
              />
            </TouchableOpacity>
            {open && (
              <View style={styles.swatches}>
                {CALENDAR_COLOR_CHOICES.map(choice => {
                  const selected = choice.toLowerCase() === shown.toLowerCase();
                  return (
                    <TouchableOpacity
                      key={choice}
                      style={[styles.swatch, { backgroundColor: choice }, selected && styles.swatchSelected]}
                      activeOpacity={interaction.activeOpacity}
                      onPress={() => {
                        haptics.tap();
                        onPick(calendar.id, choice);
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`${calendar.title}, color ${choice}`}
                    />
                  );
                })}
                {picked !== undefined && (
                  <InlineAction
                    label="Use iPhone color"
                    variant="neutral"
                    surface="tray"
                    onPress={() => onPick(calendar.id, null)}
                    accessibilityLabel={`Use the iPhone color for ${calendar.title}`}
                  />
                )}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  tray: {
    backgroundColor: colors.bgSunken,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    gap: spacing.xxs,
  },
  caption: {
    color: colors.textSecondary, fontSize: font.xs, fontWeight: fontWeight.semibold,
    textTransform: 'uppercase', letterSpacing: 0.8,
    marginBottom: spacing.xs,
  },
  option: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.smd,
    paddingVertical: 10,
  },
  dot: { width: 14, height: 14, borderRadius: 7 },
  optionText: { flex: 1, color: colors.text, fontSize: font.md },
  swatches: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.smd,
    paddingLeft: 26, paddingBottom: spacing.smd, paddingTop: spacing.xs,
  },
  swatch: { width: SWATCH, height: SWATCH, borderRadius: SWATCH / 2 },
  swatchSelected: { borderWidth: 3, borderColor: colors.text },
});
