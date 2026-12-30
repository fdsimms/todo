import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { AlarmMessage } from '../types';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, spacing, textScale } from '../theme';
import { BRAND_HEAVY_FAMILY } from '../theme/fonts';
import { messageBand, type SceneLayout } from '../utils/pushupScene';

/**
 * The alarm's message, written in the pushup counter's sky (`Alarm.message`).
 * Large while the instructions are up, smaller above the sun once the count is
 * under way. Its colors come from the sky it is on (`SceneColors`).
 */
export function PushupMessage({ message, layout, risen }: {
  message: AlarmMessage;
  layout: SceneLayout;
  risen: boolean;
}) {
  const colors = useColors();
  return (
    <View
      style={[styles.band, messageBand(layout, risen)]}
      pointerEvents="none"
      accessible
      accessibilityLabel={[message.detail, message.text].filter(Boolean).join(', ')}
    >
      {message.detail !== null && (
        <Text style={[styles.detail, { color: colors.textSecondary }]} maxFontSizeMultiplier={textScale.badge}>
          {message.detail}
        </Text>
      )}
      <Text
        style={[styles.text, risen && styles.small, { color: colors.text }]}
        maxFontSizeMultiplier={textScale.badge}
        numberOfLines={risen ? 2 : 4}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
      >
        {message.text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  band: {
    position: 'absolute', left: 0, right: 0,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg,
  },
  detail: { fontSize: font.lg, fontWeight: fontWeight.semibold, marginBottom: spacing.xs, textAlign: 'center' },
  // A hero line: literal sizes the scale isn't for.
  text: { fontFamily: BRAND_HEAVY_FAMILY, fontSize: 30, letterSpacing: -0.5, textAlign: 'center' },
  small: { fontSize: 21 },
});
