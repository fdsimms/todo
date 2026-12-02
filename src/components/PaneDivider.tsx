import React, { useMemo, useRef, useState } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useColors } from '../theme/ThemeContext';
import { radius } from '../theme';
import { draggedWidth, PANE_ADJUST_STEP } from '../utils/frameWidth';
import { haptics } from '../utils/haptics';

/** How wide the strip that takes the drag is. The line itself stays a hairline until it's touched. */
export const PANE_DIVIDER_HIT_WIDTH = 12;

interface Props {
  /**
   * Where the strip sits in its parent, which must be the box holding both
   * panes (`TwoPane`'s row) or the pane itself (the sidebar). Absolute, so it
   * changes nothing about the layout under it.
   */
  position: Pick<ViewStyle, 'left' | 'right'>;
  /** The pane's width as drawn now. */
  width: number;
  /** Which way a drag widens the pane: right for an edge on its right, left for one on its left. */
  grows: 'right' | 'left';
  /** The width a dragged one would actually be drawn at, after its bounds and the window's. */
  clamp: (width: number) => number;
  /** The width to draw while the finger or pointer is down, and null once it lifts. */
  onLive: (width: number | null) => void;
  /** Saves a width once the drag ends, or a VoiceOver step lands. */
  onCommit: (width: number) => void;
  /** A double-tap or double-click: back to the width the window decides. */
  onReset: () => void;
  /**
   * Called on release with the width the drag asked for before any bounds,
   * ahead of `onCommit`. Returning true means it handled the release (the
   * sidebar folding to its rail) and nothing is saved.
   */
  onRelease?: (rawWidth: number) => boolean;
  /** What the pane is, for VoiceOver ("Sidebar width"). */
  label: string;
  /**
   * Where the highlight sits in the strip: centered when the strip straddles
   * the edge, or at its right side when the strip is inside the pane (the
   * sidebar), so the bar is drawn on the edge either way.
   */
  align?: 'center' | 'end';
}

/**
 * The draggable edge between two panes on a wide window: the sidebar's, a
 * list's beside its page, and the board's task pane's. At rest it is the
 * hairline that was always there; under a pointer or a finger it shows as an
 * accent bar with a grip, so it reads as something to drag. The width moves
 * with the drag in the pane's own state (`onLive`) and is saved once, on
 * release, so a drag writes one setting and re-renders the rest of the app once.
 *
 * Only drawn where a pane has a neighbor to give room to, which is never on a
 * phone. Gesture callbacks run on the JS thread (`runOnJS(true)`), since each
 * one sets React state.
 */
export function PaneDivider({ position, width, grows, clamp, onLive, onCommit, onReset, onRelease, label, align = 'center' }: Props) {
  const colors = useColors();
  const [hovered, setHovered] = useState(false);
  const [dragging, setDragging] = useState(false);
  // Read through refs so the gesture objects can be built once.
  const latest = useRef({ width, grows, clamp, onLive, onCommit, onReset, onRelease });
  latest.current = { width, grows, clamp, onLive, onCommit, onReset, onRelease };
  const start = useRef(width);
  const last = useRef(width);
  const raw = useRef(width);

  const gesture = useMemo(() => {
    const pan = Gesture.Pan()
      .runOnJS(true)
      .activeOffsetX([-3, 3])
      .onStart(() => {
        start.current = latest.current.width;
        last.current = latest.current.width;
        raw.current = latest.current.width;
        setDragging(true);
        haptics.tap();
      })
      .onUpdate(e => {
        const { grows: way, clamp: fit, onLive: live } = latest.current;
        raw.current = draggedWidth(start.current, e.translationX, way);
        const next = fit(raw.current);
        if (next !== last.current) {
          last.current = next;
          live(next);
        }
      })
      .onEnd(() => {
        if (latest.current.onRelease?.(raw.current)) return;
        if (last.current !== start.current) latest.current.onCommit(last.current);
      })
      .onFinalize(() => {
        setDragging(false);
        latest.current.onLive(null);
      });
    const reset = Gesture.Tap()
      .runOnJS(true)
      .numberOfTaps(2)
      .onEnd((_e, success) => {
        if (!success) return;
        haptics.tap();
        latest.current.onReset();
      });
    const hover = Gesture.Hover()
      .runOnJS(true)
      .onBegin(() => setHovered(true))
      .onFinalize(() => setHovered(false));
    return Gesture.Simultaneous(hover, Gesture.Race(pan, reset));
  }, []);

  const hot = hovered || dragging;
  // Increment widens the pane whichever side its edge is on.
  const step = (by: number) => {
    const next = clamp(width + by);
    if (next !== width) onCommit(next);
  };

  return (
    <GestureDetector gesture={gesture}>
      <View
        style={[styles.hit, align === 'end' && styles.hitEnd, position]}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityHint="Swipe up or down to make it wider or narrower. Double-tap to reset it."
        accessibilityValue={{ text: `${width} points` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }, { name: 'activate' }]}
        onAccessibilityAction={e => {
          if (e.nativeEvent.actionName === 'increment') step(PANE_ADJUST_STEP);
          else if (e.nativeEvent.actionName === 'decrement') step(-PANE_ADJUST_STEP);
          else if (e.nativeEvent.actionName === 'activate') onReset();
        }}
      >
        {hot && (
          <>
            <View style={[styles.bar, align === 'end' ? styles.barEnd : styles.barCenter, { backgroundColor: colors.accent }]} />
            <View style={[styles.grip, { backgroundColor: colors.accent }]} />
          </>
        )}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  hit: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: PANE_DIVIDER_HIT_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  hitEnd: { alignItems: 'flex-end' },
  barCenter: { left: (PANE_DIVIDER_HIT_WIDTH - 3) / 2 },
  barEnd: { right: 0 },
  bar: { position: 'absolute', top: 0, bottom: 0, width: 3, borderRadius: radius.full },
  grip: { width: 7, height: 36, borderRadius: radius.full },
});
