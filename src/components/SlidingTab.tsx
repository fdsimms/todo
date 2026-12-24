import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type TextStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { animation } from '../theme';
import { AnimatedText } from '../theme/AppFont';
import { useReduceMotion } from '../utils/useReduceMotion';

/**
 * The folder tab under a header's tab row: a page-colored shape that slides from
 * one label to the next, rather than one label restyling itself in a frame.
 * `HeaderTabs` draws the labels over it; `SegmentedControl` is the same idea for
 * a track.
 *
 * Once the labels are measured the row is two layers: the shape, then the labels
 * on top with no background of their own, each crossfading to the page's text
 * color as the shape passes under it. Until then the chosen label draws a plain
 * tab itself, so nothing depends on a layout having happened.
 *
 * **Everything that moves is a transform or an opacity on Animated's native
 * driver, and that is the whole design.** The tabs differ in width, and the
 * first version animated `width` (and the label's `color`) in Reanimated.
 * Those are props only a shadow-tree commit can apply, and Reanimated pauses
 * its commits while React is committing, which is exactly what the tap
 * starts: Today mounts a whole new list as it switches. The slide dropped
 * frames for as long as that render ran. The native driver writes transforms
 * and opacity straight to the views on the UI thread, so a busy JS thread or a
 * long commit can't touch it. Hence the shape is drawn in three pieces (two
 * ends that translate and a middle that translates and scales, so the ends
 * never stretch), and each label is drawn twice and crossfaded rather than
 * recolored.
 *
 * The labels also keep one width whatever is chosen (the bold copy is the one in
 * the layout), so choosing a tab doesn't nudge every tab after it mid-slide.
 */
export interface TabFrame { x: number; y: number; width: number; height: number }

export interface TabHighlight {
  /** Measured and placed: draw the shape, and labels without backgrounds. */
  ready: boolean;
  frames: ReadonlyMap<string, TabFrame>;
  /** The shape's left and right edges, in the row's content coordinates. */
  left: Animated.Value;
  right: Animated.Value;
  onTabLayout: (key: string) => (e: LayoutChangeEvent) => void;
  /** The tab the shape is aimed at. */
  activeKey: string;
}

