import {
  rankGrocerySuggestions,
  rankedCatalogItems,
  buyAgainItems,
  buildGrocerySections,
  buildGroceryRecipeSections,
  catalogPruneCandidates,
  estimatedPurchaseCadenceDays,
  probablyHaveReason,
  correctableHaveReason,
  isRunningLow,
  runningLowLapsedDays,
  defaultOnHandUntil,
  pantryGuessLapsedDays,
  OUT_OF_IT_UNTIL,
  isStapleOnHand,
  pantryEntries,
  productHaveReason,
  onHandNameKeys,
  outlivesItemOutOfIt,
} from '../utils/grocerySuggest';
import { groceryNameKey } from '../utils/groceryParse';
import {
  FROZEN_REASON,
  PORTION_PRODUCT_KEY,
  RUNNING_LOW_REASON,
  THAWED_PORTION_REASON,
  type GroceryItem,
  type ItemProduct,
} from '../types';

/** A local wall-clock time as the ISO instant the app stores, so the suite reads the same in any zone. */
const localIso = (local: string) => new Date(local).toISOString();

const NOW = new Date(localIso('2026-08-07T12:00'));
/** No item carries a product, sub, shop link or alias — see linkCounts. */
const NO_LINKS: ReadonlyMap<string, number> = new Map<string, number>();

function daysAgo(n: number): string {
  return new Date(NOW.getTime() - n * 86_400_000).toISOString();
}

let seq = 0;
function makeProduct(overrides: Partial<ItemProduct> & { itemId: string }): ItemProduct {
  return {
    id: `p-${++seq}`,
    brand: null,
    variant: null,
    productKey: `k-${seq}`,
    rating: null,
    nutrition: null,
    note: '',
    purchaseCount: 0,
    lastPurchasedAt: null,
    gtin: null,
    onHandUntil: null,
    expiresAt: null,
    frozenAt: null,
    openedAt: null,
    isPortion: false,
    createdAt: daysAgo(120),
    ...overrides,
  };
}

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
    purchaseCount: 0,
    lastAddedAt: null,
    lastPurchasedAt: null,
    purchaseIntervalDays: null,
    createdAt: daysAgo(365),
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
    lastPriceQuantity: null, priceHistory: [],
    ...overrides,
  };
}

// ─── rankGrocerySuggestions ──────────────────────────────────────────────────

