import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Reanimated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { animation, finishColors, font, lineHeight, spacing, textScale } from '../theme';
import { BRAND_HEAVY_FAMILY } from '../theme/fonts';
import { BeatMarkPart, MARK_FLOOR } from './BeatMarkPart';
import { horizonMarkWidth, markFrame } from './PushupSky';
import { sunY, type SceneLayout } from '../utils/pushupScene';

/**
 * How the pushup counter ends: the sun fills the screen, and with the mark the
 * last three reps left on the horizon it is the app icon. Mounted once the set
 * is done, and played as it mounts. Under Reduce Motion each step lands at once
 * (Reanimated's own default), which leaves the finished screen.
 */
export const PushupFinish = React.memo(function PushupFinish({ layout, title, note, descent }: {
  layout: SceneLayout;
  /** What was done ("20 pushups"). */
  title: string;
  note: string;
  descent: SharedValue<number>;
}) {
  const { width, height, sunX, restY, horizon, radius } = layout;
  const flood = useSharedValue(0);
  const rise = useSharedValue(0);
  const words = useSharedValue(0);

  useEffect(() => {
    flood.value = withTiming(1, { duration: 500, easing: Easing.out(Easing.cubic) });
    rise.value = withSpring(1, animation.spring.smooth);
    words.value = withDelay(animation.duration.slow, withTiming(1, { duration: animation.duration.normal }));
  }, [flood, rise, words]);

  // Far enough to cover the corner farthest from wherever the sun is.
  const cover = (Math.hypot(width / 2, height) / radius) * 1.05;
  const floodStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: sunY(descent.value, restY, horizon, radius) },
      { scale: 1 + (cover - 1) * flood.value },
    ],
  }));

  const floor = height * 0.53;
  const markWidth = Math.min(280, width * 0.72);
  const frame = markFrame(sunX, floor, markWidth);
  const start = horizonMarkWidth(layout) / markWidth;
  const markStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: (horizon - floor) * (1 - rise.value) },
      { scale: start + (1 - start) * rise.value },
    ],
  }));
  const wordsStyle = useAnimatedStyle(() => ({ opacity: words.value }));

  return (
    <View style={[StyleSheet.absoluteFill, styles.clip]} pointerEvents="none">
      <Reanimated.View
        style={[styles.flood, {
          left: sunX - radius, top: -radius, width: radius * 2, height: radius * 2, borderRadius: radius,
        }, floodStyle]}
      />
      <Reanimated.View
        style={[styles.mark, {
          left: frame.left, top: frame.top, width: frame.size, height: frame.size,
          transformOrigin: `50% ${(MARK_FLOOR * 100).toFixed(2)}%`,
        }, markStyle]}
      >
        <BeatMarkPart part={0} size={frame.size} color={finishColors.onBrand} />
        <BeatMarkPart part={1} size={frame.size} color={finishColors.onBrand} />
        <BeatMarkPart part={2} size={frame.size} color={finishColors.onBrand} />
      </Reanimated.View>
      <Reanimated.View style={[styles.words, { top: floor + spacing.xl }, wordsStyle]}>
        <Text style={styles.title} maxFontSizeMultiplier={textScale.badge}>{title}</Text>
        <Text style={styles.note}>{note}</Text>
      </Reanimated.View>
    </View>
  );
});

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  flood: { position: 'absolute', backgroundColor: finishColors.brand },
  mark: { position: 'absolute' },
  words: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: spacing.lg },
  // A hero line: one of the literal font sizes the scale isn't for.
  title: { color: finishColors.onBrand, fontFamily: BRAND_HEAVY_FAMILY, fontSize: 40, letterSpacing: -1, textAlign: 'center' },
  note: {
    color: finishColors.textSecondary, fontSize: font.lg, lineHeight: lineHeight.lg,
    textAlign: 'center', marginTop: spacing.sm,
  },
});
