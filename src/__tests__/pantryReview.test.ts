import {
  MAX_PANTRY_REVIEW_CARDS,
  PANTRY_REVIEW_QUIET_DAYS,
  buildPantryReviewDeck,
  describeLastPurchase,
  describePantryAdded,
  describePantryDoubt,
  describePantryReviewDone,
  describePantryListNotice,
  pantryAnswerAddsToList,
} from '../utils/pantryReview';
import { OUT_OF_IT_UNTIL } from '../utils/grocerySuggest';
import { groceryNameKey } from '../utils/groceryParse';
import type { GroceryItem, ItemProduct } from '../types';

/** A local wall-clock time as the ISO instant the app stores, so the suite reads the same in any zone. */
const localIso = (local: string) => new Date(local).toISOString();

// pantryReview reaches pantryCheckTasks for its grace constant, which reaches
// kitchenInventory and so dateUtils and the settings store (SQLite). Nothing
// here reads a setting — the same stub pantryCheckTasks.test.ts uses.
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => ({ dayResetTime: '00:00' }) },
}));

const NOW = new Date(localIso('2026-08-22T12:00'));

function daysAgo(n: number): string {
  return new Date(NOW.getTime() - n * 86_400_000).toISOString();
}

function daysFromNow(n: number): string {
  return daysAgo(-n);
}

let seq = 0;
function makeItem(overrides: Partial<GroceryItem> & { name: string }): GroceryItem {
  const name = overrides.name;
  return {
    nameFromScan: false,
    id: `id-${++seq}`,
    nameKey: groceryNameKey(name),
    preferredProductId: null,
    productStrict: false,
    aisle: 'Other',
    quantity: null,
    quantityFromRecipe: false,
    note: '',
    onList: false,
    checked: false,
    sortOrder: seq,
    // Three purchases across a year: a 122-day window, long enough that a case
    // can move lastPurchasedAt without the window shifting under it. Bought 70
    // days ago, so past the half of the window a guess needs to earn a card.
    purchaseCount: 3,
    lastAddedAt: null,
    lastPurchasedAt: daysAgo(70),
    purchaseIntervalDays: null,
    createdAt: daysAgo(366),
    onHandUntil: null,
    sourceRecipeId: null,
    sourceRecipeTitle: null,
    choiceGroup: null,
    isStaple: false,
    expiresAt: null,
    frozenAt: null,
    openedAt: null,
    runningLowAt: null,
    shelfLifeDays: null,
    useUpTask: null,
    pantryCheckDeclinedAt: null,
    pantryReviewedAt: null,
    usedUpCount: 0,
    spoiledCount: 0,
    lastSpoiledAt: null,
    varietyOfKey: null, nutrition: null, backfillDismissedFields: [],
    lastPriceMinor: null,
    lastPricedAt: null,
    lastPriceQuantity: null,
    priceHistory: [],
    ...overrides,
  };
}

function makeProduct(overrides: Partial<ItemProduct> & { itemId: string }): ItemProduct {
  return {
    id: `product-${++seq}`,
    brand: 'A brand',
    variant: null,
    note: '',
    rating: null,
    gtin: null,
    unavailableShopIds: [],
    onHandUntil: null,
    expiresAt: null,
    frozenAt: null,
    openedAt: null,
    ...overrides,
  } as ItemProduct;
}

const names = (deck: { cards: { item: GroceryItem }[] }) => deck.cards.map(c => c.item.name);

// ─── Who gets a card ─────────────────────────────────────────────────────────

