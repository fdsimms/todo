import React, { useMemo } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColors } from '../theme/ThemeContext';
import { checkboxRadius, interaction, type Colors } from '../theme';
import { CheckPop } from './CheckPop';
import { HoverTouchable } from './HoverTouchable';

interface Props {
  done: boolean;
  /** The box's side in points: 12 in the three-day grid's one-line block, 16 in the Day view. */
  size: number;
  title: string;
  onToggle: () => void;
  /** Layout only: where the box sits in its block's row. */
  style?: StyleProp<ViewStyle>;
}

/**
 * The checkbox a task's block carries on the calendar's time grid, so a task
 * reads apart from an event and can be checked off without opening it. The
 * same box the agenda draws (`CalendarAgenda`), smaller. What a tap does is
 * the caller's (`toggleTask` in `CalendarScreen`, which applies the row's own
 * rules); the box only reports it. A block too narrow to hold one
 * (`taskBoxFits`) draws none.
 */
export function TimelineTaskBox({ done, size, title, onToggle, style }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors, size), [colors, size]);
  return (
    <HoverTouchable
      style={style}
      hitSlop={4}
      activeOpacity={interaction.activeOpacity}
      onPress={onToggle}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: done }}
      accessibilityLabel={`Complete ${title}`}
    >
      <CheckPop checked={done} style={styles.box} checkedStyle={styles.boxDone}>
        <Ionicons name="checkmark" size={size - 3} color={colors.onDone} />
      </CheckPop>
    </HoverTouchable>
  );
}

const makeStyles = (colors: Colors, size: number) => StyleSheet.create({
  box: {
    width: size,
    height: size,
    borderRadius: checkboxRadius(size),
    borderWidth: 1.5,
    borderColor: colors.controlBorder,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxDone: {
    backgroundColor: colors.done,
    borderColor: colors.doneEdge,
  },
});
