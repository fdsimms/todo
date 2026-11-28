import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { PressableScale } from './PressableScale';
import { AnimatedCollapsible } from './AnimatedCollapsible';
import { OnCallStrip } from './OnCallStrip';
import { BiostatsWidget } from './BiostatsWidget';
import { MealStrip } from './MealStrip';
import { useColors } from '../theme/ThemeContext';
import { spacing, font, fontWeight, radius, border, iconSize, type Colors } from '../theme';
import { useOnCallLines } from '../hooks/useOnCallLines';
import { useMealStripCells } from '../hooks/useMealStripCells';
import { biostatsCollapsed } from '../utils/biostatsWidget';
import {
  biostatsChip,
  dayChip,
  glanceChips,
  mealsChip,
  onCallChip,
  openGlance,
  toggleGlance,
  type GlanceId,
  type WorkloadParts,
} from '../utils/glanceStrip';
import { haptics } from '../utils/haptics';
import type { ContextRow, NutrientKey } from '../types';

interface Props {
  /** The logical day (Today's `todayKey`). */
  dayKey: string;
  /** Today's minute tick; see `useOnCallLines` and `useMealStripCells`. */
  refreshKey?: unknown;
  /** The meal strip is on (`mealStripOn`): without it there is no Meals chip. */
  mealsOn: boolean;
  /** Biostats rows, or an empty list when nothing is on or read. */
  biostatsRows: readonly ContextRow[];
  onNutrientPress: (key: NutrientKey) => void;
  /** The workload line and the figures it is built from; null when the line isn't shown. */
  workload: { line: string; parts: WorkloadParts } | null;
}

const ICONS: Record<GlanceId, keyof typeof Ionicons.glyphMap> = {
  onCall: 'call',
  biostats: 'pulse',
  meals: 'restaurant-outline',
  day: 'time-outline',
};

/**
 * One row of chips at the top of Today, standing in for the stack of cards that
 * used to sit there: On call, Biostats, Meals and the workload line. Each chip
 * says its one live figure; a tap opens its card under the row, one at a time, and
 * a second tap closes it. See `src/utils/glanceStrip.ts` for which chips exist and
 * what they say. The cards are the same components as before, so what a card does
 * (the meal menu, a nutrient's breakdown) is unchanged.
 *
 * Sits in the list header and scrolls with the rows. Nothing at all when no chip
 * has anything to say.
 */
export function TodayGlanceStrip({ dayKey, refreshKey, mealsOn, biostatsRows, onNutrientPress, workload }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const onCallLines = useOnCallLines(refreshKey);
  const { cells } = useMealStripCells(dayKey, refreshKey);
  const [opened, setOpened] = useState<GlanceId | null>(null);
  // A card mounts the first time its chip opens and stays, so a menu or picker a
  // card raised isn't torn out of the tree while it is on screen.
  const [mounted, setMounted] = useState<ReadonlySet<GlanceId>>(new Set());

  const chips = useMemo(() => glanceChips([
    onCallChip(onCallLines),
    biostatsRows.length > 0 ? biostatsChip(biostatsCollapsed(biostatsRows)) : null,
    mealsOn ? mealsChip(cells) : null,
    workload ? dayChip(workload.parts, workload.line) : null,
  ]), [onCallLines, biostatsRows, mealsOn, cells, workload]);

  if (chips.length === 0) return null;

  const open = openGlance(opened, chips);
  const press = (id: GlanceId) => {
    haptics.tap();
    const next = toggleGlance(open, id);
    setOpened(next);
    if (next !== null && !mounted.has(next)) setMounted(new Set([...mounted, next]));
  };
  const close = () => setOpened(null);
  const has = (id: GlanceId) => chips.some(c => c.id === id);
  // Hidden rather than unmounted when it is not the open card (see `mounted`).
  const pane = (id: GlanceId, children: React.ReactNode) => (
    has(id) && mounted.has(id) ? (
      <View style={open === id ? undefined : styles.hiddenPane}>{children}</View>
    ) : null
  );

  return (
    <View style={styles.wrap}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
        accessibilityRole="toolbar"
      >
        {chips.map(chip => {
          const on = open === chip.id;
          return (
            <PressableScale
              key={chip.id}
              onPress={() => press(chip.id)}
              style={[styles.chip, (on || chip.hot) && styles.chipTint, on && styles.chipOn]}
              accessibilityRole="button"
              accessibilityLabel={chip.spoken}
              accessibilityHint={on ? 'Closes the details' : 'Shows the details'}
              accessibilityState={{ expanded: on }}
            >
              <Ionicons name={ICONS[chip.id]} size={iconSize.xs} color={colors.accent} />
              <Text style={styles.label} numberOfLines={1}>{chip.label}</Text>
              {chip.value !== null && (
                <Text style={styles.value} numberOfLines={1}>{chip.value}</Text>
              )}
            </PressableScale>
          );
        })}
      </ScrollView>
      <AnimatedCollapsible expanded={open !== null} lazy>
        <View>
          {pane('onCall', <OnCallStrip refreshKey={refreshKey} />)}
          {pane('biostats', (
            <BiostatsWidget
              rows={biostatsRows}
              onClose={close}
              onNutrientPress={onNutrientPress}
            />
          ))}
          {pane('meals', <MealStrip dayKey={dayKey} refreshKey={refreshKey} />)}
          {pane('day', workload && <View style={styles.dayCard}><Text style={styles.dayText}>{workload.line}</Text></View>)}
        </View>
      </AnimatedCollapsible>
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  wrap: { marginTop: spacing.sm, marginBottom: spacing.xs },
  row: { paddingHorizontal: spacing.md, gap: spacing.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xsm,
    minHeight: 36,
    paddingHorizontal: spacing.smd,
    borderRadius: radius.full,
    backgroundColor: colors.bgSecondary,
    borderWidth: border.sm,
    borderColor: 'transparent',
  },
  chipTint: { backgroundColor: colors.accentSubtle },
  chipOn: { borderColor: colors.accent },
  label: { fontSize: font.sm, fontWeight: fontWeight.semibold, color: colors.textSecondary },
  value: { fontSize: font.sm, fontWeight: fontWeight.semibold, color: colors.text, fontVariant: ['tabular-nums'] },
  hiddenPane: { display: 'none' },
  dayCard: {
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    padding: spacing.smd,
    borderRadius: radius.md,
    borderCurve: 'continuous',
    backgroundColor: colors.bgSecondary,
  },
  dayText: { fontSize: font.sm, color: colors.textSecondary },
});
