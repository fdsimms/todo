import { useMemo, useRef } from 'react';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ScrollView } from 'react-native';
import { alignedOffset } from '../utils/calendarPages';

/** One scroll view's position, kept current from its own events. */
export interface PageScroll {
  view: ScrollView | null;
  offset: number;
  contentHeight: number;
  viewHeight: number;
  /** Where the hours start inside it, below whatever the day has above them. Null until laid out. */
  hoursTop: number | null;
}

export interface PageScrollProps {
  ref: (view: ScrollView | null) => void;
  scrollEventThrottle: number;
  onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
  onLayout: (e: LayoutChangeEvent) => void;
  onContentSizeChange: (width: number, height: number) => void;
  onScrollEndDrag: () => void;
  onMomentumScrollEnd: () => void;
}

/**
 * The Calendar's scroll views, one per page of the Day and Month views and one
 * for all the columns of 3 Day and Week, each under a key of its own.
 *
 * A page has its own scroll view where its content has a height of its own. In
 * one shared scroll view a turn to a shorter day left the offset past the end
 * of the new page, and the list jumped to come back inside it.
 *
 * `align` keeps the Day pages beside the one showing at the same hour as it
 * (`alignedOffset`). It runs when the page showing comes to rest and when a
 * neighbor is laid out; the screen also calls it as a turn starts, for a page
 * picked up while still moving.
 *
 * Everything returned is stable, and the props for a key are the same object
 * for as long as the page is mounted, so spreading them never re-renders one.
 */
export function usePageScrolls(aligned: () => { showing: string; beside: readonly string[] } | null) {
  const latest = useRef(aligned);
  latest.current = aligned;
  const pages = useRef(new Map<string, PageScroll>()).current;
  const props = useRef(new Map<string, PageScrollProps>()).current;

  return useMemo(() => {
    const at = (key: string): PageScroll => {
      let page = pages.get(key);
      if (!page) {
        page = { view: null, offset: 0, contentHeight: 0, viewHeight: 0, hoursTop: null };
        pages.set(key, page);
      }
      return page;
    };
    const align = () => {
      const now = latest.current();
      const showing = now ? pages.get(now.showing) : undefined;
      if (!now || !showing || showing.hoursTop === null) return;
      for (const key of now.beside) {
        const page = pages.get(key);
        if (!page?.view || page.hoursTop === null || page.contentHeight === 0) continue;
        const y = alignedOffset(
          { offset: showing.offset, hoursTop: showing.hoursTop },
          { hoursTop: page.hoursTop, contentHeight: page.contentHeight, viewHeight: page.viewHeight || showing.viewHeight },
        );
        if (Math.abs(y - page.offset) < 0.5) continue;
        // Recorded now: a scroll made from here may not report itself.
        page.offset = y;
        page.view.scrollTo({ y, animated: false });
      }
    };
    const propsFor = (key: string): PageScrollProps => {
      let held = props.get(key);
      if (!held) {
        held = {
          ref: view => {
            if (view) { at(key).view = view; return; }
            pages.delete(key);
            props.delete(key);
          },
          scrollEventThrottle: 16,
          onScroll: e => { at(key).offset = e.nativeEvent.contentOffset.y; },
          onLayout: e => { at(key).viewHeight = e.nativeEvent.layout.height; },
          onContentSizeChange: (_width, height) => { at(key).contentHeight = height; align(); },
          onScrollEndDrag: align,
          onMomentumScrollEnd: align,
        };
        props.set(key, held);
      }
      return held;
    };
    /** Moves a page from here, kept inside what it can scroll. */
    const scrollTo = (key: string, y: number) => {
      const page = pages.get(key);
      if (!page?.view) return;
      const furthest = page.contentHeight > 0 && page.viewHeight > 0 ? page.contentHeight - page.viewHeight : y;
      page.offset = Math.max(0, Math.min(furthest, y));
      page.view.scrollTo({ y: page.offset, animated: false });
      align();
    };
    /** Where a page's hours start, from the layout of the view around them. */
    const noteHours = (key: string, top: number) => { at(key).hoursTop = top; align(); };
    return { propsFor, get: (key: string) => pages.get(key) ?? null, noteHours, scrollTo, align };
  }, [pages, props]);
}
