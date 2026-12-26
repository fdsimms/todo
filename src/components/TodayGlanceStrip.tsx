import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, View, Text, ScrollView, StyleSheet, type LayoutChangeEvent } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import Reanimated, { LinearTransition, ZoomIn, ZoomOut } from 'react-native-reanimated';
import { AnimatedCollapsible } from './AnimatedCollapsible';
import { GlanceChipView } from './GlanceChipView';
import { GlancePane } from './GlancePane';
import { OnCallStrip } from './OnCallStrip';
import { BiostatsWidget } from './BiostatsWidget';
import { MealStrip } from './MealStrip';
import { SpotlightScrim } from './SpotlightOverlay';
import { useBannerInset, useColors } from '../theme/ThemeContext';
import { animation, spacing, font, fontWeight, radius, border, type Colors } from '../theme';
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
import { BUTTON_LABEL } from '../copy/shared';
import { useSettingsStore } from '../store/useSettingsStore';
import { haptics } from '../utils/haptics';
import { useReduceMotion } from '../utils/useReduceMotion';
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
  /** The header's planned hours were tapped: shows the day's card. Only while that is set to show in the header. */
  dayOpen: boolean;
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
 * Motion (`GlanceChipView`, `GlancePane`): a ring marks the open chip and travels
 * to the next one instead of snapping; the card area eases to the new card's
 * height while the old card leaves toward the side it came from and the new one
 * arrives from the side its chip is on; a chip that appears or goes (a shift
 * starting or ending) grows into or out of the row while its neighbors slide.
 * Reduce Motion makes each of those a plain change.
 *
 * Sits in the list header and scrolls with the rows. Nothing at all when no card
 * has anything to say.
 */
