import React, { createContext, useCallback, useContext, useMemo, useRef } from 'react';
import {
  StyleSheet,
  View,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  PAINT_GUTTER_WIDTH,
  PAINT_HOLD_MS,
  rowIdAtY,
  rowIdsBetween,
  type PaintRowRect,
} from '../utils/paintSelect';
import { haptics } from '../utils/haptics';

/**
 * "Paint" selection: while bulk editing, holding a finger on the column of
 * selection dots and then dragging selects every row it passes over, instead of
 * making the user tap each one. Lifting and dragging back the other way is not
 * an undo — the first row the gesture touches decides the direction (select if
 * it was unselected, deselect if it was selected) and every row after it is set
 * to match, which is what makes a sloppy drag predictable.
 *
 * The finger has to rest first (PAINT_HOLD_MS), and only on a narrow strip
 * along the trailing edge (PAINT_GUTTER_WIDTH), where the dots are. One that
 * moves sooner scrolls, on the dots as anywhere else: claiming the touch as it
 * landed made every scroll started near that edge pick rows.
 *
 * Rows register themselves through context (see usePaintSelectionRow, wired up
 * inside TaskItem), so a screen only has to wrap its list in the provider —
 * nothing about the list itself, virtualized or not, has to change.
 */

interface MeasurableView {
  measureInWindow?: (
    callback: (x: number, y: number, width: number, height: number) => void,
  ) => void;
}

interface PaintSelectionContextValue {
  register: (key: string, view: MeasurableView | null, id: string) => void;
}

const PaintSelectionContext = createContext<PaintSelectionContextValue | null>(null);

// True beneath a section that is closed. A closed `AnimatedCollapsible` clips
// its children rather than unmounting them, and they keep their natural height,
// so `measureInWindow` reports a band for each one that overlaps whatever is
// drawn below the section. Left registered, a tap on a visible row resolved to
// a hidden one: the count went up and the tapped row's dot stayed empty.
const PaintSelectionSuspendedContext = createContext(false);

/** Marks its children as off screen for paint selection while `suspended`. */
export function PaintSelectionSuspend({
  suspended,
  children,
}: {
  suspended: boolean;
  children: React.ReactNode;
}) {
  const inherited = useContext(PaintSelectionSuspendedContext);
  return (
    <PaintSelectionSuspendedContext.Provider value={inherited || suspended}>
      {children}
    </PaintSelectionSuspendedContext.Provider>
  );
}

/**
 * Ref callback a selectable row attaches to its card view, so a paint gesture
 * can find which row the finger is over. A no-op outside a provider, so rows
 * stay usable on screens with no bulk editing.
 *
 * Pass a null id for a row that is a throwaway copy of another — a drag
 * overlay, say. Registering it would claim the real row's slot under the same
 * id, and unmounting it would then evict a row that's still on screen.
 *
 * A second *live* row for the same selectable id (the pinned block's copy of a
 * task) passes its own `key`: it is measured and hit-tested as a row of its
 * own, and selects `id`. Keyed by id alone it would collide with the real row.
 */
export function usePaintSelectionRow(id: string | null, key: string | null = id) {
  const ctx = useContext(PaintSelectionContext);
  const suspended = useContext(PaintSelectionSuspendedContext);
  return useCallback(
    // Typed loosely on purpose: this attaches to a host component whose own ref
    // type React won't reconcile with a narrower callback, and the only thing
    // needed off the instance is measureInWindow.
    (view: any) => {
      if (id === null || key === null || suspended) return;
      ctx?.register(key, (view as MeasurableView | null) ?? null, id);
    },
    // The context value is stable for the provider's lifetime, so this ref
    // callback is too — React won't churn it with null/node on every render.
    // `suspended` changing swaps the callback, and React then detaches the old
    // one (unregistering the row) before attaching the new one.
    [ctx, id, key, suspended],
  );
}

/**
 * A plain `View` registered as one paintable row, for a list whose rows are
 * drawn by a render function rather than a component of their own, so there
 * is nowhere to call usePaintSelectionRow. Takes a View's props; `rowId`
 * follows the hook's rule (null for a drag overlay's copy of a row).
 */
