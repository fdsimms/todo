import {
  buildKitchenSections,
  compareKitchenEntries,
  kitchenFacts,
  kitchenRowFacts,
  FREEZER_SECTION,
  FRIDGE_SECTION,
  kitchenEntryId,
  kitchenInventory,
  kitchenLinkUrl,
  pantrySectionColorOf,
  parseKitchenEntryId,
  PORTION_LABEL,
  useUpEntries,
} from '../utils/kitchenInventory';
import { DEFAULT_AISLES } from '../utils/groceryAisles';
import { groceryNameKey } from '../utils/groceryParse';
import { OUT_OF_IT_UNTIL } from '../utils/grocerySuggest';
import { aisleColorOf } from '../utils/sectionColor';
import { PORTION_PRODUCT_KEY, type GroceryItem, type ItemProduct, type Leftover } from '../types';

/** A local wall-clock time as the ISO instant the app stores, so the suite reads the same in any zone. */
const localIso = (local: string) => new Date(local).toISOString();

let productSeq = 0;

// The chain here reaches dateUtils (day keys) which reaches the settings store
// for dayResetTime — which nothing here needs, since a day key is a calendar
// day and carries no time at all. Same stub leftovers.test.ts uses.
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => ({ dayResetTime: '00:00' }) },
}));

// A Thursday, mid-afternoon — the whole module is calendar-day arithmetic, so
// pinning "now" is what stops this being a different test at 23:59.
const NOW = new Date(2026, 7, 13, 15, 0, 0);

function daysAgo(n: number): string {
  return new Date(NOW.getTime() - n * 86_400_000).toISOString();
}

let seq = 0;

