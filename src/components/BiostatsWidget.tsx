import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, type GestureResponderEvent } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ContextRow, NutrientKey } from '../types';
import { RootColors, useTheme } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, iconSize, interaction, type Colors } from '../theme';
import { fieldLabel } from '../theme/textStyles';
import { haptics } from '../utils/haptics';
import { RING_ORDER, describeRing } from '../utils/activityRings';
import { ActionMenu } from './ActionMenu';
import { PinIcon } from './PinIcon';
import { ProgressBar } from './ProgressBar';
import { useSheetMount } from '../hooks/useSheetMount';
import { isPinnableRow } from '../utils/biostatsWidget';
import type { CardAnchor } from '../utils/cardAnchor';
import { RotatingChevron } from './RotatingChevron';
import { ActivityRingsGlyph, ringColor } from './ActivityRingsCard';
import { SpotlightScrim } from './SpotlightOverlay';

interface Props {
  /** Today's Health readings and nutrition rows, already filtered by their switches. */
  rows: readonly ContextRow[];
  /**
   * The header was tapped: the glance strip closes the card its chip opened.
   * Absent when the card is set to stay open, which leaves nothing to close.
   */
  onClose?: () => void;
  /** A tile for a nutrient was tapped: open its food contribution breakdown. */
  onNutrientPress: (key: NutrientKey) => void;
  /** The tile the chip says (`biostatsChipPin`), or null while the chip picks by urgency. */
  pinnedId: string | null;
  /** A long press on a tile chose what the chip says; null hands the choice back to the chip. */
  onPin: (id: string | null) => void;
}

const BAR_HEIGHT = 6;
const ROW_MIN_HEIGHT = 48;

/**
 * Biostats, the card the glance strip's chip opens on Today: Health's readings
 * and the day's nutrition against its limits and goals, a tile per reading. What
 * the chip itself says ("Steps 33", "Sodium 86%") is `biostatsCollapsed`, which
 * is pure and tested.
 *
 * It used to be a category of rows in the list. A day's readings are not tasks
 * and have no use for a category's ordering, dragging or section header, so this
 * is a card of its own (see `TodayGlanceStrip`). Its rows come from the same
 * builders as before (`healthContextRows`, `limitContextRows`,
 * `goalContextRows`).
 */
