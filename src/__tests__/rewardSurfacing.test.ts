import {
  MAX_FOOD_WORDS,
  MAX_FOOD_WORD_LENGTH,
  claimedAnyToday,
  cleanFoodWords,
  foodClaimOffer,
  foodClaimText,
  foodWordMatches,
  foodWordsInputText,
  foodWordsListProblem,
  foodWordsProblem,
  parseFoodWordsInput,
  quickClaimRewards,
  rewardForFood,
  rewardForFoods,
  showTreatCard,
  treatCardRewards,
} from '../utils/rewardSurfacing';
import type { CoinEntry, Reward } from '../types';

const DAY = new Date(2026, 11, 19, 4, 0, 0);

const reward = (over: Partial<Reward> = {}): Reward => ({
  id: 'dessert', title: 'A dessert', cost: 110, createdAt: '2026-01-01T00:00:00.000Z',
  linkUrl: null, note: null, oneTime: false, taskId: null, priceMinor: null, taxable: false, guardsTaskId: null,
  claimEveryDays: null, glyph: null, foodWords: [],
  ...over,
});

const spend = (rewardId: string | null, at: Date, over: Partial<CoinEntry> = {}): CoinEntry => ({
  id: `s-${rewardId}-${at.getTime()}`, kind: 'spend', amount: 110, at: at.toISOString(), taskId: null, rewardId, label: 'x', ...over,
}) as CoinEntry;

describe('cleanFoodWords', () => {
  it('trims, lowercases and drops blanks and repeats, keeping the order', () => {
    expect(cleanFoodWords(['  Brownie ', 'cookie', '', 'BROWNIE', 'ice   cream'], reward())).toEqual(['brownie', 'cookie', 'ice cream']);
  });

  it('treats a word with accents folded as a repeat', () => {
    expect(cleanFoodWords(['crème brûlée', 'creme brulee'], reward())).toEqual(['crème brûlée']);
  });

  it('keeps none on a one-time or wish list reward', () => {
    expect(cleanFoodWords(['brownie'], reward({ oneTime: true }))).toEqual([]);
    expect(cleanFoodWords(['brownie'], reward({ taskId: 'item' }))).toEqual([]);
  });

  it('keeps at most the limit', () => {
    const many = Array.from({ length: MAX_FOOD_WORDS + 5 }, (_, i) => `word${i}`);
    expect(cleanFoodWords(many, reward())).toHaveLength(MAX_FOOD_WORDS);
  });

  it('reads null as none', () => {
    expect(cleanFoodWords(null, reward())).toEqual([]);
  });
});

describe('the form field for food words', () => {
  it('splits on commas and new lines and drops blanks', () => {
    expect(parseFoodWordsInput('brownie, ice cream,\ncookie,, ')).toEqual(['brownie', 'ice cream', 'cookie']);
    expect(parseFoodWordsInput('')).toEqual([]);
  });

  it('fills from saved words in a form that splits back the same', () => {
    const words = ['brownie', 'ice cream'];
    expect(parseFoodWordsInput(foodWordsInputText(words))).toEqual(words);
  });

  it('says nothing when the words can all be kept', () => {
    expect(foodWordsProblem('brownie, cookie', [{ title: 'Gaming', foodWords: [] }])).toBeNull();
  });

  it('refuses a word too long to keep, rather than cutting it', () => {
    expect(foodWordsProblem('x'.repeat(MAX_FOOD_WORD_LENGTH + 1), [])).toMatch(/too long/);
    expect(foodWordsProblem('x'.repeat(MAX_FOOD_WORD_LENGTH), [])).toBeNull();
  });

  it('refuses more words than a reward keeps, counting repeats once', () => {
    const many = Array.from({ length: MAX_FOOD_WORDS + 1 }, (_, i) => `food${i}`).join(', ');
    expect(foodWordsProblem(many, [])).toMatch(/Too many words/);
    const repeats = Array.from({ length: MAX_FOOD_WORDS + 5 }, () => 'Brownie').join(', ');
    expect(foodWordsProblem(repeats, [])).toBeNull();
  });

  it('refuses a word holding a comma, which the form would split in two', () => {
    expect(foodWordsListProblem(['cookies, cream'], [])).toMatch(/comma/);
    expect(foodWordsListProblem(['cookies and cream'], [])).toBeNull();
  });

  it('names the reward that already has a word, since only the first would be asked about', () => {
    expect(foodWordsProblem('Brownie', [{ title: 'A treat', foodWords: ['brownie'] }]))
      .toBe('“brownie” is already on A treat. Each word can ask about one reward.');
    expect(foodWordsProblem('Brownies', [{ title: 'A treat', foodWords: ['brownie'] }])).toMatch(/already on A treat/);
    // A phrase holding another reward's word is its own word.
    expect(foodWordsProblem('ice cream', [{ title: 'Coffee', foodWords: ['cream'] }])).toBeNull();
  });
});

