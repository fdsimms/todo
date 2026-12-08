import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, type LayoutChangeEvent } from 'react-native';
import { animation } from '../theme';
import { useReduceMotion } from '../utils/useReduceMotion';

/** How far a card travels as it arrives or leaves, in points. */
const TRAVEL = 16;

/** When a swap is surely over: the arrival's delay and duration, plus a margin. */
const SETTLE_AFTER = 60 + animation.duration.normal + 150;

interface Props {
  /** The card is the open one. */
  shown: boolean;
  /**
   * Which way the strip just moved: 1 when the newly opened chip is to the right
   * of the last one, -1 when it is to the left. A card arrives from that side and
   * the one it replaces leaves toward the other. Read when `shown` changes, so a
   * ref is enough.
   */
  dirRef: React.RefObject<1 | -1>;
  /** The card's own height, as it lays out, so the strip can ease to it. */
  onHeight: (height: number) => void;
  children: React.ReactNode;
}

/**
 * One card of the glance strip, kept mounted once opened (see `mounted` in
 * `TodayGlanceStrip`) and swapped by moving instead of by `display`: the card
 * arriving fades and slides in from the side the new chip is on, the one leaving
 * fades and slides out the other way. Laid over the others rather than stacked
 * with them, so the strip's height is the open card's alone and the strip eases
 * between the two (it is sized from `onHeight`).
 *
 * React Native's own `Animated`, not Reanimated: a pane's resting values differ
 * (shown and hidden), and a Reanimated view that wraps content can be handed
 * back a stale rest after a re-render (`useRestKey` in `ui-sheets-and-lists.md`).
 * That fix remounts the view, which would tear a card's open menu out of the tree.
 *
 * Reduce Motion swaps with no movement.
 */
export function GlancePane({ shown, dirRef, onHeight, children }: Props) {
  const reduceMotion = useReduceMotion();
  const progress = useRef(new Animated.Value(shown ? 1 : 0)).current;
  const dir = useRef(new Animated.Value(1)).current;
  // Drawn while it is the open card and while it is leaving; `display: none` after.
  const [rendered, setRendered] = useState(shown);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      // Mounting open is the strip's own expand; nothing to play here.
      first.current = false;
      return;
    }
    // A native-driven animation can be dropped without ever reporting back (the tab
    // frozen or hidden mid-fade), which left an open card at opacity 0 inside an area
    // still pinned to its height: a blank band under the pills. The pane's resting
    // state comes from `shown`, so once the animation is due to have finished, set it
    // outright. A stopped animation (`finished` false) is a newer toggle's to settle.
    const timer = setTimeout(() => {
      progress.setValue(shown ? 1 : 0);
      setRendered(shown);
    }, SETTLE_AFTER);
    if (reduceMotion) {
      clearTimeout(timer);
      progress.setValue(shown ? 1 : 0);
      setRendered(shown);
      return;
    }
    if (shown) {
      dir.setValue(dirRef.current ?? 1);
      setRendered(true);
      Animated.timing(progress, {
        toValue: 1,
        duration: animation.duration.normal,
        // After the one leaving has started, so the pair crosses rather than overlaps.
        delay: 60,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    } else {
      dir.setValue(-(dirRef.current ?? 1));
      Animated.timing(progress, {
        toValue: 0,
        duration: animation.duration.fast,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) setRendered(false);
      });
    }
    return () => clearTimeout(timer);
  }, [shown, reduceMotion]);

  const translateX = Animated.multiply(Animated.subtract(1, progress), Animated.multiply(dir, TRAVEL));

  return (
    <Animated.View
      onLayout={(e: LayoutChangeEvent) => onHeight(e.nativeEvent.layout.height)}
      style={{
        // In the strip's flow while it is the open card, so the strip grows to it on a
        // first open; over the open card while it leaves.
        position: shown ? 'relative' : 'absolute',
        left: 0,
        right: 0,
        top: 0,
        display: rendered ? 'flex' : 'none',
        opacity: progress,
        transform: [{ translateX }],
      }}
    >
      {children}
    </Animated.View>
  );
}
