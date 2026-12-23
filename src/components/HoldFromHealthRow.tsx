import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View, type StyleProp, type ViewStyle } from 'react-native';
import { useColors } from '../theme/ThemeContext';
import { font, interaction, radius, spacing, type Colors } from '../theme';
import { useSettingsStore } from '../store/useSettingsStore';
import { HELD_RELEASE_WORDS } from '../utils/foodHold';
import { haptics } from '../utils/haptics';
import { HelpText } from './HelpText';
import { Toggle } from './Toggle';

interface Props {
  value: boolean;
  onChange: (hold: boolean) => void;
  /** Draws the row as a card of its own, for a sheet with no card to put it in. */
  card?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * The "Hold from Apple Health" switch, for every sheet that logs food.
 *
 * It starts on in each of them and again after each food in a burst, so what is
 * logged waits `HELD_RELEASE_HOURS` before it reaches Health; turning it off
 * sends that log straight away. Pair it with `holdOnLog` (`foodHold.ts`) for
 * what the entry is written with. Renders nothing while writing to Health is
 * off, when there is nothing to hold.
 */
export function HoldFromHealthRow({ value, onChange, card = false, style }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const healthWriteEnabled = useSettingsStore(s => s.healthWriteEnabled);
  if (!healthWriteEnabled) return null;

  return (
    <TouchableOpacity
      style={[styles.row, card && styles.card, style]}
      activeOpacity={interaction.activeOpacity}
      onPress={() => { haptics.tap(); onChange(!value); }}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel="Hold from Apple Health. Sent to Health after you confirm, or later"
    >
      <View style={styles.text}>
        <Text style={styles.title}>Hold from Apple Health</Text>
        <HelpText style={styles.hint}>
          {`Confirm it once you’ve eaten, or it’s sent ${HELD_RELEASE_WORDS} after you log it.`}
        </HelpText>
      </View>
      <Toggle value={value} />
    </TouchableOpacity>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.smd,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.smd,
    minHeight: 48,
  },
  card: { backgroundColor: colors.bgSecondary, borderRadius: radius.md },
  text: { flex: 1 },
  title: { fontSize: font.md, color: colors.text },
  hint: { fontSize: font.xs, color: colors.textSecondary, marginTop: spacing.xxs },
});
