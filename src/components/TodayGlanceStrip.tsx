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
  applyGlanceModes,
  GLANCE_IDS,
  glanceChips,
  mealsChip,
  onCallChip,
  openGlance,
  toggleGlance,
  type GlanceId,
  type WorkloadParts,
} from '../utils/glanceStrip';
import { useSettingsStore } from '../store/useSettingsStore';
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
 * Each card can instead be set to stay open with no chip, or to be left off
 * (`todayGlanceModes`, Settings, Appearance, Top of Today).
 *
 * Sits in the list header and scrolls with the rows. Nothing at all when no card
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

  const modes = useSettingsStore(s => s.todayGlanceModes);

  // Every card that has something to say, then split by how the person set each to
  // show (`todayGlanceModes`): a chip, the card always open, or neither.
  const available = useMemo(() => glanceChips([
    onCallChip(onCallLines),
    biostatsRows.length > 0 ? biostatsChip(biostatsCollapsed(biostatsRows)) : null,
    mealsOn ? mealsChip(cells) : null,
    workload ? dayChip(workload.parts, workload.line) : null,
  ]), [onCallLines, biostatsRows, mealsOn, cells, workload]);
  const { chips, openIds } = useMemo(() => applyGlanceModes(available, modes), [available, modes]);

  if (chips.length === 0 && openIds.length === 0) return null;

  const open = openGlance(opened, chips);
  const press = (id: GlanceId) => {
    haptics.tap();
    const next = toggleGlance(open, id);
    setOpened(next);
    if (next !== null && !mounted.has(next)) setMounted(new Set([...mounted, next]));
  };
  const close = () => setOpened(null);
  const has = (id: GlanceId) => chips.some(c => c.id === id);
  // The card for one chip. An open one is always drawn; a chip's is drawn after its
  // first open and then hidden rather than unmounted when it is not the open card
  // (see `mounted`).
  const card = (id: GlanceId, onClose?: () => void): React.ReactNode => {
    switch (id) {
      case 'onCall': return <OnCallStrip refreshKey={refreshKey} />;
      case 'biostats': return <BiostatsWidget rows={biostatsRows} onClose={onClose} onNutrientPress={onNutrientPress} />;
      case 'meals': return <MealStrip dayKey={dayKey} refreshKey={refreshKey} />;
      case 'day': return workload ? <View style={styles.dayCard}><Text style={styles.dayText}>{workload.line}</Text></View> : null;
    }
  };
  const pane = (id: GlanceId) => (
    has(id) && mounted.has(id) ? (
      <View key={id} style={open === id ? undefined : styles.hiddenPane}>{card(id, close)}</View>
    ) : null
  );

  return (
    <View style={styles.wrap}>
      {chips.length > 0 && (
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
      )}
      {chips.length > 0 && (
        <AnimatedCollapsible expanded={open !== null} lazy>
          <View>{GLANCE_IDS.map(pane)}</View>
        </AnimatedCollapsible>
      )}
      {openIds.map(id => <React.Fragment key={id}>{card(id)}</React.Fragment>)}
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