describe('rankGrocerySuggestions', () => {
  it('returns nothing for an empty query', () => {
    const items = [makeItem({ name: 'Milk' })];
    expect(rankGrocerySuggestions('', items, NOW)).toEqual([]);
    expect(rankGrocerySuggestions('   ', items, NOW)).toEqual([]);
  });

  it('does not match everything on a bare "s"', () => {
    // The plural stem of "s" is the empty string, which every name starts
    // with — so this used to offer the whole catalog, ranked by familiarity.
    const items = [
      makeItem({ name: 'Bread', purchaseCount: 20, lastPurchasedAt: daysAgo(1) }),
      makeItem({ name: 'Spinach', purchaseCount: 1, lastPurchasedAt: daysAgo(40) }),
    ];
    expect(rankGrocerySuggestions('s', items, NOW).map(s => s.item.name)).toEqual(['Spinach']);
  });

  it('offers an item for another name it lists, saying which name matched', () => {
    const dashima = makeItem({ name: 'Dashima', otherNames: ['Kombu'] });
    const [hit] = rankGrocerySuggestions('komb', [dashima, makeItem({ name: 'Salt' })], NOW);
    expect(hit.item).toBe(dashima);
    expect(hit.matchedName).toBe('Kombu');
  });

  it('says nothing about another name when the item’s own name matched', () => {
    const ginger = makeItem({ name: 'Ginger root', otherNames: ['ginger'] });
    const [hit] = rankGrocerySuggestions('ginger', [ginger], NOW);
    expect(hit.item).toBe(ginger);
    expect(hit.matchedName).toBeNull();
  });

  it('ranks the item with the name above an item that only lists it as another name', () => {
    const real = makeItem({ name: 'Scallions' });
    const other = makeItem({ name: 'Green onions', otherNames: ['scallion greens'] });
    expect(rankGrocerySuggestions('scallion', [other, real], NOW).map(s => s.item.name))
      .toEqual(['Scallions', 'Green onions']);
  });

  it('ignores another name two items both claim, or one that is some item’s own name', () => {
    const a = makeItem({ name: 'Dashima', otherNames: ['Kombu', 'Salt'] });
    const b = makeItem({ name: 'Sea vegetable', otherNames: ['Kombu'] });
    const salt = makeItem({ name: 'Salt' });
    expect(rankGrocerySuggestions('komb', [a, b, salt], NOW)).toEqual([]);
    expect(rankGrocerySuggestions('salt', [a, b, salt], NOW).map(s => s.item.name)).toEqual(['Salt']);
  });

  it('still tolerates a plural query past one character', () => {
    const items = [makeItem({ name: 'Banana' })];
    expect(rankGrocerySuggestions('bananas', items, NOW).map(s => s.item.name)).toEqual(['Banana']);
  });

  it('only reads a plural off a whole word, never the middle of one', () => {
    const items = [
      makeItem({ name: 'Peanut butter', purchaseCount: 20, lastPurchasedAt: daysAgo(1) }),
      makeItem({ name: 'Pears' }),
      makeItem({ name: 'Eggplant' }),
      makeItem({ name: 'Nutmeg' }),
      makeItem({ name: 'Pea shoots' }),
    ];
    expect(rankGrocerySuggestions('peas', items, NOW).map(s => s.item.name)).toEqual(['Pea shoots']);
    expect(rankGrocerySuggestions('eggs', items, NOW)).toEqual([]);
    expect(rankGrocerySuggestions('nuts', items, NOW)).toEqual([]);
  });

  it('finds a two-word name typed in the other order', () => {
    const items = [makeItem({ name: 'Peanut butter' })];
    expect(rankGrocerySuggestions('butter peanut', items, NOW).map(s => s.item.name))
      .toEqual(['Peanut butter']);
  });

  it('puts each word of an out-of-order query through the same rungs', () => {
    // "creams" reaches "Cream cheese" on the plural rung, exactly as it would
    // have as a query on its own.
    const items = [makeItem({ name: 'Cream cheese' })];
    expect(rankGrocerySuggestions('cheese creams', items, NOW).map(s => s.item.name))
      .toEqual(['Cream cheese']);
  });

  it('still requires every word of an out-of-order query to land', () => {
    const items = [makeItem({ name: 'Peanut butter' })];
    expect(rankGrocerySuggestions('butter anchovy', items, NOW)).toEqual([]);
  });

  it('ranks a contiguous match above the same words found apart', () => {
    const items = [
      makeItem({ name: 'Peanut butter', purchaseCount: 5, lastPurchasedAt: daysAgo(1) }),
      makeItem({ name: 'Butter beans with peanut', purchaseCount: 5, lastPurchasedAt: daysAgo(1) }),
    ];
    expect(rankGrocerySuggestions('peanut butter', items, NOW).map(s => s.item.name))
      .toEqual(['Peanut butter', 'Butter beans with peanut']);
  });

  it('prefers a prefix match over a substring one', () => {
    const items = [
      makeItem({ name: 'Buttermilk', purchaseCount: 5, lastPurchasedAt: daysAgo(1) }),
      makeItem({ name: 'Milk', purchaseCount: 5, lastPurchasedAt: daysAgo(1) }),
    ];
    expect(rankGrocerySuggestions('mil', items, NOW)[0].item.name).toBe('Milk');
  });

  it('prefers the frequently bought at equal recency', () => {
    const items = [
      makeItem({ name: 'Mustard', purchaseCount: 1, lastPurchasedAt: daysAgo(3) }),
      makeItem({ name: 'Muesli', purchaseCount: 20, lastPurchasedAt: daysAgo(3) }),
    ];
    expect(rankGrocerySuggestions('mu', items, NOW)[0].item.name).toBe('Muesli');
  });

  it('prefers the recently bought at equal frequency', () => {
    const items = [
      makeItem({ name: 'Mustard', purchaseCount: 4, lastPurchasedAt: daysAgo(200) }),
      makeItem({ name: 'Muesli', purchaseCount: 4, lastPurchasedAt: daysAgo(2) }),
    ];
    expect(rankGrocerySuggestions('mu', items, NOW)[0].item.name).toBe('Muesli');
  });

  it('lets frequency beat a weaker match once the gap is big enough', () => {
    // The mustard bought once in March must not outrank the milk bought weekly.
    const items = [
      makeItem({ name: 'Mustard', purchaseCount: 1, lastPurchasedAt: daysAgo(150) }),
      makeItem({ name: 'Whole milk', purchaseCount: 40, lastPurchasedAt: daysAgo(2) }),
    ];
    const ranked = rankGrocerySuggestions('m', items, NOW);
    expect(ranked[0].item.name).toBe('Whole milk');
  });

  it('tolerates a plural in the query, where a wrong guess only costs a keystroke', () => {
    const items = [makeItem({ name: 'Banana', purchaseCount: 3 })];
    expect(rankGrocerySuggestions('bananas', items, NOW)).toHaveLength(1);
  });

  it('flags items already on the list rather than hiding them', () => {
    const items = [makeItem({ name: 'Milk', onList: true })];
    const ranked = rankGrocerySuggestions('milk', items, NOW);
    expect(ranked).toHaveLength(1);
    expect(ranked[0].onList).toBe(true);
  });

  it('respects the limit', () => {
    const items = Array.from({ length: 20 }, (_, i) => makeItem({ name: `Milk ${i}` }));
    expect(rankGrocerySuggestions('milk', items, NOW, 3)).toHaveLength(3);
  });

  it('drops non-matches', () => {
    const items = [makeItem({ name: 'Bread' })];
    expect(rankGrocerySuggestions('milk', items, NOW)).toEqual([]);
  });
});

// ─── rankedCatalogItems ────────────────────────────────────────────────────

describe('rankedCatalogItems', () => {
  it('never offers something already on the list', () => {
    const items = [
      makeItem({ name: 'Milk', onList: true, purchaseCount: 30 }),
      makeItem({ name: 'Bread', purchaseCount: 1 }),
    ];
    expect(rankedCatalogItems(items, NOW).map(i => i.name)).toEqual(['Bread']);
  });

  it('ranks staples ahead of one-offs', () => {
    const items = [
      makeItem({ name: 'Anchovy paste', purchaseCount: 1, lastPurchasedAt: daysAgo(120) }),
      makeItem({ name: 'Milk', purchaseCount: 30, lastPurchasedAt: daysAgo(4) }),
    ];
    expect(rankedCatalogItems(items, NOW)[0].name).toBe('Milk');
  });
});

describe('buyAgainItems', () => {
  it('offers only what has been bought, staples first, and nothing on the list', () => {
    const items = [
      makeItem({ name: 'Saffron', purchaseCount: 0 }),
      makeItem({ name: 'Eggs', purchaseCount: 12, lastPurchasedAt: daysAgo(3) }),
      makeItem({ name: 'Milk', onList: true, purchaseCount: 30 }),
      makeItem({ name: 'Capers', purchaseCount: 1, lastPurchasedAt: daysAgo(90) }),
    ];
    expect(buyAgainItems(items, NOW).map(i => i.name)).toEqual(['Eggs', 'Capers']);
  });
});

// ─── buildGrocerySections ────────────────────────────────────────────────────

