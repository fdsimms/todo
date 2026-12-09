import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ScrollView } from 'react-native';
import type { FabDragHandlers } from '../components/Fab';
import type { MultiDayTimelineHandle } from '../components/MultiDayTimeline';
import { FAB_AIM_OFFSET, type AimViewport } from '../utils/calendarFabAim';
import { AUTOSCROLL_INTERVAL_MS, autoscrollStep, type FabHomeState } from '../utils/fabDrop';

interface Options {
  scrollRef: RefObject<ScrollView | null>;
  timelineRef: RefObject<MultiDayTimelineHandle | null>;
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
 * The grid does the aiming (`MultiDayTimelineHandle`); this owns what a grid
 * can't see: the scroll view's offset and window rect, and the autoscroll that
 * brings the hours off screen within reach, as Today's add-button drag does for
 * its list (`FabDropZones`). It keeps no state that changes per move, so a drag
 * re-renders the screen only when the aimed day changes (`aimDayKey`, for the
 * label beside the button).
 *
 * Spread `scrollProps` onto the scroll view.
 */
export function useCalendarFabDrag({ scrollRef, timelineRef, enabled, onDrop, onDraggingChange }: Options) {
  const offsetRef = useRef(0);
  const contentHeightRef = useRef(0);
  const viewHeightRef = useRef(0);
  const viewportRef = useRef<AimViewport>({ top: 0, bottom: 0 });
  const pointerRef = useRef<{ x: number; y: number; home: FabHomeState } | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [aimDayKey, setAimDayKey] = useState<string | null>(null);
  const callbacks = useRef({ onDrop, onDraggingChange });
  callbacks.current = { onDrop, onDraggingChange };

  const scrollProps = useMemo(() => ({
    scrollEventThrottle: 16,
    onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => { offsetRef.current = e.nativeEvent.contentOffset.y; },
    onLayout: (e: LayoutChangeEvent) => { viewHeightRef.current = e.nativeEvent.layout.height; },
    onContentSizeChange: (_w: number, h: number) => { contentHeightRef.current = h; },
  }), []);

  /** Aims at the pointer as it is now; only a button taken off its corner aims at anything. */
  const aim = useCallback(() => {
    const pointer = pointerRef.current;
    const result = pointer && pointer.home === 'outside'
      ? timelineRef.current?.move(pointer.x, pointer.y, offsetRef.current, viewportRef.current) ?? null
      : null;
    if (!result) timelineRef.current?.clear();
    setAimDayKey(result?.dayKey ?? null);
    return result;
  }, [timelineRef]);

  const stopScrolling = useCallback(() => {
    if (timerRef.current !== null) clearInterval(timerRef.current);
    timerRef.current = null;
  }, []);

  const finish = useCallback(() => {
    stopScrolling();
    pointerRef.current = null;
    timelineRef.current?.clear();
    setAimDayKey(null);
    callbacks.current.onDraggingChange(false);
  }, [stopScrolling, timelineRef]);

  useEffect(() => stopScrolling, [stopScrolling]);

  const drag = useMemo((): FabDragHandlers | undefined => {
    if (!enabled) return undefined;
    return {
      onStart: () => {
        callbacks.current.onDraggingChange(true);
        timelineRef.current?.begin(offsetRef.current);
        const view = scrollRef.current as unknown as {
          measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void;
        } | null;
        view?.measureInWindow?.((_x, y, _w, height) => { viewportRef.current = { top: y, bottom: y + height }; });
        stopScrolling();
        // The list is out of the person's hands for the drag, so it scrolls from
        // the bands at its ends. Each tick re-aims, since the grid moved under the finger.
        timerRef.current = setInterval(() => {
          const pointer = pointerRef.current;
          const list = scrollRef.current;
          if (!pointer || !list || pointer.home !== 'outside') return;
          const { top, bottom } = viewportRef.current;
          const step = autoscrollStep(pointer.y, top, bottom);
          if (step === 0) return;
          const max = Math.max(0, contentHeightRef.current - viewHeightRef.current);
          const next = Math.max(0, Math.min(max, offsetRef.current + step));
          if (next === offsetRef.current) return;
          // Recorded now: the scroll event that confirms it lands a frame later.
          offsetRef.current = next;
          list.scrollTo({ y: next, animated: false });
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
        if (result) callbacks.current.onDrop(result.dayKey, result.minutes, pageX, pageY - FAB_AIM_OFFSET);
      },
      onCancel: finish,
    };
  }, [enabled, scrollRef, timelineRef, aim, finish, stopScrolling]);

  return { drag, scrollProps, aimDayKey };
}
