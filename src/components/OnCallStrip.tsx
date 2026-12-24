import React, { useEffect, useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import Reanimated, {
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useColors } from '../theme/ThemeContext';
import { animation, spacing, font, fontWeight, radius, type Colors } from '../theme';
import { useOnCallLines, useOnCallProgress } from '../hooks/useOnCallLines';
import { useReduceMotion } from '../utils/useReduceMotion';
import { AnimatedBarFill } from './AnimatedBarFill';
import { SpotlightScrim } from './SpotlightOverlay';

interface Props {
  /**
   * Anything that changes when Today re-reads its day (its minute tick), so a
   * shift that starts or ends while the screen is open is drawn as it happens:
   * the lines depend on the clock, which no subscription can see.
   */
  refreshKey?: unknown;
  /**
   * Whether the card is the one showing. Its contents play their entrance each
   * time this turns true (the glance strip keeps a card mounted and hidden once
   * it has been opened, so mounting alone would play it only the first time).
   * Left out, the card is always showing and plays once when it mounts.
   */
  active?: boolean;
}

/**
 * "On call", at the top of Today on the days the user is. One line per stretch,
 * worked out by `onCallStripLines`. It is not a task: nothing to check off or
 * defer, and it is gone again the moment the shift ends. Nothing at all on a day
 * that isn't on call, or while no calendar or word is set.
 *
 * Under a timed shift, a thin bar along the card's foot shows how much of it is
 * left (`onCallProgress`), with the time in words under the lines.
 *
 * Opening plays in order, on one clock: the phone circle pops, the title and
 * lines rise into place, the bar fills, and the phone rings once. Reduce Motion
 * draws the settled card.
 *
 * Sits in the list header, ahead of the meal strip, and scrolls with the rows.
 */
export function OnCallStrip({ refreshKey, active = true }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const lines = useOnCallLines(refreshKey);
  const progress = useOnCallProgress(refreshKey);
  const reduceMotion = useReduceMotion();
  const enter = useSharedValue(reduceMotion ? 1 : 0);
  const pop = useSharedValue(reduceMotion ? 1 : 0);
  const ring = useSharedValue(0);

  useEffect(() => {
    if (!active) return;
    if (reduceMotion) {
      enter.value = 1;
      pop.value = 1;
      ring.value = 0;
      return;
    }
    enter.value = 0;
    pop.value = 0;
    enter.value = withTiming(1, { duration: animation.duration.slow, easing: Easing.out(Easing.cubic) });
    pop.value = withDelay(70, withSpring(1, animation.spring.bouncy));
    ring.value = withDelay(520, withSequence(
      withTiming(-14, { duration: 90 }),
      withTiming(11, { duration: 110 }),
      withTiming(-6, { duration: 100 }),
      withTiming(0, { duration: 100 }),
    ));
  }, [active, reduceMotion]);

  const iconStyle = useAnimatedStyle(() => ({
    opacity: interpolate(pop.value, [0, 0.4], [0, 1], Extrapolation.CLAMP),
    transform: [{ scale: 0.5 + 0.5 * pop.value }, { rotate: `${ring.value}deg` }],
  }));
  const titleStyle = useAnimatedStyle(() => ({
    opacity: interpolate(enter.value, [0.2, 0.6], [0, 1], Extrapolation.CLAMP),
    transform: [{ translateY: interpolate(enter.value, [0.2, 0.6], [8, 0], Extrapolation.CLAMP) }],
  }));
  const linesStyle = useAnimatedStyle(() => ({
    opacity: interpolate(enter.value, [0.35, 0.8], [0, 1], Extrapolation.CLAMP),
    transform: [{ translateY: interpolate(enter.value, [0.35, 0.8], [8, 0], Extrapolation.CLAMP) }],
  }));

  if (lines.length === 0) return null;
  return (
    <View
      style={styles.card}
      accessible
      accessibilityLabel={`On call. ${lines.join('. ')}${progress ? `. ${progress.left}` : ''}`}
    >
      <Reanimated.View style={[styles.icon, iconStyle]}>
        <Ionicons name="call" size={16} color={colors.onAccent} />
      </Reanimated.View>
      <View style={styles.text}>
        <Reanimated.View style={titleStyle}>
          <Text style={styles.title}>On call</Text>
        </Reanimated.View>
        <Reanimated.View style={linesStyle}>
          {lines.map(line => (
            <Text key={line} style={styles.line}>{line}</Text>
          ))}
          {progress && <Text style={styles.left}>{progress.left}</Text>}
        </Reanimated.View>
      </View>
      {progress && (
        <View style={styles.track} pointerEvents="none">
          <AnimatedBarFill percent={active ? progress.fraction * 100 : 0} delayMs={240} style={styles.fill} />
        </View>
      )}
      <SpotlightScrim radius={radius.md} />
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.smd,
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
    padding: spacing.smd,
    borderRadius: radius.md,
    borderCurve: 'continuous',
    backgroundColor: colors.accentSubtle,
    overflow: 'hidden',
  },
  icon: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    backgroundColor: colors.accentFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1 },
  title: { fontSize: font.md, fontWeight: fontWeight.semibold, color: colors.text },
  line: { fontSize: font.sm, color: colors.textSecondary },
  left: { fontSize: font.xs, color: colors.textSecondary, marginTop: spacing.xxs },
  // The shift's remaining share, along the card's foot.
  track: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 3 },
  fill: { height: 3, backgroundColor: colors.accent },
});