describe('buildPantryReviewDeck', () => {
  it('cards a row the purchase reading still vouches for', () => {
    const deck = buildPantryReviewDeck([makeItem({ name: 'Flour' })], NOW);
    expect(names(deck)).toEqual(['Flour']);
    expect(deck.cards[0].doubt).toBe('guessed');
    expect(deck.cards[0].reason).toContain('bought');
  });

  it('leaves a fresh purchase alone until half its window has gone', () => {
    // Bought a few hours ago: the strongest evidence the app ever has.
    const hoursAgo = new Date(NOW.getTime() - 3 * 3_600_000).toISOString();
    const early = makeItem({ name: 'Flour', lastPurchasedAt: hoursAgo });
    expect(buildPantryReviewDeck([early], NOW).cards).toEqual([]);
    // 122-day window: 59 days is just under half, 62 just over.
    expect(buildPantryReviewDeck([makeItem({ name: 'Flour', lastPurchasedAt: daysAgo(59) })], NOW).cards).toEqual([]);
    expect(names(buildPantryReviewDeck([makeItem({ name: 'Flour', lastPurchasedAt: daysAgo(62) })], NOW))).toEqual(['Flour']);
  });

  it('still cards something the user said about, however recently it was bought', () => {
    const hoursAgo = new Date(NOW.getTime() - 3 * 3_600_000).toISOString();
    const deck = buildPantryReviewDeck([makeItem({ name: 'Jar', lastPurchasedAt: hoursAgo, runningLowAt: daysAgo(1) })], NOW);
    expect(deck.cards[0].doubt).toBe('asserted');
  });

  it('cards a row whose guess has lapsed inside the grace period', () => {
    // 130 days against a 122-day window: dropped out of the pantry eight days
    // ago, which is the one state change nobody can see happen.
    const deck = buildPantryReviewDeck([makeItem({ name: 'Flour', lastPurchasedAt: daysAgo(130) })], NOW);
    expect(deck.cards[0].doubt).toBe('lapsed');
    expect(deck.cards[0].reason).toBeNull();
    expect(deck.cards[0].lapsedDays).toBe(8);
  });

  it('drops a lapse too old to be worth asking about', () => {
    const deck = buildPantryReviewDeck([makeItem({ name: 'Flour', lastPurchasedAt: daysAgo(200) })], NOW);
    expect(deck.cards).toEqual([]);
  });

  it('never cards a staple', () => {
    // "Always have it" is a standing fact, and the deck's own left swipe
    // contradicts it.
    const deck = buildPantryReviewDeck([makeItem({ name: 'Salt', isStaple: true })], NOW);
    expect(deck.cards).toEqual([]);
  });

  it('never cards a row already marked out of it', () => {
    const deck = buildPantryReviewDeck(
      [makeItem({ name: 'Flour', onHandUntil: OUT_OF_IT_UNTIL })],
      NOW
    );
    expect(deck.cards).toEqual([]);
  });

  it('never cards a row only a box vouches for', () => {
    // The three answers write the item's own columns, so an item on hand solely
    // because one packet is frozen has no honest item-level answer — saying
    // "out of it" there would overwrite a box-level fact set deliberately.
    const item = makeItem({ name: 'Chicken', lastPurchasedAt: daysAgo(130) });
    const deck = buildPantryReviewDeck(
      [item],
      NOW,
      [makeProduct({ itemId: item.id, frozenAt: daysAgo(40) })]
    );
    expect(deck.cards).toEqual([]);
  });

  it('still cards a row whose own claim stands, boxes or not', () => {
    const item = makeItem({ name: 'Chicken' });
    const deck = buildPantryReviewDeck([item], NOW, [makeProduct({ itemId: item.id })]);
    expect(names(deck)).toEqual(['Chicken']);
  });

  it('never cards a row answered inside the quiet window', () => {
    // The bug this window exists for: "Still have it" renews onHandUntil,
    // which leaves the row asserted rather than absent — so a deck reopened
    // after a pass dealt the same cards straight back, with the answers as the
    // reason they qualified.
    const deck = buildPantryReviewDeck(
      [makeItem({
        name: 'Flour',
        onHandUntil: daysFromNow(100),
        pantryReviewedAt: daysAgo(PANTRY_REVIEW_QUIET_DAYS - 1),
      })],
      NOW
    );
    expect(deck.cards).toEqual([]);
  });

  it('cards it again once the answer has gone quiet', () => {
    const deck = buildPantryReviewDeck(
      [makeItem({
        name: 'Flour',
        onHandUntil: daysFromNow(100),
        pantryReviewedAt: daysAgo(PANTRY_REVIEW_QUIET_DAYS + 1),
      })],
      NOW
    );
    expect(names(deck)).toEqual(['Flour']);
  });

  it('keeps a "running low" answer quiet too, not just a renewed window', () => {
    // The other answer that leaves the row qualifying: runningLowAt is an
    // assertion, and asserted is a tier the deck cards.
    const deck = buildPantryReviewDeck(
      [makeItem({ name: 'Flour', runningLowAt: daysAgo(0), pantryReviewedAt: daysAgo(0) })],
      NOW
    );
    expect(deck.cards).toEqual([]);
  });

  it('cards a row whose stamp is unreadable', () => {
    // Generous on purpose: the worst a bad stamp costs is one card the user
    // has seen before, where the other reading loses the row for good.
    const deck = buildPantryReviewDeck([makeItem({ name: 'Flour', pantryReviewedAt: 'nonsense' })], NOW);
    expect(names(deck)).toEqual(['Flour']);
  });
});

