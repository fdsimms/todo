import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Beats } from './Beats';
import { type CardAnchor } from './CardSheet';
import { HeaderField } from './HeaderField';
import { HoverTouchable } from './HoverTouchable';
import { PressableScale } from './PressableScale';
import { HeaderFact } from './ScreenHeader';
import { SheetHeaderButton } from './SheetHeaderButton';
import { WorkoutVolumeFact } from './WorkoutVolumeFact';
import { useColors } from '../theme/ThemeContext';
import { useBrandFace } from '../theme/AppFont';
import { font, fontWeight, iconSize, interaction, lineHeight, spacing, textScale, type Colors } from '../theme';
import { formatStopwatch } from '../utils/effort';
import type { WeightUnit } from '../utils/weightLog';

interface Props {
  title: string;
  onBack: () => void;
  /** Null with no workout in progress: the title and the way back are all there is. */
  live: {
    startedAt: string;
    setsDone: number;
    setsTotal: number;
    volumeKg: number | null;
    bodyweightVolumeKg: number | null;
    unit: WeightUnit;
  } | null;
  /** The controls, gone on the finish summary, whose own buttons are at the bottom. */
  controls: {
    restsOff: boolean;
    onTimer: () => void;
    onMenu: (anchor: CardAnchor) => void;
    onFinish: () => void;
    onClock: (anchor: CardAnchor) => void;
    /** Null when there is no gym to choose from. */
    gym: { name: string | null; onChoose: () => void } | null;
  } | null;
}

/** The width of a header icon's touch target. */
const ACTION = 40;

/**
 * Workout mode's header: the name on one line with its controls, a dot for each
 * set, and one line of facts. It is shorter than a pushed page's
 * (`DetailHeader`), because the sets under it are what the screen is for.
 */
export function WorkoutModeHeader(props: Props) {
  return (
    <HeaderField top>
      <Header {...props} />
    </HeaderField>
  );
}

function Header({ title, onBack, live, controls }: Props) {
  // The field's colors, not the page's (`HeaderColors`).
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const brandFace = useBrandFace('heavy');
  return (
    <View style={styles.header}>
      <View style={styles.bar}>
        <PressableScale
          style={[styles.action, styles.back]}
          onPress={onBack}
          accessibilityLabel="Back"
          accessibilityHint="The workout keeps running"
        >
          <Ionicons name="chevron-back" size={iconSize.lg} color={colors.text} />
        </PressableScale>
        {/* A long routine name shrinks before it is cut short. */}
        <Text
          style={[styles.title, brandFace]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
          maxFontSizeMultiplier={textScale.badge}
          accessibilityRole="header"
        >
          {title}
        </Text>
        {controls && (
          <>
            <PressableScale
              style={styles.action}
              onPress={controls.onTimer}
              accessibilityLabel={controls.restsOff ? 'Timer, rest timers are off' : 'Start a timer'}
            >
              <Ionicons name="timer-outline" size={iconSize.lg} color={controls.restsOff ? colors.textSecondary : colors.text} />
              {controls.restsOff && <View style={styles.slash} pointerEvents="none" />}
            </PressableScale>
            <PressableScale
              style={styles.action}
              onPress={e => controls.onMenu({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY })}
              accessibilityLabel="More workout options"
            >
              <Ionicons name="ellipsis-horizontal" size={iconSize.lg} color={colors.text} />
            </PressableScale>
            <SheetHeaderButton label="Finish" onPress={controls.onFinish} />
          </>
        )}
      </View>
      {live && (
        <>
          {live.setsTotal > 0 && (
            <Beats
              total={live.setsTotal}
              done={live.setsDone}
              size={13}
              label={`${live.setsDone} of ${live.setsTotal} sets done`}
              style={styles.beats}
            />
          )}
          <View style={styles.facts}>
            <View style={styles.factsLeft}>
              {controls ? (
                <TouchableOpacity
                  onPress={e => controls.onClock({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY })}
                  hitSlop={{ top: 10, bottom: 12, left: 16, right: 6 }}
                  activeOpacity={interaction.activeOpacity}
                  accessibilityRole="button"
                  accessibilityLabel="Workout time"
                  accessibilityHint="Shows when it started, and lets you change that or restart the timer"
                >
                  <SessionClock startedAt={live.startedAt} style={styles.fact} />
                </TouchableOpacity>
              ) : <SessionClock startedAt={live.startedAt} style={styles.fact} />}
              {live.setsTotal > 0 && <HeaderFact text={`${live.setsDone} of ${live.setsTotal} sets`} />}
              <WorkoutVolumeFact volumeKg={live.volumeKg} bodyweightVolumeKg={live.bodyweightVolumeKg} unit={live.unit} />
            </View>
            {controls?.gym && (
              <HoverTouchable
                style={styles.gym}
                onPress={controls.gym.onChoose}
                activeOpacity={interaction.activeOpacity}
                hitSlop={{ top: 10, bottom: 12, left: 8, right: 16 }}
                accessibilityRole="button"
                accessibilityLabel={controls.gym.name ? `Gym: ${controls.gym.name}. Change it.` : 'No gym chosen. Choose one.'}
              >
                <Text style={[styles.fact, styles.gymName]} numberOfLines={1}>{controls.gym.name ?? 'Choose a gym'}</Text>
                <Ionicons name="chevron-down" size={iconSize.xs} color={colors.text} />
              </HoverTouchable>
            )}
          </View>
        </>
      )}
    </View>
  );
}

/**
 * How long the workout has been going. Moves once a second. Its own component so
 * the tick re-renders this line and not the header.
 */
function SessionClock({ startedAt, style }: { startedAt: string; style: object }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);
  const elapsed = formatStopwatch((now - new Date(startedAt).getTime()) / 1000);
  return <Text style={style} numberOfLines={1} accessibilityLabel={`Workout time ${elapsed}`}>{elapsed}</Text>;
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  header: { paddingHorizontal: spacing.md, paddingBottom: spacing.smd },
  bar: { flexDirection: 'row', alignItems: 'center', minHeight: interaction.minTouchTarget },
  action: { width: ACTION, height: interaction.minTouchTarget, alignItems: 'center', justifyContent: 'center' },
  // Pulled out by the space around the glyph, so the glyph meets the margin.
  back: { marginLeft: -(ACTION - iconSize.lg) / 2 - 3 },
  slash: { position: 'absolute', width: 24, height: 2, borderRadius: 1, backgroundColor: colors.text, transform: [{ rotate: '-45deg' }] },
  title: {
    flex: 1, minWidth: 0, color: colors.accent, fontSize: font.xxl, lineHeight: lineHeight.xxl,
    letterSpacing: font.xxl * -0.03, fontWeight: fontWeight.bold, paddingRight: spacing.xs,
  },
  beats: { marginTop: spacing.xs },
  facts: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', columnGap: spacing.smd, marginTop: spacing.xs },
  factsLeft: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.smd, flexShrink: 1, zIndex: 1 },
  fact: { color: colors.text, fontSize: font.smd, lineHeight: lineHeight.smd, fontWeight: fontWeight.semibold, fontVariant: ['tabular-nums'] },
  gym: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexShrink: 1, minWidth: 72, justifyContent: 'flex-end' },
  gymName: { flexShrink: 1 },
});
