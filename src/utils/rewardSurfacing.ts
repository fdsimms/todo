import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';
import type { CoinEntry, Reward } from '../types';
import { canClaimReward, claimWaitDays, describeClaimWait, describeLastClaimed, formatCoins, lastClaimedAt } from './rewards';

/**
 * Bringing rewards to where the person already is, so they don't have to
 * think of opening the Rewards screen: the "Treat yourself" card on Today,
 * the coin pill's quick list, and the ask after logging a food a reward names
 * (`Reward.foodWords`). See docs/arch/rewards.md, "Offering rewards".
 *
 * Every one of them only offers. A claim is still the person's tap, through
 * the same `claimReward` the Rewards screen calls.
 */

// ==== Words that ask when a food is logged ====

/** Most words one reward keeps. Enough for every way a dessert is named, not a dictionary. */
export const MAX_FOOD_WORDS = 30;
/** Longest word or phrase kept ("ice cream sandwich" fits). */
export const MAX_FOOD_WORD_LENGTH = 40;

/** Lowercase, accents folded, anything but letters and digits read as a space. */
function foldForMatch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * The words a reward keeps: trimmed, lowercase, repeats and blanks dropped, in
 * the order given. None on a one-time or wish list reward, which is bought
 * once rather than had, so a log can't be its claim.
 */
export function cleanFoodWords(
  words: readonly string[] | null | undefined,
  reward: Pick<Reward, 'oneTime' | 'taskId'>,
): string[] {
  if (!words || reward.oneTime || reward.taskId) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of words) {
    const word = raw.trim().replace(/\s+/g, ' ').toLowerCase().slice(0, MAX_FOOD_WORD_LENGTH).trim();
    const key = foldForMatch(word);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(word);
    if (out.length >= MAX_FOOD_WORDS) break;
  }
  return out;
}

/** The words typed in the reward form's field, split on commas and new lines. */
export function parseFoodWordsInput(text: string): string[] {
  return text.split(/[,\n]/).map(w => w.trim()).filter(w => w.length > 0);
}

/** The form's field filled from a reward's words. */
export function foodWordsInputText(words: readonly string[]): string {
  return words.join(', ');
}

/**
 * Why a reward can't keep these words, or null: too many, one too long, one
 * holding a comma (the form's field splits on them), or one another reward
 * already has (the first reward with a word is the one a log asks about, so
 * the second would never be asked). The form says it under the field while
 * it's typed and the MCP refuses the call, rather than the store quietly
 * dropping a word.
 */
export function foodWordsListProblem(
  words: readonly string[],
  others: readonly { title: string; foodWords: readonly string[] }[],
): string | null {
  const comma = words.find(w => /[,\n]/.test(w));
  if (comma) return `“${comma}” has a comma in it. Give each word on its own.`;
  const long = words.find(w => w.trim().length > MAX_FOOD_WORD_LENGTH);
  if (long) return `“${long.trim().slice(0, 20)}…” is too long. Keep each word to ${MAX_FOOD_WORD_LENGTH} letters or fewer.`;
  const keys = new Set(words.map(foldForMatch).filter(k => k.length > 0));
  if (keys.size > MAX_FOOD_WORDS) return `Too many words. A reward can have up to ${MAX_FOOD_WORDS}.`;
  for (const other of others) {
    const shared = other.foodWords.find(w => words.some(mine => sameFoodWord(mine, w)));
    if (shared) return `“${shared}” is already on ${other.title}. Each word can ask about one reward.`;
  }
  return null;
}

/** The same word, plural or not: "cookie" and "Cookies", not "cream" and "ice cream". */
function sameFoodWord(a: string, b: string): boolean {
  const ka = foldForMatch(a);
  const kb = foldForMatch(b);
  if (!ka || !kb || ka.split(' ').length !== kb.split(' ').length) return false;
  return foodWordMatches(a, b) || foodWordMatches(b, a);
}

/** `foodWordsListProblem` for the reward form's comma-separated field. */
export function foodWordsProblem(
  text: string,
  others: readonly { title: string; foodWords: readonly string[] }[],
): string | null {
  return foodWordsListProblem(parseFoodWordsInput(text), others);
}

/**
 * Whether `word` names `foodName`: a whole word or phrase in it, plural or
 * not, case and accents aside. "brownie" names "Brownies" and "Fudge brownie";
 * "pie" doesn't name "Pierogi".
 */
export function foodWordMatches(word: string, foodName: string): boolean {
  const w = foldForMatch(word);
  if (!w) return false;
  const name = ` ${foldForMatch(foodName)} `;
  const escaped = w.split(' ').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join(' ');
  return new RegExp(` ${escaped}(?:s|es)? `, 'u').test(name);
}

/**
 * The reward a logged food asks about: the first, in the order given, whose
 * words name it. Pass the rewards the person can see (open ones); a one-time
 * or wish list reward never matches, whatever words an older copy carried.
 */
export function rewardForFood<T extends Pick<Reward, 'foodWords' | 'oneTime' | 'taskId'>>(
  rewards: readonly T[],
  foodName: string,
): T | null {
  if (!foodName.trim()) return null;
  for (const reward of rewards) {
    if (reward.oneTime || reward.taskId) continue;
    if (reward.foodWords.some(word => foodWordMatches(word, foodName))) return reward;
  }
  return null;
}

/** `rewardForFood` over the foods one log wrote: the first of them that names a reward. */
export function rewardForFoods<T extends Pick<Reward, 'foodWords' | 'oneTime' | 'taskId'>>(
  rewards: readonly T[],
  foodNames: readonly string[],
): { reward: T; foodName: string } | null {
  for (const foodName of foodNames) {
    const reward = rewardForFood(rewards, foodName);
    if (reward) return { reward, foodName };
  }
  return null;
}