// ─── The ordering, which is the whole point ──────────────────────────────────

describe('the doubt ladder', () => {
  it('deals lapsed rows, then guesses, then rows the user has spoken about', () => {
    const deck = buildPantryReviewDeck(
      [
        makeItem({ name: 'Told', onHandUntil: new Date(NOW.getTime() + 86_400_000).toISOString() }),
        makeItem({ name: 'Guessed' }),
        makeItem({ name: 'Lapsed', lastPurchasedAt: daysAgo(130) }),
      ],
      NOW
    );
    expect(names(deck)).toEqual(['Lapsed', 'Guessed', 'Told']);
  });

  it('reads running low, frozen and opened as things the user has said', () => {
    for (const field of ['runningLowAt', 'frozenAt', 'openedAt'] as const) {
      const deck = buildPantryReviewDeck([makeItem({ name: 'Jar', [field]: daysAgo(2) })], NOW);
      expect(deck.cards[0].doubt).toBe('asserted');
    }
  });

  it('reads a lapsed "Got it" as a guess rather than as something said', () => {
    // A stamp that has run out is an assertion that expired, not a live claim —
    // the reading onHandAssertion takes, and the reason it hands the question
    // back to the purchase guess.
    const deck = buildPantryReviewDeck([makeItem({ name: 'Flour', onHandUntil: daysAgo(3) })], NOW);
    expect(deck.cards[0].doubt).toBe('guessed');
  });

  it('asks about the freshest lapse first', () => {
    const deck = buildPantryReviewDeck(
      [
        makeItem({ name: 'Older', lastPurchasedAt: daysAgo(133) }),
        makeItem({ name: 'Fresher', lastPurchasedAt: daysAgo(124) }),
      ],
      NOW
    );
    expect(names(deck)).toEqual(['Fresher', 'Older']);
  });

  it('asks about the guess closest to running out first', () => {
    const deck = buildPantryReviewDeck(
      [
        makeItem({ name: 'Recent', lastPurchasedAt: daysAgo(65) }),
        makeItem({ name: 'Stale', lastPurchasedAt: daysAgo(100) }),
      ],
      NOW
    );
    expect(names(deck)).toEqual(['Stale', 'Recent']);
  });
});

// ─── The cap ─────────────────────────────────────────────────────────────────

