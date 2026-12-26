import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type TextStyle } from 'react-native';
import { animation } from '../theme';
import { AnimatedText } from '../theme/AppFont';
import { useReduceMotion } from '../utils/useReduceMotion';

/**
 * The gold line under the chosen tab of a header's tab row, which slides from
 * one label to the next rather than jumping there in a frame.
 * `HeaderTabs` draws the labels over it; `SegmentedControl` is the same idea for
 * a track.
 *
 * Once the labels are measured the row is two layers: the line, then the labels
 * on top, each crossfading to its bold copy as the line passes under it. Until
 * then the chosen label draws a line itself, so nothing depends on a layout
 * having happened.
 *
 * **Everything that moves is a transform or an opacity on Animated's native
 * driver, and that is the whole design.** The tabs differ in width, and the
 * first version animated `width` (and the label's `color`) in Reanimated.
 * Those are props only a shadow-tree commit can apply, and Reanimated pauses
 * its commits while React is committing, which is exactly what the tap
 * starts: Today mounts a whole new list as it switches. The slide dropped
 * frames for as long as that render ran. The native driver writes transforms
 * and opacity straight to the views on the UI thread, so a busy JS thread or a
 * long commit can't touch it. Hence the line is drawn in three pieces (two
 * ends that translate and a middle that translates and scales, so the ends
 * never stretch), and each label is drawn twice and crossfaded rather than
 * recolored.
 *
 * The labels also keep one width whatever is chosen (the bold copy is the one in
 * the layout), so choosing a tab doesn't nudge every tab after it mid-slide.
 */
export interface TabFrame { x: number; y: number; width: number; height: number }

export interface TabHighlight {
  /** Measured and placed: draw the sliding line, and no label draws its own. */
  ready: boolean;
  frames: ReadonlyMap<string, TabFrame>;
  /** The chosen tab's left and right edges, in the row's content coordinates. */
  left: Animated.Value;
  right: Animated.Value;
  onTabLayout: (key: string) => (e: LayoutChangeEvent) => void;
  /** The tab the line is aimed at. */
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
/** The line's thickness, and how far it is from the bottom of the tab. */
const LINE = 4;
const LINE_BOTTOM = 5;

/**
 * The line itself, as wide as the tab's label and count. Rendered first inside the
 * row's content container, so the labels sit on top. `inset` is the tab's own side
 * padding, which the line leaves out.
 */
export function TabLine({ highlight, color, inset }: { highlight: TabHighlight; color: string; inset: number }) {
  const { left, right } = highlight;
  // The row is one line, so every tab shares the active one's top and height.
  const base = highlight.frames.get(highlight.activeKey) ?? { x: 0, y: 0, width: 0, height: 0 };
  const motion = useMemo(() => ({
    leftEnd: Animated.add(left, inset),
    rightEnd: Animated.subtract(right, inset + LINE),
    // From the center of one end to the center of the other.
    middleCentre: Animated.add(Animated.multiply(Animated.add(left, right), 0.5), -MIDDLE_BASE / 2),
    middleScale: Animated.multiply(Animated.subtract(Animated.subtract(right, left), inset * 2 + LINE), 1 / MIDDLE_BASE),
  }), [left, right, inset]);
  if (!highlight.ready) return null;
  const piece = { top: base.y + base.height - LINE_BOTTOM - LINE, backgroundColor: color };
  return (
    <>
      <Animated.View pointerEvents="none" style={[styles.end, piece, { transform: [{ translateX: motion.leftEnd }] }]} />
      <Animated.View pointerEvents="none" style={[styles.end, piece, { transform: [{ translateX: motion.rightEnd }] }]} />
      {/* Translate and scale on separate views, so the order the two compose
          in can't be got wrong. */}
      <Animated.View pointerEvents="none" style={[styles.middle, { top: piece.top, transform: [{ translateX: motion.middleCentre }] }]}>
        <Animated.View style={[styles.middleFill, { backgroundColor: color, transform: [{ scaleX: motion.middleScale }] }]} />
      </Animated.View>
    </>
  );
}

/** The line drawn by the chosen tab itself, before the row has been measured. */
export function TabLineAtRest({ color, inset }: { color: string; inset: number }) {
  return <View pointerEvents="none" style={[styles.atRest, { backgroundColor: color, left: inset, right: inset }]} />;
}

/**
 * A tab's label, crossfading to `activeStyle` as the line passes under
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
  end: { position: 'absolute', left: 0, width: LINE, height: LINE, borderRadius: LINE / 2 },
  middle: { position: 'absolute', left: 0, width: MIDDLE_BASE, height: LINE },
  middleFill: { flex: 1 },
  atRest: { position: 'absolute', bottom: LINE_BOTTOM, height: LINE, borderRadius: LINE / 2 },
  restLabel: { position: 'absolute', left: 0, right: 0, textAlign: 'center' },
});
