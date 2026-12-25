import React, { type ComponentProps } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import Reanimated from 'react-native-reanimated';
import { beatMarkGeometry } from '../utils/beatMark';

/**
 * One part of the brand mark (the first dot, the second, or the check), drawn on
 * its own layer the size of the whole mark so a caller can animate it alone:
 * react-native-svg shapes can't take a Reanimated style themselves. It scales
 * about its own center (`transformOrigin`). Lay the three over one another and
 * they are the mark, with no tile behind it.
 */

/** Where the mark sits in its square: `MARK_WIDTH` of it across, on a floor `MARK_FLOOR` of the way down. */
export const MARK_WIDTH = 0.7;
const GEOMETRY = beatMarkGeometry(MARK_WIDTH);
export const MARK_FLOOR = GEOMETRY.check[1][1] + GEOMETRY.halfStroke;

const pct = (n: number) => `${(n * 100).toFixed(2)}%`;

interface Props {
  part: 0 | 1 | 2;
  /** The side of the whole mark's square. */
  size: number;
  color: string;
  /** An animated style. Always pass one, never conditionally, for the reason `EmptyState` gives. */
  style?: ComponentProps<typeof Reanimated.View>['style'];
}

export const BeatMarkPart = React.memo(function BeatMarkPart({ part, size, color, style }: Props) {
  const [s, v, e] = GEOMETRY.check;
  const dot = part === 2 ? null : GEOMETRY.dots[part];
  const origin = dot ? `${pct(dot.x)} ${pct(dot.y)}` : `${pct(v[0])} ${pct(v[1])}`;
  return (
    <Reanimated.View style={[styles.layer, { width: size, height: size, transformOrigin: origin }, style]}>
      <Svg width={size} height={size}>
        {dot ? (
          <Circle cx={dot.x * size} cy={dot.y * size} r={dot.r * size} fill={color} />
        ) : (
          <Path
            d={`M${s[0] * size} ${s[1] * size} L${v[0] * size} ${v[1] * size} L${e[0] * size} ${e[1] * size}`}
            fill="none"
            stroke={color}
            strokeWidth={GEOMETRY.halfStroke * 2 * size}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </Svg>
    </Reanimated.View>
  );
});

const styles = StyleSheet.create({
  layer: { position: 'absolute', top: 0, left: 0 },
});