describe('the cap', () => {
  it('holds the deck to one session and reports what it left out', () => {
    const items = Array.from({ length: MAX_PANTRY_REVIEW_CARDS + 4 }, (_, i) =>
      makeItem({ name: `Thing ${i}` })
    );
    const deck = buildPantryReviewDeck(items, NOW);
    expect(deck.cards).toHaveLength(MAX_PANTRY_REVIEW_CARDS);
    expect(deck.omitted).toBe(4);
  });

  it('spends the cap on the doubtful end', () => {
    const items = [
      ...Array.from({ length: MAX_PANTRY_REVIEW_CARDS }, (_, i) => makeItem({ name: `Guess ${i}` })),
      makeItem({ name: 'Lapsed', lastPurchasedAt: daysAgo(130) }),
    ];
    const deck = buildPantryReviewDeck(items, NOW);
    expect(names(deck)[0]).toBe('Lapsed');
    expect(deck.omitted).toBe(1);
  });

  it('reports nothing omitted when the deck fits', () => {
    expect(buildPantryReviewDeck([makeItem({ name: 'Flour' })], NOW).omitted).toBe(0);
  });
});

// ─── Copy ────────────────────────────────────────────────────────────────────

describe('describePantryDoubt', () => {
  it('names the lapse in days', () => {
    const deck = buildPantryReviewDeck([makeItem({ name: 'Flour', lastPurchasedAt: daysAgo(130) })], NOW);
    expect(describePantryDoubt(deck.cards[0])).toBe('Usually gone 8 days ago');
  });

  it('has a word for today and yesterday', () => {
    expect(describePantryDoubt({ doubt: 'lapsed', lapsedDays: 0 } as never)).toBe('Usually gone by now');
    expect(describePantryDoubt({ doubt: 'lapsed', lapsedDays: 1 } as never)).toBe('Usually gone by yesterday');
  });

  it('says nothing on a card whose own reason line already says how sure the app is', () => {
    const deck = buildPantryReviewDeck([makeItem({ name: 'Flour' })], NOW);
    expect(describePantryDoubt(deck.cards[0])).toBeNull();
  });
});

describe('describeLastPurchase', () => {
  it('dates the purchase in the same shape the reading itself uses', () => {
    expect(describeLastPurchase({ lastPurchasedAt: localIso('2026-08-12T09:00') })).toBe('Last bought Aug 12');
  });

  it('is null for a row never bought, and for an unparseable stamp', () => {
    expect(describeLastPurchase({ lastPurchasedAt: null })).toBeNull();
    expect(describeLastPurchase({ lastPurchasedAt: 'not a date' })).toBeNull();
  });
});

describe('describePantryReviewDone', () => {
  it('counts what was answered', () => {
    expect(describePantryReviewDone(1, 0, 0)).toBe('Checked 1 thing.');
    expect(describePantryReviewDone(7, 0, 0)).toBe('Checked 7 things.');
  });

  it('names the cap leftovers rather than reading as a whole cupboard covered', () => {
    expect(describePantryReviewDone(20, 0, 4)).toBe('Checked 20 things. 4 more to go through next time.');
  });

  it('has an answer for a session nobody answered', () => {
    expect(describePantryReviewDone(0, 0, 0)).toBe('Nothing checked.');
  });

  it('names what was skipped rather than folding it into what was answered', () => {
    expect(describePantryReviewDone(5, 1, 0)).toBe('Checked 5 things, 1 skipped.');
    expect(describePantryReviewDone(5, 3, 0)).toBe('Checked 5 things, 3 skipped.');
  });

  it('names a session that was all skips', () => {
    expect(describePantryReviewDone(0, 4, 0)).toBe('Nothing checked, 4 skipped.');
  });

  it('combines a skip count with the cap leftovers', () => {
    expect(describePantryReviewDone(15, 5, 4)).toBe('Checked 15 things, 5 skipped. 4 more to go through next time.');
  });
});