describe('buildGrocerySections', () => {
  const order = ['Produce', 'Dairy & Eggs', 'Other'];

  it('ignores anything not on the list', () => {
    const items = [makeItem({ name: 'Milk', aisle: 'Dairy & Eggs', onList: false })];
    const { sections, remaining } = buildGrocerySections(items, order);
    expect(sections).toEqual([]);
    expect(remaining).toBe(0);
  });

  it('groups into aisles in walk order and drops the empty ones', () => {
    const items = [
      makeItem({ name: 'Milk', aisle: 'Dairy & Eggs', onList: true }),
      makeItem({ name: 'Apples', aisle: 'Produce', onList: true }),
    ];
    const { sections } = buildGrocerySections(items, order);
    expect(sections.map(s => s.aisle)).toEqual(['Produce', 'Dairy & Eggs']);
  });

  it('still renders an aisle the order has never heard of', () => {
    // Dropping it would make its items invisible rather than merely misplaced.
    const items = [makeItem({ name: 'Steak', aisle: 'Butcher', onList: true })];
    const { sections } = buildGrocerySections(items, order);
    expect(sections.map(s => s.aisle)).toEqual(['Butcher']);
  });

  it('keeps a just-checked row in its own aisle while the hold is live', () => {
    const milk = makeItem({ name: 'Milk', aisle: 'Dairy & Eggs', onList: true, checked: true });
    const { sections, inCart } = buildGrocerySections([milk], order, [milk.id]);
    expect(sections[0].data.map(i => i.name)).toEqual(['Milk']);
    expect(inCart).toEqual([]);
  });

  it('sinks it into the cart once the hold clears', () => {
    const milk = makeItem({ name: 'Milk', aisle: 'Dairy & Eggs', onList: true, checked: true });
    const { sections, inCart } = buildGrocerySections([milk], order, []);
    expect(sections).toEqual([]);
    expect(inCart.map(i => i.name)).toEqual(['Milk']);
  });

  it('counts only what is still to buy', () => {
    const items = [
      makeItem({ name: 'Milk', aisle: 'Dairy & Eggs', onList: true, checked: true }),
      makeItem({ name: 'Apples', aisle: 'Produce', onList: true }),
      makeItem({ name: 'Bread', aisle: 'Other', onList: false }),
    ];
    expect(buildGrocerySections(items, order).remaining).toBe(1);
  });

  it('orders rows within an aisle by sortOrder', () => {
    const items = [
      makeItem({ name: 'Zucchini', aisle: 'Produce', onList: true, sortOrder: 9 }),
      makeItem({ name: 'Apples', aisle: 'Produce', onList: true, sortOrder: 2 }),
    ];
    const { sections } = buildGrocerySections(items, order);
    expect(sections[0].data.map(i => i.name)).toEqual(['Apples', 'Zucchini']);
  });
});

// ─── buildGroceryRecipeSections ──────────────────────────────────────────────

describe('buildGroceryRecipeSections', () => {
  it('ignores anything not on the list', () => {
    const items = [makeItem({ name: 'Milk', sourceRecipeId: 'r1', sourceRecipeTitle: 'Chili', onList: false })];
    const { sections, remaining } = buildGroceryRecipeSections(items);
    expect(sections).toEqual([]);
    expect(remaining).toBe(0);
  });

  it('groups by recipe, sorted by title', () => {
    const items = [
      makeItem({ name: 'Chicken', sourceRecipeId: 'r2', sourceRecipeTitle: 'Stir-fry', onList: true }),
      makeItem({ name: 'Beans', sourceRecipeId: 'r1', sourceRecipeTitle: 'Chili', onList: true }),
    ];
    const { sections } = buildGroceryRecipeSections(items);
    expect(sections.map(s => s.recipeTitle)).toEqual(['Chili', 'Stir-fry']);
    expect(sections.map(s => s.recipeId)).toEqual(['r1', 'r2']);
  });

  it('sinks unattributed items into "No recipe", always last', () => {
    const items = [
      makeItem({ name: 'Paper towels', sourceRecipeId: null, sourceRecipeTitle: null, onList: true }),
      makeItem({ name: 'Beans', sourceRecipeId: 'r1', sourceRecipeTitle: 'Chili', onList: true }),
    ];
    const { sections } = buildGroceryRecipeSections(items);
    expect(sections.map(s => s.recipeTitle)).toEqual(['Chili', 'No recipe']);
    expect(sections[1].recipeId).toBeNull();
  });

  it('keeps a just-checked row in its own recipe section while the hold is live', () => {
    const beans = makeItem({ name: 'Beans', sourceRecipeId: 'r1', sourceRecipeTitle: 'Chili', onList: true, checked: true });
    const { sections, inCart } = buildGroceryRecipeSections([beans], [beans.id]);
    expect(sections[0].data.map(i => i.name)).toEqual(['Beans']);
    expect(inCart).toEqual([]);
  });

  it('sinks it into the cart once the hold clears', () => {
    const beans = makeItem({ name: 'Beans', sourceRecipeId: 'r1', sourceRecipeTitle: 'Chili', onList: true, checked: true });
    const { sections, inCart } = buildGroceryRecipeSections([beans], []);
    expect(sections).toEqual([]);
    expect(inCart.map(i => i.name)).toEqual(['Beans']);
  });

  it('orders rows within a recipe section by sortOrder', () => {
    const items = [
      makeItem({ name: 'Zucchini', sourceRecipeId: 'r1', sourceRecipeTitle: 'Chili', onList: true, sortOrder: 9 }),
      makeItem({ name: 'Beans', sourceRecipeId: 'r1', sourceRecipeTitle: 'Chili', onList: true, sortOrder: 2 }),
    ];
    const { sections } = buildGroceryRecipeSections(items);
    expect(sections[0].data.map(i => i.name)).toEqual(['Beans', 'Zucchini']);
  });
});

// ─── catalogPruneCandidates ──────────────────────────────────────────────────

