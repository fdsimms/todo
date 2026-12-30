import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, StyleSheet, Text } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { PressableScale } from './PressableScale';
import { useColors } from '../theme/ThemeContext';
import { animation, border, font, fontWeight, iconSize, radius, spacing, type Colors } from '../theme';
import { useReduceMotion } from '../utils/useReduceMotion';

interface Props {
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  /** Outline and icon color at rest. */
  tint: string;
  /** Background once picked, and what reads on it. */
  fill: string;
  onFill: string;
  /** This is the answer that was just given. */
  picked: boolean;
  /** Another answer on the same row was just given. */
  faded: boolean;
  onPress: () => void;
  accessibilityLabel: string;
}

/**
 * One answer button on a morning check-in row. It shrinks under the finger, and
 * once picked it fills with its color and its icon pops while the others fade.
 */
export function CheckInChoice({ label, icon, tint, fill, onFill, picked, faded, onPress, accessibilityLabel }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const reduceMotion = useReduceMotion();
  const pop = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!picked || reduceMotion) return;
    Animated.sequence([
      Animated.spring(pop, { toValue: 1.4, ...animation.spring.snappy, useNativeDriver: true }),
      Animated.spring(pop, { toValue: 1, ...animation.spring.bouncy, useNativeDriver: true }),
    ]).start();
  }, [picked, reduceMotion, pop]);

  return (
    <PressableScale
      style={[
        styles.button,
        { borderColor: tint, opacity: faded ? 0.3 : 1 },
        picked && { backgroundColor: fill, borderColor: fill },
      ]}
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: picked }}
    >
      <Animated.View style={{ transform: [{ scale: pop }] }}>
        <Ionicons name={icon} size={iconSize.sm} color={picked ? onFill : tint} />
      </Animated.View>
      <Text style={[styles.label, picked && { color: onFill }]}>{label}</Text>
    </PressableScale>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    button: {
      flex: 1,
      minHeight: 52,
      borderRadius: radius.md,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xxs,
      paddingHorizontal: spacing.xs,
      borderWidth: border.hairline,
    },
    label: {
      color: colors.text,
      fontSize: font.xs,
      fontWeight: fontWeight.semibold,
      textAlign: 'center',
    },
  });
}