describe('the past use-by tier', () => {
  // 2026-08-22 minus n days, as the YYYY-MM-DD day key the catalog stores.
  const dayKeyAgo = (n: number) => {
    const d = new Date(NOW.getTime() - n * 86_400_000);
    const pad = (v: number) => String(v).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const onHand = { onHandUntil: daysFromNow(10) };

  it('puts a long-expired row on hand ahead of every other card', () => {
    const bread = makeItem({ name: 'Bread', ...onHand, expiresAt: dayKeyAgo(27) });
    const lapsed = makeItem({ name: 'Rice', lastPurchasedAt: daysAgo(130) });
    const deck = buildPantryReviewDeck([lapsed, bread], NOW);
    expect(deck.cards.map(c => c.item.name)).toEqual(['Bread', 'Rice']);
    expect(deck.cards[0].doubt).toBe('pastUseBy');
    expect(deck.cards[0].daysPastUseBy).toBe(27);
  });

  it('orders the longest overdue first', () => {
    const a = makeItem({ name: 'A', ...onHand, expiresAt: dayKeyAgo(10) });
    const b = makeItem({ name: 'B', ...onHand, expiresAt: dayKeyAgo(30) });
    expect(buildPantryReviewDeck([a, b], NOW).cards.map(c => c.item.name)).toEqual(['B', 'A']);
  });

  it('leaves a row a few days past its date alone', () => {
    const milk = makeItem({ name: 'Milk', ...onHand, expiresAt: dayKeyAgo(7) });
    expect(buildPantryReviewDeck([milk], NOW).cards.map(c => c.doubt)).not.toContain('pastUseBy');
  });

  it('ignores a frozen row, whose old date is suspended', () => {
    const peas = makeItem({ name: 'Peas', ...onHand, expiresAt: dayKeyAgo(40), frozenAt: daysAgo(30) });
    expect(buildPantryReviewDeck([peas], NOW).cards.map(c => c.doubt)).not.toContain('pastUseBy');
  });

  it('skips a row marked out of it, and one answered within the quiet window', () => {
    const out = makeItem({ name: 'Out', expiresAt: dayKeyAgo(30), onHandUntil: OUT_OF_IT_UNTIL });
    const answered = makeItem({ name: 'Said', ...onHand, expiresAt: dayKeyAgo(30), pantryReviewedAt: daysAgo(1) });
    expect(buildPantryReviewDeck([out, answered], NOW).cards).toEqual([]);
  });

  it('names the pill in days past its use-by date', () => {
    const bread = makeItem({ name: 'Bread', ...onHand, expiresAt: dayKeyAgo(27) });
    expect(describePantryDoubt(buildPantryReviewDeck([bread], NOW).cards[0])).toBe('27 days past its use-by date');
  });
});

describe('pantryAnswerAddsToList', () => {
  it('adds for out and low only', () => {
    expect(pantryAnswerAddsToList('out')).toBe(true);
    expect(pantryAnswerAddsToList('low')).toBe(true);
    expect(pantryAnswerAddsToList('have')).toBe(false);
    expect(pantryAnswerAddsToList('new')).toBe(false);
  });
});

describe('describePantryListNotice', () => {
  const base = { name: 'Basmati rice', answer: 'low' as const, added: true, takenOff: false };

  it('says it was added, and keeps the answer as the detail', () => {
    expect(describePantryListNotice(base)).toEqual({ title: 'Basmati rice added to the list', detail: 'Running low' });
    expect(describePantryListNotice({ ...base, answer: 'out' }).detail).toBe('Out of it');
  });

  it('says the row was already there instead of claiming an add', () => {
    expect(describePantryListNotice({ ...base, added: false })).toEqual({
      title: 'Basmati rice is already on the list',
      detail: 'Running low',
    });
  });

  it('says it was taken off and that the answer still stands', () => {
    expect(describePantryListNotice({ ...base, answer: 'out', takenOff: true })).toEqual({
      title: 'Basmati rice taken off the list',
      detail: 'Still marked out of it',
    });
  });
});

describe('describePantryAdded', () => {
  it('dates when the row was added', () => {
    expect(describePantryAdded({ createdAt: localIso('2026-11-12T09:00') })).toBe('Added Nov 12');
  });

  it('is null for an unparseable stamp', () => {
    expect(describePantryAdded({ createdAt: 'nope' })).toBeNull();
  });
});
