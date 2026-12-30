import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { useColors } from '../theme/ThemeContext';
import { animation, border, type Colors } from '../theme';
import { useReduceMotion } from '../utils/useReduceMotion';
import { BEAT_CHECK_SCALE, beatRow, type BeatRow } from '../utils/beats';

/** The app icon's check, on a 24-unit grid. */
const CHECK = 'M5 13.5 10 18.5 19 6.5';
const CHECK_STROKE = 7;
/** How far the check rises past the dots, as a share of a dot. Its lowest point sits on their floor. */
const CHECK_RISE = 0.7;
/** From this size up the outlines are heavier, so a big dot doesn't read as a hollow one. */
const LARGE = 16;

interface Props {
  total: number;
  done: number;
  /** Closed out by somebody else, drawn as a ring with a center dot. Not part of `done`. */
  byOther?: number;
  /** Marked missed, drawn as an ×. Not part of `done`. */
  missed?: number;
  /** The dot it aims for. It draws smaller when there are too many to fit. */
  size?: number;
  /** What a screen reader says: "5 of 23 done". */
  label: string;
  /** The color behind the row, which shows through the open check. Defaults to the page (or the header field, under one). */
  surface?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * One dot for each thing there is to do, ending in the check from the app icon.
 * It is how far through a day, a project or a fast is, everywhere the app says so:
 * filled for what is done, an outline for what is left, and the check fills when
 * nothing is. Somebody else's work and a miss each have a shape as well as a
 * color (the owner's choice, 30 December 2026, over color alone).
 *
 * A dot that fills while the row is on screen gives one small pop. Which dots
 * there are is `beatRow`'s (tested); this only draws.
 */
export function Beats({ total, done, byOther = 0, missed = 0, size = 10, label, surface, style }: Props) {
  const colors = useColors();
  const [width, setWidth] = useState(0);
  const row = useMemo(
    () => beatRow({ total, done, byOther, missed, width, size }),
    [total, done, byOther, missed, width, size],
  );
  // The row's height is known before its width is, so nothing under it moves.
  const height = Math.round(size * BEAT_CHECK_SCALE) - Math.round(size * CHECK_RISE) + 1;
  return (
    <View
      style={[styles.row, { minHeight: height }, style]}
      onLayout={e => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
    >
      {row !== null && (
        <>
          {Array.from({ length: row.dots }, (_, i) => (
            <Dot key={i} kind={dotKind(row, i)} size={row.size} gap={row.gap} colors={colors} />
          ))}
          <Check filled={row.checkFilled} size={row.size} colors={colors} surface={surface ?? colors.bg} />
        </>
      )}
    </View>
  );
}

function usePop(filled: boolean) {
  const reduceMotion = useReduceMotion();
  const scale = useRef(new Animated.Value(1)).current;
  const was = useRef(filled);
  useEffect(() => {
    if (filled && !was.current && !reduceMotion) {
      Animated.sequence([
        Animated.timing(scale, { toValue: 1.5, duration: 90, useNativeDriver: true }),
        Animated.spring(scale, { toValue: 1, ...animation.spring.bouncy, useNativeDriver: true }),
      ]).start();
    }
    was.current = filled;
  }, [filled, reduceMotion, scale]);
  return scale;
}

type DotKind = 'done' | 'byOther' | 'missed' | 'open';

function dotKind(row: BeatRow, i: number): DotKind {
  if (i >= row.filled) return 'open';
  if (i >= row.filled - row.missed) return 'missed';
  return i >= row.filled - row.missed - row.byOther ? 'byOther' : 'done';
}

const Dot = React.memo(function Dot({ kind, size, gap, colors }: { kind: DotKind; size: number; gap: number; colors: Colors }) {
  const scale = usePop(kind !== 'open');
  const stroke = size >= LARGE ? 2.5 : size < 8 ? border.md : 2;
  const box = { width: size, height: size, marginRight: gap, transform: [{ scale }] };
  if (kind === 'byOther' || kind === 'missed') {
    const mid = size / 2;
    // The × stops short of the corners so its round caps stay inside the dot's box.
    const inset = size * 0.16;
    const far = size - inset;
    return (
      <Animated.View style={box}>
        <Svg width={size} height={size}>
          {kind === 'byOther' ? (
            <>
              <Circle cx={mid} cy={mid} r={mid - stroke / 2} fill="none" stroke={colors.purple} strokeWidth={stroke} />
              <Circle cx={mid} cy={mid} r={size * 0.18} fill={colors.purple} />
            </>
          ) : (
            <Path d={`M${inset} ${inset}L${far} ${far}M${far} ${inset}L${inset} ${far}`} stroke={colors.red} strokeWidth={size * 0.24} strokeLinecap="round" />
          )}
        </Svg>
      </Animated.View>
    );
  }
  return (
    <Animated.View
      style={[box, {
        borderRadius: size / 2,
        borderWidth: stroke,
        borderColor: kind === 'done' ? colors.doneEdge : colors.controlBorder,
        backgroundColor: kind === 'done' ? colors.done : 'transparent',
      }]}
    />
  );
});

const Check = React.memo(function Check({ filled, size, colors, surface }: { filled: boolean; size: number; colors: Colors; surface: string }) {
  const scale = usePop(filled);
  const box = size * BEAT_CHECK_SCALE;
  // Drawn as a thick stroke with a thinner one on top, which leaves an outline
  // the same weight as the dots' and rounds the same corners the icon does.
  const outline = (24 / box) * (size >= LARGE ? 2.5 : size < 8 ? 1.5 : 2) * 2;
  const inner = Math.max(1.6, CHECK_STROKE - outline);
  const edge = filled ? colors.doneEdge : colors.controlBorder;
  return (
    <Animated.View style={{ width: box, height: box, marginTop: -size * CHECK_RISE, marginBottom: -box * 0.08, transform: [{ scale }] }}>
      <Svg width={box} height={box} viewBox="0 0 24 24">
        <Path d={CHECK} fill="none" stroke={edge} strokeWidth={CHECK_STROKE} strokeLinecap="round" strokeLinejoin="round" />
        {(!filled || colors.doneEdge !== colors.done) && (
          <Path d={CHECK} fill="none" stroke={filled ? colors.done : surface} strokeWidth={inner} strokeLinecap="round" strokeLinejoin="round" />
        )}
      </Svg>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end' },
});
