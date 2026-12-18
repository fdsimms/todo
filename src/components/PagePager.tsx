import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Animated, Easing, PanResponder, StyleSheet, View, useWindowDimensions,
  type GestureResponderEvent, type StyleProp, type ViewStyle,
} from 'react-native';
import { animation } from '../theme';
import { clampPagePosition, pageTurnFor } from '../utils/pagePager';

// A drag has to be this far sideways, and mostly sideways, before the pager
// claims it, so a tap or a vertical scroll never turns into a page.
const SLOP = 14;
// The neighbors are drawn from this far sideways, a little before the claim,
// so they are on screen by the time the page starts to move.
const ARM_DISTANCE = 6;
// The slide that finishes a turn never takes longer than the theme's normal
// duration or less than this, and is timed as if the page kept the finger's
// speed, but never slower than this (points per ms), so a slow drag isn't a crawl.
const MIN_SETTLE_MS = 120;
const MIN_SETTLE_SPEED = 1.2;
// How long the neighbors stay drawn after a touch that didn't turn the page.
const DISARM_MS = 250;
// How long to wait for the screen to show the new page before sliding back anyway.
const COMMIT_WAIT_MS = 250;

export interface PagePager {
  /** The sideways offset of the page, in points. A `PagerTrack` moves with it. */
  x: Animated.Value;
  /** Whether the neighboring pages are drawn (while a drag is under way or settling). */
  armed: boolean;
  setWidth: (width: number) => void;
  /** Spread on the view that holds every track and the scroll view around them. */
  handlers: ReturnType<typeof PanResponder.create>['panHandlers'] & {
    onTouchStart: (e: GestureResponderEvent) => void;
    onTouchMove: (e: GestureResponderEvent) => void;
    onTouchEnd: () => void;
    onTouchCancel: () => void;
  };
}

/**
 * Pages a calendar view by a sideways swipe, the way Google Calendar does: the
 * previous and next pages sit beside this one and move with the finger, so the
 * page you are turning to is already on screen as it arrives.
 *
 * `onPrev`/`onNext` change the screen's period, and `pageKey` names the page
 * that results (it must change when they do). The offset stays at a full page
 * until the screen has drawn the new one, then goes back to zero, so the page
 * that arrives takes the place of the one that was dragged in with no jump.
 *
 * The responder claims only on the move, in the bubble phase, and only once
 * the drag is clearly sideways. That is what lets it sit around the timelines:
 * their long-press drags claim in the capture phase while a drag is live (and
 * refuse to hand the touch over), so they win, and a vertical drag never
 * qualifies, so the scroll view inside keeps it. It has to be an ancestor of
 * that scroll view too: a native scroll view only stands down for a JS
 * responder above it (see Drag and drop in `.claude/rules/ui-sheets-and-lists.md`).
 * Not for a pageSheet Modal, where the sheet's own pan cancels a JS responder's touches.
 */