export function TodayGlanceStrip({ dayKey, refreshKey, mealsOn, biostatsRows, onNutrientPress, workload, dayOpen }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const inset = useBannerInset();
  const onCallLines = useOnCallLines(refreshKey);
  const { cells } = useMealStripCells(dayKey, refreshKey);
  const [opened, setOpened] = useState<GlanceId | null>(null);
  // A card mounts the first time its chip opens and stays, so a menu or picker a
  // card raised isn't torn out of the tree while it is on screen.
  const [mounted, setMounted] = useState<ReadonlySet<GlanceId>>(new Set());

  const modes = useSettingsStore(s => s.todayGlanceModes);
  const chipPin = useSettingsStore(s => s.biostatsChipPin);
  const setChipPin = useSettingsStore(s => s.setBiostatsChipPin);
  const reduceMotion = useReduceMotion();
  // False through the strip's first render, so the chips already there when Today
  // opens don't all zoom in; a chip that arrives later does.
  const playedFirstRender = useRef(false);
  useEffect(() => { playedFirstRender.current = true; }, []);

  // Every card that has something to say, then split by how the person set each to
  // show (`todayGlanceModes`): a chip, the card always open, or neither.
  const available = useMemo(() => glanceChips([
    onCallChip(onCallLines),
    biostatsRows.length > 0 ? biostatsChip(biostatsCollapsed(biostatsRows, chipPin)) : null,
    mealsOn ? mealsChip(cells) : null,
    workload ? dayChip(workload.parts, workload.line) : null,
  ]), [onCallLines, biostatsRows, chipPin, mealsOn, cells, workload]);
  const { chips, openIds } = useMemo(() => {
    const split = applyGlanceModes(available, modes);
    // The day's chip is the header's planned hours, which open its card here.
    return { chips: split.chips.filter(c => c.id !== 'day'), openIds: split.openIds };
  }, [available, modes]);
  const dayFromHeader = !!workload && modes.day === 'chip';

  const open = openGlance(opened, chips);
  const openRef = useRef(open);
  openRef.current = open;
  // Which way the last tap moved along the strip, for the cards (`GlancePane`).
  const dirRef = useRef<1 | -1>(1);

  // ==== The ring ====
  // One ring marks the open chip. It slides and resizes to the next chip instead
  // of snapping, and fades in and out when a card opens from nothing or closes.
  // Positions come from each chip's own layout. RN's `Animated`, not Reanimated:
  // it moves `left` and `width`, which the native driver can't, and its resting
  // values differ chip to chip (`useRestKey`'s case, which this doesn't need).
  // All five values, opacity included, are JS-driven: they sit on one
  // `Animated.View`, and RN moves a view's whole props node to native as soon as
  // one native animation runs on it, so a later JS spring on `left` throws
  // "Attempting to run JS driven animation on animated node that has been moved
  // to native".
  const chipLayouts = useRef<Partial<Record<GlanceId, { x: number; y: number; width: number; height: number }>>>({});
  const ringLeft = useRef(new Animated.Value(0)).current;
  const ringTop = useRef(new Animated.Value(0)).current;
  const ringWidth = useRef(new Animated.Value(0)).current;
  const ringHeight = useRef(new Animated.Value(0)).current;
  const ringOpacity = useRef(new Animated.Value(0)).current;
  const ringShown = useRef(false);
  const placeRing = (id: GlanceId | null) => {
    if (id === null) {
      if (!ringShown.current) return;
      ringShown.current = false;
      Animated.timing(ringOpacity, { toValue: 0, duration: animation.duration.fast, useNativeDriver: false }).start();
      return;
    }
    const l = chipLayouts.current[id];
    if (!l) return;
    if (!ringShown.current || reduceMotion) {
      // Arriving from nothing: appear on the chip, don't travel from wherever it last was.
      ringLeft.setValue(l.x);
      ringTop.setValue(l.y);
      ringWidth.setValue(l.width);
      ringHeight.setValue(l.height);
      ringShown.current = true;
      ringOpacity.setValue(reduceMotion ? 1 : 0);
      if (!reduceMotion) {
        Animated.timing(ringOpacity, { toValue: 1, duration: animation.duration.fast, useNativeDriver: false }).start();
      }
      return;
    }
    Animated.parallel([
      Animated.spring(ringLeft, { toValue: l.x, ...animation.spring.smooth, useNativeDriver: false }),
      Animated.spring(ringTop, { toValue: l.y, ...animation.spring.smooth, useNativeDriver: false }),
      Animated.spring(ringWidth, { toValue: l.width, ...animation.spring.smooth, useNativeDriver: false }),
      Animated.spring(ringHeight, { toValue: l.height, ...animation.spring.smooth, useNativeDriver: false }),
    ]).start();
  };
  const onChipLayout = (id: GlanceId, e: LayoutChangeEvent) => {
    chipLayouts.current[id] = e.nativeEvent.layout;
    if (id === openRef.current) placeRing(id);
  };

  // ==== The card area's height ====
  // The open card is in the area's flow, so opening from closed is the plain
  // `AnimatedCollapsible` grow it always was. Once a card has laid out, the area
  // is pinned to its height (`locked`) so that a switch can ease it to the next
  // card's height while the old card, taken out of the flow, leaves over it.
  // It stays pinned through a close, so the area collapses as one block. JS-driven for the same reason as the ring: it moves a
  // layout prop.
  const bodyHeight = useRef(new Animated.Value(0)).current;
  const paneHeights = useRef<Partial<Record<GlanceId, number>>>({});
  const lockedRef = useRef(false);
  const [locked, setLocked] = useState(false);
  // Set when a card opens from closed. The area is still pinned at whichever card
  // was open last, and the section above it is growing from zero, so easing the pin
  // to the new card's height as well showed a gap as tall as the old card (Meals
  // opened after Biostats). The first height reported for that open is taken at
  // once instead.
  const snapNextRef = useRef(false);
  const prevOpenRef = useRef<GlanceId | null>(null);
  const sizeBody = (h: number) => {
    if (snapNextRef.current || !lockedRef.current) {
      snapNextRef.current = false;
      bodyHeight.stopAnimation();
      bodyHeight.setValue(h);
      lockedRef.current = true;
      setLocked(true);
    } else if (reduceMotion) {
      bodyHeight.setValue(h);
    } else {
      Animated.timing(bodyHeight, {
        toValue: h,
        duration: animation.duration.normal,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }).start();
    }
  };
  const onPaneHeight = (id: GlanceId, h: number) => {
    paneHeights.current[id] = h;
    if (id === openRef.current) sizeBody(h);
  };

  useEffect(() => {
    placeRing(open);
    snapNextRef.current = open !== null && prevOpenRef.current === null;
    prevOpenRef.current = open;
    // Closing leaves the area pinned at the card's height, so it collapses as one
    // block; the next open from closed jumps it to whichever card it opens
    // (`snapNextRef`).
    if (open === null) return;
    const h = paneHeights.current[open];
    if (h !== undefined && lockedRef.current) sizeBody(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (chips.length === 0 && openIds.length === 0 && !dayFromHeader) return null;

  const press = (id: GlanceId) => {
    haptics.tap();
    const next = toggleGlance(open, id);
    if (next !== null && open !== null) {
      dirRef.current = chips.findIndex(c => c.id === next) > chips.findIndex(c => c.id === open) ? 1 : -1;
    }
    setOpened(next);
    if (next !== null && !mounted.has(next)) setMounted(new Set([...mounted, next]));
  };
  const close = () => setOpened(null);
  const has = (id: GlanceId) => chips.some(c => c.id === id);
  // The card for one chip. An open one is always drawn; a chip's is drawn after its
  // first open and then hidden rather than unmounted when it is not the open card
  // (see `mounted`).
  const card = (id: GlanceId, onClose?: () => void, active?: boolean): React.ReactNode => {
    switch (id) {
      case 'onCall': return <OnCallStrip refreshKey={refreshKey} active={active} />;
      case 'biostats': return <BiostatsWidget rows={biostatsRows} onClose={onClose} onNutrientPress={onNutrientPress} pinnedId={chipPin} onPin={setChipPin} />;
      case 'meals': return <MealStrip dayKey={dayKey} refreshKey={refreshKey} />;
      case 'day': return workload ? <DayFigures parts={workload.parts} spoken={workload.line} /> : null;
    }
  };
  const pane = (id: GlanceId) => (
    has(id) && mounted.has(id) ? (
      <GlancePane key={id} shown={open === id} dirRef={dirRef} onHeight={h => onPaneHeight(id, h)}>
        {card(id, close, open === id)}
      </GlancePane>
    ) : null
  );

  return (
    <View style={(chips.length > 0 || openIds.length > 0) && styles.wrap}>
      {dayFromHeader && (
        <AnimatedCollapsible expanded={dayOpen} lazy>{card('day')}</AnimatedCollapsible>
      )}
      {chips.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.row, { paddingHorizontal: inset }]}
          accessibilityRole="toolbar"
        >
          {chips.map(chip => (
            <Reanimated.View
              key={chip.id}
              onLayout={e => onChipLayout(chip.id, e)}
              entering={playedFirstRender.current && !reduceMotion ? ZoomIn.duration(animation.duration.normal) : undefined}
              exiting={reduceMotion ? undefined : ZoomOut.duration(animation.duration.fast)}
              layout={reduceMotion ? undefined : LinearTransition.duration(animation.duration.normal)}
            >
              <GlanceChipView chip={chip} icon={ICONS[chip.id]} on={open === chip.id} onPress={() => press(chip.id)} />
            </Reanimated.View>
          ))}
          <Animated.View
            pointerEvents="none"
            style={[
              styles.ring,
              { left: ringLeft, top: ringTop, width: ringWidth, height: ringHeight, opacity: ringOpacity },
            ]}
          />
        </ScrollView>
      )}
      {chips.length > 0 && (
        <AnimatedCollapsible expanded={open !== null} lazy>
          <Animated.View style={[styles.body, locked && { height: bodyHeight }]}>{GLANCE_IDS.map(pane)}</Animated.View>
        </AnimatedCollapsible>
      )}
      {openIds.map(id => <React.Fragment key={id}>{card(id)}</React.Fragment>)}
    </View>
  );
}