describe('catalogPruneCandidates', () => {
  // The prune is an unrecoverable delete, so it asks the same question
  // clearList's sweep does rather than the weaker "never bought" it used to.
  it('never names a never-bought row that carries a substitute link', () => {
    const items = [makeItem({ name: 'Margarine', lastAddedAt: daysAgo(200) })];
    const linked = new Map([[items[0].id, 1]]);
    expect(catalogPruneCandidates(items, NO_LINKS, NOW).map(i => i.name)).toEqual(['Margarine']);
    expect(catalogPruneCandidates(items, linked, NOW)).toEqual([]);
  });

  it('never names a never-bought row someone has named a brand on', () => {
    const items = [makeItem({ name: 'Bread', preferredProductId: 'p1', lastAddedAt: daysAgo(200) })];
    expect(catalogPruneCandidates(items, NO_LINKS, NOW)).toEqual([]);
  });

  it('names a stale never-bought row', () => {
    const items = [makeItem({ name: 'Mlik', lastAddedAt: daysAgo(200) })];
    expect(catalogPruneCandidates(items, NO_LINKS, NOW).map(i => i.name)).toEqual(['Mlik']);
  });

  it('never names something that has been bought', () => {
    const items = [makeItem({ name: 'Milk', purchaseCount: 1, lastAddedAt: daysAgo(200) })];
    expect(catalogPruneCandidates(items, NO_LINKS, NOW)).toEqual([]);
  });

  it('names a stale never-bought row even with a long-ago add date', () => {
    const items = [makeItem({ name: 'Truffle oil', lastAddedAt: daysAgo(200) })];
    expect(catalogPruneCandidates(items, NO_LINKS, NOW).map(i => i.name)).toEqual(['Truffle oil']);
  });

  it('never names something currently on the list', () => {
    const items = [makeItem({ name: 'Mlik', onList: true, lastAddedAt: daysAgo(200) })];
    expect(catalogPruneCandidates(items, NO_LINKS, NOW)).toEqual([]);
  });

  it('leaves a recent typo alone — it might still be wanted', () => {
    const items = [makeItem({ name: 'Mlik', lastAddedAt: daysAgo(2) })];
    expect(catalogPruneCandidates(items, NO_LINKS, NOW)).toEqual([]);
  });
});

// ─── estimatedPurchaseCadenceDays ────────────────────────────────────────────

describe('estimatedPurchaseCadenceDays', () => {
  it('divides the row\'s age by how many times it has been bought', () => {
    const item = makeItem({ name: 'Milk', purchaseCount: 3, createdAt: daysAgo(90) });
    expect(estimatedPurchaseCadenceDays(item, NOW)).toBe(30);
  });

  it('uses the measured gap between purchases once a trip has recorded one', () => {
    // A row made a year before anyone bought it: the old age-based figure
    // would say 365 / 3, about four months.
    const item = makeItem({ name: 'Milk', purchaseCount: 3, createdAt: daysAgo(365), purchaseIntervalDays: 7 });
    expect(estimatedPurchaseCadenceDays(item, NOW)).toBe(7);
  });

  it('is null when it has never been bought', () => {
    expect(estimatedPurchaseCadenceDays(makeItem({ name: 'Saffron', purchaseCount: 0 }), NOW)).toBeNull();
  });

  it('is null for a row created this instant — nothing to divide by yet', () => {
    const item = makeItem({ name: 'Milk', purchaseCount: 3, createdAt: NOW.toISOString() });
    expect(estimatedPurchaseCadenceDays(item, NOW)).toBeNull();
  });
});

// ─── probablyHaveReason ──────────────────────────────────────────────────────

describe('probablyHaveReason', () => {
  // #1770 — under the cadence floor the flat two-week window applies instead
  // of the item's own (2 purchases on a 60-day row divides out to 30 days,
  // which is not a number to believe from two data points).
  it('falls back to the flat window without enough purchases to trust a cadence', () => {
    const item = makeItem({
      name: 'Truffle salt', purchaseCount: 2, createdAt: daysAgo(60), lastPurchasedAt: daysAgo(1),
    });
    expect(probablyHaveReason(item, NOW, [])).toBe('last bought Aug 6');
  });

  it('is null once the flat window has run out, below the cadence floor', () => {
    const item = makeItem({
      name: 'Truffle salt', purchaseCount: 2, createdAt: daysAgo(60), lastPurchasedAt: daysAgo(20),
    });
    expect(probablyHaveReason(item, NOW, [])).toBeNull();
  });

  // "once" rather than "1×", mirroring describeCookHistory.
  it('names a single purchase as "once"', () => {
    const item = makeItem({ name: 'Tahini', purchaseCount: 1, createdAt: daysAgo(3), lastPurchasedAt: daysAgo(3) });
    expect(probablyHaveReason(item, NOW, [])).toBe('last bought Aug 4');
  });

  it('gives a reason when the last purchase is still inside the item\'s own cadence', () => {
    // Bought every 30 days on average; last one was 10 days ago.
    const item = makeItem({
      name: 'Milk', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(10),
    });
    expect(probablyHaveReason(item, NOW, [])).toBe('last bought Jul 28');
  });

  it('is null once the item is overdue by its own cadence — that is a guess it is gone', () => {
    // Same 30-day cadence, but the last purchase was 40 days ago.
    const item = makeItem({
      name: 'Milk', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(40),
    });
    expect(probablyHaveReason(item, NOW, [])).toBeNull();
  });

  it('is null with no purchase recorded at all', () => {
    const item = makeItem({ name: 'Milk', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: null });
    expect(probablyHaveReason(item, NOW, [])).toBeNull();
  });

  // The invariant #1770 was about: a purchase must be readable *as* a
  // purchase. Nothing writes onHandUntil on the way through any more, so this
  // is the shape every bought row now has.
  it('reads a bought row with no assertion on it at all', () => {
    const item = makeItem({
      name: 'Milk', purchaseCount: 4, createdAt: daysAgo(120), lastPurchasedAt: daysAgo(5), onHandUntil: null,
    });
    expect(probablyHaveReason(item, NOW, [])).toBe('last bought Aug 2');
  });

  it('a future onHandUntil wins regardless of purchase history', () => {
    const item = makeItem({ name: 'Saffron', purchaseCount: 0, onHandUntil: daysAgo(-5) });
    expect(probablyHaveReason(item, NOW, [])).toBe('marked as on hand');
  });

  it('an "Out of it" suppresses what would otherwise be a true reading', () => {
    const item = makeItem({
      name: 'Milk', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(10),
      onHandUntil: OUT_OF_IT_UNTIL,
    });
    expect(probablyHaveReason(item, NOW, [])).toBeNull();
  });

  // #1770 — the distinction the old "any past stamp is a negative" rule
  // couldn't draw. A "Got it" that has simply run out is not a claim to be
  // out of something; it hands the question back to the purchase reading.
  // Legacy rows carry exactly this shape, from when a trip stamped a window.
  it('a lapsed "Got it" falls through to the purchase reading rather than suppressing it', () => {
    const item = makeItem({
      name: 'Milk', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(10),
      onHandUntil: daysAgo(1),
    });
    expect(probablyHaveReason(item, NOW, [])).toBe('last bought Jul 28');
  });

  it('a lapsed "Got it" still reads as nothing when the purchase is stale too', () => {
    const item = makeItem({
      name: 'Milk', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(40),
      onHandUntil: daysAgo(1),
    });
    expect(probablyHaveReason(item, NOW, [])).toBeNull();
  });

  it('a staple reads as on hand with no purchases and no onHandUntil at all', () => {
    const item = makeItem({ name: 'Salt', purchaseCount: 0, isStaple: true });
    expect(probablyHaveReason(item, NOW, [])).toBe('always have it');
  });

  it('a staple outranks even a past onHandUntil', () => {
    const item = makeItem({ name: 'Salt', isStaple: true, onHandUntil: daysAgo(1) });
    expect(probablyHaveReason(item, NOW, [])).toBe('always have it');
    expect(isStapleOnHand(item, NOW)).toBe(true);
  });

  it('"Out of it" on a staple stands until the next purchase clears it', () => {
    const item = makeItem({ name: 'Salt', isStaple: true, onHandUntil: OUT_OF_IT_UNTIL });
    expect(probablyHaveReason(item, NOW, [])).toBeNull();
    expect(isStapleOnHand(item, NOW)).toBe(false);
    expect(pantryEntries([item], NOW, [])).toEqual([]);
    expect(probablyHaveReason({ ...item, onHandUntil: null }, NOW, [])).toBe('always have it');
  });
});