export function usePagePager({ onPrev, onNext, enabled = true, pageKey }: {
  onPrev: () => void;
  onNext: () => void;
  /** Off while something inside owns horizontal drags (a timeline drag), or for a view that doesn't page. */
  enabled?: boolean;
  pageKey: string;
}): PagePager {
  const x = useRef(new Animated.Value(0)).current;
  const { width: windowWidth } = useWindowDimensions();
  const [armed, setArmed] = useState(false);
  const widthRef = useRef(windowWidth);
  const latest = useRef({ onPrev, onNext, enabled });
  latest.current = { onPrev, onNext, enabled };

  const base = useRef(0);
  // The finger is dragging, or a turn is sliding out.
  const moving = useRef(false);
  // A turn has been asked for and the screen hasn't drawn the new page yet.
  const awaitingPage = useRef(false);
  const touchStart = useRef({ x: 0, y: 0 });
  const disarmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const commitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimers = useCallback(() => {
    if (disarmTimer.current) clearTimeout(disarmTimer.current);
    if (commitTimer.current) clearTimeout(commitTimer.current);
    disarmTimer.current = null;
    commitTimer.current = null;
  }, []);
  useEffect(() => clearTimers, [clearTimers]);

  const arm = useCallback(() => {
    if (disarmTimer.current) clearTimeout(disarmTimer.current);
    disarmTimer.current = null;
    setArmed(true);
  }, []);
  const disarmSoon = useCallback(() => {
    if (disarmTimer.current) clearTimeout(disarmTimer.current);
    disarmTimer.current = setTimeout(() => {
      disarmTimer.current = null;
      if (!moving.current && !awaitingPage.current) setArmed(false);
    }, DISARM_MS);
  }, []);

  /** The new page is on screen: the offset goes back to zero under it. */
  const finishTurn = useCallback(() => {
    if (commitTimer.current) clearTimeout(commitTimer.current);
    commitTimer.current = null;
    awaitingPage.current = false;
    moving.current = false;
    x.setValue(0);
    disarmSoon();
  }, [x, disarmSoon]);

  const lastKey = useRef(pageKey);
  useLayoutEffect(() => {
    if (lastKey.current === pageKey) return;
    lastKey.current = pageKey;
    if (awaitingPage.current) finishTurn();
  }, [pageKey, finishTurn]);

  const responder = useMemo(() => {
    // `position` and `velocity` are where the page is and how fast the finger
    // was moving (points per ms) on release, so the slide carries on at that
    // speed instead of starting over: a flick finishes quickly, a slow drag
    // takes the time its distance needs.
    const settle = (turn: -1 | 0 | 1, position = 0, velocity = 0) => {
      const width = widthRef.current;
      if (turn === 0) {
        Animated.spring(x, { toValue: 0, velocity, ...animation.spring.snappy, useNativeDriver: true }).start(({ finished }) => {
          if (!finished) return;
          moving.current = false;
          disarmSoon();
        });
        return;
      }
      const remaining = Math.abs(-turn * width - position);
      const duration = Math.round(Math.max(
        MIN_SETTLE_MS,
        Math.min(animation.duration.normal, remaining / Math.max(Math.abs(velocity), MIN_SETTLE_SPEED)),
      ));
      Animated.timing(x, {
        toValue: -turn * width,
        duration,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        // Interrupted: a new drag took the page, and it decides what happens next.
        if (!finished) return;
        awaitingPage.current = true;
        if (turn === 1) latest.current.onNext(); else latest.current.onPrev();
        // A turn the screen declines (no new page) must not leave the offset parked.
        commitTimer.current = setTimeout(() => {
          if (awaitingPage.current) finishTurn();
        }, COMMIT_WAIT_MS);
      });
    };
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) =>
        latest.current.enabled &&
        !awaitingPage.current &&
        Math.abs(g.dx) > SLOP &&
        Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderGrant: () => {
        moving.current = true;
        // Grabbing a page that is still sliding picks it up where it is.
        x.stopAnimation(value => { base.current = value; });
        base.current = 0;
      },
      onPanResponderMove: (_e, g) => {
        x.setValue(clampPagePosition(base.current + g.dx, widthRef.current));
      },
      onPanResponderRelease: (_e, g) => {
        const position = clampPagePosition(base.current + g.dx, widthRef.current);
        settle(pageTurnFor(position, g.vx, widthRef.current), position, g.vx);
      },
      onPanResponderTerminate: () => settle(0, base.current),
    });
  }, [x, finishTurn, disarmSoon]);

  const handlers = useMemo(() => ({
    ...responder.panHandlers,
    onTouchStart: (e: GestureResponderEvent) => {
      touchStart.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
      if (disarmTimer.current) { clearTimeout(disarmTimer.current); disarmTimer.current = null; }
    },
    // Drawn from the first sideways movement rather than every touch, so a tap
    // or a vertical scroll never pays for two more pages.
    onTouchMove: (e: GestureResponderEvent) => {
      if (!latest.current.enabled) return;
      const dx = Math.abs(e.nativeEvent.pageX - touchStart.current.x);
      const dy = Math.abs(e.nativeEvent.pageY - touchStart.current.y);
      if (dx > ARM_DISTANCE && dx > dy) arm();
    },
    onTouchEnd: () => { if (!moving.current && !awaitingPage.current) disarmSoon(); },
    onTouchCancel: () => { if (!moving.current && !awaitingPage.current) disarmSoon(); },
  }), [responder, arm, disarmSoon]);

  const setWidth = useCallback((width: number) => { if (width > 0) widthRef.current = width; }, []);
  return { x, armed, setWidth, handlers };
}

/**
 * One strip that slides with a `usePagePager`: the page now showing in the
 * normal flow, and the previous and next pages just outside it, drawn only
 * while the pager is armed and never touchable. Several tracks can share a
 * pager (the days' header above a scroll view and the hours inside it).
 *
 * `renderPage(0)` is the page on screen. A view the track sits in clips what
 * is outside it (a scroll view does; `style` gives a plain one `overflow`).
 */
export function PagerTrack({ pager, renderPage, style }: {
  pager: PagePager;
  renderPage: (offset: -1 | 0 | 1) => React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      style={[styles.viewport, style]}
      onLayout={e => pager.setWidth(e.nativeEvent.layout.width)}
    >
      <Animated.View style={{ transform: [{ translateX: pager.x }] }}>
        {renderPage(0)}
        {pager.armed && (
          <>
            <View
              style={[styles.side, styles.before]}
              pointerEvents="none"
              importantForAccessibility="no-hide-descendants"
              accessibilityElementsHidden
            >
              {renderPage(-1)}
            </View>
            <View
              style={[styles.side, styles.after]}
              pointerEvents="none"
              importantForAccessibility="no-hide-descendants"
              accessibilityElementsHidden
            >
              {renderPage(1)}
            </View>
          </>
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  viewport: { overflow: 'hidden' },
  side: { position: 'absolute', top: 0, width: '100%' },
  before: { left: '-100%' },
  after: { left: '100%' },
});