/** What the ask after a log says: claim it, or why it can't be claimed now. */
export type FoodClaimOffer =
  | { kind: 'claim'; left: number }
  | { kind: 'resting'; waitDays: number; lastClaimed: string | null }
  | { kind: 'short'; have: number };

/**
 * What logging a food a reward names offers. `funds` is what pays for this
 * reward (spending money while saving for a goal, else the balance), the same
 * figure its tile on Rewards reads. A reward waiting out its claim limit says
 * so rather than staying quiet: the person asked to hear about it.
 */
export function foodClaimOffer(
  reward: Pick<Reward, 'id' | 'cost' | 'claimEveryDays'>,
  entries: readonly CoinEntry[],
  todayStart: Date,
  funds: number,
): FoodClaimOffer {
  const waitDays = claimWaitDays(reward, entries, todayStart);
  if (waitDays > 0) return { kind: 'resting', waitDays, lastClaimed: lastClaimedAt(entries, reward.id) };
  if (!canClaimReward(funds, reward.cost)) return { kind: 'short', have: Math.max(0, funds) };
  return { kind: 'claim', left: funds - reward.cost };
}

/** The ask's title and body, for each kind of offer. */
export function foodClaimText(
  offer: FoodClaimOffer,
  rewardTitle: string,
  foodName: string,
  cost: number,
  todayStart: Date,
  saving: boolean,
): { title: string; body: string } {
  switch (offer.kind) {
    case 'claim':
      return {
        title: `Claim ${rewardTitle}?`,
        body: `You logged ${foodName}. It costs ${formatCoins(cost)}, which leaves you ${formatCoins(offer.left)}${saving ? ' to spend' : ''}.`,
      };
    case 'resting':
      return {
        title: `${rewardTitle} isn’t available yet`,
        body: `${offer.lastClaimed ? `${describeLastClaimed(offer.lastClaimed, todayStart)}. ` : ''}${describeClaimWait(offer.waitDays)}.`,
      };
    case 'short':
      return {
        title: `Not enough coins for ${rewardTitle}`,
        body: `It costs ${formatCoins(cost)} and you have ${formatCoins(offer.have)}${saving ? ' to spend' : ''}.`,
      };
  }
}

// ==== The Treat yourself card on Today ====

/** The share of today's work done before the card shows: halfway. */
export const TREAT_CARD_SHARE = 0.5;
/** Rewards the card offers at once. */
export const TREAT_CARD_COUNT = 2;

/**
 * Whether any reward has been claimed in the logical day starting at
 * `todayStart`. A spend naming no reward (a reset, a withdrawn bounty) isn't a claim.
 */
export function claimedAnyToday(entries: readonly CoinEntry[], todayStart: Date): boolean {
  const since = todayStart.toISOString();
  return entries.some(e => e.kind === 'spend' && !!e.rewardId && e.at >= since);
}

/**
 * Whether the card shows: half of today's work done (`share`, read the way an
 * unlock reads it), nothing claimed yet today, and not put away for today.
 * Once something is claimed the card has done its job for the day.
 */
export function showTreatCard(input: {
  share: number;
  claimedToday: boolean;
  hiddenDayKey: string | null;
  todayKey: string;
}): boolean {
  return input.share >= TREAT_CARD_SHARE && !input.claimedToday && input.hiddenDayKey !== input.todayKey;
}

/**
 * The rewards the card offers: repeatable ones that can be claimed right now
 * (not waiting out a limit, and paid for by `fundsFor`), taken in the order
 * given, starting at a different one each day so the whole list comes round.
 * One-time and wish list rewards are left to the Rewards screen: they are
 * things to save for, not a treat for today.
 */
export function treatCardRewards<T extends Pick<Reward, 'id' | 'cost' | 'oneTime' | 'taskId' | 'claimEveryDays'>>(
  rewards: readonly T[],
  entries: readonly CoinEntry[],
  todayStart: Date,
  fundsFor: (reward: T) => number,
  count: number = TREAT_CARD_COUNT,
): T[] {
  const ready = rewards.filter(r => !r.oneTime && !r.taskId
    && claimWaitDays(r, entries, todayStart) === 0
    && canClaimReward(fundsFor(r), r.cost));
  if (ready.length <= count) return ready;
  const start = rotationDay(todayStart) % ready.length;
  return Array.from({ length: count }, (_, i) => ready[(start + i) % ready.length]);
}

/** A whole number that moves on by one each logical day. */
function rotationDay(todayStart: Date): number {
  return Math.abs(differenceInCalendarDays(todayStart, new Date(2000, 0, 1)));
}

// ==== The coin pill's quick list ====

/**
 * What the coin pill's sheet lists: every open reward the money covers, then
 * the ones waiting out a limit (shown dimmed with when they're back). One the
 * money doesn't cover yet stays on the Rewards screen, which says how far off
 * it is. `isOpen` is `rewardIsOpen` with its source task, so a claimed
 * one-time reward or a checked-off wish list item is gone here too.
 */
export function quickClaimRewards<T extends Pick<Reward, 'id' | 'cost' | 'claimEveryDays'>>(
  rewards: readonly T[],
  entries: readonly CoinEntry[],
  todayStart: Date,
  fundsFor: (reward: T) => number,
  isOpen: (reward: T) => boolean,
): { ready: T[]; resting: { reward: T; waitDays: number }[] } {
  const ready: T[] = [];
  const resting: { reward: T; waitDays: number }[] = [];
  for (const reward of rewards) {
    if (!isOpen(reward)) continue;
    const waitDays = claimWaitDays(reward, entries, todayStart);
    if (waitDays > 0) resting.push({ reward, waitDays });
    else if (canClaimReward(fundsFor(reward), reward.cost)) ready.push(reward);
  }
  return { ready, resting };
}