/** On hand by an explicit assertion, so no purchase history has to be staged. */
function makeItem(overrides: Partial<GroceryItem> & { name: string }): GroceryItem {
  const name = overrides.name;
  seq += 1;
  return {
    nameFromScan: false,
    id: `gi-${seq}`,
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
    onHandUntil: daysAgo(-5),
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

function makeLeftover(overrides: Partial<Leftover> & { title: string }): Leftover {
  seq += 1;
  return {
    id: `lo-${seq}`,
    recipeId: null,
    sourceEntryId: null,
    storedAt: daysAgo(2),
    keepUntil: '2026-08-16',
    finishedAt: null,
    outcome: null,
    frozenAt: null,
    weightG: null,
    nutrition: null,
    createdAt: daysAgo(2),
    useUpTask: null,
    ...overrides,
  };
}

// ─── kitchenInventory ───────────────────────────────────────────────────────

describe('kitchenInventory', () => {
  it('merges the pantry and the fridge into one list', () => {
    const entries = kitchenInventory(
      [makeItem({ name: 'Rice' })],
      [makeLeftover({ title: 'Chilli' })],
      NOW
    );
    expect(entries.map(e => [e.kind, e.title])).toEqual([
      ['leftover', 'Chilli'],
      ['grocery', 'Rice'],
    ]);
  });

  it('prefixes the list key by kind but keeps the store key its own field', () => {
    const item = makeItem({ name: 'Rice' });
    const [entry] = kitchenInventory([item], [], NOW);
    expect(entry.id).toBe(`grocery-${item.id}`);
    expect(entry.sourceId).toBe(item.id);
  });

  it('is exactly what probablyHaveReason answers for, and leaves "marked as on hand" to the pill', () => {
    const marked = makeItem({ name: 'Rice' });
    const out = makeItem({ name: 'Olive oil', onHandUntil: daysAgo(1) });
    const unknown = makeItem({ name: 'Saffron', onHandUntil: null });

    const entries = kitchenInventory([marked, out, unknown], [], NOW);
    expect(entries.map(e => e.title)).toEqual(['Rice']);
    // The row's "Have it" pill says this already, so the caption doesn't.
    expect(entries[0].reasons).toEqual([]);
  });

  it('keeps a purchase guess, which says something the pill does not', () => {
    const item = makeItem({
      name: 'Bread', onHandUntil: null, purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(2),
    });
    const [entry] = kitchenInventory([item], [], NOW);
    expect(entry.reasons).not.toEqual([]);
  });

  it('leaves a use-by day on a row the pantry no longer vouches for out of it', () => {
    // expiresAt outlives the food — nothing clears it when the bag is
    // finished — so an "Out of it" row must not stay in the kitchen for ever
    // on the strength of a stale date.
    const out = makeItem({ name: 'Spinach', onHandUntil: daysAgo(1), expiresAt: '2026-08-14' });
    expect(kitchenInventory([out], [], NOW)).toEqual([]);
  });

  it('drops a leftover that has been closed out', () => {
    const eaten = makeLeftover({ title: 'Chilli', finishedAt: daysAgo(1), outcome: 'eaten' });
    expect(kitchenInventory([], [eaten], NOW)).toEqual([]);
  });

  it('reads a perishable through the same ladder as a container', () => {
    const spinach = makeItem({ name: 'Spinach', expiresAt: '2026-08-14' });
    const chilli = makeLeftover({ title: 'Chilli', keepUntil: '2026-08-14' });
    const [fridge, pantry] = kitchenInventory([spinach], [chilli], NOW);
    expect(fridge.freshness).toBe('soon');
    expect(pantry.freshness).toBe('soon');
    expect(fridge.useByCaption).toBe('Use by tomorrow');
    expect(pantry.useByCaption).toBe('Use by tomorrow');
  });

  it('leaves a pantry row with no use-by day off the ladder entirely', () => {
    const [entry] = kitchenInventory([makeItem({ name: 'Rice' })], [], NOW);
    expect(entry.useBy).toBeNull();
    expect(entry.freshness).toBeNull();
    expect(entry.daysLeft).toBeNull();
    expect(entry.useByCaption).toBe('');
    // …and with nothing to say it has no caption, rather than a lone separator.
    expect(entry.caption).toBe('');
  });

  it('composes a caption from the reason and the use-by clause', () => {
    const [entry] = kitchenInventory(
      [makeItem({ name: 'Spinach', expiresAt: '2026-08-13' })],
      [],
      NOW
    );
    expect(entry.caption).toBe('Use by today');
  });

  it('keeps a row that is also on the list, and says so', () => {
    const [entry] = kitchenInventory([makeItem({ name: 'Rice', onList: true })], [], NOW);
    expect(entry.onList).toBe(true);
  });

  it('files a container in the fridge and a catalog row in its aisle', () => {
    const entries = kitchenInventory(
      [makeItem({ name: 'Rice', aisle: 'Pantry' })],
      [makeLeftover({ title: 'Chilli' })],
      NOW
    );
    expect(entries.map(e => e.section)).toEqual([FRIDGE_SECTION, 'Pantry']);
  });
});

// ─── compareKitchenEntries ──────────────────────────────────────────────────

describe('compareKitchenEntries', () => {
  it('puts what is on a clock ahead of what is not', () => {
    const entries = kitchenInventory(
      [makeItem({ name: 'Rice' }), makeItem({ name: 'Spinach', expiresAt: '2026-08-20' })],
      [],
      NOW
    );
    expect(entries.map(e => e.title)).toEqual(['Spinach', 'Rice']);
  });

  it('ranks by the day itself, so over leads due leads soon leads fresh', () => {
    const entries = kitchenInventory(
      [
        makeItem({ name: 'Fresh', expiresAt: '2026-08-20' }),
        makeItem({ name: 'Due', expiresAt: '2026-08-13' }),
        makeItem({ name: 'Over', expiresAt: '2026-08-11' }),
        makeItem({ name: 'Soon', expiresAt: '2026-08-14' }),
      ],
      [],
      NOW
    );
    expect(entries.map(e => e.freshness)).toEqual(['over', 'due', 'soon', 'fresh']);
  });

  it('orders a catalog row and a packet row by name, whichever comes first', () => {
    const [zucchini] = kitchenInventory([makeItem({ name: 'Zucchini' })], [], NOW);
    const apples = { ...zucchini, id: 'product:p1', kind: 'product' as const, title: 'Apples' };
    expect(compareKitchenEntries(zucchini, apples)).toBeGreaterThan(0);
    expect(compareKitchenEntries(apples, zucchini)).toBeLessThan(0);
  });

  it('breaks a tie toward the container — a cooked portion spoils harder', () => {
    const entries = kitchenInventory(
      [makeItem({ name: 'Spinach', expiresAt: '2026-08-13' })],
      [makeLeftover({ title: 'Zucchini bake', keepUntil: '2026-08-13' })],
      NOW
    );
    expect(entries.map(e => e.title)).toEqual(['Zucchini bake', 'Spinach']);
  });

  it('falls back to the name, so the order does not depend on insertion', () => {
    const entries = kitchenInventory(
      [makeItem({ name: 'Rice' }), makeItem({ name: 'Flour' })],
      [],
      NOW
    );
    expect(entries.map(e => e.title)).toEqual(['Flour', 'Rice']);
  });

  it('is the sort kitchenInventory already applied', () => {
    const entries = kitchenInventory(
      [makeItem({ name: 'Rice' }), makeItem({ name: 'Spinach', expiresAt: '2026-08-14' })],
      [makeLeftover({ title: 'Chilli', keepUntil: '2026-08-11' })],
      NOW
    );
    expect([...entries].sort(compareKitchenEntries)).toEqual(entries);
  });
});

// ─── useUpEntries / the summaries ───────────────────────────────────────────

describe('useUpEntries', () => {
  it('is what is down to its last day or past it, in rank order', () => {
    const entries = kitchenInventory(
      [
        makeItem({ name: 'Rice' }),
        makeItem({ name: 'Milk', expiresAt: '2026-08-20' }),
        makeItem({ name: 'Spinach', expiresAt: '2026-08-14' }),
      ],
      [makeLeftover({ title: 'Chilli', keepUntil: '2026-08-12' })],
      NOW
    );
    expect(useUpEntries(entries).map(e => e.title)).toEqual(['Chilli', 'Spinach']);
  });

  it('is empty rather than a placeholder when nothing is dying', () => {
    const entries = kitchenInventory([makeItem({ name: 'Rice' })], [], NOW);
    expect(useUpEntries(entries)).toEqual([]);
  });
});

describe('kitchenRowFacts', () => {
  it('gives each reason a line, and says when it is on the list', () => {
    expect(kitchenRowFacts({ reasons: ['last bought Aug 9', 'opened Aug 12'], onList: true }))
      .toEqual(['Last bought Aug 9', 'Opened Aug 12', 'On the list']);
  });

  it('leaves the freezer to the heading and the Frozen line', () => {
    expect(kitchenRowFacts({ reasons: ['in the freezer'], onList: false })).toEqual([]);
  });
});

describe('kitchenFacts', () => {
  it('says nothing at all about an empty kitchen', () => {
    expect(kitchenFacts([])).toEqual([]);
  });

  it('counts, and adds the use-up clause only when there is one', () => {
    const quiet = kitchenInventory([makeItem({ name: 'Rice' })], [], NOW);
    expect(kitchenFacts(quiet)).toEqual(['1 thing in the pantry']);

    const urgent = kitchenInventory(
      [makeItem({ name: 'Rice' }), makeItem({ name: 'Spinach', expiresAt: '2026-08-13' })],
      [makeLeftover({ title: 'Chilli', keepUntil: '2026-08-12' })],
      NOW
    );
    expect(kitchenFacts(urgent)).toEqual(['3 things in the pantry', '2 to use up']);
  });
});

// ─── buildKitchenSections ───────────────────────────────────────────────────

describe('pantrySectionColorOf', () => {
  it('gives an aisle the color it has on Groceries', () => {
    DEFAULT_AISLES.forEach(aisle => expect(pantrySectionColorOf(aisle)).toBe(aisleColorOf(aisle)));
  });

  it('sets the fridge, the freezer and the first aisle after them apart', () => {
    const colors = [FRIDGE_SECTION, FREEZER_SECTION, DEFAULT_AISLES[0]].map(pantrySectionColorOf);
    expect(new Set(colors).size).toBe(3);
  });
});

describe('buildKitchenSections', () => {
  const marked = (name: string, aisle: string, expiresAt: string | null = null) =>
    makeItem({ name, aisle, expiresAt });

  const sectionsOf = (
    items: GroceryItem[],
    leftovers: Leftover[],
    aisleOrder: string[],
    query = ''
  ) => buildKitchenSections(kitchenInventory(items, leftovers, NOW), aisleOrder, query);

  it('cuts the pantry into aisles in walk order', () => {
    const sections = sectionsOf(
      [marked('Rice', 'Pantry'), marked('Milk', 'Dairy & Eggs')],
      [],
      ['Dairy & Eggs', 'Pantry']
    );
    expect(sections.map(s => s.section)).toEqual(['Dairy & Eggs', 'Pantry']);
    expect(sections[0].data.map(e => e.title)).toEqual(['Milk']);
  });

  it('leads with the fridge, which is a place rather than an aisle', () => {
    const sections = sectionsOf(
      [marked('Milk', 'Dairy & Eggs')],
      [makeLeftover({ title: 'Chilli' })],
      ['Dairy & Eggs']
    );
    expect(sections.map(s => s.section)).toEqual([FRIDGE_SECTION, 'Dairy & Eggs']);
  });

  it('has no fridge heading when nothing is in it', () => {
    const sections = sectionsOf([marked('Rice', 'Pantry')], [], ['Pantry']);
    expect(sections.map(s => s.section)).toEqual(['Pantry']);
  });

  it('still renders an aisle the order has never heard of', () => {
    const sections = sectionsOf([marked('Steak', 'Butcher')], [], ['Produce']);
    expect(sections.map(s => s.section)).toEqual(['Butcher']);
  });

  it('drops an aisle with nothing on hand in it', () => {
    const sections = sectionsOf([marked('Rice', 'Pantry')], [], ['Produce', 'Pantry']);
    expect(sections.map(s => s.section)).toEqual(['Pantry']);
  });

  it('sorts within an aisle by urgency, then by name', () => {
    const sections = sectionsOf(
      [marked('Rice', 'Pantry'), marked('Flour', 'Pantry'), marked('Bread', 'Pantry', '2026-08-13')],
      [],
      ['Pantry']
    );
    expect(sections[0].data.map(e => e.title)).toEqual(['Bread', 'Flour', 'Rice']);
  });

  it('filters by name, so "do I have flour" is one field away', () => {
    const sections = sectionsOf(
      [marked('Rice', 'Pantry'), marked('Flour', 'Pantry')],
      [],
      ['Pantry'],
      'flo'
    );
    expect(sections[0].data.map(e => e.title)).toEqual(['Flour']);
  });

  it('matches a container by name too', () => {
    const sections = sectionsOf(
      [marked('Rice', 'Pantry')],
      [makeLeftover({ title: 'Chilli' })],
      ['Pantry'],
      'chil'
    );
    expect(sections.map(s => s.section)).toEqual([FRIDGE_SECTION]);
  });

  it('is empty rather than unfiltered when nothing matches', () => {
    expect(sectionsOf([marked('Rice', 'Pantry')], [], ['Pantry'], 'saffron')).toEqual([]);
  });

  it('finds a two-word name typed in the other order', () => {
    const sections = sectionsOf([marked('Peanut butter', 'Pantry')], [], ['Pantry'], 'butter peanut');
    expect(sections.flatMap(s => s.data.map(e => e.title))).toEqual(['Peanut butter']);
  });
});

describe('kitchenEntryId', () => {
  it('kind-prefixes the raw id — what KitchenEntry.id is built from', () => {
    expect(kitchenEntryId('grocery', 'abc123')).toBe('grocery-abc123');
    expect(kitchenEntryId('leftover', 'abc123')).toBe('leftover-abc123');
  });
});

describe('parseKitchenEntryId', () => {
  it('round-trips what kitchenEntryId built', () => {
    expect(parseKitchenEntryId(kitchenEntryId('grocery', 'abc123')))
      .toEqual({ kind: 'grocery', sourceId: 'abc123' });
    expect(parseKitchenEntryId(kitchenEntryId('leftover', 'abc123')))
      .toEqual({ kind: 'leftover', sourceId: 'abc123' });
  });

  it('splits on the first hyphen, since a generated id may hold others', () => {
    expect(parseKitchenEntryId('grocery-ab-cd-ef'))
      .toEqual({ kind: 'grocery', sourceId: 'ab-cd-ef' });
  });

  it('refuses anything that is not one of these', () => {
    expect(parseKitchenEntryId('recipe-abc')).toBeNull();
    expect(parseKitchenEntryId('grocery-')).toBeNull();
    expect(parseKitchenEntryId('-abc')).toBeNull();
    expect(parseKitchenEntryId('grocery')).toBeNull();
    expect(parseKitchenEntryId('')).toBeNull();
  });
});

describe('kitchenLinkUrl', () => {
  it('is the bare kitchen link when no entry is named', () => {
    expect(kitchenLinkUrl()).toBe('dundundun://kitchen');
    expect(kitchenLinkUrl(null)).toBe('dundundun://kitchen');
  });

  it('names one entry, so the sheet can open straight to it', () => {
    expect(kitchenLinkUrl(kitchenEntryId('grocery', 'abc123'))).toBe(
      'dundundun://kitchen?item=grocery-abc123'
    );
  });
});

// ─── the freezer ────────────────────────────────────────────────────────────

describe('the freezer', () => {
  const FROZEN_ON = localIso('2026-07-12T09:00');

  it('files a frozen catalog row under the freezer rather than its aisle', () => {
    const peas = makeItem({ name: 'Peas', aisle: 'Frozen', frozenAt: FROZEN_ON });
    const [entry] = kitchenInventory([peas], [], NOW);
    expect(entry.section).toBe(FREEZER_SECTION);
  });

  it('files a frozen container under the freezer rather than the fridge', () => {
    const chilli = makeLeftover({ title: 'Chilli', frozenAt: FROZEN_ON });
    const [entry] = kitchenInventory([], [chilli], NOW);
    expect(entry.section).toBe(FREEZER_SECTION);
  });

  // The suspension, seen from the row: the stored day is still on the record
  // and none of it reaches the view model.
  it('suspends the countdown without the row having lost its day', () => {
    const spinach = makeItem({ name: 'Spinach', expiresAt: '2026-08-14', frozenAt: FROZEN_ON });
    const [entry] = kitchenInventory([spinach], [], NOW);
    expect(entry.useBy).toBeNull();
    expect(entry.freshness).toBeNull();
    expect(entry.daysLeft).toBeNull();
    expect(spinach.expiresAt).toBe('2026-08-14');
  });

  it('says where it is and when it went in, in the two caption halves', () => {
    const spinach = makeItem({ name: 'Spinach', expiresAt: '2026-08-14', frozenAt: FROZEN_ON });
    const [entry] = kitchenInventory([spinach], [], NOW);
    expect(entry.reasons).toEqual(['in the freezer']);
    expect(entry.useByCaption).toBe('Frozen Jul 12');
    expect(entry.caption).toBe('in the freezer, Frozen Jul 12');
  });

  // The reason the freezer had to reach probablyHaveReason: the purchase window
  // is two weeks and a freezer is measured in months, so without it the food
  // would quietly leave the kitchen while sitting in the kitchen.
  it('keeps a frozen row in the pantry long past its purchase window', () => {
    const chicken = makeItem({
      name: 'Chicken',
      onHandUntil: null,
      purchaseCount: 1,
      lastPurchasedAt: daysAgo(60),
      frozenAt: FROZEN_ON,
    });
    expect(kitchenInventory([chicken], [], NOW)).toHaveLength(1);
    expect(kitchenInventory([{ ...chicken, frozenAt: null }], [], NOW)).toHaveLength(0);
  });

  // The ✕ on a Pantry row writes exactly this bit, so if the freezer outranked
  // it the button would look dead on a frozen row.
  it('lets an explicit "Out of it" outrank the freezer, so the ✕ still works', () => {
    const chicken = makeItem({
      name: 'Chicken',
      frozenAt: FROZEN_ON,
      onHandUntil: OUT_OF_IT_UNTIL,
    });
    expect(kitchenInventory([chicken], [], NOW)).toHaveLength(0);
  });

  it('never counts a frozen row as something to use up', () => {
    const spinach = makeItem({ name: 'Spinach', expiresAt: '2026-08-10', frozenAt: FROZEN_ON });
    expect(useUpEntries(kitchenInventory([spinach], [], NOW))).toHaveLength(0);
    expect(useUpEntries(kitchenInventory([{ ...spinach, frozenAt: null }], [], NOW))).toHaveLength(1);
  });

  it('leads with the fridge, then the freezer, then the aisles', () => {
    const sections = buildKitchenSections(
      kitchenInventory(
        [
          makeItem({ name: 'Peas', aisle: 'Frozen', frozenAt: FROZEN_ON }),
          makeItem({ name: 'Flour', aisle: 'Baking' }),
        ],
        [makeLeftover({ title: 'Chilli' })],
        NOW
      ),
      ['Baking', 'Frozen'],
    );
    expect(sections.map(s => s.section)).toEqual([FRIDGE_SECTION, FREEZER_SECTION, 'Baking']);
  });

  it('puts both kinds of frozen thing under the one heading', () => {
    const sections = buildKitchenSections(
      kitchenInventory(
        [makeItem({ name: 'Peas', frozenAt: FROZEN_ON })],
        [makeLeftover({ title: 'Chilli', frozenAt: FROZEN_ON })],
        NOW
      ),
      [],
    );
    expect(sections).toHaveLength(1);
    expect(sections[0].section).toBe(FREEZER_SECTION);
    expect(sections[0].data.map(e => e.title).sort()).toEqual(['Chilli', 'Peas']);
  });
});

// ─── opened, and running low ────────────────────────────────────────────────

describe('the two other pantry states', () => {
  it('adds the opening to the reason half, where the evidence lives', () => {
    const salsa = makeItem({
      name: 'Salsa',
      expiresAt: '2026-08-14',
      openedAt: localIso('2026-08-12T09:00'),
    });
    const [entry] = kitchenInventory([salsa], [], NOW);

    expect(entry.reasons).toContain('opened Aug 12');
    // The clock half is untouched: opening is evidence about the jar, not a
    // state of the countdown.
    expect(entry.useByCaption).toBe('Use by tomorrow');
  });

  // A frozen row has already replaced the reason with the freezer, and naming
  // two places for one jar reads as a contradiction.
  it('drops the opening clause on a frozen row', () => {
    const salsa = makeItem({
      name: 'Salsa',
      openedAt: localIso('2026-08-12T09:00'),
      frozenAt: localIso('2026-08-12T09:00'),
    });
    const [entry] = kitchenInventory([salsa], [], NOW);

    expect(entry.reasons).toEqual(['in the freezer']);
  });

  // The distinction from "Out of it": there's some left, so it's still in the
  // kitchen and a week plan still counts it.
  it('keeps a running-low row in the pantry, saying so', () => {
    const flour = makeItem({
      name: 'Flour',
      onHandUntil: null,
      runningLowAt: localIso('2026-08-12T09:00'),
    });
    const [entry] = kitchenInventory([flour], [], NOW);

    expect(entry.reasons).toEqual(['running low']);
  });

  it('still lets "Out of it" outrank running low', () => {
    const flour = makeItem({
      name: 'Flour',
      runningLowAt: localIso('2026-08-12T09:00'),
      onHandUntil: OUT_OF_IT_UNTIL,
    });
    expect(kitchenInventory([flour], [], NOW)).toHaveLength(0);
  });
});

// ─── boxes: two packets of one item, in two places ──────────────────────────

describe('a box of its own', () => {
  // The ids are `p-<n>` and rows sort on them as strings, so a counter that
  // crossed from 9 to 10 flipped "keyed apart" below. Restarting it per test
  // makes the ids the same whichever test ran first.
  beforeEach(() => {
    productSeq = 0;
  });

  function makeProduct(overrides: Partial<ItemProduct> & { itemId: string }): ItemProduct {
    return {
      id: `p-${++productSeq}`,
      brand: null,
      variant: null,
      productKey: `k-${productSeq}`,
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
      createdAt: daysAgo(200),
      ...overrides,
    };
  }

  const bought = (name: string, aisle = 'Bakery') =>
    makeItem({
      name, aisle, purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(2),
    });

  it('draws one row for an item however many boxes it has, naming the boxes', () => {
    const item = bought('Vegan ground beef', 'Meat');
    const beyond = makeProduct({ itemId: item.id, brand: 'Beyond', onHandUntil: daysAgo(-5) });
    const impossible = makeProduct({ itemId: item.id, brand: 'Impossible', onHandUntil: daysAgo(-5) });

    const entries = kitchenInventory([item], [], NOW, [beyond, impossible]);
    expect(entries.map(e => e.id)).toEqual([kitchenEntryId('grocery', item.id)]);
    expect(entries[0].title).toBe('Vegan ground beef');
    expect(entries[0].productName).toBe('Beyond, Impossible');
    // A folded row is the item's, so its actions are the item's.
    expect(entries[0].kind).toBe('grocery');
    expect(entries[0].itemId).toBeNull();
  });

  it('names no product on an item row nobody has named a box for', () => {
    const item = bought('Bread');
    expect(kitchenInventory([item], [], NOW)[0].productName).toBeNull();
  });

  it('keeps a frozen or opened box visible on the folded row', () => {
    const item = bought('Bread');
    const frozen = makeProduct({ itemId: item.id, brand: "Arnold's", frozenAt: daysAgo(9) });
    const [entry] = kitchenInventory([item], [], NOW, [frozen]);
    expect(entry.productName).toBe("Arnold's");
    expect(entry.reasons).toContain('in the freezer');
  });

  it('folds two boxes with no item row of their own into one item row', () => {
    const item = makeItem({ name: 'Bread', aisle: 'Bakery', onHandUntil: null, purchaseCount: 0 });
    const a = makeProduct({ itemId: item.id, brand: "Arnold's", onHandUntil: daysAgo(-5) });
    const b = makeProduct({ itemId: item.id, brand: 'Store brand', onHandUntil: daysAgo(-5) });
    const entries = kitchenInventory([item], [], NOW, [a, b]);
    expect(entries).toHaveLength(1);
    expect(entries[0].kind).toBe('grocery');
    expect(entries[0].sourceId).toBe(item.id);
    expect(entries[0].productName).toContain("Arnold's");
    expect(entries[0].productName).toContain('Store brand');
  });

  it('counts down the soonest use-by day of the boxes it folds', () => {
    const item = bought('Bread');
    item.expiresAt = '2026-08-20';
    const box = makeProduct({ itemId: item.id, brand: "Arnold's", onHandUntil: daysAgo(-5), expiresAt: '2026-08-14' });
    const [entry] = kitchenInventory([item], [], NOW, [box]);
    expect(entry.useBy).toBe('2026-08-14');
    expect(entry.useByCaption).toBe('Use by tomorrow');
  });

  it('keeps the box name out of the reason, so the row can weight it apart', () => {
    // It's the only thing telling two same-titled rows apart, so the row draws
    // it in its own weight rather than as more caption — but the accessible
    // line still reads as one sentence.
    const item = bought('Bread');
    const box = makeProduct({ itemId: item.id, brand: "Arnold's", onHandUntil: daysAgo(-5) });
    const entry = kitchenInventory([item], [], NOW, [box]).find(e => e.productName)!;
    expect(entry.productName).toBe("Arnold's");
    expect(entry.reasons).toEqual([]);
    expect(entry.caption).toBe("Arnold's");
  });

  it('still reads as one sentence when the box has a clock and an opening', () => {
    const item = bought('Salsa', 'Condiments');
    const box = makeProduct({
      itemId: item.id, brand: 'Herdez', onHandUntil: daysAgo(-5),
      openedAt: daysAgo(2), expiresAt: '2026-08-14',
    });
    const entry = kitchenInventory([item], [], NOW, [box]).find(e => e.productName)!;
    expect(entry.caption).toBe('Herdez, opened Aug 11, Use by tomorrow');
  });

  it('counts down a box off its own use-by day, ahead of the item\'s', () => {
    const item = bought('Bread');
    item.expiresAt = '2026-08-20';
    const box = makeProduct({ itemId: item.id, brand: "Arnold's", onHandUntil: daysAgo(-5), expiresAt: '2026-08-14' });
    const entry = kitchenInventory([item], [], NOW, [box]).find(e => e.productName)!;
    expect(entry.useBy).toBe('2026-08-14');
  });

  it('falls back to the item\'s use-by day for a box that has none of its own', () => {
    // A shelf life is a fact about the food, not about the brand, so an
    // unopened packet is answerable to the day the purchase set.
    const item = bought('Bread');
    item.expiresAt = '2026-08-20';
    const box = makeProduct({ itemId: item.id, brand: "Arnold's", onHandUntil: daysAgo(-5) });
    const entry = kitchenInventory([item], [], NOW, [box]).find(e => e.productName)!;
    expect(entry.useBy).toBe('2026-08-20');
  });

  it('does not count down the item\'s paused day under a box that falls back to it', () => {
    // The item row is frozen, so its day is suspended; a box with no day of
    // its own borrows the day and the pause together.
    const item = bought('Bread');
    item.expiresAt = '2026-08-01';
    item.frozenAt = daysAgo(3);
    const box = makeProduct({ itemId: item.id, brand: "Arnold's", onHandUntil: daysAgo(-5) });
    const entry = kitchenInventory([item], [], NOW, [box]).find(e => e.productName)!;
    expect(entry.useBy).toBeNull();
  });

  it('suspends a frozen box\'s countdown without losing the day', () => {
    const item = bought('Bread');
    const box = makeProduct({
      itemId: item.id, brand: "Arnold's", frozenAt: daysAgo(9), expiresAt: '2026-08-14',
    });
    const entry = kitchenInventory([item], [], NOW, [box]).find(e => e.productName)!;
    expect(entry.useBy).toBeNull();
    expect(entry.freshness).toBeNull();
    expect(box.expiresAt).toBe('2026-08-14');
  });

  it('carries the item id, which is what the ✕ and the drop need', () => {
    const item = bought('Bread');
    const box = makeProduct({ itemId: item.id, brand: "Arnold's", onHandUntil: daysAgo(-5) });
    // Alone (the item has no claim of its own), the box keeps its own row and
    // its actions are about that packet, so it carries the item id.
    const quiet = makeItem({ name: 'Bread', onHandUntil: null, purchaseCount: 0 });
    const lone = makeProduct({ itemId: quiet.id, brand: "Arnold's", onHandUntil: daysAgo(-5) });
    const entries = kitchenInventory([quiet], [], NOW, [lone]);
    expect(entries).toHaveLength(1);
    expect(entries[0].kind).toBe('product');
    expect(entries[0].itemId).toBe(quiet.id);
    // Folded into an item row that has a claim of its own, it is the item's.
    expect(kitchenInventory([item], [], NOW, [box])[0].itemId).toBeNull();
  });

  it('leaves a box search-matchable by its item\'s name', () => {
    const item = bought('Bread');
    const box = makeProduct({ itemId: item.id, brand: "Arnold's", onHandUntil: daysAgo(-5) });
    const entry = kitchenInventory([item], [], NOW, [box]).find(e => e.productName)!;
    expect(entry.matchKey).toBe(item.nameKey);
  });

  it('is exactly today\'s behaviour for an item nobody has said anything about', () => {
    const item = bought('Bread');
    const silent = makeProduct({ itemId: item.id, brand: "Arnold's" });
    expect(kitchenInventory([item], [], NOW, [silent])).toEqual(kitchenInventory([item], [], NOW));
  });
});

// ─── a split pack: the frozen portion (#2925) ───────────────────────────────

describe('a frozen portion', () => {
  /** Chicken bought yesterday, counting down, with half of the pack frozen. */
  function split(itemOverrides: Partial<GroceryItem> = {}) {
    const item = makeItem({
      name: 'Chicken thighs', aisle: 'Meat', onHandUntil: null,
      purchaseCount: 1, createdAt: daysAgo(30), lastPurchasedAt: daysAgo(1),
      expiresAt: '2026-08-15',
      ...itemOverrides,
    });
    const portion: ItemProduct = {
      id: `p-${++productSeq}`, itemId: item.id, brand: null, variant: null,
      productKey: PORTION_PRODUCT_KEY, isPortion: true,
      rating: null, nutrition: null, note: '', purchaseCount: 0, lastPurchasedAt: null,
      gtin: null, onHandUntil: null, expiresAt: null, frozenAt: daysAgo(1), openedAt: null,
      createdAt: daysAgo(1),
    };
    return { item, portion };
  }

  it('files the frozen half under the freezer and leaves the rest counting down in its aisle', () => {
    const { item, portion } = split();
    const entries = kitchenInventory([item], [], NOW, [portion]);

    const whole = entries.find(e => e.kind === 'grocery')!;
    expect(whole.section).toBe('Meat');
    expect(whole.useBy).toBe('2026-08-15');

    const frozen = entries.find(e => e.kind === 'product')!;
    expect(frozen.sourceId).toBe(portion.id);
    expect(frozen.section).toBe(FREEZER_SECTION);
    expect(frozen.useBy).toBeNull();
    expect(frozen.title).toBe('Chicken thighs');
  });

  it('names the row a portion, since there is no brand to name it by', () => {
    const { item, portion } = split();
    const frozen = kitchenInventory([item], [], NOW, [portion]).find(e => e.kind === 'product')!;
    expect(frozen.productName).toBe(PORTION_LABEL);
    expect(frozen.caption).toBe('Portion, in the freezer, Frozen Aug 12');
  });

  it('keeps the frozen half in the pantry once the rest is marked out of it', () => {
    const { item, portion } = split({ onHandUntil: OUT_OF_IT_UNTIL, expiresAt: null });
    const entries = kitchenInventory([item], [], NOW, [portion]);
    expect(entries.map(e => e.id)).toEqual([kitchenEntryId('product', portion.id)]);
  });
});
