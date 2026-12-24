import {
  linksForItem,
  describeShopAisles,
  isAsserted,
  isOutOfRange,
  sellsAisle,
  isUnavailable,
  shopsForItem,
  unavailableShopsFor,
  primaryShopFor,
  exclusiveShopFor,
  itemIdsForShop,
  itemCountsByShop,
  describeShops,
  describeShopDelete,
  withoutProductShopsFor,
  buildGroceryStoreSections,
  NO_STORE_LABEL,
  shopWalkOrder,
  shopAisleOrderToSave,
  describeOwnAisleOrders,
} from '../utils/groceryShops';
import { groceryNameKey } from '../utils/groceryParse';
import { OTHER_AISLE } from '../utils/groceryAisles';
import type { GroceryItem, ItemProduct, ItemShopLink, Shop } from '../types';

function makeShop(name: string, sortOrder = 0): Shop {
  return {
    id: `shop-${groceryNameKey(name).replace(/\s/g, '-')}`,
    name,
    nameKey: groceryNameKey(name),
    sortOrder,
    createdAt: '2026-01-01T00:00:00.000Z',
    excludeFromSuggestions: false,
    receiptStyle: 'itemized' as const,
    aisles: null,
    aisleOrder: null,
  };
}

function product(id: string, itemId: string, brand: string | null, variant: string | null): ItemProduct {
  return {
    id,
    itemId: `item-${itemId}`,
    brand,
    variant,
    productKey: `${brand ?? ''}|${variant ?? ''}`.toLowerCase(),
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
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeItem(name: string, overrides: Partial<GroceryItem> = {}): GroceryItem {
  return {
    nameFromScan: false,
    id: `item-${groceryNameKey(name).replace(/\s/g, '-')}`,
    name,
    nameKey: groceryNameKey(name),
    preferredProductId: null,
    productStrict: false,
    aisle: OTHER_AISLE,
    quantity: null,
    quantityFromRecipe: false,
    note: '',
    onList: false,
    checked: false,
    sortOrder: 1,
    purchaseCount: 0,
    lastAddedAt: null,
    lastPurchasedAt: null,
    purchaseIntervalDays: null,
    createdAt: '2026-01-01T00:00:00.000Z',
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

function link(
  itemId: string,
  shopId: string,
  purchaseCount: number,
  lastPurchasedAt: string | null = null
): ItemShopLink {
  return {
    itemId, shopId, purchaseCount, lastPurchasedAt, unavailableAt: null,
    lastPriceMinor: null, lastPricedAt: null, lastPriceQuantity: null, priceHistory: [],
    productId: null, unavailableProductIds: {},
  };
}

/** "They don't have it here", optionally on top of a purchase history. */
function notAt(itemId: string, shopId: string, purchaseCount = 0): ItemShopLink {
  return {
    itemId,
    shopId,
    purchaseCount,
    lastPurchasedAt: null,
    unavailableAt: '2026-03-04T00:00:00.000Z',
    lastPriceMinor: null,
    lastPricedAt: null,
    lastPriceQuantity: null, priceHistory: [],
    productId: null,
    unavailableProductIds: {},
  };
}

const costco = makeShop('Costco', 1);
const safeway = makeShop('Safeway', 2);
const traderJoes = makeShop("Trader Joe's", 3);
const SHOPS = [costco, safeway, traderJoes];

describe('isAsserted', () => {
  it('is true only for a link no purchase is behind', () => {
    expect(isAsserted(link('i', costco.id, 0))).toBe(true);
    expect(isAsserted(link('i', costco.id, 1))).toBe(false);
  });

  it('is false for a negative link, which also has no purchase behind it', () => {
    expect(isAsserted(notAt('i', costco.id))).toBe(false);
    expect(isUnavailable(notAt('i', costco.id))).toBe(true);
    expect(isUnavailable(link('i', costco.id, 0))).toBe(false);
  });
});

describe('unavailableShopsFor', () => {
  it('names the stores marked as not stocking it, and only those', () => {
    const links = [link('milk', costco.id, 3), notAt('milk', safeway.id), notAt('eggs', traderJoes.id)];
    expect(unavailableShopsFor('milk', links, SHOPS)).toEqual([safeway]);
  });

  it('includes a store with purchase history that has since stopped stocking it', () => {
    expect(unavailableShopsFor('milk', [notAt('milk', costco.id, 11)], SHOPS)).toEqual([costco]);
  });

  it('drops a link whose shop is gone, same as every other reader', () => {
    expect(unavailableShopsFor('milk', [notAt('milk', 'shop-deleted')], SHOPS)).toEqual([]);
  });
});

/**
 * The links in this file key items by bare id ('milk'), and the reads now take
 * the row itself — the brand rule is a fact about the item, not the link. Plain
 * and unbranded unless a case says otherwise.
 */
const item = (id: string, overrides: Partial<GroceryItem> = {}): GroceryItem =>
  makeItem(id, { id, ...overrides });

/** Everything the itemIdsForShop cases link to, so a link can resolve its row. */
const CATALOG = [item('milk'), item('eggs'), item('bread')];

describe('shopsForItem', () => {
  it('ranks by purchase count, most bought first', () => {
    const links = [
      link('milk', safeway.id, 2),
      link('milk', costco.id, 9),
      link('milk', traderJoes.id, 5),
    ];
    expect(shopsForItem(item('milk'), links, SHOPS).map(s => s.shop.name)).toEqual([
      'Costco',
      "Trader Joe's",
      'Safeway',
    ]);
  });

  it('breaks a tie on count with the more recent purchase', () => {
    const links = [
      link('milk', safeway.id, 3, '2026-01-10T00:00:00.000Z'),
      link('milk', costco.id, 3, '2026-06-01T00:00:00.000Z'),
    ];
    expect(shopsForItem(item('milk'), links, SHOPS).map(s => s.shop.name)).toEqual(['Costco', 'Safeway']);
  });

  it('ignores links belonging to other items', () => {
    const links = [link('milk', costco.id, 1), link('eggs', safeway.id, 4)];
    expect(shopsForItem(item('milk'), links, SHOPS).map(s => s.shop.name)).toEqual(['Costco']);
  });

  it('drops a link whose shop no longer exists rather than rendering a blank', () => {
    const links = [link('milk', costco.id, 2), link('milk', 'shop-deleted', 99)];
    expect(shopsForItem(item('milk'), links, SHOPS).map(s => s.shop.name)).toEqual(['Costco']);
  });

  it('carries the counts and dates through', () => {
    const links = [link('milk', costco.id, 4, '2026-05-05T00:00:00.000Z')];
    expect(shopsForItem(item('milk'), links, SHOPS)).toEqual([
      { shop: costco, purchaseCount: 4, lastPurchasedAt: '2026-05-05T00:00:00.000Z' },
    ]);
  });

  it('drops a store marked as not stocking it — this is the "where can I get it" read', () => {
    const links = [link('milk', costco.id, 2), notAt('milk', safeway.id)];
    expect(shopsForItem(item('milk'), links, SHOPS).map(s => s.shop.name)).toEqual(['Costco']);
  });

  it('drops it however many purchases it has behind it — the claim is about now', () => {
    expect(shopsForItem(item('milk'), [notAt('milk', costco.id, 11)], SHOPS)).toEqual([]);
  });
});

describe('product strictness', () => {
  // The item points at a product; the claim on a link names that same product.
  // Both halves have to line up for a store to be dropped — see
  // lacksPreferredProduct.
  const GOOD_CULTURE = 'p-good-culture';
  const strict = (productId: string | null = GOOD_CULTURE) =>
    item('milk', { preferredProductId: productId, productStrict: true });
  const gotHere = (shopId: string, productId: string | null, purchaseCount = 2) =>
    ({ ...link('milk', shopId, purchaseCount), productId });
  const noneHere = (shopId: string, purchaseCount = 2, productId = GOOD_CULTURE) => ({
    ...link('milk', shopId, purchaseCount),
    unavailableProductIds: { [productId]: '2026-03-04T00:00:00.000Z' },
  });

  it('drops a store the user has said hasn’t got their brand', () => {
    const links = [gotHere(costco.id, 'Good Culture'), noneHere(safeway.id)];
    expect(shopsForItem(strict(), links, SHOPS).map(s => s.shop.name)).toEqual(['Costco']);
  });

  // **The rule a store carrying several brands forces.** Having got Lucerne at
  // Safeway is a fact about one purchase, not about the shelf — Safeway may
  // stock Good Culture perfectly well. Reading the mismatch as an absence would
  // drop a store that has exactly what you want.
  it('keeps a store whose last brand was a different one', () => {
    const links = [gotHere(costco.id, 'Good Culture'), gotHere(safeway.id, 'Lucerne')];
    expect(shopsForItem(strict(), links, SHOPS).map(s => s.shop.name))
      .toEqual(['Costco', 'Safeway']);
  });

  // The other half of the same principle: never watched is never evidence.
  it('keeps a store whose brand was never recorded', () => {
    const links = [gotHere(costco.id, null), gotHere(safeway.id, null)];
    expect(shopsForItem(strict(), links, SHOPS).map(s => s.shop.name))
      .toEqual(['Costco', 'Safeway']);
  });

  it('changes nothing while the item is not strict', () => {
    const loose = item('milk', { preferredProductId: GOOD_CULTURE, productStrict: false });
    const links = [gotHere(costco.id, GOOD_CULTURE), noneHere(safeway.id)];
    expect(shopsForItem(loose, links, SHOPS).map(s => s.shop.name)).toEqual(['Costco', 'Safeway']);
  });

  it('changes nothing when the item is strict but names no product', () => {
    const none = item('milk', { preferredProductId: null, productStrict: true });
    expect(shopsForItem(none, [noneHere(safeway.id)], SHOPS).map(s => s.shop.name))
      .toEqual(['Safeway']);
  });

  it('carries through primaryShopFor and exclusiveShopFor', () => {
    const links = [gotHere(costco.id, GOOD_CULTURE, 1), noneHere(safeway.id, 9)];
    // Safeway is bought at far more often and still loses — it isn't a place
    // you can get this at all now.
    expect(primaryShopFor(strict(), links, SHOPS)).toEqual(costco);
    expect(exclusiveShopFor(strict(), links, SHOPS)).toEqual(costco);
  });

  it('leaves the store out of the catalog filter and its count', () => {
    const milk = strict();
    const links = [noneHere(safeway.id)];
    expect(itemIdsForShop(safeway.id, links, [milk])).toEqual(new Set());
    expect(itemCountsByShop([milk], links).get(safeway.id)).toBeUndefined();
  });

  describe('withoutProductShopsFor', () => {
    it('names the stores the claim has been made about', () => {
      const links = [gotHere(costco.id, GOOD_CULTURE), noneHere(safeway.id)];
      expect(withoutProductShopsFor(strict(), links, SHOPS)).toEqual([safeway]);
    });

    it('never names a store merely observed with another product', () => {
      const links = [gotHere(safeway.id, 'p-lucerne')];
      expect(withoutProductShopsFor(strict(), links, SHOPS)).toEqual([]);
    });

    it('is empty when the item is not strict — no claim is in force', () => {
      const loose = item('milk', { preferredProductId: GOOD_CULTURE, productStrict: false });
      expect(withoutProductShopsFor(loose, [noneHere(safeway.id)], SHOPS)).toEqual([]);
    });

    // The whole reason the claims are keyed by product rather than stamped
    // once on the link: switching what you want must not inherit the evidence
    // you gathered about something else.
    it('ignores a claim about a product the item no longer prefers', () => {
      const switched = item('milk', { preferredProductId: 'p-lucerne', productStrict: true });
      expect(withoutProductShopsFor(switched, [noneHere(safeway.id)], SHOPS)).toEqual([]);
      expect(shopsForItem(switched, [noneHere(safeway.id)], SHOPS).map(s => s.shop.name))
        .toEqual(['Safeway']);
    });

    it('finds the claim again when the old preference comes back', () => {
      const links = [noneHere(safeway.id)];
      const switched = item('milk', { preferredProductId: 'p-lucerne', productStrict: true });
      expect(withoutProductShopsFor(switched, links, SHOPS)).toEqual([]);
      expect(withoutProductShopsFor(strict(), links, SHOPS)).toEqual([safeway]);
    });

    it('holds claims about several products of one item at one store', () => {
      const both = {
        ...link('milk', safeway.id, 2),
        unavailableProductIds: {
          [GOOD_CULTURE]: '2026-03-04T00:00:00.000Z',
          'p-lucerne': '2026-03-05T00:00:00.000Z',
        },
      };
      expect(withoutProductShopsFor(strict(), [both], SHOPS)).toEqual([safeway]);
      expect(withoutProductShopsFor(
        item('milk', { preferredProductId: 'p-lucerne', productStrict: true }), [both], SHOPS
      )).toEqual([safeway]);
    });
  });

  it('says so in the item sheet footnote, without calling it "not at"', () => {
    const milk = item('milk', { preferredProductId: GOOD_CULTURE, productStrict: true, purchaseCount: 7 });
    const links = [gotHere(costco.id, GOOD_CULTURE, 7), noneHere(safeway.id, 0)];
    const products = [product(GOOD_CULTURE, 'milk', 'Good Culture', null)];
    expect(describeShops(milk, links, SHOPS, products)).toEqual(
      ['Bought 7 times', 'Only at Costco', 'No Good Culture at Safeway']
    );
  });
});

describe('primaryShopFor', () => {
  it('is the most-bought store', () => {
    const links = [link('milk', safeway.id, 1), link('milk', costco.id, 6)];
    expect(primaryShopFor(item('milk'), links, SHOPS)).toEqual(costco);
  });

  it('never promotes a hand-asserted link — that would invent a habit', () => {
    expect(primaryShopFor(item('milk'), [link('milk', costco.id, 0)], SHOPS)).toBeNull();
  });

  it('picks the observed store over an asserted one', () => {
    const links = [link('milk', costco.id, 0), link('milk', safeway.id, 1)];
    expect(primaryShopFor(item('milk'), links, SHOPS)).toEqual(safeway);
  });

  it('is null when nothing is linked', () => {
    expect(primaryShopFor(item('milk'), [], SHOPS)).toBeNull();
  });
});

describe('exclusiveShopFor', () => {
  it('is the store when exactly one is linked', () => {
    expect(exclusiveShopFor(item('milk'), [link('milk', costco.id, 3)], SHOPS)).toEqual(costco);
  });

  it('counts an assertion — "only here" is a claim about availability', () => {
    expect(exclusiveShopFor(item('milk'), [link('milk', costco.id, 0)], SHOPS)).toEqual(costco);
  });

  it('is null with two stores', () => {
    const links = [link('milk', costco.id, 3), link('milk', safeway.id, 1)];
    expect(exclusiveShopFor(item('milk'), links, SHOPS)).toBeNull();
  });

  it('is null with none', () => {
    expect(exclusiveShopFor(item('milk'), [], SHOPS)).toBeNull();
  });

  it('does not count a store marked as not stocking it', () => {
    const links = [link('milk', costco.id, 3), notAt('milk', safeway.id)];
    expect(exclusiveShopFor(item('milk'), links, SHOPS)).toEqual(costco);
  });
});

describe('itemIdsForShop', () => {
  it('collects the items linked to one store', () => {
    const links = [
      link('milk', costco.id, 2),
      link('eggs', costco.id, 0),
      link('bread', safeway.id, 5),
    ];
    expect(itemIdsForShop(costco.id, links, CATALOG)).toEqual(new Set(['milk', 'eggs']));
  });

  it('is empty for a store with nothing linked', () => {
    expect(itemIdsForShop(traderJoes.id, [link('milk', costco.id, 1)], CATALOG)).toEqual(new Set());
  });

  it('leaves out what the store was marked as not stocking', () => {
    const links = [link('milk', costco.id, 2), notAt('eggs', costco.id)];
    expect(itemIdsForShop(costco.id, links, CATALOG)).toEqual(new Set(['milk']));
  });
});

describe('itemCountsByShop', () => {
  it('counts links per store', () => {
    const items = [makeItem('Milk'), makeItem('Eggs')];
    const links = [
      link(items[0].id, costco.id, 3),
      link(items[1].id, costco.id, 1),
      link(items[1].id, safeway.id, 2),
    ];
    const counts = itemCountsByShop(items, links);
    expect(counts.get(costco.id)).toBe(2);
    expect(counts.get(safeway.id)).toBe(1);
    expect(counts.has(traderJoes.id)).toBe(false);
  });

  it('skips a link whose item is gone, so a chip cannot over-promise', () => {
    const items = [makeItem('Milk')];
    const links = [link(items[0].id, costco.id, 1), link('item-deleted', costco.id, 4)];
    expect(itemCountsByShop(items, links).get(costco.id)).toBe(1);
  });

  it('skips a negative link, so the chip agrees with what the filter shows', () => {
    const items = [makeItem('Milk'), makeItem('Eggs')];
    const links = [link(items[0].id, costco.id, 1), notAt(items[1].id, costco.id)];
    expect(itemCountsByShop(items, links).get(costco.id)).toBe(1);
  });

  it('leaves out rows the view hides, so the chip agrees with the rows it filters to', () => {
    const items = [makeItem('Milk'), makeItem('Eggs')];
    const links = [link(items[0].id, costco.id, 1), link(items[1].id, costco.id, 1)];
    // The catalog sheet hides what is already in the active trolley.
    const inTrolley = new Map([[items[0].id, false]]);
    expect(itemCountsByShop(items, links, inTrolley).get(costco.id)).toBe(1);
    expect(itemCountsByShop(items, links).get(costco.id)).toBe(2);
  });
});

describe('describeShopDelete', () => {
  it('says nothing is recorded only when nothing is', () => {
    expect(describeShopDelete(costco.id, CATALOG, [], [], null))
      .toBe('Nothing is recorded against this store yet.');
  });

  it('names receipt lines even with no item linked', () => {
    expect(describeShopDelete(costco.id, CATALOG, [], [{ shopId: costco.id }, { shopId: safeway.id }], null))
      .toBe('1 remembered receipt line goes too. This can’t be undone.');
  });

  it('names the links, the prices on them, and the trip it ends', () => {
    const links = [
      { ...link('milk', costco.id, 2), lastPriceMinor: 429 },
      link('eggs', costco.id, 1),
      { ...link('bread', safeway.id, 1), lastPriceMinor: 300 },
    ];
    expect(describeShopDelete(costco.id, CATALOG, links, [], costco.id)).toBe(
      '2 items are recorded as coming from here. Deleting the store removes that record. The items stay.'
        + ' The prices recorded here for 1 item go too. Your shopping trip here ends. This can’t be undone.'
    );
  });
});

describe('describeShops', () => {
  const milk = makeItem('Milk', { id: 'milk', purchaseCount: 7 });

  it('says only the purchase count when no store is linked', () => {
    expect(describeShops(milk, [], SHOPS)).toEqual(['Bought 7 times']);
  });

  it('is empty for an item with no history at all', () => {
    expect(describeShops(makeItem('Milk', { id: 'milk' }), [], SHOPS)).toEqual([]);
  });

  it('singularises one purchase', () => {
    const once = makeItem('Milk', { id: 'milk', purchaseCount: 1 });
    expect(describeShops(once, [], SHOPS)).toEqual(['Bought 1 time']);
  });

  it('says "only at" when the single linked store is the whole story', () => {
    expect(describeShops(milk, [link('milk', costco.id, 7)], SHOPS)).toEqual(
      ['Bought 7 times', 'Only at Costco']
    );
  });

  it('says "usually" once two stores are observed', () => {
    const links = [link('milk', costco.id, 6), link('milk', safeway.id, 1)];
    expect(describeShops(milk, links, SHOPS)).toEqual(['Bought 7 times', 'Usually Costco']);
  });

  // The invariant: the item's count is the total, per-store counts are partial.
  // 7 purchases with 6 recorded at Costco must not read as "6 of 7" or claim
  // anything about the seventh.
  it('does not reconcile the totals when a trip carried no store', () => {
    expect(describeShops(milk, [link('milk', costco.id, 6)], SHOPS)).toEqual(
      ['Bought 7 times', 'Only at Costco']
    );
  });

  it('will not say "only at" when another store is asserted by hand', () => {
    const links = [link('milk', costco.id, 6), link('milk', safeway.id, 0)];
    expect(describeShops(milk, links, SHOPS)).toEqual(['Bought 7 times', 'Usually Costco']);
  });

  it('words a purely asserted item as the user’s claim, not as history', () => {
    const fresh = makeItem('Milk', { id: 'milk' });
    expect(describeShops(fresh, [link('milk', costco.id, 0)], SHOPS)).toEqual(['You get it at Costco']);
  });

  it('lists several asserted stores', () => {
    const fresh = makeItem('Milk', { id: 'milk' });
    const links = [link('milk', costco.id, 0), link('milk', safeway.id, 0)];
    expect(describeShops(fresh, links, SHOPS)).toEqual(['You get it at Costco, Safeway']);
  });

  it('keeps the count alongside a purely asserted store', () => {
    // Bought before stores existed, then tagged by hand.
    expect(describeShops(milk, [link('milk', costco.id, 0)], SHOPS)).toEqual(
      ['Bought 7 times', 'You get it at Costco']
    );
  });

  it('adds where it is not stocked as its own trailing clause', () => {
    const links = [link('milk', costco.id, 7), notAt('milk', safeway.id)];
    expect(describeShops(milk, links, SHOPS)).toEqual(
      ['Bought 7 times', 'Only at Costco', 'Not at Safeway']
    );
  });

  it('says only that, when a negative is all there is to say', () => {
    const fresh = makeItem('Milk', { id: 'milk' });
    expect(describeShops(fresh, [notAt('milk', safeway.id)], SHOPS)).toEqual(['Not at Safeway']);
  });

  it('keeps the count when the only store on record has stopped stocking it', () => {
    expect(describeShops(milk, [notAt('milk', costco.id, 7)], SHOPS)).toEqual(
      ['Bought 7 times', 'Not at Costco']
    );
  });

  it('lists several, in store order', () => {
    const links = [notAt('milk', safeway.id), notAt('milk', costco.id)];
    expect(describeShops(milk, links, SHOPS)).toEqual(['Bought 7 times', 'Not at Costco, Safeway']);
  });
});

describe('sellsAisle', () => {
  const pharmacy = makeShop('CVS');
  const scoped = { ...pharmacy, aisles: ['Personal Care', 'Household'] };

  it('lets an unscoped store sell everything', () => {
    expect(sellsAisle(pharmacy, 'Frozen')).toBe(true);
    expect(sellsAisle(pharmacy, OTHER_AISLE)).toBe(true);
  });

  it('is a membership test against what the user listed', () => {
    expect(sellsAisle(scoped, 'Personal Care')).toBe(true);
    expect(sellsAisle(scoped, 'Frozen')).toBe(false);
  });
});

describe('isOutOfRange', () => {
  const pharmacy = { ...makeShop('CVS'), aisles: ['Personal Care'] };
  const tofurky = makeItem('Tofurky', { id: 'tofurky', aisle: 'Frozen' });
  const shampoo = makeItem('Shampoo', { id: 'shampoo', aisle: 'Personal Care' });

  it('is false for every item at an unscoped store', () => {
    expect(isOutOfRange(makeShop('CVS'), tofurky, [])).toBe(false);
  });

  it('is true for an item from an aisle the store was not given', () => {
    expect(isOutOfRange(pharmacy, tofurky, [])).toBe(true);
  });

  it('is false for an item from an aisle it was given', () => {
    expect(isOutOfRange(pharmacy, shampoo, [])).toBe(false);
  });

  // The rule that makes a roughly-drawn range safe: a record about this exact
  // item beats a range drawn round the shop.
  it('lets an observed purchase outrank the range', () => {
    const links = [link('tofurky', pharmacy.id, 4, '2026-03-01T00:00:00.000Z')];
    expect(isOutOfRange(pharmacy, tofurky, links)).toBe(false);
  });

  it('lets a hand-asserted link outrank it too', () => {
    expect(isOutOfRange(pharmacy, tofurky, [link('tofurky', pharmacy.id, 0)])).toBe(false);
  });

  it('is unmoved by a link that is itself a negative', () => {
    expect(isOutOfRange(pharmacy, tofurky, [notAt('tofurky', pharmacy.id)])).toBe(true);
  });

  it('reads only this store\'s own links', () => {
    const elsewhere = [link('tofurky', 'shop-other', 9, '2026-03-01T00:00:00.000Z')];
    expect(isOutOfRange(pharmacy, tofurky, elsewhere)).toBe(true);
  });
});

describe('describeShopAisles', () => {
  it('is null for a store that sells everything', () => {
    expect(describeShopAisles(makeShop('CVS'))).toBeNull();
  });

  it('names one, two and three', () => {
    const at = (aisles: string[]) => describeShopAisles({ ...makeShop('CVS'), aisles });
    expect(at(['Personal Care'])).toBe('Personal Care');
    expect(at(['Personal Care', 'Household'])).toBe('Personal Care and Household');
    expect(at(['Personal Care', 'Household', 'Snacks'])).toBe(
      'Personal Care, Household and Snacks'
    );
  });
});

describe('buildGroceryStoreSections', () => {
  const ORDER = ['Produce', 'Dairy', 'Pantry', OTHER_AISLE];
  const listed = (id: string, overrides: Partial<GroceryItem> = {}) =>
    item(id, { onList: true, ...overrides });
  const ids = (data: GroceryItem[]) => data.map(i => i.id);

  it('ignores anything not on the list', () => {
    const { sections, remaining } = buildGroceryStoreSections(
      [item('milk')], [link('milk', costco.id, 3)], SHOPS, ORDER
    );
    expect(sections).toEqual([]);
    expect(remaining).toBe(0);
  });

  it('files a row under the store it is usually bought at', () => {
    const links = [link('milk', costco.id, 6), link('milk', safeway.id, 1)];
    const { sections } = buildGroceryStoreSections([listed('milk')], links, SHOPS, ORDER);
    expect(sections.map(s => s.shopId)).toEqual([costco.id]);
    expect(sections[0].shopName).toBe('Costco');
  });

  it('falls back to the one store a row is linked to by hand', () => {
    // No purchases anywhere, so primaryShopFor has no habit to report: the
    // hand-assertion is what files it.
    const { sections } = buildGroceryStoreSections(
      [listed('tahini')], [link('tahini', traderJoes.id, 0)], SHOPS, ORDER
    );
    expect(sections.map(s => s.shopId)).toEqual([traderJoes.id]);
  });

  it('files nothing on a guess between two hand-asserted stores', () => {
    const links = [link('tahini', traderJoes.id, 0), link('tahini', safeway.id, 0)];
    const { sections } = buildGroceryStoreSections([listed('tahini')], links, SHOPS, ORDER);
    expect(sections.map(s => s.shopName)).toEqual([NO_STORE_LABEL]);
    expect(sections[0].shopId).toBeNull();
  });

  it('puts a row with no store on record last', () => {
    const { sections } = buildGroceryStoreSections(
      [listed('tahini'), listed('milk')], [link('milk', safeway.id, 2)], SHOPS, ORDER
    );
    expect(sections.map(s => s.shopName)).toEqual(['Safeway', NO_STORE_LABEL]);
  });

  it('never files under a store marked as not stocking it', () => {
    const links = [notAt('milk', costco.id, 9), link('milk', safeway.id, 1)];
    const { sections } = buildGroceryStoreSections([listed('milk')], links, SHOPS, ORDER);
    expect(sections.map(s => s.shopId)).toEqual([safeway.id]);
  });

  it('never files under a store flagged "don\'t suggest"', () => {
    const amazon = { ...makeShop('Amazon', 4), excludeFromSuggestions: true };
    const { sections } = buildGroceryStoreSections(
      [listed('soap')], [link('soap', amazon.id, 5)], [...SHOPS, amazon], ORDER
    );
    expect(sections.map(s => s.shopName)).toEqual([NO_STORE_LABEL]);
  });

  it('orders sections by the user\'s own store order', () => {
    const links = [link('milk', traderJoes.id, 2), link('eggs', costco.id, 2)];
    const { sections } = buildGroceryStoreSections(
      [listed('milk'), listed('eggs')], links, SHOPS, ORDER
    );
    expect(sections.map(s => s.shopName)).toEqual(['Costco', "Trader Joe's"]);
  });

  it('puts the store a running trip is at first', () => {
    const links = [link('milk', traderJoes.id, 2), link('eggs', costco.id, 2)];
    const { sections } = buildGroceryStoreSections(
      [listed('milk'), listed('eggs')], links, SHOPS, ORDER, [], traderJoes.id
    );
    expect(sections.map(s => s.shopName)).toEqual(["Trader Joe's", 'Costco']);
  });

  it('leaves the order alone when the trip\'s store has nothing on the list', () => {
    const links = [link('milk', traderJoes.id, 2), link('eggs', costco.id, 2)];
    const { sections } = buildGroceryStoreSections(
      [listed('milk'), listed('eggs')], links, SHOPS, ORDER, [], safeway.id
    );
    expect(sections.map(s => s.shopName)).toEqual(['Costco', "Trader Joe's"]);
  });

  it('keeps the aisle walk within a store, then the list\'s own order', () => {
    const rows = [
      listed('rice', { aisle: 'Pantry', sortOrder: 1 }),
      listed('yogurt', { aisle: 'Dairy', sortOrder: 5 }),
      listed('milk', { aisle: 'Dairy', sortOrder: 2 }),
      listed('apples', { aisle: 'Produce', sortOrder: 9 }),
    ];
    const links = rows.map(r => link(r.id, costco.id, 1));
    const { sections } = buildGroceryStoreSections(rows, links, SHOPS, ORDER);
    expect(ids(sections[0].data)).toEqual(['apples', 'milk', 'yogurt', 'rice']);
  });

  it('still shows a row whose aisle the walk has never heard of, after the rest', () => {
    const rows = [
      listed('candles', { aisle: 'Seasonal', sortOrder: 1 }),
      listed('milk', { aisle: 'Dairy', sortOrder: 2 }),
    ];
    const { sections } = buildGroceryStoreSections(rows, [], SHOPS, ORDER);
    expect(ids(sections[0].data)).toEqual(['milk', 'candles']);
  });

  it('keeps a just-checked row in its store section while the hold is live', () => {
    const milk = listed('milk', { checked: true });
    const { sections, inCart } = buildGroceryStoreSections(
      [milk], [link('milk', costco.id, 3)], SHOPS, ORDER, [milk.id]
    );
    expect(sections.map(s => s.shopId)).toEqual([costco.id]);
    expect(inCart).toEqual([]);
  });

  it('sinks it into the cart once the hold clears', () => {
    const milk = listed('milk', { checked: true });
    const { sections, inCart, remaining } = buildGroceryStoreSections(
      [milk, listed('eggs')], [link('milk', costco.id, 3)], SHOPS, ORDER
    );
    expect(sections.map(s => s.shopName)).toEqual([NO_STORE_LABEL]);
    expect(ids(inCart)).toEqual(['milk']);
    expect(remaining).toBe(1);
  });

  it('reads only each row\'s own links', () => {
    // Eggs are bought at Safeway, milk at Costco: neither row's links may
    // decide the other's store.
    const links = [link('eggs', safeway.id, 4), link('milk', costco.id, 1)];
    const { sections } = buildGroceryStoreSections(
      [listed('milk'), listed('eggs')], links, SHOPS, ORDER
    );
    expect(sections.map(s => [s.shopName, ids(s.data)])).toEqual([
      ['Costco', ['milk']],
      ['Safeway', ['eggs']],
    ]);
  });

  // #2938: a section is a store you'll be standing in, so it walks that
  // store's own order where it has one.
  describe('with a store that walks an order of its own', () => {
    const rows = [
      listed('apples', { aisle: 'Produce', sortOrder: 1 }),
      listed('milk', { aisle: 'Dairy', sortOrder: 2 }),
      listed('rice', { aisle: 'Pantry', sortOrder: 3 }),
    ];
    const tjWalk = { ...traderJoes, aisleOrder: ['Pantry', 'Dairy', 'Produce'] };
    const shops = [costco, safeway, tjWalk];

    it('walks that store\'s section in its own order', () => {
      const links = rows.map(r => link(r.id, tjWalk.id, 1));
      const { sections } = buildGroceryStoreSections(rows, links, shops, ORDER);
      expect(ids(sections[0].data)).toEqual(['rice', 'milk', 'apples']);
    });

    it('leaves every other store on the usual order', () => {
      const links = rows.map(r => link(r.id, costco.id, 1));
      const { sections } = buildGroceryStoreSections(rows, links, shops, ORDER);
      expect(ids(sections[0].data)).toEqual(['apples', 'milk', 'rice']);
    });

    it('walks the rows with no store in the running trip\'s order', () => {
      const { sections } = buildGroceryStoreSections(rows, [], shops, ORDER, [], tjWalk.id);
      expect(sections.map(s => s.shopName)).toEqual([NO_STORE_LABEL]);
      expect(ids(sections[0].data)).toEqual(['rice', 'milk', 'apples']);
    });

    it('walks them in the usual order with no trip running', () => {
      const { sections } = buildGroceryStoreSections(rows, [], shops, ORDER);
      expect(ids(sections[0].data)).toEqual(['apples', 'milk', 'rice']);
    });
  });
});

describe('shopWalkOrder', () => {
  const USUAL = ['Produce', 'Bakery', 'Dairy', 'Frozen', 'Pantry', OTHER_AISLE];

  it('walks the usual order for a store with none of its own', () => {
    expect(shopWalkOrder(null, USUAL)).toEqual(USUAL);
    expect(shopWalkOrder([], USUAL)).toEqual(USUAL);
  });

  it('walks a full order of the store\'s own as given, Other last', () => {
    expect(shopWalkOrder(['Frozen', 'Pantry', 'Dairy', 'Bakery', 'Produce'], USUAL)).toEqual([
      'Frozen', 'Pantry', 'Dairy', 'Bakery', 'Produce', OTHER_AISLE,
    ]);
  });

  it('puts an aisle the store never named straight after the one before it in the usual order', () => {
    // Bakery is new since the store was arranged. The usual order has it after
    // Produce, so that is where it walks here too, however far Produce moved.
    expect(shopWalkOrder(['Frozen', 'Produce', 'Dairy', 'Pantry'], USUAL)).toEqual([
      'Frozen', 'Produce', 'Bakery', 'Dairy', 'Pantry', OTHER_AISLE,
    ]);
  });

  it('keeps a run of new aisles in their own order', () => {
    const usual = ['Produce', 'Bulk bins', 'Deli', 'Dairy', OTHER_AISLE];
    expect(shopWalkOrder(['Dairy', 'Produce'], usual)).toEqual([
      'Dairy', 'Produce', 'Bulk bins', 'Deli', OTHER_AISLE,
    ]);
  });

  it('puts a new aisle the usual order leads with straight before the one after it', () => {
    const usual = ['Flowers', 'Produce', 'Dairy', OTHER_AISLE];
    expect(shopWalkOrder(['Dairy', 'Produce'], usual)).toEqual([
      'Dairy', 'Flowers', 'Produce', OTHER_AISLE,
    ]);
  });

  it('drops a name the usual order no longer has, and a repeat', () => {
    // "Snacks" was renamed or deleted on another device; the store's copy
    // hasn't caught up yet.
    expect(shopWalkOrder(['Pantry', 'Snacks', 'Dairy', 'Pantry'], ['Dairy', 'Pantry', OTHER_AISLE])).toEqual([
      'Pantry', 'Dairy', OTHER_AISLE,
    ]);
  });

  it('keeps Other last wherever the stored order put it', () => {
    expect(shopWalkOrder([OTHER_AISLE, 'Pantry', 'Dairy'], ['Dairy', 'Pantry', OTHER_AISLE])).toEqual([
      'Pantry', 'Dairy', OTHER_AISLE,
    ]);
  });

  it('walks the usual order when the store\'s names all no longer exist', () => {
    expect(shopWalkOrder(['Snacks', 'Deli'], USUAL)).toEqual(USUAL);
  });
});

describe('shopAisleOrderToSave', () => {
  const USUAL = ['Produce', 'Dairy', 'Pantry', OTHER_AISLE];

  it('keeps an arrangement, without Other', () => {
    expect(shopAisleOrderToSave(['Pantry', 'Dairy', 'Produce', OTHER_AISLE], USUAL)).toEqual([
      'Pantry', 'Dairy', 'Produce',
    ]);
  });

  it('saves nothing for an order that walks the same as the usual one', () => {
    expect(shopAisleOrderToSave(['Produce', 'Dairy', 'Pantry'], USUAL)).toBeNull();
  });

  it('compares as walked, so a partial list that fills in to the usual order is nothing too', () => {
    expect(shopAisleOrderToSave(['Produce', 'Pantry'], USUAL)).toBeNull();
  });

  it('fills in and cleans up what it keeps', () => {
    expect(shopAisleOrderToSave(['Pantry', 'Snacks', 'Pantry', 'Produce'], USUAL)).toEqual([
      'Pantry', 'Produce', 'Dairy',
    ]);
  });

  it('saves nothing for an empty order', () => {
    expect(shopAisleOrderToSave([], USUAL)).toBeNull();
  });
});

describe('describeOwnAisleOrders', () => {
  it('is null when every store walks the usual order', () => {
    expect(describeOwnAisleOrders([makeShop('Costco'), makeShop('Safeway')])).toBeNull();
  });

  it('names one store, and says where its order is set', () => {
    const tj = { ...makeShop("Trader Joe's"), aisleOrder: ['Pantry'] };
    expect(describeOwnAisleOrders([makeShop('Costco'), tj])).toBe(
      "Trader Joe's keeps its own order, set while shopping there."
    );
  });

  it('names several, in store order', () => {
    const own = (name: string) => ({ ...makeShop(name), aisleOrder: ['Pantry'] });
    expect(describeOwnAisleOrders([own('Costco'), makeShop('Safeway'), own('Aldi'), own('Target')])).toBe(
      'Costco, Aldi and Target keep their own orders, set while shopping at each.'
    );
  });
});

describe('linksForItem', () => {
  it('gives one item\'s links, in order, as filtering every link for it would', () => {
    const links = [link('a', 's1', 1), link('b', 's1', 1), link('a', 's2', 1), link('c', 's3', 1)];
    for (const id of ['a', 'b', 'c', 'nobody']) {
      expect(linksForItem(links, id)).toEqual(links.filter(l => l.itemId === id));
    }
    // One bucketing per array, and a new one for a new array.
    expect(linksForItem(links, 'a')).toBe(linksForItem(links, 'a'));
    expect(linksForItem([...links, link('a', 's4', 1)], 'a')).toHaveLength(3);
  });
});

