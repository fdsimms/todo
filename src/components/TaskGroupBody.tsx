import React from 'react';
import { View, StyleSheet } from 'react-native';
import { listRow, spacing } from '../theme';
import { useColors } from '../theme/ThemeContext';
import { AnimatedCollapsible } from './AnimatedCollapsible';
import { SpotlightScrim } from './SpotlightOverlay';

interface Props {
  expanded: boolean;
  /** False when the stack has a header but nothing to show under it. */
  hasChildren: boolean;
  /**
   * Set while a child row is being dragged, so the floating card that stands
   * in for it can be pulled out of the stack without being sliced in half at
   * its edge. See AnimatedCollapsible's `clip`.
   */
  dragging?: boolean;
  children: React.ReactNode;
}

/**
 * The children of a stack, and the collapse animation over them.
 *
 * What says these rows belong to the stack above is the indent (`TaskItem`'s
 * `indented`, which starts a row's checkbox where the stack's title does) and
 * the rail down their left, from under the stack's icon. Both, because
 * indentation alone is ambiguous when a stack is the last thing in a category:
 * the rail's end is where the stack ends.
 *
 * **Deliberately not memoized, unlike TaskGroupHeader beside it** — not an
 * oversight, and a `React.memo` here would be worse than nothing because it
 * can never hit. Every caller builds this component's `children` inline (the
 * stack's own `SortableList` on Today, a `children.map` everywhere else), and
 * on Today those rows come out of `renderTaskRow`, a closure over most of the
 * screen's state that is rebuilt on every render. So `children` is a fresh
 * element on every pass and the shallow compare fails every time, leaving a
 * memo that costs a comparison and pays nothing. The header could be memoized
 * precisely because it takes values rather than a subtree.
 *
 * That matters because a React commit landing inside the 250ms collapse
 * repaints the section at a clamp the animation has moved off (see
 * AnimatedCollapsible). Making this one immune would mean lifting the whole
 * stack row — `renderTaskRow` included — out of the screen body, which is a
 * real refactor rather than a `memo()` call. Until then the protection is
 * AnimatedCollapsible committing the state the section is coming *from*, so
 * that a stray commit at the start of a transition paints the right thing.
 */
export function TaskGroupBody({ expanded, hasChildren, dragging = false, children }: Props) {
  return (
    // Lazy: a collapsed stack builds none of its rows until it is first opened.
    <AnimatedCollapsible expanded={expanded} clip={!dragging} lazy>
      <View>
        {hasChildren && <StackRail />}
        {hasChildren && children}
      </View>
    </AnimatedCollapsible>
  );
}

/** The line down the left of rows that belong to the one above them. Its parent is the rows' own box. */
export function StackRail() {
  const colors = useColors();
  return (
    <View style={[styles.rail, { backgroundColor: colors.separator }]} pointerEvents="none">
      <SpotlightScrim />
    </View>
  );
}

const RAIL_WIDTH = 2;

const styles = StyleSheet.create({
  // Under the middle of the stack's icon, and short of the rows' own padding at
  // each end so it doesn't touch the icon above or the next row below.
  rail: {
    position: 'absolute',
    left: spacing.md + (listRow.checkbox - RAIL_WIDTH) / 2,
    width: RAIL_WIDTH,
    top: 0,
    bottom: listRow.padY,
    borderRadius: RAIL_WIDTH / 2,
    overflow: 'hidden',
  },
});
