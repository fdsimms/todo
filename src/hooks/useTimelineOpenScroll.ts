import { useCallback, useRef, type RefObject } from 'react';
import type { LayoutChangeEvent, ScrollView } from 'react-native';

/**
 * Scrolls the Calendar's page to a timeline's opening hour the first time the
 * timeline is laid out. The axis spans the whole logical day (`buildDayTimeline`),
 * so without this the page would open at the day's start instead of near
 * what matters. Spread the returned `onLayout` onto a wrapper around the
 * timeline, with a `key` that changes when the view does, so each view
 * lays out afresh and scrolls once.
 *
 * `minutes` is read at layout time through a ref, so it sees the data as it is
 * then; the view isn't moved again when events arrive later, or the page would
 * jump under a finger that is already scrolling.
 */
export function useTimelineOpenScroll(
  scrollRef: RefObject<ScrollView | null>,
  hourHeight: number,
  minutes: () => number,
) {
  const latest = useRef({ hourHeight, minutes });
  latest.current = { hourHeight, minutes };

  return useCallback((e: LayoutChangeEvent) => {
    const top = e.nativeEvent.layout.y;
    // After the layout pass, so the scroll view already knows its content's height.
    requestAnimationFrame(() => {
      const { hourHeight: height, minutes: opening } = latest.current;
      scrollRef.current?.scrollTo({ y: top + (opening() / 60) * height, animated: false });
    });
  }, [scrollRef]);
}