/** The day's hours, a line each: done, planned, and the events still ahead. */
function DayFigures({ parts, spoken }: { parts: WorkloadParts; spoken: string }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const inset = useBannerInset();
  const lines = [
    [BUTTON_LABEL.done, parts.done],
    ['Planned', parts.planned],
    ['Events left', parts.eventsLeft],
  ].filter((line): line is [string, string] => !!line[1]);
  return (
    <View style={[styles.dayCard, { marginHorizontal: inset }]} accessible accessibilityLabel={spoken}>
      {lines.map(([label, value]) => (
        <View key={label} style={styles.dayLine}>
          <Text style={styles.dayLabel}>{label}</Text>
          <Text style={styles.dayValue}>{value}</Text>
        </View>
      ))}
      <SpotlightScrim radius={radius.md} />
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  wrap: { marginTop: spacing.sm, marginBottom: spacing.xs },
  row: { gap: spacing.sm },
  ring: {
    position: 'absolute',
    borderRadius: radius.full,
    borderWidth: border.sm,
    borderColor: colors.accent,
  },
  body: { overflow: 'hidden' },
  dayCard: {
    marginTop: spacing.sm,
    padding: spacing.smd,
    borderRadius: radius.md,
    borderCurve: 'continuous',
    backgroundColor: colors.bgSecondary,
  },
  dayLine: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: spacing.xxs },
  dayLabel: { fontSize: font.md, color: colors.textSecondary },
  dayValue: { fontSize: font.md, fontWeight: fontWeight.semibold, color: colors.text, fontVariant: ['tabular-nums'] },
});
