import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Reanimated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { animation, seaColors } from '../theme';
import { useReduceMotion } from '../utils/useReduceMotion';
import type { SceneLayout } from '../utils/pushupScene';

/**
 * Somebody doing pushups on the horizon over a gold phone: where the phone goes,
 * drawn. It is up until the counter can see the person in position, and leaves
 * as the sun rises. The strokes are the brand mark's: round, and one weight.
 *
 * Drawn in units of a 390pt wide phone from the feet, with the floor at 0, and
 * scaled. Each limb is a bar of a fixed length placed by its two ends, so an arm
 * bends at the elbow instead of shrinking.
 */

const BODY = 150;
const BODY_WIDTH = 19;
const ARM = 33;
const ARM_WIDTH = 12;
const HEAD = 15;
/** How high the shoulders are over the floor, arms straight and at the bottom. */
const HIGH = 66;
const LOW = 28;
/** From the feet to the right edge of the head, for centering. */
const SPAN = 196;

function shoulder(dip: number): { x: number; y: number } {
  'worklet';
  const height = HIGH + (LOW - HIGH) * dip;
  return { x: Math.sqrt(BODY * BODY - height * height), y: -height };
}

/** The elbow: both halves of the arm are `ARM` long and it bends back toward the feet. */
function elbow(from: { x: number; y: number }, hand: { x: number; y: number }): { x: number; y: number } {
  'worklet';
  const dx = hand.x - from.x;
  const dy = hand.y - from.y;
  const reach = Math.min(ARM * 2, Math.max(1, Math.hypot(dx, dy)));
  const out = Math.sqrt(Math.max(0, ARM * ARM - (reach / 2) ** 2));
  return { x: from.x + dx / 2 - (dy / reach) * out, y: from.y + dy / 2 + (dx / reach) * out };
}

export const PushupSetupFigure = React.memo(function PushupSetupFigure({ layout, under, shown }: {
  layout: SceneLayout;
  /** What the phone lies under: the face for the camera, the chest for the proximity sensor. */
  under: 'face' | 'chest';
  shown: boolean;
}) {
  const reduceMotion = useReduceMotion();
  const dip = useSharedValue(0);
  const opacity = useSharedValue(shown ? 1 : 0);
  const moving = shown && !reduceMotion;

  useEffect(() => {
    opacity.value = withTiming(shown ? 1 : 0, { duration: animation.duration.normal });
  }, [shown, opacity]);

  useEffect(() => {
    if (!moving) return;
    dip.value = 0;
    dip.value = withRepeat(withTiming(1, { duration: 1200, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => {
      dip.value = withTiming(0, { duration: animation.duration.normal });
    };
  }, [moving, dip]);

  const wrap = useAnimatedStyle(() => ({ opacity: opacity.value }));
  const head = useAnimatedStyle(() => {
    const s = shoulder(dip.value);
    return { transform: [{ translateX: s.x + 30 }, { translateY: s.y - 6 }] };
  });
  const sight = useAnimatedStyle(() => ({
    transform: [{ scaleY: Math.max(0.05, (-shoulder(dip.value).y - 2) / (HIGH - 2)) }],
  }));

  // The hand stays where the arm is straight; the phone is under the face or the chest.
  const hand = { x: shoulder(0).x + 2, y: -ARM_WIDTH / 2 };
  const phoneX = under === 'face' ? hand.x + 28 : hand.x - 62;
  const scale = Math.min(1.4, layout.width / 390);

  return (
    <Reanimated.View
      style={[styles.floor, { left: layout.sunX - (SPAN * scale) / 2, top: layout.horizon + 1, transform: [{ scale }] }, wrap]}
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      {under === 'face' && <Reanimated.View style={[styles.sight, { left: phoneX - 13 }, sight]} />}
      <Body dip={dip} />
      <UpperArm dip={dip} hand={hand} />
      <Forearm dip={dip} hand={hand} />
      <Reanimated.View style={[styles.head, head]} />
      <View style={[styles.phone, { left: phoneX - 20 }]} />
    </Reanimated.View>
  );
});

/** A round-ended bar from one point toward another. */
function bar(from: { x: number; y: number }, to: { x: number; y: number }, width: number) {
  'worklet';
  return {
    transform: [
      { translateX: from.x - width / 2 },
      { translateY: from.y - width / 2 },
      { rotate: `${Math.atan2(to.y - from.y, to.x - from.x)}rad` },
    ],
  };
}

type LimbProps = { dip: SharedValue<number>; hand: { x: number; y: number } };

function Body({ dip }: { dip: SharedValue<number> }) {
  const style = useAnimatedStyle(() => bar({ x: 0, y: -BODY_WIDTH / 2 }, shoulder(dip.value), BODY_WIDTH));
  return <Reanimated.View style={[styles.body, style]} />;
}

function UpperArm({ dip, hand }: LimbProps) {
  const style = useAnimatedStyle(() => {
    const s = shoulder(dip.value);
    return bar(s, elbow(s, hand), ARM_WIDTH);
  });
  return <Reanimated.View style={[styles.arm, style]} />;
}

function Forearm({ dip, hand }: LimbProps) {
  const style = useAnimatedStyle(() => bar(elbow(shoulder(dip.value), hand), hand, ARM_WIDTH));
  return <Reanimated.View style={[styles.arm, style]} />;
}

const styles = StyleSheet.create({
  // A point on the floor at the feet; everything is placed from it.
  floor: { position: 'absolute', width: 0, height: 0 },
  body: {
    position: 'absolute', left: 0, top: 0,
    width: BODY + BODY_WIDTH, height: BODY_WIDTH, borderRadius: BODY_WIDTH / 2,
    backgroundColor: seaColors.text, transformOrigin: [BODY_WIDTH / 2, BODY_WIDTH / 2, 0],
  },
  arm: {
    position: 'absolute', left: 0, top: 0,
    width: ARM + ARM_WIDTH, height: ARM_WIDTH, borderRadius: ARM_WIDTH / 2,
    backgroundColor: seaColors.text, transformOrigin: [ARM_WIDTH / 2, ARM_WIDTH / 2, 0],
  },
  head: {
    position: 'absolute', left: -HEAD, top: -HEAD, width: HEAD * 2, height: HEAD * 2, borderRadius: HEAD,
    backgroundColor: seaColors.text,
  },
  phone: { position: 'absolute', top: -6, width: 40, height: 6, borderRadius: 3, backgroundColor: seaColors.brand },
  sight: {
    position: 'absolute', top: 2 - HIGH, width: 26, height: HIGH - 8, borderRadius: 4,
    backgroundColor: seaColors.brand, opacity: 0.28, transformOrigin: 'bottom',
  },
});
