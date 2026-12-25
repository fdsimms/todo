import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Animated, Easing, PanResponder, StyleSheet, View, useWindowDimensions,
  type StyleProp, type ViewStyle,
} from 'react-native';
import { animation } from '../theme';
import { clampPagePosition, pageTurnFor, queueTurn } from '../utils/pagePager';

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

const ALWAYS = () => true;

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
   * While a page is already sliding, or the neighbors aren't drawn yet, the
   * turn waits for that and then runs, so a run of quick taps is a run of
   * slides and never a page swapped mid-slide. Returns false only on a view
   * that doesn't page, where the caller changes the period itself.
   */
  turn: (direction: 1 | -1) => boolean;
  /** A page is under the finger, sliding, or waiting for the screen to draw what it slid to. */
  busy: () => boolean;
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
 * that results (it must change when they do). `onStart` runs as a swipe takes
 * the page or an arrow's slide begins, for anything a page needs just before it
 * is seen.
 *
 * Where one pager sits inside another (a day list inside a month), `canTurn` is
 * how the inner one leaves a direction to the outer: it refuses the drag, and
 * the responder asks the view above. The outer one refuses in turn while the
 * inner is `busy`: React Native goes on offering a drag to the views above the
 * one that has it, so an outer pager that says yes takes it away mid-swipe.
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
export function usePagePager({ onPrev, onNext, enabled = true, pages = enabled, pageKey, canTurn = ALWAYS, onStart }: {
  onPrev: () => void;
  onNext: () => void;
  /** Off while something inside owns horizontal drags (a timeline drag), or for a view that doesn't page. */
  enabled?: boolean;
  /** Whether the neighbors are kept drawn. Stays true through a timeline drag, which only turns `enabled` off. */
  pages?: boolean;
  pageKey: string;
  /** Whether a swipe that way is this pager's to take. */
  canTurn?: (direction: 1 | -1) => boolean;
  onStart?: () => void;
}): PagePager {
  const x = useRef(new Animated.Value(0)).current;
  const { width: windowWidth } = useWindowDimensions();
  const [page, setPage] = useState(0);
  const [armed, setArmed] = useState(false);
  const widthRef = useRef(windowWidth);
  const pageRef = useRef(0);
  const armedRef = useRef(false);
  armedRef.current = armed;
  const latest = useRef({ onPrev, onNext, enabled, pages, canTurn, onStart });
  latest.current = { onPrev, onNext, enabled, pages, canTurn, onStart };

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
  // Arrow taps still to run, and the frame the next of them starts on.
  const queued = useRef(0);
  const queueFrame = useRef<number | null>(null);
  const slideRef = useRef<(direction: 1 | -1) => void>(() => {});

  useEffect(() => () => {
    if (commitTimer.current) clearTimeout(commitTimer.current);
    if (queueFrame.current !== null) cancelAnimationFrame(queueFrame.current);
  }, []);

  // A frame after the commit that drew the pages it slides between: a
  // native-driven slide doesn't wait for that commit to be mounted.
  const runQueued = useCallback(() => {
    if (queued.current === 0 || queueFrame.current !== null) return;
    queueFrame.current = requestAnimationFrame(() => {
      queueFrame.current = null;
      if (queued.current === 0 || moving.current || awaitingPage.current || !armedRef.current) return;
      const direction = queued.current > 0 ? 1 : -1;
      queued.current -= direction;
      slideRef.current(direction);
    });
  }, []);

  useEffect(() => {
    if (!pages) { queued.current = 0; setArmed(false); return undefined; }
    const timer = setTimeout(() => setArmed(true), ARM_DELAY_MS);
    return () => clearTimeout(timer);
  }, [pages]);

  // Taps made before the neighbors were drawn.
  useEffect(() => { if (armed) runQueued(); }, [armed, runQueued]);

  const restOf = () => -pageRef.current * widthRef.current;

  /** The new page is on screen. */
  const finishTurn = useCallback(() => {
    if (commitTimer.current) clearTimeout(commitTimer.current);
    commitTimer.current = null;
    awaitingPage.current = false;
    moving.current = false;
    runQueued();
  }, [runQueued]);

  const lastKey = useRef(pageKey);
  useLayoutEffect(() => {
    if (lastKey.current === pageKey) return;
    lastKey.current = pageKey;
    if (awaitingPage.current) { finishTurn(); return; }
    // A page changed by anything but a turn (Today, a tapped day) is where the
    // person wants to be, so arrow taps still waiting are dropped, and a slide
    // on its way out stops rather than turning the page that was asked for.
    queued.current = 0;
    if (!animating.current) return;
    animating.current = false;
    moving.current = false;
    x.stopAnimation();
    x.setValue(-pageRef.current * widthRef.current);
  }, [pageKey, finishTurn, x]);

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
          runQueued();
        });
        return;
      }
      const remaining = Math.abs(-turn * width - position);
      // With more taps waiting the slide takes its shortest time, so the screen keeps up with the finger.
      const duration = queued.current !== 0 ? MIN_SETTLE_MS : Math.round(Math.max(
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
      return rest + clampPagePosition(dragFrom.current - rest + dx, widthRef.current, latest.current.canTurn);
    };
    const slide = (direction: 1 | -1) => {
      moving.current = true;
      latest.current.onStart?.();
      settle(direction);
    };
    slideRef.current = slide;
    const responder = PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) =>
        latest.current.enabled &&
        armedRef.current &&
        !awaitingPage.current &&
        Math.abs(g.dx) > SLOP &&
        Math.abs(g.dx) > Math.abs(g.dy) * 2 &&
        latest.current.canTurn(g.dx < 0 ? 1 : -1),
      onPanResponderGrant: () => {
        moving.current = true;
        queued.current = 0;
        latest.current.onStart?.();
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
        const turn = pageTurnFor(position, g.vx, widthRef.current);
        // A drag that ends flicked back toward a side with no page of its own stays put.
        settle(turn !== 0 && !latest.current.canTurn(turn) ? 0 : turn, position, g.vx);
      },
      onPanResponderTerminate: () => settle(0, lastPosition.current - restOf()),
    });
    return {
      handlers: responder.panHandlers,
      turn: (direction: 1 | -1) => {
        if (!latest.current.pages) return false;
        if (!armedRef.current || moving.current || awaitingPage.current || queued.current !== 0) {
          queued.current = queueTurn(queued.current, direction);
          return true;
        }
        slide(direction);
        return true;
      },
      busy: () => moving.current || awaitingPage.current,
    };
  }, [x, finishTurn, runQueued]);

  const setWidth = useCallback((width: number) => {
    if (width <= 0 || width === widthRef.current) return;
    widthRef.current = width;
    x.setValue(restOf());
  }, [x]);
  return { x, page, armed, setWidth, handlers: responder.handlers, turn: responder.turn, busy: responder.busy };
}

