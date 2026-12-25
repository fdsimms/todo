import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import { useColors } from '../theme/ThemeContext';
import { font } from '../theme';
import { GhostPulse, GhostText } from './Skeleton';

/** Where the guide lines sit, from the top of the plot (0) to its bottom (1). */
const GUIDES = [0.1, 0.37, 0.64, 0.91];
const LABEL_HEIGHT = 16;
const DOT_RADIUS = 2.5;

interface Props {
  height: number;
  /** The label column's width: the chart's own, from `useGuideGutter`. */
  gutter: number;
  /** A label about as long as the axis's real ones. */
  label: string;
  /** Each line as heights along the plot, from the top (0) to the bottom (1). */
  lines: readonly (readonly number[])[];
}

/**
 * A line chart while its readings are on the way: the guide lines, gray where
 * the weights or pressures go beside them, and gray lines with dots. The shape
 * is made up and gray, so it can't be taken for a reading. Goes in a `Skeleton`.
 */
export function GhostLineChart({ height, gutter, label, lines }: Props) {
  const colors = useColors();
  const [width, setWidth] = useState(0);
  const x = (i: number, count: number) => gutter + DOT_RADIUS + (i / (count - 1)) * (width - gutter - DOT_RADIUS * 2);
  return (
    <View style={{ height }} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
      {width > 0 && (
        <>
          <Svg width={width} height={height} style={styles.layer}>
            {GUIDES.map(at => (
              <Line
                key={at}
                x1={gutter}
                x2={width}
                y1={at * height}
                y2={at * height}
                stroke={colors.separator}
                strokeOpacity={0.6}
                strokeWidth={1}
              />
            ))}
          </Svg>
          <GhostPulse style={styles.layer}>
            <Svg width={width} height={height}>
              {lines.map((line, n) => (
                <React.Fragment key={n}>
                  <Polyline
                    points={line.map((at, i) => `${x(i, line.length)},${at * height}`).join(' ')}
                    fill="none"
                    stroke={colors.bgQuaternary}
                    strokeWidth={2}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  {line.map((at, i) => (
                    <Circle key={i} cx={x(i, line.length)} cy={at * height} r={DOT_RADIUS} fill={colors.bgQuaternary} />
                  ))}
                </React.Fragment>
              ))}
            </Svg>
          </GhostPulse>
        </>
      )}
      {GUIDES.map(at => (
        <View key={at} style={[styles.label, { top: at * height - LABEL_HEIGHT / 2 }]}>
          <GhostText style={styles.labelText}>{label}</GhostText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: 0, top: 0 },
  label: { position: 'absolute', left: 0, height: LABEL_HEIGHT, justifyContent: 'center' },
  labelText: { fontSize: font.xxs },
});
