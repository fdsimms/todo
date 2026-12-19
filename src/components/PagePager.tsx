import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Animated, Easing, PanResponder, StyleSheet, View, useWindowDimensions,
  type StyleProp, type ViewStyle,
} from 'react-native';
import { animation } from '../theme';
import { clampPagePosition, pageTurnFor } from '../utils/pagePager';

// A drag has to be this far sideways, and mostly sideways, before the pager
// claims it, so a tap or a vertical scroll never turns into a page.
const SLOP = 14;
// The slide that finishes a turn never takes longer than the theme's normal
// duration or less than this, and is timed as if the page kept the finger's
// speed, but never slower than this (points per ms), so a slow drag isn't a crawl.
const MIN_SETTLE_MS = 120;
const MIN_SETTLE_SPEED = 1.2;
// The neighbors are drawn this long after the pager becomes available, so
// switching views isn't held up by two pages nobody has asked for yet.
const ARM_DELAY_MS = 150;
// How long to wait for the screen to show the new page before giving the turn
// up. Long, because a busy render must never be mistaken for a refused turn.
const COMMIT_WAIT_MS = 2000;

export interface PagePager {
  /** The strip's offset in points. It is only ever animated, never reset: page `n` sits at `-n * width`. */
  x: Animated.Value;
  /** Which page of the strip is the one showing. Goes up or down by one per turn, in the same commit as the screen's period. */
  page: number;
  /** Whether the neighboring pages are drawn. They stay drawn while the pager is available. */
  armed: boolean;
  setWidth: (width: number) => void;
  /** Spread on the view that holds every track and the scroll view around them. */
  handlers: ReturnType<typeof PanResponder.create>['panHandlers'];
  /**
   * Slides to the next or previous page, as a swipe does (the header's arrows).
   * Returns false when it can't (neighbors not drawn yet, or a turn is under
   * way), and the caller changes the period directly instead.
   */
  turn: (direction: 1 | -1) => boolean;
}

