import React, { memo, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { WeekPoolEntry } from '../types';
import { useColors } from '../theme/ThemeContext';
import { spacing, border, interaction, iconSize, type Colors } from '../theme';
import { rowMeta, rowTitle } from '../theme/textStyles';
import { haptics } from '../utils/haptics';
import { animateLayout } from '../utils/layoutAnimation';
import { InlineAction } from './InlineAction';
import { HelpText } from './HelpText';
import { HoverTouchable } from './HoverTouchable';
import { SectionHeading } from './SectionHeading';
import { SectionCardRow } from './SectionCard';

interface Props {
  /** This week's pool, in order. */
  entries: readonly WeekPoolEntry[];
  /** Opens the picker on "this week, no day yet". */
  onAdd: () => void;
  /** A row was tapped: choose its day and meal. */
  onPress: (entry: WeekPoolEntry) => void;
  onRemove: (entry: WeekPoolEntry) => void;
  /** Moves what is left to next week. Omitted when there is nothing to move. */
  onCarryOver?: () => void;
}

/**
 * Meals chosen for the week on screen with no day yet (`WeekPoolEntry`), above
 * the week's days. Folded to its heading and the meals' names until it's
 * tapped, so the days start on the first screen. Always drawn, empty too: an
 * empty pool is how the feature is found. A row's tap places it
 * (`PlanMealSheet` on the screen) rather than opening an editor, because the
 * one thing a pool meal is waiting for is a day.
 */
export const WeekPoolCard = memo(function WeekPoolCard(props: Props) {
  const { entries } = props;
  const [open, setOpen] = useState(false);
  return (
    <View>
      <SectionHeading
        title="Recipe pool"
        tone="purple"
        alone={!open}
        count={entries.length > 0 ? entries.length : undefined}
        summary={entries.length > 0 ? entries.map(e => e.title).join(', ') : 'No meals waiting for a day'}
        collapsed={!open}
        onPress={() => { haptics.tap(); animateLayout(); setOpen(o => !o); }}
      />
      {open && (
        <SectionCardRow first={false} last line={false}>
          <PoolRows {...props} />
        </SectionCardRow>
      )}
    </View>
  );
});

/** What the section holds once it's opened, in the card's own colors. */
function PoolRows({ entries, onAdd, onPress, onRemove, onCarryOver }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <>
      {entries.map((entry, i) => (
        <View key={entry.id}>
          {i > 0 && <View style={styles.rule} />}
          <View style={styles.row}>
            <TouchableOpacity
              style={styles.rowMain}
              onPress={() => onPress(entry)}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="button"
              accessibilityLabel={`Choose a day for ${entry.title}`}
            >
              <Text style={styles.title} numberOfLines={2}>{entry.title}</Text>
              <Ionicons name="calendar-outline" size={iconSize.md} color={colors.accent} />
            </TouchableOpacity>
            <HoverTouchable
              onPress={() => onRemove(entry)}
              activeOpacity={interaction.activeOpacity}
              style={styles.remove}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${entry.title} from this week`}
            >
              <Ionicons name="close" size={iconSize.md} color={colors.textTertiary} />
            </HoverTouchable>
          </View>
        </View>
      ))}
      {entries.length === 0 && (
        <HelpText style={styles.help}>
          Pick the meals you want this week now and give them days later.
        </HelpText>
      )}
      <View style={styles.actions}>
        <InlineAction label="Add meal" icon="add" onPress={onAdd} />
        {onCarryOver && (
          <InlineAction label="Move to next week" variant="neutral" onPress={onCarryOver} />
        )}
      </View>
    </>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingRight: spacing.xs },
  rule: { height: border.hairline, marginLeft: spacing.md, backgroundColor: colors.separator },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.smd,
    minHeight: 52,
    paddingVertical: spacing.smd,
    paddingLeft: spacing.md,
  },
  title: { ...rowTitle(colors), flex: 1 },
  remove: { width: interaction.minTouchTarget, minHeight: 52, alignItems: 'center', justifyContent: 'center' },
  help: { ...rowMeta(colors), paddingHorizontal: spacing.md, paddingTop: spacing.smd },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingTop: spacing.smd,
    paddingBottom: spacing.sm,
    paddingHorizontal: spacing.md,
  },
});