export function PaintSelectionRow({ rowId, ...viewProps }: ViewProps & { rowId: string | null }) {
  const ref = usePaintSelectionRow(rowId);
  return <View ref={ref} {...viewProps} />;
}

interface Props {
  /** Painting only arms while bulk selection is on. */
  enabled: boolean;
  /** Current selection, read at gesture time to decide select vs deselect. */
  selectedIds: Set<string>;
  setSelected: (id: string, selected: boolean) => void;
  /**
   * Fired when a paint gesture starts and ends. Screens use it to suspend
   * their list's scrolling for the duration: blocking the native scroll from
   * JS is Android-only (`onShouldBlockNativeResponder`), so on iOS the list
   * has to be told directly.
   */
  onPaintingChange?: (painting: boolean) => void;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

export function PaintSelectionProvider({
  enabled,
  selectedIds,
  setSelected,
  onPaintingChange,
  style,
  children,
}: Props) {
  const rowsRef = useRef<Map<string, MeasurableView>>(new Map());
  // Registration key -> the id that row selects. They differ only for the
  // pinned block's copy of a task, which has a band of its own.
  const rowIdsRef = useRef<Map<string, string>>(new Map());
  // Row bands, sorted top to bottom, snapshotted once per gesture.
  const rectsRef = useRef<PaintRowRect[]>([]);
  const paintingRef = useRef(false);
  // Whether this gesture is selecting or deselecting — decided by the first
  // row it lands on, null until then.
  const paintValueRef = useRef<boolean | null>(null);
  const lastIdRef = useRef<string | null>(null);
  // Rows already handled this gesture. Needed because selectedIds is a render
  // snapshot: several moves can land before React re-renders, so "is it already
  // selected?" goes stale mid-gesture. It also makes dragging back over ground
  // you've covered a no-op rather than a stutter of repeat haptics.
  const paintedRef = useRef<Set<string>>(new Set());
  // A touch whose row wasn't known yet, replayed as measurements arrive.
  const pendingYRef = useRef<number | null>(null);
  // Bumped per gesture so measurements still in flight from the last one are
  // discarded rather than mixed into this one's snapshot.
  const gestureIdRef = useRef(0);

  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const selectedIdsRef = useRef(selectedIds);
  selectedIdsRef.current = selectedIds;
  const setSelectedRef = useRef(setSelected);
  setSelectedRef.current = setSelected;
  const onPaintingChangeRef = useRef(onPaintingChange);
  onPaintingChangeRef.current = onPaintingChange;

  const register = useCallback((key: string, view: MeasurableView | null, id: string) => {
    if (view) {
      rowsRef.current.set(key, view);
      rowIdsRef.current.set(key, id);
    } else {
      rowsRef.current.delete(key);
      rowIdsRef.current.delete(key);
    }
  }, []);
  const ctx = useMemo(() => ({ register }), [register]);

  const handlers = useMemo(() => {
    const paintAt = (pageY: number) => {
      const id = rowIdAtY(rectsRef.current, pageY);
      if (id === null) {
        // Either the measurements haven't landed yet or the finger is off the
        // ends of the list. Hold the point so a measurement arriving late can
        // still resolve it — that's what makes a plain tap on a checkbox work,
        // since measureInWindow answers a frame after the touch.
        pendingYRef.current = pageY;
        return;
      }
      pendingYRef.current = null;
      if (id === lastIdRef.current) return;
      const keys = rowIdsBetween(rectsRef.current, lastIdRef.current, id);
      lastIdRef.current = id;
      for (const key of keys) {
        const rowId = rowIdsRef.current.get(key) ?? key;
        if (paintedRef.current.has(rowId)) continue;
        paintedRef.current.add(rowId);
        if (paintValueRef.current === null) {
          paintValueRef.current = !selectedIdsRef.current.has(rowId);
        }
        // Each row is weighed exactly once per gesture, against the selection
        // as it was before the gesture reached it — so this stays accurate even
        // though selectedIds is a render snapshot that lags a fast drag.
        const changed = selectedIdsRef.current.has(rowId) !== paintValueRef.current;
        setSelectedRef.current(rowId, paintValueRef.current);
        // One tick per row that actually flipped: the ratchet that tells you
        // how many you've picked up without looking. Rows already in the target
        // state stay silent, because nothing happened to them.
        if (changed) haptics.tap();
      }
    };

    // Snapshot every mounted row's on-screen band. Once per gesture is enough:
    // the list can't scroll while painting and selection doesn't change any
    // row's height, so the bands hold for the whole drag — and measuring per
    // move would cost a round trip a frame.
    //
    // `measureInWindow` is async per row, and the callbacks land in whatever
    // order the bridge returns them, not top-to-bottom. A pending tap used to
    // be replayed against `rectsRef.current` after *every* row's callback, so
    // a touch near a row boundary could resolve — via rowIdAtY's slop
    // fallback, which exists to catch a touch in the gap between two cards —
    // against whichever neighboring row happened to measure first, before the
    // actually-tapped row's own measurement had arrived. That mis-resolved a
    // real id into `selectedIds` (the bulk bar's count was right) while the
    // tapped row itself never got marked selected. Waiting for every row's
    // measurement to land before replaying the pending tap means the slop
    // fallback only ever runs against the complete picture.
    const measureRows = () => {
      rectsRef.current = [];
      const gesture = gestureIdRef.current;
      let pending = rowsRef.current.size;
      let resolved = false;
      const tryResolve = () => {
        if (resolved || gestureIdRef.current !== gesture) return;
        resolved = true;
        if (pendingYRef.current !== null) paintAt(pendingYRef.current);
      };
      const settle = () => {
        pending -= 1;
        if (pending <= 0) tryResolve();
      };
      rowsRef.current.forEach((view, id) => {
        if (typeof view?.measureInWindow !== 'function') { settle(); return; }
        view.measureInWindow((_x, y, _w, h) => {
          // A measurement from a previous gesture describes where the row was
          // then; if the list has scrolled since, folding it in would leave one
          // band pointing at the wrong place.
          if (gestureIdRef.current !== gesture) return;
          if (Number.isFinite(y) && h > 0) {
            const next = rectsRef.current.filter(r => r.id !== id);
            next.push({ id, top: y, bottom: y + h });
            next.sort((a, b) => a.top - b.top);
            rectsRef.current = next;
          }
          settle();
        });
      });
      // Backstop: a row whose native view unmounted mid-measurement can leave
      // its callback never firing, which would otherwise strand a tap waiting
      // forever for every row to report in.
      setTimeout(tryResolve, 100);
    };

    const endPaint = () => {
      if (!paintingRef.current) return;
      paintingRef.current = false;
      onPaintingChangeRef.current?.(false);
      // Deliberately leaves pendingY/paintValue/painted alone: a measurement
      // from a quick lift can still be in flight, and it should land. The next
      // gesture resets them as it starts.
    };

    return {
      start: (pageY: number) => {
        gestureIdRef.current += 1;
        paintingRef.current = true;
        paintValueRef.current = null;
        lastIdRef.current = null;
        paintedRef.current = new Set();
        pendingYRef.current = pageY;
        onPaintingChangeRef.current?.(true);
        measureRows();
      },
      move: (pageY: number) => {
        if (!paintingRef.current) return;
        // Selection mode can end mid-gesture (a bulk action fires and closes
        // it) — stop painting rather than writing into a selection that's on
        // its way out, and give the list its scrolling back.
        if (!enabledRef.current) {
          endPaint();
          return;
        }
        paintAt(pageY);
      },
      end: endPaint,
    };
  }, []);

  // Off while not selecting, so it never takes a touch from a list's own long
  // press. The hit slop keeps it to the dots' strip at this container's own edge.
  const gesture = useMemo(() => Gesture.Pan()
    .enabled(enabled)
    .activateAfterLongPress(PAINT_HOLD_MS)
    .hitSlop({ right: 0, width: PAINT_GUTTER_WIDTH })
    .runOnJS(true)
    .onStart(e => handlers.start(e.absoluteY))
    .onUpdate(e => handlers.move(e.absoluteY))
    .onFinalize(() => handlers.end()), [enabled, handlers]);

  return (
    <PaintSelectionContext.Provider value={ctx}>
      <GestureDetector gesture={gesture}>
        <View collapsable={false} style={[styles.container, style]}>
          {children}
        </View>
      </GestureDetector>
    </PaintSelectionContext.Provider>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
});