// ─── correctableHaveReason ───────────────────────────────────────────────────

describe('correctableHaveReason', () => {
  // The two rungs that say "you have this" and nothing more. Both get offered,
  // and they share one wording, because nothing may assume the user said either.
  it('offers the purchase reading, in probablyHaveReason\'s own words', () => {
    const item = makeItem({
      name: 'Milk', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(10),
    });
    expect(correctableHaveReason(item, NOW)).toBe('last bought Jul 28');
  });

  it('offers a live "Got it" in the same breath as the purchase reading', () => {
    const item = makeItem({ name: 'Rice', onHandUntil: daysAgo(-5) });
    expect(correctableHaveReason(item, NOW)).toBe('marked as on hand');
  });

  it('says nothing when the pantry does not claim the item at all', () => {
    const item = makeItem({
      name: 'Tahini', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(40),
    });
    expect(correctableHaveReason(item, NOW)).toBeNull();
  });

  it('says nothing about an "Out of it" row — there is no claim left to correct', () => {
    const item = makeItem({ name: 'Milk', onHandUntil: OUT_OF_IT_UNTIL });
    expect(correctableHaveReason(item, NOW)).toBeNull();
  });

  // The three exclusions. None of them turns on who made the claim — two of
  // the three are hand-typed — only on whether listing the item contradicts it.
  it('stays quiet for a staple, which is true because it gets restocked', () => {
    const item = makeItem({ name: 'Salt', isStaple: true });
    expect(probablyHaveReason(item, NOW, [])).toBe('always have it');
    expect(correctableHaveReason(item, NOW)).toBeNull();
  });

  it('stays quiet for a staple that would otherwise have a purchase reading too', () => {
    const item = makeItem({
      name: 'Salt', isStaple: true, purchaseCount: 3,
      createdAt: daysAgo(90), lastPurchasedAt: daysAgo(10),
    });
    expect(correctableHaveReason(item, NOW)).toBeNull();
  });

  it('stays quiet when the answer has already been given as "running low"', () => {
    const item = makeItem({ name: 'Milk', runningLowAt: daysAgo(1) });
    expect(probablyHaveReason(item, NOW, [])).toBe(RUNNING_LOW_REASON);
    expect(correctableHaveReason(item, NOW)).toBeNull();
  });

  it('offers a correction again once the "running low" mark has lapsed', () => {
    const item = makeItem({
      name: 'Milk', runningLowAt: daysAgo(20), purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(10),
    });
    expect(isRunningLow(item, NOW)).toBe(false);
    expect(correctableHaveReason(item, NOW)).not.toBeNull();
  });

  it('stays quiet for a frozen row — buying more does not empty the freezer', () => {
    const item = makeItem({ name: 'Chicken', frozenAt: daysAgo(30) });
    expect(probablyHaveReason(item, NOW, [])).toBe(FROZEN_REASON);
    expect(correctableHaveReason(item, NOW)).toBeNull();
  });

  // The exclusions read the columns, not the reason string, so a row carrying
  // an excluded state *and* a purchase reading is still silent — the string
  // never mentions the freezer once probablyHaveReason has ranked past it.
  it('stays quiet for a frozen row with a live purchase reading underneath it', () => {
    const item = makeItem({
      name: 'Chicken', frozenAt: daysAgo(30), purchaseCount: 3,
      createdAt: daysAgo(90), lastPurchasedAt: daysAgo(10),
    });
    expect(correctableHaveReason(item, NOW)).toBeNull();
  });

  it('is unmoved by the row already being on the list', () => {
    const item = makeItem({ name: 'Rice', onList: true, onHandUntil: daysAgo(-5) });
    expect(correctableHaveReason(item, NOW)).toBe('marked as on hand');
  });
});

// ─── defaultOnHandUntil ──────────────────────────────────────────────────────

