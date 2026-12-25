import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CardSheet, useCardSheet } from './CardSheet';
import { PressableScale } from './PressableScale';
import { OFFER_GLYPH_SIZE, RewardGlyph } from './RewardRow';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, iconSize, radius, spacing, type Colors } from '../theme';
import { useFoodLogStore } from '../store/useFoodLogStore';
import { useRewardStore } from '../store/useRewardStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useTaskStore } from '../store/useTaskStore';
import { useRewardFunds } from '../hooks/useRewardFunds';
import type { Reward } from '../types';
import { claimRewardFromApp } from '../utils/claimRewardFromApp';
import { getCurrentDayStart } from '../utils/dateUtils';
import { foodClaimOffer, foodClaimText, rewardForFoods, type FoodClaimOffer } from '../utils/rewardSurfacing';
import { formatCoins, rewardDisplay, rewardIsOpen } from '../utils/rewards';
import { featureHidden } from '../utils/simpleMode';
import { taskById } from '../utils/taskRows';

/** A log older than this is not something the person is watching happen. */
const FRESH_MS = 60_000;

interface Asking {
  reward: Reward;
  title: string;
  foodName: string;
  offer: FoodClaimOffer;
}

/**
 * After a person logs a food that a reward's words name ("Brownie" for "A
 * dessert"), asks whether to claim that reward. It only offers: Claim goes
 * through `claimRewardFromApp`, as a tap on the Rewards screen does, and "Not
 * this time" spends nothing. A reward waiting out its claim limit, or one the
 * money doesn't cover, says so instead, with no claim on offer.
 *
 * Mounted once at the app's root, beside `LogMealPrompt`: a food can be logged
 * from the food log, a scan, a described meal, a saved meal or a meal task,
 * and every one of them goes through `useFoodLogStore.addEntry`, which names
 * the foods in `justLogged`, a saved meal's together. The card waits for the logging sheet to close
 * before it opens (SheetModal holds an open whose place is taken).
 */
export function FoodRewardPrompt() {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const card = useCardSheet();
  const justLogged = useFoodLogStore(s => s.justLogged);
  const { fundsFor, saving } = useRewardFunds();
  const [asking, setAsking] = useState<Asking | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!justLogged) return;
    useFoodLogStore.getState().clearJustLogged();
    const settings = useSettingsStore.getState();
    if (!settings.rewardsEnabled || featureHidden('rewardsScreen', settings.simpleMode)) return;
    if (Date.now() - justLogged.at > FRESH_MS) return;
    const { rewards, entries } = useRewardStore.getState();
    const { tasks } = useTaskStore.getState();
    const sourceOf = (r: Reward) => (r.taskId ? taskById(tasks, r.taskId) ?? null : null);
    const match = rewardForFoods(rewards.filter(r => rewardIsOpen(r, entries, sourceOf(r))), justLogged.labels);
    if (!match) return;
    const { reward, foodName } = match;
    const offer = foodClaimOffer(reward, entries, getCurrentDayStart(), fundsFor(reward));
    setAsking({ reward, title: rewardDisplay(reward, sourceOf(reward)).title, foodName, offer });
    setOpen(true);
    // `fundsFor` is read at the moment of the log; a later change to it must not ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [justLogged]);

  const dismiss = (after?: () => void) => card.close(() => { setOpen(false); after?.(); });

  const text = asking
    ? foodClaimText(asking.offer, asking.title, asking.foodName, asking.reward.cost, getCurrentDayStart(), saving)
    : null;

  return (
    <CardSheet name="FoodRewardPrompt" visible={open && asking !== null} controller={card} onRequestClose={() => dismiss()}>
      {asking && text && (
        <View style={styles.card}>
          <View style={styles.glyphTile}>
            <RewardGlyph reward={asking.reward} size={OFFER_GLYPH_SIZE + 6} />
          </View>
          <Text style={styles.title} accessibilityRole="header">{text.title}</Text>
          <Text style={styles.body}>{text.body}</Text>
          {asking.offer.kind === 'claim' ? (
            <>
              <PressableScale
                style={styles.primary}
                onPress={() => { const { reward, title } = asking; dismiss(() => claimRewardFromApp(reward, title)); }}
                accessibilityLabel={`Claim ${asking.title} for ${formatCoins(asking.reward.cost)}`}
              >
                <Ionicons name="gift-outline" size={iconSize.md} color={colors.onAccent} />
                <Text style={styles.primaryText}>{`Claim for ${formatCoins(asking.reward.cost)}`}</Text>
              </PressableScale>
              <PressableScale style={styles.secondary} onPress={() => dismiss()} accessibilityLabel="Not this time">
                <Text style={styles.secondaryText}>Not this time</Text>
              </PressableScale>
            </>
          ) : (
            <PressableScale style={styles.secondary} onPress={() => dismiss()} accessibilityLabel="OK">
              <Text style={styles.secondaryText}>OK</Text>
            </PressableScale>
          )}
        </View>
      )}
    </CardSheet>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  card: { padding: spacing.lg, gap: spacing.sm },
  glyphTile: {
    width: 56, height: 56, borderRadius: radius.md, backgroundColor: colors.bgTertiary,
    alignItems: 'center', justifyContent: 'center', marginBottom: spacing.xs,
  },
  title: { color: colors.text, fontSize: font.xl, fontWeight: fontWeight.bold },
  body: { color: colors.textSecondary, fontSize: font.md, lineHeight: 21, marginBottom: spacing.sm },
  primary: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
    minHeight: 50, borderRadius: radius.md, backgroundColor: colors.accentFill, paddingHorizontal: spacing.md,
  },
  primaryText: { color: colors.onAccent, fontSize: font.lg, fontWeight: fontWeight.semibold },
  secondary: {
    alignItems: 'center', justifyContent: 'center',
    minHeight: 50, borderRadius: radius.md, backgroundColor: colors.bgTertiary, paddingHorizontal: spacing.md,
  },
  secondaryText: { color: colors.text, fontSize: font.lg, fontWeight: fontWeight.semibold },
});