/**
 * Pages a calendar view by a sideways swipe, the way Google Calendar does: the
 * previous and next pages sit beside this one and move with the finger, so the
 * page you are turning to is already on screen as it arrives.
 *
 * The pages are laid out on one strip and never move on it: page `n` is drawn
 * at `n` widths from the strip's start, and the strip's offset `x` goes to
 * `-n` widths to show it. A turn slides `x` one width, then changes the
 * screen's period and `page` in the same commit. The page that was the
 * neighbor is now the one showing, in the same place with the same instance, so
 * nothing is remounted, re-measured or repositioned, and there is no offset to
 * put back to zero under it (which, racing the commit, was what flashed).
 *
 * The neighbors stay drawn while `pages` is true, from just after it becomes
 * true, so a swipe never has to mount them mid-drag.
 *
 * `onPrev`/`onNext` change the screen's period, and `pageKey` names the page
 * that results (it must change when they do).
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
export function usePagePager({ onPrev, onNext, enabled = true, pages = enabled, pageKey }: {
  onPrev: () => void;
  onNext: () => void;
  /** Off while something inside owns horizontal drags (a timeline drag), or for a view that doesn't page. */
  enabled?: boolean;
  /** Whether the neighbors are kept drawn. Stays true through a timeline drag, which only turns `enabled` off. */
  pages?: boolean;
  pageKey: string;
}): PagePager {
  const x = useRef(new Animated.Value(0)).current;
  const { width: windowWidth } = useWindowDimensions();
  const [page, setPage] = useState(0);
  const [armed, setArmed] = useState(false);
  const widthRef = useRef(windowWidth);
  const pageRef = useRef(0);
  const armedRef = useRef(false);
  armedRef.current = armed;
  const latest = useRef({ onPrev, onNext, enabled });
  latest.current = { onPrev, onNext, enabled };

  // The finger is dragging, or a turn is sliding out.
  const moving = useRef(false);
  // An animation is running on `x`, so its value has to be read to be picked up.
  const animating = useRef(false);
  // A turn has been asked for and the screen hasn't drawn the new page yet.
  const awaitingPage = useRef(false);
  // Where the strip was when the finger took it, and where it was last put.
  const dragFrom = useRef(0);
  const lastPosition = useRef(0);
  const commitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => { if (commitTimer.current) clearTimeout(commitTimer.current); }, []);

  useEffect(() => {
    if (!pages) { setArmed(false); return undefined; }
    const timer = setTimeout(() => setArmed(true), ARM_DELAY_MS);
    return () => clearTimeout(timer);
  }, [pages]);

  const restOf = () => -pageRef.current * widthRef.current;

  /** The new page is on screen. */
  const finishTurn = useCallback(() => {
    if (commitTimer.current) clearTimeout(commitTimer.current);
    commitTimer.current = null;
    awaitingPage.current = false;
    moving.current = false;
  }, []);

  const lastKey = useRef(pageKey);
  useLayoutEffect(() => {
    if (lastKey.current === pageKey) return;
    lastKey.current = pageKey;
    if (awaitingPage.current) finishTurn();
  }, [pageKey, finishTurn]);

  const responder = useMemo(() => {
    // `position` is where the strip sits relative to the page showing when the
    // finger lifts, and `velocity` how fast it was moving (points per ms), so
    // the slide carries on at that speed instead of starting over: a flick
    // finishes quickly, a slow drag takes the time its distance needs.
    const settle = (turn: -1 | 0 | 1, position = 0, velocity = 0) => {
      const width = widthRef.current;
      const rest = restOf();
      animating.current = true;
      if (turn === 0) {
        Animated.spring(x, { toValue: rest, velocity, ...animation.spring.snappy, useNativeDriver: true }).start(({ finished }) => {
          if (!finished) return;
          animating.current = false;
          moving.current = false;
        });
        return;
      }
      const remaining = Math.abs(-turn * width - position);
      const duration = Math.round(Math.max(
        MIN_SETTLE_MS,
        Math.min(animation.duration.normal, remaining / Math.max(Math.abs(velocity), MIN_SETTLE_SPEED)),
      ));
      Animated.timing(x, {
        toValue: rest - turn * width,
        duration,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        // Interrupted: a new drag took the page, and it decides what happens next.
        if (!finished) return;
        animating.current = false;
        awaitingPage.current = true;
        // One commit: the screen's period and the page the strip rests on.
        pageRef.current += turn;
        setPage(pageRef.current);
        if (turn === 1) latest.current.onNext(); else latest.current.onPrev();
        // A turn the screen declines must not leave the strip on a page it never drew.
        commitTimer.current = setTimeout(() => {
          if (!awaitingPage.current) return;
          pageRef.current -= turn;
          setPage(pageRef.current);
          x.setValue(restOf());
          finishTurn();
        }, COMMIT_WAIT_MS);
      });
    };
    const positionOf = (dx: number) => {
      const rest = restOf();
      return rest + clampPagePosition(dragFrom.current - rest + dx, widthRef.current);
    };
    const responder = PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) =>
        latest.current.enabled &&
        armedRef.current &&
        !awaitingPage.current &&
        Math.abs(g.dx) > SLOP &&
        Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderGrant: () => {
        moving.current = true;
        dragFrom.current = restOf();
        lastPosition.current = dragFrom.current;
        // Grabbing a page that is still sliding picks it up where it is.
        if (animating.current) {
          x.stopAnimation(value => { dragFrom.current = value; });
          animating.current = false;
        }
      },
      onPanResponderMove: (_e, g) => {
        lastPosition.current = positionOf(g.dx);
        x.setValue(lastPosition.current);
      },
      onPanResponderRelease: (_e, g) => {
        const position = positionOf(g.dx) - restOf();
        settle(pageTurnFor(position, g.vx, widthRef.current), position, g.vx);
      },
      onPanResponderTerminate: () => settle(0, lastPosition.current - restOf()),
    });
    return {
      handlers: responder.panHandlers,
      turn: (direction: 1 | -1) => {
        if (!armedRef.current || moving.current || awaitingPage.current) return false;
        moving.current = true;
        settle(direction);
        return true;
      },
    };
  }, [x, finishTurn]);

  const setWidth = useCallback((width: number) => {
    if (width <= 0 || width === widthRef.current) return;
    widthRef.current = width;
    x.setValue(restOf());
  }, [x]);
  return { x, page, armed, setWidth, handlers: responder.handlers, turn: responder.turn };
}

/**
 * One strip that slides with a `usePagePager`: the page now showing and the
 * previous and next pages beside it, drawn while the pager is armed and never
 * touchable. Several tracks can share a pager (the days' header above a scroll
 * view and the hours inside it).
 *
 * `renderPage(0)` is the page on screen. Each page is keyed by its place on
 * the strip, so a page that was a neighbor stays the same mounted view when a
 * turn makes it the one showing. A view the track sits in clips what is
 * outside it (the viewport does; a scroll view around it too).
 */
export function PagerTrack({ pager, renderPage, style }: {
  pager: PagePager;
  renderPage: (offset: -1 | 0 | 1) => React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const place = (offset: -1 | 0 | 1) => `${(pager.page + offset) * 100}%` as const;
  const side = (offset: -1 | 1) => (
    <View
      key={pager.page + offset}
      style={[styles.side, { left: place(offset) }]}
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      {renderPage(offset)}
    </View>
  );
  return (
    <View
      style={[styles.viewport, style]}
      onLayout={e => pager.setWidth(e.nativeEvent.layout.width)}
    >
      <Animated.View style={{ transform: [{ translateX: pager.x }] }}>
        {pager.armed && side(-1)}
        <View key={pager.page} style={[styles.current, { marginLeft: place(0) }]}>
          {renderPage(0)}
        </View>
        {pager.armed && side(1)}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  viewport: { overflow: 'hidden' },
  // The page showing is in the flow, so it gives the track its height.
  current: { width: '100%' },
  side: { position: 'absolute', top: 0, width: '100%' },
});
