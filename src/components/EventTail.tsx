import React from 'react';
import { Pressable, StyleSheet, type DimensionValue } from 'react-native';
import Svg, { Defs, Line, Pattern, Rect } from 'react-native-svg';
import { radius } from '../theme';

interface Props {
  /** The event's color: the stripes are this at low strength, so the strip reads as belonging to the event. */
  color: string;
  /** Where it sits in the column: `top` is the foot of the block it hangs from. */
  top: number;
  /** Across the column, as the block it hangs from has it: `left` with either `right` or `width`. */
  left: DimensionValue;
  right?: DimensionValue;
  width?: DimensionValue;
  height: number;
  /** Same as the block's own tap, since the strip sits where a tap would otherwise add something. */
  onPress: () => void;
}

const HATCH_ID = 'eventTailHatch';
/** One tile of the stripes, in points. The tile is turned 45 degrees to make them diagonal. */
const TILE = 6;
const STRIPE = 2;

/**
 * The striped strip under a short event's block that holds the rest of its
 * title (`src/utils/eventTail.ts`). It is the block's color at low strength,
 * square where it meets the block and rounded at its foot, and it is not part
 * of the event: it takes no time, can't be stretched, and a neighbor's
 * start always stops it.
 *
 * The stripe sits at the far end of its tile, so none starts in the corner
 * where the strip meets the block: a stripe there read as a rounded corner and
 * made the block look taller than the event is.
 */
export function EventTail({ color, top, left, right, width, height, onPress }: Props) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={[styles.tail, { top, left, right, width, height }]}
    >
      <Svg width="100%" height="100%">
        <Defs>
          <Pattern id={HATCH_ID} patternUnits="userSpaceOnUse" width={TILE} height={TILE} patternTransform="rotate(45)">
            <Line x1={TILE - STRIPE / 2} y1={0} x2={TILE - STRIPE / 2} y2={TILE} stroke={color} strokeOpacity={0.3} strokeWidth={STRIPE} />
          </Pattern>
        </Defs>
        <Rect x={0} y={0} width="100%" height="100%" fill={`url(#${HATCH_ID})`} />
      </Svg>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tail: {
    position: 'absolute',
    borderBottomLeftRadius: radius.event,
    borderBottomRightRadius: radius.event,
    overflow: 'hidden',
  },
});
