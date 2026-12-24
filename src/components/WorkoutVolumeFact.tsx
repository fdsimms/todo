// The running total of weight lifted, one of the facts under the workout screen's title.
// It bounces and shows what the set just ticked added (`+225`) for a moment, so
// logging a set pays off. Nothing happens on the first render, so reopening a
// session in progress doesn't celebrate sets from earlier. The badge is laid over
// whatever is after the total, never in the row, so the header keeps its height.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Reanimated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { useColors } from '../theme/ThemeContext';
import { animation, font, fontWeight, lineHeight, radius, spacing, type Colors } from '../theme';
import { useReduceMotion } from '../utils/useReduceMotion';
import { kgToUnit, type WeightUnit } from '../utils/weightLog';
import { withThousands } from '../utils/workoutRecordText';

/** How long the "+225" badge stays after a set, and how long the number takes to climb. */
const DELTA_MS = 2500;
const COUNT_MS = 350;

interface Props {
  /** `liftVolumeKg` over the session's sets. Null leaves the lifted total off. */
  volumeKg: number | null;
  /** `bodyweightVolumeKg` over the session's sets, an estimate shown beside the lifted total. Null leaves it off. */
  bodyweightVolumeKg?: number | null;
  unit: WeightUnit;
}

export function WorkoutVolumeFact({ volumeKg, bodyweightVolumeKg, unit }: Props) {
  // The header field's colors, not the page's (`HeaderColors`).
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const reduceMotion = useReduceMotion();
  const target = volumeKg === null ? null : Math.round(kgToUnit(volumeKg, unit));

  const [shown, setShown] = useState<number | null>(target);
  const [delta, setDelta] = useState<number | null>(null);
  const previous = useRef(target);
  const scale = useSharedValue(1);
  const bump = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  useEffect(() => {
    const from = previous.current;
    previous.current = target;
    if (target === null || from === null || target <= from) {
      setShown(target);
      setDelta(null);
      return;
    }
    setDelta(target - from);
    const hide = setTimeout(() => setDelta(null), DELTA_MS);
    if (reduceMotion) {
      setShown(target);
      return () => clearTimeout(hide);
    }
    scale.value = withSequence(withTiming(1.06, { duration: 110 }), withSpring(1, animation.spring.smooth));
    const start = Date.now();
    let frame = 0;
    const step = () => {
      const t = Math.min(1, (Date.now() - start) / COUNT_MS);
      setShown(Math.round(from + (target - from) * t));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => { clearTimeout(hide); cancelAnimationFrame(frame); };
  }, [target, reduceMotion, scale]);

  const bodyweight = bodyweightVolumeKg ? Math.round(kgToUnit(bodyweightVolumeKg, unit)) : null;
  return (
    <>
      {target !== null && shown !== null && (
        <Reanimated.View style={bump} accessible accessibilityLabel={`${withThousands(target)} ${unit} lifted so far`}>
          <Text style={styles.fact} numberOfLines={1}>{`${withThousands(shown)} ${unit}`}</Text>
          {delta !== null && (
            <View style={styles.badge} pointerEvents="none">
              <Text style={styles.badgeText} numberOfLines={1}>{`+${withThousands(delta)}`}</Text>
            </View>
          )}
        </Reanimated.View>
      )}
      {bodyweight !== null && (
        <Text style={styles.fact} numberOfLines={1} accessibilityLabel={`About ${withThousands(bodyweight)} ${unit} of body weight moved`}>
          {`~${withThousands(bodyweight)} ${unit} bodyweight`}
        </Text>
      )}
    </>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  fact: { color: colors.text, fontSize: font.smd, lineHeight: lineHeight.smd, fontWeight: fontWeight.semibold, fontVariant: ['tabular-nums'] },
  badge: {
    position: 'absolute', left: '100%', top: 0, bottom: 0, marginLeft: spacing.xsm, zIndex: 1,
    justifyContent: 'center', backgroundColor: colors.accentFill, borderRadius: radius.full, paddingHorizontal: spacing.sm,
  },
  badgeText: { color: colors.onAccent, fontSize: font.xs, fontWeight: fontWeight.bold, fontVariant: ['tabular-nums'] },
});