export function BiostatsWidget({ rows, onClose, onNutrientPress, pinnedId, onPin }: Props) {
  const { colors, shadows } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  // The tile whose menu is open, and where it was pressed. Kept after it closes so
  // the card can fade with its own title (`ActionMenu`).
  const [menuRow, setMenuRow] = useState<{ row: ContextRow; anchor: CardAnchor } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const mountMenu = useSheetMount(menuOpen);
  if (rows.length === 0) return null;

  const openMenu = (row: ContextRow, e: GestureResponderEvent) => {
    haptics.tap();
    setMenuRow({ row, anchor: { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY } });
    setMenuOpen(true);
  };

  const spoken = rows.map(r => r.title).join(', ');
  const toneColor = (tone: ContextRow['tone']) =>
    tone === 'over' ? colors.red : tone === 'near' ? colors.orange : colors.accent;

  return (
    <View style={[styles.card, shadows.card]}>
      <TouchableOpacity
        style={styles.header}
        onPress={() => { haptics.tap(); onClose?.(); }}
        disabled={!onClose}
        activeOpacity={interaction.activeOpacity}
        accessibilityRole="button"
        accessibilityLabel={`Biostats. ${spoken}`}
        accessibilityHint={onClose ? 'Closes the readings' : undefined}
        accessibilityState={{ expanded: true }}
      >
        <View style={styles.headerBody}>
          <View style={styles.openHeader}>
            <Ionicons name="stats-chart-outline" size={iconSize.sm} color={colors.textSecondary} />
            <Text style={styles.openLabel}>Biostats</Text>
          </View>
        </View>
        {onClose && <RotatingChevron open closed="forward" size={iconSize.sm} color={colors.textTertiary} />}
      </TouchableOpacity>
      <View style={styles.grid}>
          {rows.map(row => {
            if (row.visual?.type === 'rings') {
              const rings = row.visual.rings;
              return (
                <View key={row.id} style={[styles.tile, styles.tileWide, styles.ringsTile]} accessible accessibilityLabel={row.title}>
                  <View style={styles.legend}>
                    {RING_ORDER.filter(id => (rings[id].value ?? 0) > 0).map(id => (
                      <View key={id} style={styles.legendRow}>
                        <View style={[styles.legendDot, { backgroundColor: ringColor(id, colors) }]} />
                        <Text style={styles.legendText} numberOfLines={1}>{describeRing(id, rings[id])}</Text>
                      </View>
                    ))}
                  </View>
                  <ActivityRingsGlyph rings={rings} size={44} stroke={6} gap={2} />
                </View>
              );
            }
            const reading = row.reading;
            if (!reading) return null;
            const key = row.nutrientKey;
            const pinned = row.id === pinnedId;
            const pinnable = isPinnableRow(row);
            const body = (
              <>
                {pinned && (
                  <View style={styles.pinMark} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    <PinIcon filled size={iconSize.xs} color={colors.accent} />
                  </View>
                )}
                <Text style={styles.tileLabel} numberOfLines={1}>{reading.label}</Text>
                <Text
                  style={[
                    styles.tileFigure,
                    row.tone === 'over' && { color: colors.redText },
                    row.tone === 'near' && { color: colors.orangeText },
                  ]}
                  numberOfLines={1}
                >
                  {reading.figure}
                  {reading.of ? <Text style={styles.tileOf}>{` / ${reading.of}`}</Text> : null}
                </Text>
                {row.visual?.type === 'bar' && (
                  <ProgressBar
                    progress={row.visual.fraction}
                    height={BAR_HEIGHT}
                    color={row.visual.hue === 'move' ? colors.red : toneColor(row.tone)}
                    trackColor={colors.separator}
                    decorative
                  />
                )}
              </>
            );
            return key ? (
              <TouchableOpacity
                key={row.id}
                style={[styles.tile, pinned && styles.tilePinned]}
                onPress={() => { haptics.tap(); onNutrientPress(key); }}
                onLongPress={pinnable ? e => openMenu(row, e) : undefined}
                delayLongPress={interaction.delayLongPress}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="button"
                accessibilityLabel={pinned ? `${row.title}. Shown on the chip` : row.title}
                accessibilityHint="Shows which foods contributed. Long press for chip options"
              >
                {body}
              </TouchableOpacity>
            ) : pinnable ? (
              <TouchableOpacity
                key={row.id}
                style={[styles.tile, pinned && styles.tilePinned]}
                onLongPress={e => openMenu(row, e)}
                delayLongPress={interaction.delayLongPress}
                activeOpacity={1}
                accessibilityLabel={pinned ? `${row.title}. Shown on the chip` : row.title}
                accessibilityHint="Long press for chip options"
              >
                {body}
              </TouchableOpacity>
            ) : (
              <View key={row.id} style={styles.tile} accessible accessibilityLabel={row.title}>{body}</View>
            );
          })}
      </View>
      {mountMenu && menuRow && (
        <RootColors>
        <ActionMenu
          visible={menuOpen}
          title={menuRow.row.reading?.label ?? 'Biostats'}
          anchor={menuRow.anchor}
          actions={[
            menuRow.row.id === pinnedId
              ? { key: 'unpin', label: 'Let the chip choose', icon: 'refresh-outline', onPress: () => onPin(null) }
              : { key: 'pin', label: 'Show on chip', icon: 'pin-outline', onPress: () => onPin(menuRow.row.id) },
          ]}
          onClose={() => setMenuOpen(false)}
        />
        </RootColors>
      )}
      <SpotlightScrim radius={radius.md} />
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  // The same card edge a task row and a context row have, in the list header's
  // margins (OnCallStrip, MealStrip).
  card: {
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
    borderRadius: radius.md,
    borderCurve: 'continuous',
    backgroundColor: colors.bgSecondary,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.smd,
    minHeight: ROW_MIN_HEIGHT,
    paddingHorizontal: spacing.smd,
    paddingVertical: spacing.sm,
  },
  headerBody: { flex: 1, justifyContent: 'center' },
  openHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  openLabel: { ...fieldLabel(colors) },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingHorizontal: spacing.smd,
    paddingBottom: spacing.smd,
  },
  pinMark: { position: 'absolute', top: spacing.smd, right: spacing.smd },
  tilePinned: { borderWidth: 1, borderColor: colors.accent },
  tile: {
    flexGrow: 1,
    flexBasis: '45%',
    minWidth: 0,
    padding: spacing.smd,
    borderRadius: radius.sm,
    borderCurve: 'continuous',
    backgroundColor: colors.bgTertiary,
  },
  tileWide: { flexBasis: '100%' },
  tileLabel: { fontSize: font.xs, color: colors.textSecondary },
  tileFigure: {
    fontSize: font.lg,
    fontWeight: fontWeight.semibold,
    color: colors.text,
    marginTop: spacing.xxs,
    marginBottom: spacing.sm,
    fontVariant: ['tabular-nums'],
  },
  tileOf: { fontSize: font.xs, fontWeight: fontWeight.regular, color: colors.textSecondary },
  ringsTile: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.smd },
  legend: { flex: 1, gap: spacing.xxs },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xsm },
  legendDot: { width: 8, height: 8, borderRadius: radius.full },
  legendText: { fontSize: font.sm, color: colors.text },
});
