import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { HoverTouchable } from './HoverTouchable';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, iconSize, interaction, spacing, type Colors } from '../theme';

interface Props {
  /** The clock time to leave at, or "ASAP" once that has passed. */
  leave: string;
  /** The leave time has passed: "ASAP" in the warning color. */
  leaveAsap: boolean;
  arriveAt: string;
  /** Arriving after the start: the arrival in the warning color. */
  arriveLate: boolean;
  startsAt: string;
  /** The event has begun: the label reads "Started" instead of "Starts". */
  started: boolean;
  disabled?: boolean;
  /** Tapping the arrival opens the "arrive early" picker. */
  onPressArrive: () => void;
}

/**
 * A "Leave for X" row's trip on one line: when to leave, when that gets you
 * there, and when the event starts, each under a small label. The start is
 * always here, so the row answers "am I on time" without a sum. Three cells and
 * no more: the amount late is left out, the warning color on the arrival says it.
 */
export function TravelTripRow({ leave, leaveAsap, arriveAt, arriveLate, startsAt, started, disabled, onPressArrive }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const startLabel = started ? 'Started' : 'Starts';
  return (
    <View
      style={styles.row}
      accessible
      accessibilityLabel={`${leaveAsap ? 'Leave as soon as possible' : `Leave at ${leave}`}. Arrive ${arriveAt}. ${startLabel} ${startsAt}.`}
    >
      <View style={styles.cell}>
        <Text style={styles.label}>Leave</Text>
        <Text style={[styles.value, leaveAsap && styles.warn]} numberOfLines={1}>{leave}</Text>
      </View>
      <HoverTouchable
        style={styles.cell}
        disabled={disabled}
        onPress={onPressArrive}
        hitSlop={8}
        activeOpacity={interaction.activeOpacity}
        accessibilityRole="button"
        accessibilityLabel={`Arrive ${arriveAt}`}
        accessibilityHint="Choose how early to arrive"
      >
        <Text style={styles.label}>Arrive</Text>
        <View style={styles.valueRow}>
          <Text style={[styles.value, arriveLate && styles.warn]} numberOfLines={1}>{arriveAt}</Text>
          {/* The only cell that opens a picker, so it says so. */}
          <Ionicons name="chevron-down" size={iconSize.xs} color={arriveLate ? colors.warningText : colors.textSecondary} />
        </View>
      </HoverTouchable>
      <View style={styles.cell}>
        <Text style={styles.label}>{startLabel}</Text>
        <Text style={styles.value} numberOfLines={1}>{startsAt}</Text>
      </View>
    </View>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    // The full-width basis puts it on a line of its own in the row's wrapping meta.
    row: {
      flexBasis: '100%',
      flexDirection: 'row',
      alignItems: 'flex-start',
      columnGap: spacing.md,
    },
    cell: {
      gap: 1,
    },
    valueRow: {
      flexDirection: 'row',
      alignItems: 'center',
      columnGap: spacing.xxs,
    },
    label: {
      color: colors.textSecondary,
      fontSize: font.xxs,
    },
    value: {
      color: colors.text,
      fontSize: font.md,
      fontWeight: fontWeight.semibold,
    },
    warn: {
      color: colors.warningText,
    },
  });
}
