import React, { useMemo, useRef } from 'react';
import { Animated, PanResponder, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { animation } from '../theme';
import { useReduceMotion } from '../utils/useReduceMotion';

// How far (points) or how fast (points/ms) a sideways drag has to go to turn
// the page rather than spring back.
const DISTANCE = 50;
const VELOCITY = 0.4;
// A drag has to be this far sideways, and mostly sideways, before the pager
// claims it, so a tap on a cell or a vertical scroll never turns into a page.
const SLOP = 14;
// How far the content travels as the page turns, as a share of the width: a
// nudge in the swipe's direction rather than a full slide, since the next page
// isn't drawn beside this one.
const TRAVEL = 0.25;

/**
 * Pages a calendar view by a sideways swipe: left for the next period, right
 * for the previous, the same `onPrev`/`onNext` its header arrows call (which
 * tap their own haptic, so this adds none).
 *
 * A JS responder that claims only on the move, in the bubble phase, and only
 * once the drag is clearly sideways. That is what lets it sit around the
 * timelines: their long-press drags claim in the capture phase while a drag is
 * live (and refuse to hand the touch over), so they win, and a vertical drag
 * never qualifies, so the scroll view inside keeps it. Being an ancestor of
 * that scroll view matters too: a native scroll view only stands down for a
 * JS responder above it (see Drag and drop in `.claude/rules/ui-sheets-and-lists.md`).
 *
 * The content follows the finger while it drags, then slides out, the page
 * changes, and it slides back in from the other side (a fade alone under
 * Reduce Motion). Not for a pageSheet
 * Modal, where the sheet's own pan cancels a JS responder's touches.
 */
export function SwipePager({
  onPrev,
  onNext,
  enabled = true,
  style,
  children,
}: {
  onPrev: () => void;
  onNext: () => void;
  /** Off while something inside owns horizontal drags (a timeline drag), or for a view that doesn't page. */
  enabled?: boolean;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const { width } = useWindowDimensions();
  const x = useRef(new Animated.Value(0)).current;
  const opacity = useRef(new Animated.Value(1)).current;
  // The responder is built once, so it reads the latest props through refs.
  const reduceMotion = useReduceMotion();
  const latest = useRef({ onPrev, onNext, enabled, width, reduceMotion });
  latest.current = { onPrev, onNext, enabled, width, reduceMotion };

  const responder = useMemo(() => {
    // Opacity comes back too: a drag that starts while a page turn is still
    // sliding stops that animation partway (its `parallel` stops together),
    // and a spring on `x` alone left the page at 0 opacity, a blank body.
    const springBack = () => {
      Animated.parallel([
        Animated.spring(x, { toValue: 0, ...animation.spring.snappy, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1, duration: animation.duration.fast, useNativeDriver: true }),
      ]).start();
    };
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) =>
        latest.current.enabled &&
        Math.abs(g.dx) > SLOP &&
        Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderMove: (_e, g) => {
        // Damped, so it reads as the page giving way rather than sliding off.
        if (!latest.current.reduceMotion) x.setValue(g.dx * 0.5);
      },
      onPanResponderRelease: (_e, g) => {
        const forward = g.dx < 0;
        const far = Math.abs(g.dx) > DISTANCE || Math.abs(g.vx) > VELOCITY;
        // A fling against the drag's direction is a change of mind.
        if (!far || (g.vx !== 0 && Math.sign(g.vx) !== Math.sign(g.dx) && Math.abs(g.vx) > VELOCITY)) {
          springBack();
          return;
        }
        const travel = latest.current.reduceMotion ? 0 : latest.current.width * TRAVEL;
        const out = forward ? -travel : travel;
        // The animation starts first and the page changes after it, so the
        // render of the new page doesn't hold the slide frozen.
        Animated.parallel([
          Animated.timing(x, { toValue: out, duration: animation.duration.dismiss, useNativeDriver: true }),
          Animated.timing(opacity, { toValue: 0, duration: animation.duration.dismiss, useNativeDriver: true }),
        ]).start(() => {
          if (forward) latest.current.onNext(); else latest.current.onPrev();
          x.setValue(-out);
          Animated.parallel([
            Animated.timing(x, { toValue: 0, duration: animation.duration.fast, useNativeDriver: true }),
            Animated.timing(opacity, { toValue: 1, duration: animation.duration.fast, useNativeDriver: true }),
          ]).start();
        });
      },
      onPanResponderTerminate: springBack,
    });
  }, [x, opacity]);

  return (
    <Animated.View
      style={[style, { opacity, transform: [{ translateX: x }] }]}
      {...responder.panHandlers}
    >
      {children}
    </Animated.View>
  );
}
