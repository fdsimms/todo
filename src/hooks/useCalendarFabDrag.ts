import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FabDragHandlers } from '../components/Fab';
import type { PageScroll } from './usePageScrolls';
import type { TimelineFabHandle } from './useTimelineFabAim';
import { FAB_AIM_OFFSET, type AimViewport } from '../utils/calendarFabAim';
import { AUTOSCROLL_INTERVAL_MS, autoscrollStep, type FabHomeState } from '../utils/fabDrop';

interface Options {
  /** The scroll view and the timeline of the page showing, asked for as the drag needs them: a turn puts another page's in their place. */
  scroll: () => PageScroll | null;
  timeline: () => TimelineFabHandle | null;
  /** False on the views with no grid to drop on: the button stays tap-only. */
  enabled: boolean;
  /** Dropped on a slot: the day, the minute from its start, and where to anchor the menu. */
  onDrop: (dayKey: string, minutes: number, pageX: number, pageY: number) => void;
  /** True from pick-up to drop, for the screen to hold still (its swipe pager, its list). */
  onDraggingChange: (dragging: boolean) => void;
}

/**
 * The Calendar's add button, pulled onto the Week or 3 Day grid and dropped on
 * a day and time: the way to add during an event that covers the slot, where a
 * tap would open the event instead.
 *
 * The grid does the aiming (`TimelineFabHandle`); this owns what a grid
 * can't see: the scroll view's window rect, and the autoscroll that
 * brings the hours off screen within reach, as Today's add-button drag does for
 * its list (`FabDropZones`). It keeps no state that changes per move, so a drag
 * re-renders the screen only when the aimed day changes (`aimDayKey`, for the
 * label beside the button).
 */
export function useCalendarFabDrag({ scroll, timeline, enabled, onDrop, onDraggingChange }: Options) {
  const viewportRef = useRef<AimViewport>({ top: 0, bottom: 0 });
  const pointerRef = useRef<{ x: number; y: number; home: FabHomeState } | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [aimDayKey, setAimDayKey] = useState<string | null>(null);
  const latest = useRef({ scroll, timeline, onDrop, onDraggingChange });
  latest.current = { scroll, timeline, onDrop, onDraggingChange };

  /** Aims at the pointer as it is now; only a button taken off its corner aims at anything. */
  const aim = useCallback(() => {
    const pointer = pointerRef.current;
    const grid = latest.current.timeline();
    const result = pointer && pointer.home === 'outside'
      ? grid?.move(pointer.x, pointer.y, latest.current.scroll()?.offset ?? 0, viewportRef.current) ?? null
      : null;
    if (!result) grid?.clear();
    setAimDayKey(result?.dayKey ?? null);
    return result;
  }, []);

  const stopScrolling = useCallback(() => {
    if (timerRef.current !== null) clearInterval(timerRef.current);
    timerRef.current = null;
  }, []);

  const finish = useCallback(() => {
    stopScrolling();
    pointerRef.current = null;
    latest.current.timeline()?.clear();
    setAimDayKey(null);
    latest.current.onDraggingChange(false);
  }, [stopScrolling]);

  useEffect(() => stopScrolling, [stopScrolling]);

  const drag = useMemo((): FabDragHandlers | undefined => {
    if (!enabled) return undefined;
    return {
      onStart: () => {
        latest.current.onDraggingChange(true);
        const page = latest.current.scroll();
        latest.current.timeline()?.begin(page?.offset ?? 0);
        const view = page?.view as unknown as {
          measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void;
        } | null;
        view?.measureInWindow?.((_x, y, _w, height) => { viewportRef.current = { top: y, bottom: y + height }; });
        stopScrolling();
        // The list is out of the person's hands for the drag, so it scrolls from
        // the bands at its ends. Each tick re-aims, since the grid moved under the finger.
        timerRef.current = setInterval(() => {
          const pointer = pointerRef.current;
          const list = latest.current.scroll();
          if (!pointer || !list?.view || pointer.home !== 'outside') return;
          const { top, bottom } = viewportRef.current;
          const step = autoscrollStep(pointer.y, top, bottom);
          if (step === 0) return;
          const max = Math.max(0, list.contentHeight - list.viewHeight);
          const next = Math.max(0, Math.min(max, list.offset + step));
          if (next === list.offset) return;
          // Recorded now: the scroll event that confirms it lands a frame later.
          list.offset = next;
          list.view.scrollTo({ y: next, animated: false });
          aim();
        }, AUTOSCROLL_INTERVAL_MS);
      },
      onMove: (pageY, home, pageX) => {
        pointerRef.current = { x: pageX, y: pageY, home };
        aim();
      },
      onEnd: (pageY, home, pageX) => {
        pointerRef.current = { x: pageX, y: pageY, home };
        const result = aim();
        finish();
        if (result) latest.current.onDrop(result.dayKey, result.minutes, pageX, pageY - FAB_AIM_OFFSET);
      },
      onCancel: finish,
    };
  }, [enabled, aim, finish, stopScrolling]);

  return { drag, aimDayKey };
}