describe('foodWordMatches', () => {
  it('matches a whole word, plural or not, case aside', () => {
    expect(foodWordMatches('brownie', 'Brownie')).toBe(true);
    expect(foodWordMatches('brownie', 'Fudge brownies, homemade')).toBe(true);
    expect(foodWordMatches('cookie', 'Chocolate chip cookies')).toBe(true);
    expect(foodWordMatches('peach', 'Peaches')).toBe(true);
  });

  it('does not match inside another word', () => {
    expect(foodWordMatches('pie', 'Pierogi')).toBe(false);
    expect(foodWordMatches('pie', 'Sweet pepper')).toBe(false);
  });

  it('matches a phrase across punctuation', () => {
    expect(foodWordMatches('ice cream', 'ice cream bars, yasso')).toBe(true);
    expect(foodWordMatches('ice cream', 'Ice-cream sandwich')).toBe(true);
    expect(foodWordMatches('ice cream', 'Iced tea, cream')).toBe(false);
  });

  it('folds accents on both sides', () => {
    expect(foodWordMatches('creme brulee', 'Crème brûlée')).toBe(true);
  });

  it('never matches an empty word', () => {
    expect(foodWordMatches('  ', 'Brownie')).toBe(false);
  });
});

describe('rewardForFoods', () => {
  it('asks about the first food of a meal that names a reward, not only the last', () => {
    const treat = { foodWords: ['brownie'], oneTime: false, taskId: null };
    expect(rewardForFoods([treat], ['Oatmeal', 'Brownie', 'Black coffee'])).toEqual({ reward: treat, foodName: 'Brownie' });
    expect(rewardForFoods([treat], ['Black coffee'])).toBeNull();
  });
});

describe('rewardForFood', () => {
  const dessert = reward({ foodWords: ['brownie', 'cake'] });
  const coffee = reward({ id: 'coffee', title: 'A fancy coffee', cost: 160, foodWords: ['latte'] });

  it('finds the first reward whose words name the food', () => {
    expect(rewardForFood([dessert, coffee], 'Brownie')).toBe(dessert);
    expect(rewardForFood([dessert, coffee], 'Oat milk latte')).toBe(coffee);
  });

  it('finds none for a food nothing names, or a blank name', () => {
    expect(rewardForFood([dessert, coffee], 'Frijoles de la olla')).toBeNull();
    expect(rewardForFood([dessert], '  ')).toBeNull();
  });

  it('skips a one-time or wish list reward that still carries words', () => {
    expect(rewardForFood([reward({ oneTime: true, foodWords: ['brownie'] })], 'Brownie')).toBeNull();
    expect(rewardForFood([reward({ taskId: 'item', foodWords: ['brownie'] })], 'Brownie')).toBeNull();
  });
});

describe('foodClaimOffer', () => {
  it('offers the claim when the money covers it, saying what is left', () => {
    expect(foodClaimOffer(reward(), [], DAY, 3215)).toEqual({ kind: 'claim', left: 3105 });
  });

  it('says it is resting while the claim limit runs', () => {
    const yesterday = new Date(2026, 11, 18, 20, 0, 0);
    const offer = foodClaimOffer(reward({ claimEveryDays: 2 }), [spend('dessert', yesterday)], DAY, 3215);
    expect(offer).toEqual({ kind: 'resting', waitDays: 1, lastClaimed: yesterday.toISOString() });
  });

  it('says the money is short, never below zero', () => {
    expect(foodClaimOffer(reward(), [], DAY, 40)).toEqual({ kind: 'short', have: 40 });
    expect(foodClaimOffer(reward(), [], DAY, -12)).toEqual({ kind: 'short', have: 0 });
  });

  it('puts the limit before the money', () => {
    const yesterday = new Date(2026, 11, 18, 20, 0, 0);
    expect(foodClaimOffer(reward({ claimEveryDays: 2 }), [spend('dessert', yesterday)], DAY, 0).kind).toBe('resting');
  });
});

