import React, { useEffect, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import Reanimated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { pushupSky, textScale } from '../theme';
import { BRAND_HEAVY_FAMILY } from '../theme/fonts';
import { STAR_PATH } from './PushupSky';
import { useReduceMotion } from '../utils/useReduceMotion';
import { burstStars, type SceneLayout } from '../utils/pushupScene';

/**
 * What a counted pushup sets off, over the whole screen: a flash, a burst of
 * stars out of the sun, three fireworks and the number, huge. It has to be seen
 * out of the corner of an eye by somebody on the floor (the owner's choice, 30
 * December 2026, over the sun's stars alone and fireworks alone). Mounted with a
 * new key for each rep and played as it mounts. Nothing under Reduce Motion.
 *
 * Each burst is one drawing that is scaled and faded, so a rep animates a few
 * views rather than a hundred stars while the camera is counting.
 */
export const PushupBurst = React.memo(function PushupBurst({ layout, reps }: { layout: SceneLayout; reps: number }) {
  const reduceMotion = useReduceMotion();
  const flash = useSharedValue(0);
  const number = useSharedValue(0);
  const { width, height, sunX, restY, horizon, skyTop } = layout;

  useEffect(() => {
    flash.value = withTiming(1, { duration: 450, easing: Easing.out(Easing.quad) });
    number.value = withTiming(1, { duration: 650, easing: Easing.out(Easing.cubic) });
  }, [flash, number]);

  const flashStyle = useAnimatedStyle(() => ({ opacity: 0.55 * (1 - flash.value) }));
  const numberStyle = useAnimatedStyle(() => ({
    opacity: 0.9 * (1 - number.value ** 2),
    transform: [{ scale: 1 + 1.3 * number.value }],
  }));

  if (reduceMotion) return null;
  const sky = horizon - skyTop;
  const digits = String(reps).length + 1;
  const size = Math.min(220, (width * 1.1) / digits);

  return (
    <View
      style={[StyleSheet.absoluteFill, styles.clip]}
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Reanimated.View style={[StyleSheet.absoluteFill, styles.flash, flashStyle]} />
      <Firework x={sunX} y={restY} radius={width * 0.62} count={40} colors={pushupSky.bursts[0]} delay={0} />
      <Firework x={width * 0.2} y={skyTop + sky * 0.2} radius={width * 0.3} count={22} colors={pushupSky.bursts[1]} delay={60} />
      <Firework x={width * 0.8} y={skyTop + sky * 0.34} radius={width * 0.3} count={22} colors={pushupSky.bursts[2]} delay={180} />
      <Firework x={width * 0.5} y={horizon + (height - horizon) * 0.4} radius={width * 0.34} count={22} colors={pushupSky.bursts[3]} delay={300} />
      <Reanimated.View style={[styles.numberBox, { top: restY - size / 2, height: size }, numberStyle]}>
        <Text style={[styles.number, { fontSize: size, lineHeight: size }]} maxFontSizeMultiplier={textScale.fixed}>
          {reps}!
        </Text>
      </Reanimated.View>
    </View>
  );
});

function Firework({ x, y, radius, count, colors, delay }: {
  x: number;
  y: number;
  radius: number;
  count: number;
  colors: readonly string[];
  delay: number;
}) {
  const stars = useMemo(() => burstStars(count, radius), [count, radius]);
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(delay, withTiming(1, { duration: 900, easing: Easing.linear }));
  }, [t, delay]);
  // Out fast, then drifting down as it fades.
  const style = useAnimatedStyle(() => ({
    opacity: t.value === 0 ? 0 : 1 - t.value ** 3,
    transform: [
      { translateY: radius * 0.22 * t.value ** 2 },
      { scale: 0.12 + 0.88 * (1 - (1 - t.value) ** 3) },
    ],
  }));
  return (
    <Reanimated.View style={[styles.firework, { left: x - radius, top: y - radius }, style]}>
      <Svg width={radius * 2} height={radius * 2}>
        {stars.map((star, i) => (
          <Path
            key={i}
            d={STAR_PATH}
            fill={colors[star.color]}
            transform={`translate(${radius + star.x} ${radius + star.y}) scale(${star.size / 18})`}
          />
        ))}
      </Svg>
    </Reanimated.View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  flash: { backgroundColor: pushupSky.flash },
  firework: { position: 'absolute' },
  numberBox: { position: 'absolute', left: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
  number: { color: pushupSky.star, fontFamily: BRAND_HEAVY_FAMILY, fontVariant: ['tabular-nums'], textAlign: 'center' },
});