/**
 * One strip that slides with a `usePagePager`: the page now showing and the
 * previous and next pages beside it, drawn while the pager is armed and never
 * touchable. Several tracks can share a pager (the days' header above a scroll
 * view and the hours inside it); they have to be the same width, since they
 * slide by the same distance, so a side margin goes inside each page.
 *
 * `renderPage(0)` is the page on screen; `place` is the page's number on the
 * strip, which stays the page's own as the strip moves on. Each page is keyed
 * by it, so a page that was a neighbor stays the same mounted view when a
 * turn makes it the one showing. **Draw all three through the same code with
 * the same props**: a neighbor drawn from a second copy is what changed color
 * or shape as it arrived. The views around the pages are never collapsed, so a
 * scroll view in one isn't moved to another parent as its page arrives. A view the track sits in clips what is outside it
 * (the viewport does; a scroll view around it too).
 *
 * The page showing gives the track its height, unless `fill` is set: then the
 * track fills its parent and so does each page, which is what a page holding a
 * scroll view of its own needs.
 */
export function PagerTrack({ pager, renderPage, style, fill = false, sides = true }: {
  pager: PagePager;
  renderPage: (offset: -1 | 0 | 1, place: number) => React.ReactNode;
  style?: StyleProp<ViewStyle>;
  fill?: boolean;
  /** Off for a track inside a page that isn't the one showing, whose own neighbors can't be reached. */
  sides?: boolean;
}) {
  const place = (offset: -1 | 0 | 1) => `${(pager.page + offset) * 100}%` as const;
  const side = (offset: -1 | 1) => (
    <View
      key={pager.page + offset}
      style={[styles.side, fill && styles.filled, { left: place(offset) }]}
      collapsable={false}
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      {renderPage(offset, pager.page + offset)}
    </View>
  );
  return (
    <View
      style={[styles.viewport, fill && styles.fill, style]}
      onLayout={e => pager.setWidth(e.nativeEvent.layout.width)}
    >
      <Animated.View style={[fill && styles.fill, { transform: [{ translateX: pager.x }] }]}>
        {sides && pager.armed && side(-1)}
        <View
          key={pager.page}
          collapsable={false}
          style={fill ? [styles.side, styles.filled, { left: place(0) }] : [styles.current, { marginLeft: place(0) }]}
        >
          {renderPage(0, pager.page)}
        </View>
        {sides && pager.armed && side(1)}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  viewport: { overflow: 'hidden' },
  fill: { flex: 1 },
  // The page showing is in the flow, so it gives the track its height.
  current: { width: '100%' },
  side: { position: 'absolute', top: 0, width: '100%' },
  filled: { bottom: 0 },
});
