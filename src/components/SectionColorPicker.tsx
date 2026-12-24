import React from 'react';
import { StyleSheet, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { border, iconSize, interaction, radius, spacing } from '../theme';
import { useColors } from '../theme/ThemeContext';
import { haptics } from '../utils/haptics';
import { SECTION_COLORS, SECTION_COLOR_LABELS } from '../utils/sectionColor';
import type { SectionColor } from '../types';
import { HoverTouchable } from './HoverTouchable';

/** The colors a category's heading can take, one of them always chosen. The chosen one is checked and ringed. */
export function SectionColorPicker({ value, onChange }: { value: SectionColor; onChange: (color: SectionColor) => void }) {
  const colors = useColors();
  return (
    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel="Color">
      {SECTION_COLORS.map(color => {
        const { tint, ink } = colors.sections[color];
        const chosen = color === value;
        return (
          <HoverTouchable
            key={color}
            style={styles.target}
            onPress={() => { haptics.tap(); onChange(color); }}
            activeOpacity={interaction.activeOpacity}
            accessibilityRole="radio"
            accessibilityState={{ checked: chosen }}
            accessibilityLabel={SECTION_COLOR_LABELS[color]}
          >
            {/* The outline is always there, so choosing one moves nothing. */}
            <View style={[styles.swatch, { backgroundColor: tint, borderColor: chosen ? ink : tint }]}>
              {chosen
                ? <Ionicons name="checkmark" size={iconSize.md} color={ink} />
                : <View style={[styles.dot, { backgroundColor: ink }]} />}
            </View>
          </HoverTouchable>
        );
      })}
    </View>
  );
}

const SWATCH = 38;

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  target: { minWidth: interaction.minTouchTarget, minHeight: interaction.minTouchTarget, alignItems: 'center', justifyContent: 'center' },
  swatch: {
    width: SWATCH, height: SWATCH, borderRadius: radius.md, borderWidth: border.lg,
    alignItems: 'center', justifyContent: 'center',
  },
  dot: { width: spacing.smd, height: spacing.smd, borderRadius: radius.full },
});