describe('foodClaimText', () => {
  it('words each kind', () => {
    expect(foodClaimText({ kind: 'claim', left: 3105 }, 'A dessert', 'Brownie', 110, DAY, false)).toEqual({
      title: 'Claim A dessert?',
      body: 'You logged Brownie. It costs 110 coins, which leaves you 3105 coins.',
    });
    expect(foodClaimText({ kind: 'claim', left: 50 }, 'A dessert', 'Brownie', 110, DAY, true).body).toBe(
      'You logged Brownie. It costs 110 coins, which leaves you 50 coins to spend.',
    );
    const yesterday = new Date(2026, 11, 18, 20, 0, 0).toISOString();
    expect(foodClaimText({ kind: 'resting', waitDays: 1, lastClaimed: yesterday }, 'A dessert', 'Brownie', 110, DAY, false)).toEqual({
      title: 'A dessert isn’t available yet',
      body: 'Claimed yesterday. Available again tomorrow.',
    });
    expect(foodClaimText({ kind: 'short', have: 40 }, 'A dessert', 'Brownie', 110, DAY, false)).toEqual({
      title: 'Not enough coins for A dessert',
      body: 'It costs 110 coins and you have 40 coins.',
    });
  });
});

describe('claimedAnyToday', () => {
  it('counts a claim since the day started, not one before it', () => {
    expect(claimedAnyToday([spend('dessert', new Date(2026, 11, 19, 9))], DAY)).toBe(true);
    expect(claimedAnyToday([spend('dessert', new Date(2026, 11, 19, 2))], DAY)).toBe(false);
  });

  it('ignores a spend that names no reward', () => {
    expect(claimedAnyToday([spend(null, new Date(2026, 11, 19, 9))], DAY)).toBe(false);
  });
});

describe('showTreatCard', () => {
  const base = { share: 0.6, claimedToday: false, hiddenDayKey: null, todayKey: '2026-12-19' };
  it('shows from half of the day done', () => {
    expect(showTreatCard(base)).toBe(true);
    expect(showTreatCard({ ...base, share: 0.5 })).toBe(true);
    expect(showTreatCard({ ...base, share: 0.49 })).toBe(false);
  });

  it('stays away once something is claimed today, or for a day it was put away', () => {
    expect(showTreatCard({ ...base, claimedToday: true })).toBe(false);
    expect(showTreatCard({ ...base, hiddenDayKey: '2026-12-19' })).toBe(false);
    expect(showTreatCard({ ...base, hiddenDayKey: '2026-12-18' })).toBe(true);
  });
});

describe('treatCardRewards', () => {
  const rewards = [
    reward({ id: 'a', cost: 100 }),
    reward({ id: 'b', cost: 110 }),
    reward({ id: 'c', cost: 160 }),
    reward({ id: 'd', cost: 5000 }),
    reward({ id: 'wish', cost: 50, oneTime: true }),
    reward({ id: 'item', cost: 50, taskId: 't' }),
    reward({ id: 'resting', cost: 50, claimEveryDays: 7 }),
  ];
  const entries = [spend('resting', new Date(2026, 11, 17, 12))];
  const funds = () => 3215;

  it('offers repeatable rewards the money covers that are not resting', () => {
    const ids = (day: Date) => treatCardRewards(rewards, entries, day, funds, 10).map(r => r.id);
    expect(ids(DAY).sort()).toEqual(['a', 'b', 'c']);
  });

  it('offers two, starting somewhere new the next day', () => {
    const today = treatCardRewards(rewards, entries, DAY, funds).map(r => r.id);
    const tomorrow = treatCardRewards(rewards, entries, new Date(2026, 11, 20, 4), funds).map(r => r.id);
    expect(today).toHaveLength(2);
    expect(tomorrow).toHaveLength(2);
    expect(tomorrow[0]).toBe(today[1]);
  });

  it('reads the money per reward', () => {
    expect(treatCardRewards([reward({ id: 'a', cost: 100 })], [], DAY, () => 99)).toEqual([]);
  });
});

describe('quickClaimRewards', () => {
  it('lists the covered ones, then the resting ones, leaving out closed and unaffordable', () => {
    const rewards = [
      reward({ id: 'a', cost: 100 }),
      reward({ id: 'pricey', cost: 9000 }),
      reward({ id: 'gone', cost: 50, oneTime: true }),
      reward({ id: 'resting', cost: 50, claimEveryDays: 7 }),
    ];
    const entries = [spend('resting', new Date(2026, 11, 17, 12))];
    const out = quickClaimRewards(rewards, entries, DAY, () => 3215, r => r.id !== 'gone');
    expect(out.ready.map(r => r.id)).toEqual(['a']);
    expect(out.resting.map(r => [r.reward.id, r.waitDays])).toEqual([['resting', 5]]);
  });
});
