import React from 'react';
import { Pressable, StyleSheet, type DimensionValue } from 'react-native';
import { radius } from '../theme';

interface Props {
  /** The event's color, which the outline is drawn in. */
  color: string;
  /** Where it sits in the column: `top` is the foot of the block it hangs from. */
  top: number;
  /** Across the column, as the block it hangs from has it: `left` with either `right` or `width`. */
  left: DimensionValue;
  right?: DimensionValue;
  width?: DimensionValue;
  height: number;
  /** Same as the block's own tap, since the tail sits where a tap would otherwise add something. */
  onPress: () => void;
}

/**
 * The outline under a short event's block that holds the rest of its title
 * (`src/utils/eventTail.ts`). It is unfilled, with a right and a bottom edge
 * only: the block above closes the top, and the left is left open. It is not
 * part of the event: it takes no time, can't be stretched, and a neighbor's
 * start always stops it. The block above squares its bottom right corner so
 * the right edge runs straight down from it.
 *
 * The owner's choice (31 December 2026): this stronger outline, over diagonal
 * stripes and over a fainter outline.
 */
export function EventTail({ color, top, left, right, width, height, onPress }: Props) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={[styles.tail, { borderColor: color, top, left, right, width, height }]}
    />
  );
}

const styles = StyleSheet.create({
  tail: {
    position: 'absolute',
    borderRightWidth: 1.5,
    borderBottomWidth: 1.5,
    borderBottomRightRadius: radius.event,
    opacity: 0.8,
  },
});
