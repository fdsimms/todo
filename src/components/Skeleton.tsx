import React, { createContext, useContext, useEffect, useMemo, useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useColors } from '../theme/ThemeContext';
import { font, lineHeight, radius, spacing } from '../theme';
import { ghostAlign, splitTextStyle } from '../utils/ghostText';
import { useReduceMotion } from '../utils/useReduceMotion';

/**
 * What a screen draws while its content is on the way: the screen itself, with
 * its headings, labels and outlines real and only what is still loading gray.
 *
 * A skeleton is built from the screen's own rows and the screen's own styles,
 * with `GhostText` where a value goes, so nothing moves when the values land and
 * a change to a row changes its skeleton with it. A shape with sizes of its own
 * (a list of generic gray lines) goes stale the first time the screen changes.
 */

/** How far a gray shape fades at the bottom of its pulse. */
const PULSE_LOW = 0.5;
/**
 * The gray is the text color this strong, not a surface token: a raised tile on a
 * dark card is painted in the last gray there is (`cardColors`), and a bar in
 * that same gray would be invisible on it.
 */
const GRAY_STRENGTH = 0.16;
const PULSE_MS = 800;
/** A bar's top and bottom inset in its line, which leaves it about as tall as the letters. */
const BAR_INSET = '20%';

const PulseContext = createContext<Animated.Value | null>(null);

interface SkeletonProps {
  /**
   * Spoken in place of the gray shapes: "Reading Health", "Searching". Left out
   * where something beside them already says it (`WorkingLine`), and then they
   * are nothing at all to a screen reader.
   */
  label?: string;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

/**
 * Wraps the gray shapes: gives them one pulse (still, with Reduce Motion), and
 * makes the whole of them a single element that says what is loading.
 */
export function Skeleton({ label, style, children }: SkeletonProps) {
  const reduceMotion = useReduceMotion();
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduceMotion) {
      pulse.setValue(1);
      return;
    }
    const step = (toValue: number) =>
      Animated.timing(pulse, { toValue, duration: PULSE_MS, easing: Easing.inOut(Easing.quad), useNativeDriver: true });
    const loop = Animated.loop(Animated.sequence([step(PULSE_LOW), step(1)]));
    loop.start();
    return () => loop.stop();
  }, [pulse, reduceMotion]);
  return (
    <PulseContext.Provider value={pulse}>
      <View
        style={style}
        pointerEvents="none"
        accessible={label !== undefined}
        accessibilityLabel={label}
        accessibilityState={label === undefined ? undefined : { busy: true }}
        accessibilityElementsHidden={label === undefined}
        importantForAccessibility={label === undefined ? 'no-hide-descendants' : 'yes'}
      >
        {children}
      </View>
    </PulseContext.Provider>
  );
}

/** One gray shape: a photo, a chart's bar, a track. `style` gives it its size. */
export function GhostBlock({ style }: { style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const pulse = useContext(PulseContext);
  const opacity = useMemo(() => (pulse ? Animated.multiply(pulse, GRAY_STRENGTH) : GRAY_STRENGTH), [pulse]);
  return <Animated.View style={[styles.block, style, { backgroundColor: colors.text, opacity }]} />;
}

/** The pulse on its own, for a gray drawing (a chart) that should fade as one thing. */
export function GhostPulse({ style, children }: { style?: StyleProp<ViewStyle>; children: React.ReactNode }) {
  const pulse = useContext(PulseContext);
  return <Animated.View style={[style, pulse && { opacity: pulse }]}>{children}</Animated.View>;
}

interface GhostTextProps {
  /** The style of the text it stands in for, margins included. */
  style?: StyleProp<TextStyle>;
  /** Words about as long as the real ones. They set the bar's length and are never seen or read out. */
  children: string;
}

/**
 * A gray bar in place of a line of text, taking exactly the room the words will:
 * it is measured from real, invisible letters in the same style, so it follows
 * the font, the app's text size and the system's.
 */
export function GhostText({ style, children }: GhostTextProps) {
  const { box, text } = splitTextStyle(StyleSheet.flatten(style) as TextStyle | undefined);
  return (
    <View style={[styles.line, { justifyContent: ghostAlign(text.textAlign) }, box]}>
      <View style={styles.words}>
        <Text style={[text, styles.unseen]} numberOfLines={1}>{children}</Text>
        <GhostBlock style={styles.bar} />
      </View>
    </View>
  );
}

/** The spinner and what it's doing, over the gray rows of a list that takes a while to write. */
export function WorkingLine({ text, color, style }: { text: string; color?: string; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const lineStyles = useMemo(() => ({ color: colors.textSecondary, fontSize: font.sm, lineHeight: lineHeight.sm, flexShrink: 1 }), [colors]);
  return (
    <View style={[styles.working, style]} accessible accessibilityLabel={text} accessibilityState={{ busy: true }}>
      <ActivityIndicator size="small" color={color ?? colors.purple} />
      <Text style={lineStyles}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { borderRadius: radius.sm },
  line: { flexDirection: 'row', alignItems: 'center' },
  words: { flexShrink: 1 },
  unseen: { color: 'transparent' },
  bar: { position: 'absolute', left: 0, right: 0, top: BAR_INSET, bottom: BAR_INSET },
  working: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    // Two lines tall: the intro that takes its place runs to two on a phone.
    minHeight: lineHeight.sm * 2 + spacing.sm,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
  },
});