export function useTabHighlight(activeKey: string): TabHighlight {
  const reduceMotion = useReduceMotion();
  const frames = useRef(new Map<string, TabFrame>()).current;
  const [, setMeasured] = useState(0);
  const left = useRef(new Animated.Value(0)).current;
  const right = useRef(new Animated.Value(0)).current;
  const placed = useRef(false);
  const activeRef = useRef(activeKey);
  activeRef.current = activeKey;

  const jumpTo = (f: TabFrame) => {
    left.stopAnimation();
    right.stopAnimation();
    left.setValue(f.x);
    right.setValue(f.x + f.width);
    placed.current = true;
  };
  const slideTo = (f: TabFrame) => {
    if (!placed.current || reduceMotion) {
      jumpTo(f);
      return;
    }
    // A new spring on the same value replaces one still running, so a second
    // tap mid-slide retargets from wherever the highlight is.
    Animated.parallel([
      Animated.spring(left, { toValue: f.x, ...animation.spring.snappy, useNativeDriver: true }),
      Animated.spring(right, { toValue: f.x + f.width, ...animation.spring.snappy, useNativeDriver: true }),
    ]).start();
  };

  useEffect(() => {
    const target = frames.get(activeKey);
    if (target) slideTo(target);
    // Only a change of tab slides.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey]);

  const onTabLayout = (key: string) => (e: LayoutChangeEvent) => {
    const l = e.nativeEvent?.layout;
    if (!l) return;
    const prev = frames.get(key);
    if (prev && prev.x === l.x && prev.y === l.y && prev.width === l.width && prev.height === l.height) return;
    const frame = { x: l.x, y: l.y, width: l.width, height: l.height };
    frames.set(key, frame);
    // The chosen tab moved or changed size (a larger text size): follow it.
    if (key === activeRef.current) slideTo(frame);
    setMeasured(n => n + 1);
  };

  return {
    ready: placed.current && frames.has(activeKey),
    frames,
    left,
    right,
    onTabLayout,
    activeKey,
  };
}

/** The middle piece's drawn width, scaled to whatever the gap between the ends is. */
const MIDDLE_BASE = 100;
/** The tab's top corners, and how far its foot flares out into the page on each side. */
export const TAB_RADIUS = 14;
export const TAB_FLARE = 12;
const END_WIDTH = TAB_RADIUS + TAB_FLARE;

/** One end of the tab: the flare at its foot, the side, and the rounded top corner. */
function TabEnd({ height, color, right }: { height: number; color: string; right: boolean }) {
  const h = height;
  const d = `M0 ${h} A${TAB_FLARE} ${TAB_FLARE} 0 0 0 ${TAB_FLARE} ${h - TAB_FLARE} V${TAB_RADIUS} A${TAB_RADIUS} ${TAB_RADIUS} 0 0 1 ${END_WIDTH} 0 V${h} Z`;
  return (
    <Svg width={END_WIDTH} height={h} style={right ? styles.mirrored : undefined}>
      <Path d={d} fill={color} />
    </Svg>
  );
}

/**
 * The page-colored tab itself. Rendered first inside the row's content
 * container, so the labels sit on top.
 */
export function TabShape({ highlight, color }: { highlight: TabHighlight; color: string }) {
  const { left, right } = highlight;
  // The row is one line, so every tab shares the active one's top and height.
  const base = highlight.frames.get(highlight.activeKey) ?? { x: 0, y: 0, width: 0, height: 0 };
  const motion = useMemo(() => ({
    leftEnd: Animated.subtract(left, TAB_FLARE),
    rightEnd: Animated.subtract(right, TAB_RADIUS),
    // Runs half a point into each end, so no seam shows where the pieces meet.
    middleCentre: Animated.add(Animated.multiply(Animated.add(left, right), 0.5), -MIDDLE_BASE / 2),
    middleScale: Animated.multiply(Animated.subtract(Animated.subtract(right, left), TAB_RADIUS * 2 - 1), 1 / MIDDLE_BASE),
  }), [left, right]);
  if (!highlight.ready) return null;
  const piece = { top: base.y, height: base.height };
  return (
    <>
      <Animated.View pointerEvents="none" style={[styles.piece, piece, { transform: [{ translateX: motion.leftEnd }] }]}>
        <TabEnd height={base.height} color={color} right={false} />
      </Animated.View>
      <Animated.View pointerEvents="none" style={[styles.piece, piece, { transform: [{ translateX: motion.rightEnd }] }]}>
        <TabEnd height={base.height} color={color} right />
      </Animated.View>
      {/* Translate and scale on separate views, so the order the two compose
          in can't be got wrong. */}
      <Animated.View
        pointerEvents="none"
        style={[styles.piece, piece, { width: MIDDLE_BASE, transform: [{ translateX: motion.middleCentre }] }]}
      >
        <Animated.View style={[styles.middle, { backgroundColor: color, transform: [{ scaleX: motion.middleScale }] }]} />
      </Animated.View>
    </>
  );
}

/**
 * A tab's label, crossfading to `activeStyle` as the shape passes under
 * it: fully over its own tab it's the active copy, a tab's width away the
 * resting one. Before the row is ready, `active` alone decides.
 *
 * The active copy is the one in the layout and the resting one is laid over
 * it, so the tab is as wide chosen as not.
 */
export function TabLabel({ highlight, tabKey, active, style, activeStyle, children }: {
  highlight: TabHighlight;
  tabKey: string;
  active: boolean;
  style: StyleProp<TextStyle>;
  activeStyle: StyleProp<TextStyle>;
  children: React.ReactNode;
}) {
  const frame = highlight.frames.get(tabKey);
  const fx = frame?.x ?? 0;
  const fw = Math.max(1, frame?.width ?? 1);
  const { left } = highlight;
  const opacity = useMemo(() => {
    const range = { inputRange: [fx - fw, fx, fx + fw], extrapolate: 'clamp' as const };
    return {
      active: left.interpolate({ ...range, outputRange: [0, 1, 0] }),
      rest: left.interpolate({ ...range, outputRange: [1, 0, 1] }),
    };
  }, [left, fx, fw]);
  const tracking = highlight.ready && !!frame;
  return (
    <View>
      <AnimatedText style={[style, activeStyle, { opacity: tracking ? opacity.active : active ? 1 : 0 }]}>
        {children}
      </AnimatedText>
      <AnimatedText
        style={[style, styles.restLabel, { opacity: tracking ? opacity.rest : active ? 0 : 1 }]}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
      >
        {children}
      </AnimatedText>
    </View>
  );
}

const styles = StyleSheet.create({
  piece: { position: 'absolute', left: 0 },
  mirrored: { transform: [{ scaleX: -1 }] },
  middle: { flex: 1 },
  restLabel: { position: 'absolute', left: 0, right: 0, textAlign: 'center' },
});
