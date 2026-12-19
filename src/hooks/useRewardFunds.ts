import { useMemo } from 'react';
import { useRewardStore } from '../store/useRewardStore';
import { useSettingsStore } from '../store/useSettingsStore';
import type { Reward } from '../types';

/**
 * What pays for a reward, as the Rewards screen's tiles read it: while saving
 * for a goal with a plan, anything but the goal is paid from spending money,
 * and the goal from the whole balance. `saving` says a plan is in force, so a
 * line can say "to spend". For the places that offer a reward away from that
 * screen (Today's card, the coin pill's list, the ask after a food is logged).
 *
 * Read through the store's own `goalPlan`, `balance` and `spending`, which
 * `claimReward` refuses on, so what these offer and what a claim accepts can't
 * disagree. The subscriptions only say when to read them again.
 */
export function useRewardFunds(): { fundsFor: (reward: Pick<Reward, 'id'>) => number; saving: boolean } {
  const entries = useRewardStore(s => s.entries);
  const rewards = useRewardStore(s => s.rewards);
  const goalId = useSettingsStore(s => s.rewardGoalId);
  const storedPlan = useSettingsStore(s => s.rewardGoalPlan);
  return useMemo(() => {
    const store = useRewardStore.getState();
    const plan = store.goalPlan();
    const balance = store.balance();
    const spending = store.spending();
    return {
      fundsFor: (reward: Pick<Reward, 'id'>) => (plan && reward.id !== plan.rewardId ? spending : balance),
      saving: plan !== null,
    };
    // The store reads these itself; they are here so a change reads it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, rewards, goalId, storedPlan]);
}
