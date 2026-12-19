import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, radius, spacing, type Colors } from '../theme';
import { dbGetSetting, dbSetSetting } from '../db/database';
import { useRewardStore } from '../store/useRewardStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useTaskStore } from '../store/useTaskStore';
import { useRewardFunds } from '../hooks/useRewardFunds';
import type { Reward } from '../types';
import { claimRewardFromApp } from '../utils/claimRewardFromApp';
import { getCurrentDayStart } from '../utils/dateUtils';
import { haptics } from '../utils/haptics';
import { navigateToTabWithBack } from '../navigation/navigationRef';
import { workCoinsToday, workShareDone } from '../utils/rewardUnlocks';
import { claimedAnyToday, showTreatCard, treatCardRewards } from '../utils/rewardSurfacing';
import { rewardDisplay } from '../utils/rewards';
import { featureHidden } from '../utils/simpleMode';
import { taskById } from '../utils/taskRows';
import { unlockWorldNow } from '../utils/unlockWorld';
import { InlineAction } from './InlineAction';
import { RewardOfferRow } from './RewardRow';

/** Device-local: the logical day "Not today" put the card away for. */
const HIDDEN_DAY_KEY = 'treatCardHiddenDay';

/** Today's work is read as an unlock with nothing left out reads it. */
const NOTHING_LEFT_OUT = { ignoreAfter: null, ignoreList: null };

/**
 * "Treat yourself" at the top of Today: once half of today's work is done, two
 * rewards the coins can pay for now, each with Claim, so a reward comes to
 * mind without opening the Rewards screen. Gone for the day once anything is
 * claimed or "Not today" is tapped. Which rewards and when are
 * `treatCardRewards` and `showTreatCard` (src/utils/rewardSurfacing.ts); the
 * share of today's work is the one an unlock reads (`workCoinsToday`), so the
 * two can't disagree about how much of the day is done.
 *
 * `dayKey` is Today's logical day, so the card re-reads when the day turns.
 */
export function TreatYourselfCard({ dayKey }: { dayKey: string }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const rewardsEnabled = useSettingsStore(s => s.rewardsEnabled);
  const simpleMode = useSettingsStore(s => s.simpleMode);
  const entries = useRewardStore(s => s.entries);
  const rewards = useRewardStore(s => s.rewards);
  const tasks = useTaskStore(s => s.tasks);
  const { fundsFor } = useRewardFunds();
  // The share as a whole percent, so a task write that doesn't move it costs no render.
  const sharePct = useTaskStore(() => {
    const { earned, open } = workCoinsToday(NOTHING_LEFT_OUT, unlockWorldNow());
    return Math.floor(workShareDone(earned, open) * 100);
  });
  const [hiddenDay, setHiddenDay] = useState<string | null>(() => dbGetSetting(HIDDEN_DAY_KEY) || null);

  const offered = useMemo(() => {
    if (!rewardsEnabled || featureHidden('rewardsScreen', simpleMode)) return [];
    const todayStart = getCurrentDayStart();
    if (!showTreatCard({ share: sharePct / 100, claimedToday: claimedAnyToday(entries, todayStart), hiddenDayKey: hiddenDay, todayKey: dayKey })) return [];
    return treatCardRewards(rewards, entries, todayStart, fundsFor);
  }, [rewardsEnabled, simpleMode, sharePct, entries, hiddenDay, dayKey, rewards, fundsFor]);

  const titleOf = useCallback(
    (reward: Reward) => rewardDisplay(reward, reward.taskId ? taskById(tasks, reward.taskId) ?? null : null).title,
    [tasks],
  );

  const putAway = () => {
    haptics.tap();
    dbSetSetting(HIDDEN_DAY_KEY, dayKey);
    setHiddenDay(dayKey);
  };

  if (offered.length === 0) return null;
  return (
    <View>
      <Text style={styles.sectionHeader}>Treat yourself</Text>
      <View style={styles.card}>
        <Text style={styles.lead}>{`${sharePct}% of today’s work done.`}</Text>
        {offered.map((reward, i) => (
          <React.Fragment key={reward.id}>
            {i > 0 && <View style={styles.hairline} />}
            <RewardOfferRow reward={reward} title={titleOf(reward)} onClaim={() => claimRewardFromApp(reward, titleOf(reward))} />
          </React.Fragment>
        ))}
        <View style={styles.footer}>
          <InlineAction label="Not today" variant="neutral" surface="card" onPress={putAway} />
          <InlineAction label="All rewards" icon="gift-outline" onPress={() => navigateToTabWithBack('Rewards')} />
        </View>
      </View>
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  sectionHeader: {
    color: colors.textSecondary,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  card: {
    marginHorizontal: spacing.md,
    marginBottom: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.bgSecondary,
  },
  lead: { color: colors.textSecondary, fontSize: font.md, marginBottom: spacing.sm },
  hairline: { height: StyleSheet.hairlineWidth, backgroundColor: colors.separator, marginLeft: 44 + spacing.smd, marginVertical: spacing.xs },
  footer: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: spacing.sm, marginTop: spacing.smd },
});