describe('defaultOnHandUntil', () => {
  it('uses the item\'s own cadence once it has one', () => {
    const item = makeItem({ name: 'Milk', purchaseCount: 3, createdAt: daysAgo(90) }); // 30-day cadence
    expect(defaultOnHandUntil(item, NOW)).toBe(daysAgo(-30));
  });

  it('lasts the measured gap between purchases, not the row\'s age over its count', () => {
    const item = makeItem({ name: 'Milk', purchaseCount: 3, createdAt: daysAgo(365), purchaseIntervalDays: 7 });
    expect(defaultOnHandUntil(item, NOW)).toBe(daysAgo(-7));
  });

  it('still wants three purchases before trusting a measured gap', () => {
    const item = makeItem({ name: 'Milk', purchaseCount: 2, purchaseIntervalDays: 3 });
    expect(defaultOnHandUntil(item, NOW)).toBe(daysAgo(-14));
  });

  it('falls back to a flat two weeks with no cadence to trust', () => {
    const item = makeItem({ name: 'Saffron', purchaseCount: 0 });
    expect(defaultOnHandUntil(item, NOW)).toBe(daysAgo(-14));
  });
});

// ─── pantryGuessLapsedDays ───────────────────────────────────────────────────

describe('pantryGuessLapsedDays', () => {
  it('is null while the purchase reading still vouches for the item', () => {
    // 30-day cadence, 10 days since: probablyHaveReason still answers.
    const item = makeItem({
      name: 'Milk', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(10),
    });
    expect(probablyHaveReason(item, NOW, [])).not.toBeNull();
    expect(pantryGuessLapsedDays(item, NOW)).toBeNull();
  });

  it('reports how long ago the window ran out', () => {
    const item = makeItem({
      name: 'Milk', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(34),
    });
    // The exact moment probablyHaveReason goes quiet — the state change nobody
    // can see, which is what pantryCheckTasks offers to ask about.
    expect(probablyHaveReason(item, NOW, [])).toBeNull();
    expect(pantryGuessLapsedDays(item, NOW)).toBeCloseTo(4, 5);
  });

  it('is zero on the day the window closes', () => {
    const item = makeItem({
      name: 'Milk', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(30),
    });
    expect(pantryGuessLapsedDays(item, NOW)).toBeCloseTo(0, 5);
  });

  it('stays null below the cadence gate, whatever the flat window says', () => {
    // Two purchases means the window is a made-up fortnight, and this is
    // deliberately gated harder than probablyHaveReason is: the reading is
    // happy to guess, but asking the user about a guess is a different bar.
    const item = makeItem({ name: 'Saffron', purchaseCount: 2, lastPurchasedAt: daysAgo(200) });
    expect(probablyHaveReason(item, NOW, [])).toBeNull();
    expect(pantryGuessLapsedDays(item, NOW)).toBeNull();
  });

  it('stays null for a row nothing was ever bought on', () => {
    const item = makeItem({ name: 'Tahini', purchaseCount: 0, lastPurchasedAt: null });
    expect(pantryGuessLapsedDays(item, NOW)).toBeNull();
  });
});

// ─── pantryEntries ──────────────────────────────────────────────────────────

describe('pantryEntries', () => {
  it('is exactly what probablyHaveReason answers for, and carries its wording', () => {
    const guessed = makeItem({
      name: 'Milk', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(10),
    });
    const marked = makeItem({ name: 'Rice', onHandUntil: daysAgo(-5) });
    const overdue = makeItem({
      name: 'Soy sauce', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(40),
    });
    const out = makeItem({ name: 'Olive oil', onHandUntil: daysAgo(1) });

    const entries = pantryEntries([guessed, marked, overdue, out], NOW, []);
    expect(entries.map(e => e.item.name)).toEqual(['Milk', 'Rice']);
    expect(entries.map(e => e.reason)).toEqual(['last bought Jul 28', 'marked as on hand']);
  });

  it('separates the user\'s own assertion from the cadence guess', () => {
    const guessed = makeItem({
      name: 'Milk', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(10),
    });
    const marked = makeItem({ name: 'Rice', onHandUntil: daysAgo(-5) });
    const entries = pantryEntries([guessed, marked], NOW, []);
    expect(entries.find(e => e.item.name === 'Milk')!.asserted).toBe(false);
    expect(entries.find(e => e.item.name === 'Rice')!.asserted).toBe(true);
  });

  it('keeps an item that is also on the list — the assertion outlives the add', () => {
    const item = makeItem({ name: 'Rice', onList: true, onHandUntil: daysAgo(-5) });
    expect(pantryEntries([item], NOW, []).map(e => e.item.name)).toEqual(['Rice']);
  });
});

describe('onHandNameKeys', () => {
  it('names the nameKeys probablyHaveReason answers for, and nothing else', () => {
    const tofu = makeItem({ name: 'Extra firm tofu', onHandUntil: daysAgo(-5) });
    const outOfIt = makeItem({ name: 'Firm tofu', onHandUntil: OUT_OF_IT_UNTIL });
    const neverBought = makeItem({ name: 'Silken tofu' });
    expect(onHandNameKeys([tofu, outOfIt, neverBought], NOW, [])).toEqual(new Set(['extra firm tofu']));
  });

  it('is empty for an empty catalog', () => {
    expect(onHandNameKeys([], NOW, [])).toEqual(new Set());
  });
});

// ─── the pantry, one box at a time ──────────────────────────────────────────

