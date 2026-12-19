import { Alert } from 'react-native';
import { BUTTON_LABEL } from '../copy/shared';
import { useProjectStore } from '../store/useProjectStore';
import { useRewardStore } from '../store/useRewardStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useTaskGroupStore } from '../store/useTaskGroupStore';
import { useTaskStore } from '../store/useTaskStore';
import type { Reward } from '../types';
import { haptics } from './haptics';
import { listItemFinder } from './listMode';
import { describeSetback } from './rewardSavings';
import { earnRatePerDay, formatCoins, savingForGoal } from './rewards';
import { taskById } from './taskRows';

/**
 * A person's tap on Claim, from anywhere in the app: the Rewards screen, the
 * Treat yourself card on Today, the coin pill's list and the ask after
 * logging a food. One function, so the four can't claim in different ways.
 *
 * A reward spending money can't cover asks before it takes savings, and says
 * what that does to the goal (rewardSavings.ts). A wish list item claimed as a
 * reward is checked off the list, neutrally (getting it was the point, and the
 * tick earns nothing on top of the spend). The claim gets the undo bar rather
 * than only a shake, since it spends coins somebody earned over days.
 *
 * `onClaimed` runs once the coins are spent (the Rewards screen's burst).
 */
export function claimRewardFromApp(
  reward: Reward,
  title: string,
  opts: { useSavings?: boolean; onClaimed?: () => void } = {},
): void {
  const rewards = useRewardStore.getState();
  const fromSavings = rewards.savingsNeededFor(reward.id) ?? 0;
  const plan = rewards.goalPlan();
  if (fromSavings > 0 && !opts.useSavings && plan) {
    const { tasks } = useTaskStore.getState();
    const rate = earnRatePerDay(tasks, new Date(), listItemFinder(useTaskGroupStore.getState().groups, useProjectStore.getState().projects));
    const setback = describeSetback(fromSavings, rate, plan.sharePct);
    const goal = savingForGoal(rewards.rewards, rewards.entries, useSettingsStore.getState().rewardGoalId, r => (r.taskId ? taskById(tasks, r.taskId) ?? null : null));
    Alert.alert(
      'Use savings?',
      `${title} costs ${formatCoins(reward.cost)} and you have ${formatCoins(Math.max(0, reward.cost - fromSavings))} to spend. The other ${fromSavings} would come from your savings for ${goal?.title ?? 'your goal'}${setback ? `, which moves it back ${setback}` : ''}.`,
      [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        { text: 'Use Savings', onPress: () => claimRewardFromApp(reward, title, { ...opts, useSavings: true }) },
      ],
    );
    return;
  }
  const entry = rewards.claimReward(reward.id, undefined, !!opts.useSavings);
  if (!entry) return;
  haptics.success();
  opts.onClaimed?.();
  const item = reward.taskId ? taskById(useTaskStore.getState().tasks, reward.taskId) : undefined;
  const completesItem = !!item && !item.completed;
  if (completesItem) useTaskStore.getState().completeTask(item!.id, { neutral: true });
  useTaskStore.getState().setLastAction({
    destructive: true,
    label: `Claimed ${title}`,
    undo: () => {
      useRewardStore.getState().unclaim(entry.id);
      if (completesItem) useTaskStore.getState().uncompleteTask(item!.id);
    },
  });
}
