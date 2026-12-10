import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { HoverTouchable } from './HoverTouchable';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, interaction, radius, spacing, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import type { ChoiceGroup } from '../utils/savedMealChoice';
import type { SavedMeal } from '../types';

interface Props {
  meal: Pick<SavedMeal, 'name' | 'items'>;
  group: ChoiceGroup;
  /** Draws the chips but ignores presses, while the row is finishing its completion. */
  disabled?: boolean;
  /** The index in `meal.items` of the option that was had. */
  onPick: (index: number) => void;
}

/**
 * The options of a saved meal's one either/or, on the row of a task that logs
 * it ("Better Than Bouillon", "Chicken stock"). Tapping one is the whole
 * answer: it logs that food and checks the task off, so the choice costs the
 * same single tap the checkbox does. They take a line of their own at the
 * row's full width, since a food's name can be long and a chip that has to
 * share a line with a counter would be cut to nothing.
 */
export function SavedMealChoiceChips({ meal, group, disabled = false, onPick }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel={`${group.label} for ${meal.name}`}>
      {group.indexes.map(index => {
        const label = meal.items[index].label;
        return (
          <HoverTouchable
            key={index}
            style={styles.chip}
            disabled={disabled}
            activeOpacity={interaction.activeOpacity}
            hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
            onPress={() => { haptics.success(); onPick(index); }}
            accessibilityRole="button"
            accessibilityLabel={`Log ${label} as the ${group.label.toLowerCase()}`}
          >
            <Text style={styles.label} numberOfLines={1}>{label}</Text>
          </HoverTouchable>
        );
      })}
    </View>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, width: '100%' },
    chip: {
      maxWidth: '100%',
      backgroundColor: colors.accentSubtle,
      borderRadius: radius.full,
      paddingHorizontal: spacing.smd,
      paddingVertical: spacing.xsm,
    },
    label: { color: colors.accentText, fontSize: font.sm, fontWeight: fontWeight.semibold },
  });
}
