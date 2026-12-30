import React, { useEffect, useMemo, useRef } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { useColors } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, interaction, type Colors } from '../theme';
import { MEAL_SLOTS, MEAL_SLOT_LABELS, type MealSlot } from '../types/mealPlan';
import { haptics } from '../utils/haptics';
import { HoverTouchable } from './HoverTouchable';

interface Props {
  value: MealSlot | null;
  onChange: (next: MealSlot | null) => void;
}

const OPTIONS: { value: MealSlot | null; label: string }[] = [
  ...MEAL_SLOTS.map(s => ({ value: s, label: MEAL_SLOT_LABELS[s] })),
  { value: null, label: 'Other' },
];

/**
 * "Which meal" on one line, for the food log sheet's search half, where the
 * keyboard is usually up and `MealPickerRow`'s grid would push the results out
 * of view. The owner's choice (2026-12-30), over that grid: one scrolling row,
 * with Dessert and Other past the edge on a phone. The chosen pill is scrolled
 * into view so the meal a + will use is always on screen.
 */
export function MealPillRow({ value, onChange }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const scroll = useRef<ScrollView>(null);
  const positions = useRef(new Map<MealSlot | null, number>());

  // A little of the pill before it stays showing, so the row reads as scrollable.
  const reveal = () => {
    const x = positions.current.get(value);
    if (x !== undefined) scroll.current?.scrollTo({ x: Math.max(0, x - spacing.xl * 2), animated: false });
  };
  // Also covers a value set from outside: the sheet reopening on another meal.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(reveal, [value]);

  return (
    <ScrollView
      ref={scroll}
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={styles.scroll}
      contentContainerStyle={styles.content}
      accessibilityLabel="Which meal"
    >
      {OPTIONS.map(option => {
        const on = option.value === value;
        return (
          <HoverTouchable
            key={option.label}
            style={[styles.pill, on && styles.pillOn]}
            activeOpacity={interaction.activeOpacity}
            onPress={() => { haptics.tap(); onChange(option.value); }}
            // The first layout is when the positions are first known.
            onLayout={e => {
              positions.current.set(option.value, e.nativeEvent.layout.x);
              if (on) reveal();
            }}
            hitSlop={{ top: 6, bottom: 6 }}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`Log under ${option.label}`}
          >
            <Text style={[styles.text, on && styles.textOn]}>{option.label}</Text>
          </HoverTouchable>
        );
      })}
    </ScrollView>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    // Out to the sheet's edges, so pills scroll off the screen and not off an inset.
    scroll: { flexGrow: 0, marginHorizontal: -spacing.md, marginBottom: spacing.smd },
    content: { paddingHorizontal: spacing.md, gap: spacing.xsm },
    pill: {
      minHeight: 36,
      justifyContent: 'center',
      paddingHorizontal: spacing.md,
      borderRadius: radius.full,
      backgroundColor: colors.bgTertiary,
    },
    pillOn: { backgroundColor: colors.accentFill },
    text: { color: colors.text, fontSize: font.md },
    textOn: { color: colors.onAccent, fontWeight: fontWeight.semibold },
  });
}