describe('productHaveReason', () => {
  it('answers for a box the user has marked on hand', () => {
    const box = makeProduct({ itemId: 'i1', onHandUntil: daysAgo(-5) });
    expect(productHaveReason(box, NOW)).toBe('marked as on hand');
  });

  it('answers for a frozen box, which outlives every window here', () => {
    const box = makeProduct({ itemId: 'i1', frozenAt: daysAgo(200) });
    expect(productHaveReason(box, NOW)).toBe(FROZEN_REASON);
  });

  it('lets an explicit "Out of it" outrank the freezer, so the ✕ still works', () => {
    const box = makeProduct({ itemId: 'i1', frozenAt: daysAgo(200), onHandUntil: OUT_OF_IT_UNTIL });
    expect(productHaveReason(box, NOW)).toBeNull();
  });

  it('never guesses from the box\'s own purchase history', () => {
    // The counter only bumps for whichever box was preferred at the till, so a
    // guess built on it would vouch for one brand and stay silent about the
    // other — and would put every box anyone ever named in the pantry.
    const box = makeProduct({
      itemId: 'i1', purchaseCount: 9, lastPurchasedAt: daysAgo(1), createdAt: daysAgo(90),
    });
    expect(productHaveReason(box, NOW)).toBeNull();
  });

  it('says nothing about a box nobody has said anything about', () => {
    expect(productHaveReason(makeProduct({ itemId: 'i1' }), NOW)).toBeNull();
  });
});

describe('pantryEntries with boxes', () => {
  it('holds two boxes of one item in two different states at once', () => {
    // The whole point: two brands that are interchangeable at the stove are
    // still two separate packets in the kitchen.
    const item = makeItem({ name: 'Vegan ground beef', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(4) });
    // Explicit keys: the rows sort by `productKey`, and the fixture's own
    // `k-<n>` keys compare as text, so 'k-10' sorts before 'k-9' and the order
    // here depended on how many fixtures earlier tests (run in any order under
    // --randomize) had already made.
    const beyond = makeProduct({ itemId: item.id, brand: 'Beyond', productKey: 'a-beyond', frozenAt: daysAgo(20) });
    const impossible = makeProduct({ itemId: item.id, brand: 'Impossible', productKey: 'b-impossible', onHandUntil: daysAgo(-5) });

    const entries = pantryEntries([item], NOW, [beyond, impossible]);
    expect(entries.map(e => [e.product?.brand ?? null, e.reason])).toEqual([
      [null, 'last bought Aug 3'],
      ['Beyond', FROZEN_REASON],
      ['Impossible', 'marked as on hand'],
    ]);
  });

  it('adds a box row without removing the item\'s own', () => {
    // Replacing was the first design and hides data: the item row is what
    // covers every *other* packet, which nothing box-level has spoken for.
    const item = makeItem({ name: 'Bread', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(2) });
    const frozen = makeProduct({ itemId: item.id, brand: "Arnold's", frozenAt: daysAgo(9) });

    const entries = pantryEntries([item], NOW, [frozen]);
    expect(entries).toHaveLength(2);
    expect(entries[0].product).toBeNull();
    expect(entries[1].product!.brand).toBe("Arnold's");
  });

  it('drops the item row when a box is the only thing answering for it', () => {
    // A loaf frozen months ago, on an item whose own purchase window ran out
    // long since: the item row would be the box's claim wearing the item's
    // name, and the box row says it better.
    const item = makeItem({ name: 'Bread', purchaseCount: 3, createdAt: daysAgo(300), lastPurchasedAt: daysAgo(200) });
    const frozen = makeProduct({ itemId: item.id, brand: "Arnold's", frozenAt: daysAgo(150) });

    const entries = pantryEntries([item], NOW, [frozen]);
    expect(entries).toHaveLength(1);
    expect(entries[0].product!.brand).toBe("Arnold's");
  });

  it('lets an item-level "Out of it" empty the pantry of it, boxes and all', () => {
    // The blunter and later statement — "I'm out of bread" is about all of
    // them — and what keeps the ✕ on an item row from reading as dead.
    const item = makeItem({ name: 'Bread', onHandUntil: OUT_OF_IT_UNTIL });
    const frozen = makeProduct({ itemId: item.id, brand: "Arnold's", frozenAt: daysAgo(9) });
    expect(pantryEntries([item], NOW, [frozen])).toEqual([]);
  });

  it('ignores a box belonging to another item', () => {
    const bread = makeItem({ name: 'Bread', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(2) });
    const other = makeProduct({ itemId: 'somewhere-else', brand: 'Beyond', frozenAt: daysAgo(9) });
    expect(pantryEntries([bread], NOW, [other])).toHaveLength(1);
  });

  it('behaves exactly as before when no boxes are passed', () => {
    const item = makeItem({ name: 'Milk', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(10) });
    expect(pantryEntries([item], NOW, [])).toEqual(pantryEntries([item], NOW, []));
  });
});

describe('probablyHaveReason with boxes', () => {
  it('keeps vouching for an item whose only live claim is a frozen box', () => {
    const item = makeItem({ name: 'Bread', purchaseCount: 3, createdAt: daysAgo(300), lastPurchasedAt: daysAgo(200) });
    const frozen = makeProduct({ itemId: item.id, frozenAt: daysAgo(150) });
    expect(probablyHaveReason(item, NOW, [])).toBeNull();
    expect(probablyHaveReason(item, NOW, [frozen])).toBe(FROZEN_REASON);
  });

  it('cannot resurrect an item-level "Out of it"', () => {
    const item = makeItem({ name: 'Bread', onHandUntil: OUT_OF_IT_UNTIL });
    const frozen = makeProduct({ itemId: item.id, frozenAt: daysAgo(9) });
    expect(probablyHaveReason(item, NOW, [frozen])).toBeNull();
  });

  it('prefers the item\'s own claim to a box\'s', () => {
    const item = makeItem({ name: 'Bread', onHandUntil: daysAgo(-5) });
    const frozen = makeProduct({ itemId: item.id, frozenAt: daysAgo(9) });
    expect(probablyHaveReason(item, NOW, [frozen])).toBe('marked as on hand');
  });
});

// ─── a split pack: the frozen portion (#2925) ───────────────────────────────

