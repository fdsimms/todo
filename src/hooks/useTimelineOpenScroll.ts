import { useCallback, useLayoutEffect, useRef } from 'react';

/**
 * Scrolls the Calendar's page to a timeline's opening hour the first time its
 * hours are laid out. The axis spans the whole logical day (`buildDayTimeline`),
 * so without this the page would open at the day's start instead of near
 * what matters. Call the returned function with where the hours start in their
 * scroll view, from their `onLayout`.
 *
 * Once per `view`, and never again while it is showing: not when events arrive
 * later, or the page would jump under a finger that is already scrolling, and
 * not when a page with more above its hours is turned to, which lays them out
 * lower down.
 *
 * `minutes` is read at layout time through a ref, so it sees the data as it is then.
 */
export function useTimelineOpenScroll({ view, hourHeight, minutes, scrollTo }: {
  view: string;
  hourHeight: number;
  minutes: () => number;
  scrollTo: (y: number) => void;
}) {
  const latest = useRef({ hourHeight, minutes, scrollTo });
  latest.current = { hourHeight, minutes, scrollTo };
  const opened = useRef(false);
  useLayoutEffect(() => { opened.current = false; }, [view]);

  return useCallback((hoursTop: number) => {
    if (opened.current) return;
    opened.current = true;
    // After the layout pass, so the scroll view already knows its content's height.
    requestAnimationFrame(() => {
      const { hourHeight: height, minutes: opening, scrollTo: scroll } = latest.current;
      scroll(hoursTop + (opening() / 60) * height);
    });
  }, []);
}
