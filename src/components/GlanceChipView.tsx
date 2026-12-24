import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import Reanimated, {
  Easing,
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { PressableScale } from './PressableScale';
import { AnimatedBarFill } from './AnimatedBarFill';
import { AnimatedNumber } from './AnimatedNumber';
import { SpotlightScrim } from './SpotlightOverlay';
import { useColors } from '../theme/ThemeContext';
import { animation, spacing, font, fontWeight, radius, border, iconSize, type Colors } from '../theme';
import { useReduceMotion } from '../utils/useReduceMotion';
import { useRestKey } from '../hooks/useRestKey';
import type { GlanceChip, GlancePip } from '../utils/glanceStrip';

interface Props {
  chip: GlanceChip;
  icon: keyof typeof Ionicons.glyphMap;
  /** The chip whose card is open. */
  on: boolean;
  onPress: () => void;
}

/**
 * One chip on Today's glance strip. Beyond the label and figure it moves in
 * four ways, each a reaction to a change seen while it is on screen (never at
 * mount, and never looping):
 *
 * - **The tint** (`hot`, or open) eases in and out instead of swapping.
 * - **A fill**, for a chip that measures toward a limit (Calories): the chip's
 *   own background is the meter, so the figure is felt before it is read. It
 *   glides to a new length, and turns orange near the limit and red over it,
 *   with one small pulse as it crosses either line.
 * - **Pips**, for a chip that counts things done (Meals): one per meal, each
 *   filled when that meal is settled and popping as it fills. Finishing the last one sweeps a gold glint across the
 *   chip and pulses it once, and the tint it carried while meals were left
 *   fades out.
 * - **The figure** rolls (`AnimatedNumber`) rather than swapping.
 *
 * Reduce Motion draws every state as it stands.
 */
export function GlanceChipView({ chip, icon, on, onPress }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const reduceMotion = useReduceMotion();

  // A chip that fills is a meter, so its background stays neutral and the fill
  // carries the tone; only opening tints it.
  const tinted = on || (chip.hot && chip.fraction === undefined);
  const tint = useSharedValue(tinted ? 1 : 0);
  const { restKey, rested, onRest } = useRestKey();
  useEffect(() => {
    if (reduceMotion) {
      tint.value = tinted ? 1 : 0;
      rested();
      return;
    }
    tint.value = withTiming(tinted ? 1 : 0, { duration: animation.duration.normal }, onRest);
  }, [tinted, reduceMotion]);
  const bgStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(tint.value, [0, 1], [colors.bgSecondary, colors.accentSubtle]),
  }));

  // One pulse on the chip as a limit comes close or is passed, and as the last
  // meal is settled. Skipped on the first render: it reports a change, not a state.
  const pulse = useSharedValue(1);
  const pulseStyle = useAnimatedStyle(() => ({ transform: [{ scale: pulse.value }] }));
  const done = chip.total !== undefined && chip.total > 0 && chip.settled === chip.total;
  const seen = useRef({ tone: chip.tone, done });
  const sweep = useSharedValue(0);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const before = seen.current;
    seen.current = { tone: chip.tone, done };
    if (reduceMotion) return;
    const crossed = chip.tone !== before.tone && chip.tone !== undefined;
    const finished = done && !before.done;
    if (crossed || finished) {
      pulse.value = withSequence(
        withTiming(1.06, { duration: 140, easing: Easing.out(Easing.quad) }),
        withSpring(1, animation.spring.smooth),
      );
    }
    if (finished) {
      sweep.value = 0;
      sweep.value = withTiming(1, { duration: 800, easing: Easing.inOut(Easing.cubic) });
    }
  }, [chip.tone, done, reduceMotion]);
  const sweepStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: interpolate(sweep.value, [0, 1], [-width * 0.5, width]) }],
    opacity: sweep.value > 0 && sweep.value < 1 ? 1 : 0,
  }));
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);

  const fillColor = chip.tone === 'over'
    ? colors.red + '40'
    : chip.tone === 'near' ? colors.orange + '40' : colors.accentTint + '40';

  return (
    <Reanimated.View style={pulseStyle}>
      <PressableScale
        onPress={onPress}
        style={styles.chip}
        accessibilityRole="button"
        accessibilityLabel={chip.spoken}
        accessibilityHint={on ? 'Closes the details' : 'Shows the details'}
        accessibilityState={{ expanded: on }}
      >
        <View style={StyleSheet.absoluteFill} onLayout={onLayout} pointerEvents="none">
          <Reanimated.View key={restKey} style={[StyleSheet.absoluteFill, bgStyle]} />
          {chip.fraction !== undefined && (
            <AnimatedBarFill
              percent={Math.min(100, Math.max(0, chip.fraction * 100))}
              style={[styles.fill, { backgroundColor: fillColor }]}
            />
          )}
          <Reanimated.View style={[styles.sweep, sweepStyle]} />
        </View>
        <Ionicons name={icon} size={iconSize.xs} color={colors.accent} />
        <Text style={styles.label} numberOfLines={1}>{chip.label}</Text>
        {chip.value !== null && (
          <AnimatedNumber text={chip.value} value={chip.figure ?? null} style={styles.value} />
        )}
        {chip.pips !== undefined && chip.pips.length > 0 && (
          <View style={styles.pips} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {chip.pips.map((kind, i) => (
              <Pip key={i} kind={kind} />
            ))}
          </View>
        )}
        <SpotlightScrim radius={radius.full} />
      </PressableScale>
    </Reanimated.View>
  );
}

/** One meal's dot: it pops as it fills, and sits plain when it mounts filled. An open one is an empty ring, a skipped one a dash, so all three differ by shape as well as color. */
function Pip({ kind }: { kind: GlancePip }) {
  const filled = kind !== 'open';
  const colors = useColors();
  const reduceMotion = useReduceMotion();
  const scale = useSharedValue(1);
  const was = useRef(filled);
  useEffect(() => {
    if (filled && !was.current && !reduceMotion) {
      scale.value = withSequence(
        withTiming(1.6, { duration: 90 }),
        withSpring(1, animation.spring.bouncy),
      );
    }
    was.current = filled;
  }, [filled, reduceMotion]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <Reanimated.View
      style={[
        pipStyles.pip,
        kind === 'skipped'
          ? [pipStyles.skipped, { backgroundColor: colors.textSecondary }]
          : kind === 'done'
            ? { backgroundColor: colors.done, borderWidth: border.sm, borderColor: colors.doneEdge }
            : { borderWidth: border.md, borderColor: colors.controlBorder },
        style,
      ]}
    />
  );
}

const pipStyles = StyleSheet.create({
  pip: { width: 8, height: 8, borderRadius: radius.full },
  skipped: { height: 2, alignSelf: 'center' },
});

const makeStyles = (colors: Colors) => StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xsm,
    minHeight: 36,
    paddingHorizontal: spacing.smd,
    borderRadius: radius.full,
    // No border: the fill layers are absoluteFill, which sits inside a border, so even a
    // transparent one left a visible sliver of page color down both sides of the chip.
    overflow: 'hidden',
  },
  label: { fontSize: font.sm, fontWeight: fontWeight.semibold, color: colors.textSecondary },
  value: { fontSize: font.sm, fontWeight: fontWeight.semibold, color: colors.text, fontVariant: ['tabular-nums'] },
  pips: { flexDirection: 'row', gap: 3 },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  sweep: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: '40%',
    backgroundColor: colors.done + '66',
  },
});