describe('frozen portions', () => {
  /** "Freeze some" on this item: the unnamed box `freezePortion` writes. */
  const portion = (itemId: string, overrides: Partial<ItemProduct> = {}) =>
    makeProduct({ itemId, productKey: PORTION_PRODUCT_KEY, isPortion: true, frozenAt: daysAgo(3), ...overrides });
  /** Chicken bought three days ago and counting down, the half left out. */
  const chicken = (overrides: Partial<GroceryItem> = {}) =>
    makeItem({ name: 'Chicken thighs', purchaseCount: 1, createdAt: daysAgo(30), lastPurchasedAt: daysAgo(3), ...overrides });

  it('shows the frozen half beside the half still counting down', () => {
    const item = chicken();
    const entries = pantryEntries([item], NOW, [portion(item.id)]);
    expect(entries.map(e => [e.product?.isPortion ?? false, e.reason])).toEqual([
      [false, 'last bought Aug 4'],
      [true, FROZEN_REASON],
    ]);
  });

  it('answers with the half still out while there is one, and the freezer after', () => {
    // A named box outranks the purchase guess; a portion is split off the rest
    // on purpose, so the rest answers first. Otherwise a meal planned from the
    // half left out would be told to thaw the other half.
    const item = chicken();
    expect(probablyHaveReason(item, NOW, [portion(item.id)])).toBe('last bought Aug 4');

    const lapsed = chicken({ lastPurchasedAt: daysAgo(60) });
    expect(probablyHaveReason(lapsed, NOW, [portion(lapsed.id)])).toBe(FROZEN_REASON);
  });

  it('keeps the frozen half when the rest is marked out of it', () => {
    // The issue's second failure: "Out of it" on the fresh half used to take
    // the frozen half out of the pantry with it.
    const item = chicken({ onHandUntil: OUT_OF_IT_UNTIL });
    const frozen = portion(item.id);

    expect(probablyHaveReason(item, NOW, [frozen])).toBe(FROZEN_REASON);
    const entries = pantryEntries([item], NOW, [frozen]);
    expect(entries).toHaveLength(1);
    expect(entries[0].product!.id).toBe(frozen.id);
    expect(entries[0].reason).toBe(FROZEN_REASON);
  });

  it('still lets the item\'s "Out of it" empty the pantry of every named box beside it', () => {
    const item = chicken({ onHandUntil: OUT_OF_IT_UNTIL });
    const frozen = portion(item.id);
    const brand = makeProduct({ itemId: item.id, brand: 'Bell & Evans', frozenAt: daysAgo(9) });

    const entries = pantryEntries([item], NOW, [brand, frozen]);
    expect(entries.map(e => e.product?.id)).toEqual([frozen.id]);
  });

  it('lets the item\'s "Out of it" take a thawed portion with the rest', () => {
    // Out of the freezer it's more of the item in the fridge again.
    const item = chicken({ onHandUntil: OUT_OF_IT_UNTIL });
    const thawed = portion(item.id, { frozenAt: null, onHandUntil: daysAgo(-10) });
    expect(probablyHaveReason(item, NOW, [thawed])).toBeNull();
    expect(pantryEntries([item], NOW, [thawed])).toEqual([]);
  });

  it('is not rescued by the freezer once the portion itself is marked out', () => {
    const item = chicken({ onHandUntil: OUT_OF_IT_UNTIL });
    const gone = portion(item.id, { onHandUntil: OUT_OF_IT_UNTIL });
    expect(probablyHaveReason(item, NOW, [gone])).toBeNull();
  });

  it('says a thawed portion is out of the freezer rather than marked on hand', () => {
    const thawed = portion('i1', { frozenAt: null, onHandUntil: daysAgo(-10) });
    expect(productHaveReason(thawed, NOW)).toBe(THAWED_PORTION_REASON);
  });

  it('lets a thawed portion lapse like any other claim', () => {
    const lapsed = portion('i1', { frozenAt: null, onHandUntil: daysAgo(2) });
    expect(productHaveReason(lapsed, NOW)).toBeNull();
  });

  it('only a frozen, unmarked portion outlives the item\'s "Out of it"', () => {
    expect(outlivesItemOutOfIt(portion('i1'), NOW)).toBe(true);
    expect(outlivesItemOutOfIt(portion('i1', { frozenAt: null, onHandUntil: daysAgo(-3) }), NOW)).toBe(false);
    expect(outlivesItemOutOfIt(portion('i1', { onHandUntil: OUT_OF_IT_UNTIL }), NOW)).toBe(false);
    expect(outlivesItemOutOfIt(makeProduct({ itemId: 'i1', brand: 'Beyond', frozenAt: daysAgo(3) }), NOW)).toBe(false);
  });
});


describe('running low lapses', () => {
  it('holds for up to two weeks and then stops answering for the item', () => {
    const fresh = makeItem({ name: 'Rice', runningLowAt: daysAgo(13) });
    expect(isRunningLow(fresh, NOW)).toBe(true);
    expect(probablyHaveReason(fresh, NOW, [])).toBe(RUNNING_LOW_REASON);
    expect(runningLowLapsedDays(fresh, NOW)).toBeNull();

    const stale = makeItem({ name: 'Rice', runningLowAt: daysAgo(16) });
    expect(isRunningLow(stale, NOW)).toBe(false);
    expect(probablyHaveReason(stale, NOW, [])).toBeNull();
    expect(runningLowLapsedDays(stale, NOW)).toBeCloseTo(2, 5);
  });

  it('lapses sooner for something bought often', () => {
    // Weekly cadence: three purchases over 21 days.
    const milk = makeItem({
      name: 'Milk', purchaseCount: 3, createdAt: daysAgo(21), lastPurchasedAt: daysAgo(20), runningLowAt: daysAgo(9),
    });
    expect(isRunningLow(milk, NOW)).toBe(false);
  });

  it('is not low when nothing was ever marked', () => {
    expect(isRunningLow(makeItem({ name: 'Rice' }), NOW)).toBe(false);
    expect(runningLowLapsedDays(makeItem({ name: 'Rice' }), NOW)).toBeNull();
  });

  it('yields to a "Got it" once the mark has lapsed', () => {
    const item = makeItem({
      name: 'Rice', runningLowAt: daysAgo(30), onHandUntil: new Date(NOW.getTime() + 5 * 86_400_000).toISOString(),
    });
    expect(probablyHaveReason(item, NOW, [])).toBe('marked as on hand');
  });
});
