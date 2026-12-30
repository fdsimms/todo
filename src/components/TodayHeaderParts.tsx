import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, iconSize, interaction, lineHeight, spacing, type Colors } from '../theme';
import { useTaskStore } from '../store/useTaskStore';
import type { Task } from '../types';
import { dayTally, describeDayTally } from '../utils/beats';
import { goalBarFill } from '../utils/rewards';
import { AnimatedNumber } from './AnimatedNumber';
import { Beats } from './Beats';
import { CoinIcon } from './CoinIcon';
import { HoverTouchable } from './HoverTouchable';
import { ProgressBar } from './ProgressBar';

/**
 * What Today puts in its `ScreenHeader`. Components of their own, rather than
 * JSX in the screen, so each takes the header field's colors from `useColors()`
 * (`HeaderColors`): styles made in the screen are in the page's.
 */

/** The coin balance, and how far it is toward the reward being saved for. Opens the rewards to claim. */
export function HeaderCoins({ balance, goal, onPress, accessibilityLabel }: {
  balance: number;
  /** `showCost` writes the price after the balance, when the two are on one scale. */
  goal: { have: number; cost: number; showCost: boolean } | null;
  onPress: () => void;
  accessibilityLabel: string;
}) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <HoverTouchable
      style={styles.coins}
      onPress={onPress}
      activeOpacity={interaction.activeOpacity}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint="Shows the rewards you can claim now."
    >
      <View style={styles.coinRow}>
        <CoinIcon size={iconSize.md} color={colors.done} filled />
        <AnimatedNumber text={String(balance)} value={balance} style={styles.coinText} />
        {goal?.showCost && <Text style={styles.coinCost}>{`/ ${goal.cost}`}</Text>}
      </View>
      {goal && (
        <ProgressBar progress={goalBarFill(goal.have, goal.cost)} height={3} color={colors.doneMark} decorative />
      )}
    </HoverTouchable>
  );
}

/** Today's temperature. The condition is the icon, and is spoken in full. */
export function HeaderWeather({ icon, temp, spoken }: { icon: keyof typeof Ionicons.glyphMap; temp: string; spoken: string }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <View style={styles.weather} accessible accessibilityLabel={spoken}>
      <Ionicons name={icon} size={16} color={colors.text} />
      <Text style={styles.weatherText}>{temp}</Text>
    </View>
  );
}

/**
 * The day's beats. `visible` is Today's own list, or null on Later, Unscheduled
 * and Inbox, which don't read it: the row stays there so the tabs under it don't
 * move, so it reads the count itself.
 */
export function DayBeats({ visible, settled }: { visible: readonly Task[] | null; settled: readonly Task[] }) {
  const elsewhere = useTaskStore(s => (visible ? 0 : dayTally(s.visibleTasks(), settled).total));
  const here = useMemo(() => dayTally(visible ?? [], settled), [visible, settled]);
  const { done, byOther, missed } = here;
  const total = visible ? here.total : elsewhere;
  return (
    <Beats
      total={total}
      done={done}
      byOther={byOther}
      missed={missed}
      label={describeDayTally({ done, byOther, missed, total })}
      style={beatsStyle}
    />
  );
}

const beatsStyle = { marginTop: spacing.sm };

const makeStyles = (colors: Colors) => StyleSheet.create({
  coins: { minHeight: interaction.minTouchTarget, justifyContent: 'center', gap: 3, paddingHorizontal: spacing.xsm },
  coinRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  coinText: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.bold, fontVariant: ['tabular-nums'] },
  coinCost: { color: colors.textSecondary, fontSize: font.xs, fontWeight: fontWeight.medium, fontVariant: ['tabular-nums'] },
  weather: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  weatherText: { color: colors.text, fontSize: font.smd, lineHeight: lineHeight.smd, fontWeight: fontWeight.semibold },
});
