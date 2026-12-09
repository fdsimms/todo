import { useImperativeHandle, useRef, useState, type Ref, type RefObject } from 'react';
import type { View } from 'react-native';
import type { AimViewport } from '../utils/calendarFabAim';
import { aimAtGrid, axisTopAfterScroll } from '../utils/calendarFabAim';

/**
 * What the screen's add button asks of a timeline while it is dragged over it
 * (`useCalendarFabDrag`). Minutes count from the start of the returned day.
 */
export interface TimelineFabHandle {
  /** Measure the grid, at the list's current scroll offset. Call when the drag starts. */
  begin: (scrollOffset: number) => void;
  /** Aim at a page position: draws the slot there and returns it, or null off the grid. */
  move: (pageX: number, pageY: number, scrollOffset: number, viewport: AimViewport) => { dayKey: string; minutes: number } | null;
  /** Stop drawing the aim. */
  clear: () => void;
}

interface Options {
  handleRef: Ref<TimelineFabHandle>;
  /** One key per column, left to right. */
  columnKeys: readonly string[];
  firstMinute: number;
  lastMinute: number;
  hourHeight: number;
  /** Width, in points, of the hour gutter inside the measured view; 0 when the view is the columns alone. */
  gutter?: number;
}

/**
 * The aiming half of the add button's drag, shared by the Day and the Week and
 * 3 Day timelines so the two can't drift. The timeline spreads nothing but
 * `gridRef` onto the view that holds its columns, and draws `aim` (the column
 * index and minute, or null) as a tint and a placeholder block. The aim lives
 * in this component's own state, so a move re-renders the timeline and not the
 * screen around it.
 */
export function useTimelineFabAim({ handleRef, columnKeys, firstMinute, lastMinute, hourHeight, gutter = 0 }: Options) {
  const gridRef: RefObject<View | null> = useRef<View>(null);
  // Where the grid was in the window when the drag began, and the list's offset then.
  const measuredRef = useRef<{ left: number; width: number; top: number; offset: number } | null>(null);
  const [aim, setAim] = useState<{ index: number; minutes: number } | null>(null);
  // Read from inside the handle, which is built once.
  const latest = useRef({ columnKeys, firstMinute, lastMinute, hourHeight, gutter });
  latest.current = { columnKeys, firstMinute, lastMinute, hourHeight, gutter };

  useImperativeHandle(handleRef, () => ({
    begin: scrollOffset => {
      measuredRef.current = null;
      gridRef.current?.measureInWindow((x, y, width) => {
        const inset = latest.current.gutter;
        measuredRef.current = { left: x + inset, width: width - inset, top: y, offset: scrollOffset };
      });
    },
    move: (pageX, pageY, scrollOffset, viewport) => {
      const measured = measuredRef.current;
      if (!measured) return null;
      const { columnKeys: keys, firstMinute: first, lastMinute: last, hourHeight: height } = latest.current;
      const next = aimAtGrid(pageX, pageY, {
        left: measured.left,
        width: measured.width,
        axisTop: axisTopAfterScroll(measured.top, measured.offset, scrollOffset),
        columnCount: keys.length,
        firstMinute: first,
        lastMinute: last,
        hourHeight: height,
      }, viewport);
      setAim(prev => (prev && next && prev.index === next.index && prev.minutes === next.minutes ? prev : next));
      const dayKey = next ? keys[next.index] : undefined;
      return next && dayKey ? { dayKey, minutes: next.minutes } : null;
    },
    clear: () => {
      measuredRef.current = null;
      setAim(null);
    },
  }), []);

  return { gridRef, aim };
}
