import React, { useMemo, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { PressableScale } from './PressableScale';
import { ProgressBar } from './ProgressBar';
import { useTheme } from '../theme/ThemeContext';
import { useBrandFace } from '../theme/AppFont';
import { font, fontWeight, lineHeight, nightColors, spacing, textScale, type Colors } from '../theme';
import { useStepTimerStore } from '../store/useStepTimerStore';
import { useKeyboardLift } from '../hooks/useKeyboardLift';
import { useRestTimer } from '../hooks/useRestTimer';
import { haptics } from '../utils/haptics';
import { formatStopwatch } from '../utils/effort';
import { formatRestSeconds } from '../utils/workoutData';
import {
  REST_NUDGE_BACK_SECONDS, REST_NUDGE_FORWARD_SECONDS, isStepTimerReady, stepTimerOverSeconds, stepTimerProgress,
  stepTimerRemaining,
} from '../utils/stepTimers';

/** Read from a bench at arm's length: a literal size, which the scale isn't for. */
const TIME_SIZE = 38;

/**
 * The rest after the last set: how long is left, how long it was, and −15, +30
 * and Skip, in a dark bar across the bottom of workout mode that rides above the
 * keyboard. It is dark in every theme, so the one thing counting is the one
 * thing that stands out. Once it runs out it turns the gold of a finished thing,
 * says so and counts up, and stays until it is dismissed or the next set starts
 * another: nothing moves on by itself. Absent while there is no rest. Its own
 * component, for the per-second tick.
 */
export function WorkoutRestBar({ sessionId, bottomInset }: { sessionId: string; bottomInset: number }) {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => makeStyles(colors, isDark), [colors, isDark]);
  const brandFace = useBrandFace('heavy');
  const { rest, now } = useRestTimer(sessionId);
  const { height: keyboardHeight, offset } = useKeyboardLift(rest !== null);
  // The bar's own bottom padding clears the home indicator, and the keyboard covers that strip, so the
  // lift is the keyboard's height less the inset. Interpolated against the last height seen, so it
  // still lands on 0 while the keyboard is leaving (the state is already 0 then, the spring is not).
  const lastKeyboard = useRef(0);
  if (keyboardHeight > 0) lastKeyboard.current = keyboardHeight;
  const span = Math.max(lastKeyboard.current, 1);
  const lift = offset.interpolate({ inputRange: [-span, 0], outputRange: [-Math.max(span - bottomInset, 0), 0] });
  if (rest === null) return null;
  const store = useStepTimerStore.getState();
  const over = isStepTimerReady(rest, now);
  const overSeconds = stepTimerOverSeconds(rest, now);
  const left = Math.ceil(stepTimerRemaining(rest, now));

  const button = (label: string, accessibilityLabel: string, onPress: () => void) => (
    <PressableScale key={label} style={[styles.button, over && styles.buttonOver]} onPress={onPress} accessibilityLabel={accessibilityLabel}>
      <Text style={[styles.buttonText, over && styles.onDone]} numberOfLines={1} maxFontSizeMultiplier={textScale.badge}>{label}</Text>
    </PressableScale>
  );

  return (
    <Animated.View style={[styles.bar, over && styles.barOver, { paddingBottom: bottomInset + spacing.smd, transform: [{ translateY: lift }] }]}>
      {!over && <ProgressBar progress={stepTimerProgress(rest, now)} height={4} decorative color={styles.time.color} trackColor={styles.bar.backgroundColor} style={styles.progress} />}
      <View style={styles.text}>
        <Text
          style={[styles.time, over && styles.timeOver, brandFace]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
          maxFontSizeMultiplier={textScale.badge}
          accessibilityLabel={over ? `Rest over ${overSeconds} seconds ago` : `${left} seconds of rest left`}
        >
          {over ? 'Rest over' : formatStopwatch(left)}
        </Text>
        <Text style={[styles.label, over && styles.onDone]} numberOfLines={1}>
          {over ? `+${formatStopwatch(overSeconds)}` : `of ${formatRestSeconds(rest.durationSeconds)} rest`}
        </Text>
      </View>
      {!over && button(`−${REST_NUDGE_BACK_SECONDS}`, `${REST_NUDGE_BACK_SECONDS} seconds less rest`, () => {
        haptics.impactLight(); store.addTime(rest.id, -REST_NUDGE_BACK_SECONDS);
      })}
      {button(`+${REST_NUDGE_FORWARD_SECONDS}`, `${REST_NUDGE_FORWARD_SECONDS} seconds more rest`, () => {
        haptics.impactLight(); store.addTime(rest.id, REST_NUDGE_FORWARD_SECONDS);
      })}
      {button(over ? 'Dismiss' : 'Skip', over ? 'Dismiss rest' : 'Skip rest', () => { haptics.tap(); store.remove(rest.id); })}
    </Animated.View>
  );
}

const makeStyles = (colors: Colors, isDark: boolean) => {
  // In Light the bar is the page's ink, and what is on it takes the dark theme's colors.
  const on = isDark ? colors : nightColors;
  return StyleSheet.create({
    bar: {
      position: 'absolute', left: 0, right: 0, bottom: 0,
      flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
      paddingHorizontal: spacing.md, paddingTop: spacing.md,
      backgroundColor: isDark ? colors.bgTertiary : colors.text,
    },
    barOver: { backgroundColor: colors.done },
    progress: { position: 'absolute', left: 0, right: 0, top: 0 },
    text: { flex: 1, minWidth: 0 },
    time: { color: on.accent, fontSize: TIME_SIZE, lineHeight: 42, letterSpacing: TIME_SIZE * -0.03, fontWeight: fontWeight.bold, fontVariant: ['tabular-nums'] },
    timeOver: { color: colors.onDone, fontSize: font.xxl },
    label: { color: on.textSecondary, fontSize: font.sm, lineHeight: lineHeight.sm, fontVariant: ['tabular-nums'] },
    onDone: { color: colors.onDone },
    button: {
      minWidth: 52, minHeight: 44, paddingHorizontal: spacing.smd, borderRadius: 14,
      alignItems: 'center', justifyContent: 'center', backgroundColor: on.bgQuaternary,
    },
    buttonOver: { backgroundColor: colors.onDone + '1F' },
    buttonText: { color: on.text, fontSize: font.md, fontWeight: fontWeight.semibold, fontVariant: ['tabular-nums'] },
  });
};
