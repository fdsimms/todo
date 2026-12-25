import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { openSettingsEntryById } from '../navigation/openScreen';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, interaction, spacing, type Colors } from '../theme';

/**
 * The way from "Read my calendar is off" to the switch that turns it on.
 * `inBody` is for a stack whose own gap already spaces it from the message above.
 */
export function CalendarSettingsLink({ inBody = false }: { inBody?: boolean }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <TouchableOpacity
      style={[styles.link, inBody && styles.linkInBody]}
      activeOpacity={interaction.activeOpacity}
      onPress={() => openSettingsEntryById('calendarRead')}
      accessibilityRole="button"
    >
      <Text style={styles.text}>Open calendar settings</Text>
    </TouchableOpacity>
  );
}

const makeStyles = (colors: Colors) =>
  StyleSheet.create({
    link: {
      alignSelf: 'flex-start',
      marginHorizontal: spacing.md,
      marginTop: spacing.sm,
      minHeight: 44,
      justifyContent: 'center',
    },
    linkInBody: {
      marginTop: 0,
    },
    text: {
      color: colors.accentText,
      fontSize: font.md,
      fontWeight: fontWeight.semibold,
    },
  });
