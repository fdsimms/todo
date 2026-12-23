import type { GroceryItem, GroceryListEntry, ItemProduct, MealPlanEntry, Recipe, RecipeIngredient } from '../types';
import { groceryNameKey } from '../utils/groceryParse';
import { choiceGroupKey, makeComponent } from '../utils/recipeComponents';
import {
  collectPlannedIngredients,
  hasShoppableMeals,
  plannedIngredientsForRecipe,
  parseQuantityAmount,
  mergeQuantities,
  describeQuantities,
  classifyPlanned,
  plannedCatalogIndex,
  restockRows,
  consumedRows,
  cookOpenedIds,
  cookedConsumption,
  openedAtForCook,
  groupBySourceRecipe,
  mealCreditIds,
  rowsLeftBehind,
  describeLeftBehind,
  type ClassifiedIngredient,
} from '../utils/mealPlanGroceries';
import { OUT_OF_IT_UNTIL } from '../utils/grocerySuggest';

// mealPlanGroceries reaches mealPlan.ts for isKeyInRange, which reaches
// dateUtils for dayKeyOf, which reaches the settings store for dayResetTime —
// which nothing here needs, since a day key is a calendar day and carries no
// time at all. Same mock as mealPlan.test.ts.
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => ({ dayResetTime: '00:00' }) },
}));

let seq = 0;

function ing(name: string, overrides: Partial<RecipeIngredient> = {}): RecipeIngredient {
  return {
    id: `ing-${++seq}`,
    name,
    nameKey: groceryNameKey(name),
    quantity: '',
    aisle: null,
    prep: null,
    purpose: null,
    section: null,
    choiceGroup: null,
    ...overrides,
  };
}

function recipe(name: string, ingredients: RecipeIngredient[]): Recipe {
  return {
    backfillDismissedFields: [],
    id: `r-${++seq}`,
    name,
    nameKey: name.toLowerCase(),
    notes: '',
    sourceUrl: null,
    sourceName: null,
    author: null,
    source: null,
    servings: null,
    servingsMax: null,
    recipeYield: null,
    cookedWeightG: null,
    leftoverKeepDays: null, ovenTemp: null, ovenTempUnit: 'F', ovenTempStepId: null,
    imagePath: null,
    mealType: null,
    tags: [],
    ingredients,
    emptySections: [],
    emptyStepSections: [],
    components: [],
    blanks: [],
    prepTasks: [],
    steps: [],
    sortOrder: seq,
    createdAt: '2026-01-01T00:00:00.000Z',
    cookCount: 0,
    lastCookedAt: null,
    vote: null,
    upNext: false,
    upNextOrder: 0,
    estimatedMinutes: null,
    timerStartedAt: null,
    timerElapsedSeconds: 0,
    lastCookMinutes: null,
    cookTimeCount: 0,
    totalCookMinutes: 0,
    sourceType: null,
    sourcePage: null,
    cookbookId: null,
    prepMinutes: null,
    prepTimerStartedAt: null,
    prepTimerElapsedSeconds: 0,
    lastPrepMinutes: null,
    prepTimeCount: 0,
    totalPrepMinutes: 0,
  };
}

function entry(date: string, recipeId: string | null, overrides: Partial<MealPlanEntry> = {}): MealPlanEntry {
  return {
    id: `m-${++seq}`,
    date,
    slot: 'dinner',
    recipeId,
    title: overrides.title ?? 'Leftovers',
    sortOrder: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    cookedAt: null,
    leftoverId: null,
    recipeChoices: [], recipeOverrides: [],
    recipeScale: 1,
    cookTask: null,
    shopTask: null,
    logMeal: null,
    calendarEventId: null,
    ...overrides,
  };
}

function classifiedRow(overrides: Partial<ClassifiedIngredient> & { nameKey: string; name: string }): ClassifiedIngredient {
  return {
    aisle: null,
    quantity: '',
    sources: [],
    category: 'needToBuy',
    known: false,
    reason: null,
    choiceGroup: null,
    swappedFrom: null,
    sourceRecipeId: null,
    sourceRecipeTitle: null,
    ...overrides,
  };
}

function item(overrides: Partial<GroceryItem> & { name: string }): GroceryItem {
  return {
    nameFromScan: false,
    id: `gi-${++seq}`,
    nameKey: groceryNameKey(overrides.name),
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

beforeEach(() => { seq = 0; });

// Wednesday 12 Aug 2026 — matches mealPlan.test.ts's describeAddedToList fixture.
const RANGE = { startKey: '2026-08-09', endKey: '2026-08-15' };

describe('collectPlannedIngredients', () => {
  it('flattens every entry\'s recipe ingredients, tagged with a day + dish source', () => {
    const ragu = recipe('Ragù', [ing('Onions', { quantity: '2' }), ing('Garlic', { quantity: '3 cloves' })]);
    const recipesById = new Map([[ragu.id, ragu]]);
    const entries = [entry('2026-08-11', ragu.id)]; // Tuesday

    const result = collectPlannedIngredients(entries, recipesById, RANGE);

    expect(result).toEqual([
      { name: 'Onions', nameKey: 'onions', quantity: '2', aisle: null, source: 'Tue Ragù', recipeId: ragu.id, recipeTitle: 'Ragù', swappedFrom: null },
      { name: 'Garlic', nameKey: 'garlic', quantity: '3 cloves', aisle: null, source: 'Tue Ragù', recipeId: ragu.id, recipeTitle: 'Ragù', swappedFrom: null },
    ]);
  });

  it('shops for what the meal replaced a used recipe with, and not for the recipe\'s own lines', () => {
    const fish = recipe('Homemade fish', [ing('Tofu', { quantity: '1 lb' }), ing('Nori')]);
    const stew = recipe('Stew', [ing('Broth')]);
    const dish = makeComponent(fish);
    stew.components = [dish];
    const recipesById = new Map([[stew.id, stew], [fish.id, fish]]);
    const replacement = ing('Vegan fish fillets', { quantity: '8 oz' });
    const as = (e: MealPlanEntry) => collectPlannedIngredients([e], recipesById, RANGE).map(l => l.nameKey);

    expect(as(entry('2026-08-11', stew.id))).toEqual(['broth', 'tofu', 'nori']);
    expect(as(entry('2026-08-11', stew.id, { recipeOverrides: [{ targetId: dish.id, replacement }] })))
      .toEqual(['broth', 'vegan fish fillets']);
    // The other night of the week still cooks the dish as written.
    const week = collectPlannedIngredients(
      [entry('2026-08-11', stew.id, { recipeOverrides: [{ targetId: dish.id, replacement }] }), entry('2026-08-12', stew.id)],
      recipesById, RANGE,
    );
    expect(week.filter(l => l.nameKey === 'tofu')).toHaveLength(1);
  });

  it('carries an optional ingredient through, and writes the key only when it is set', () => {
    const tea = recipe('Iced tea', [ing('Tea bags'), ing('Mint sprigs', { purpose: 'garnish', optional: true })]);
    const recipesById = new Map([[tea.id, tea]]);
    const entries = [entry('2026-08-11', tea.id)]; // Tuesday

    const result = collectPlannedIngredients(entries, recipesById, RANGE);

    expect('optional' in result[0]).toBe(false);
    expect(result[1].optional).toBe(true);
  });

  it('shops for an optional line the meal picked as an ordinary line', () => {
    const mint = ing('Mint sprigs', { purpose: 'garnish', optional: true });
    const tea = recipe('Iced tea', [ing('Tea bags'), mint]);
    const recipesById = new Map([[tea.id, tea]]);
    const result = collectPlannedIngredients([entry('2026-08-11', tea.id, { recipeChoices: [mint.id] })], recipesById, RANGE);
    expect('optional' in result[1]).toBe(false);
  });

  it('carries excludeFromNutrition through, and writes the key only when it is set', () => {
    const stew = recipe('Stew', [
      ing('Beef'),
      ing('Basil', { excludeFromNutrition: true }),
    ]);
    const recipesById = new Map([[stew.id, stew]]);
    const entries = [entry('2026-08-11', stew.id)]; // Tuesday

    const result = collectPlannedIngredients(entries, recipesById, RANGE);

    expect('excludeFromNutrition' in result[0]).toBe(false);
    expect(result[1].excludeFromNutrition).toBe(true);
  });

  it('drops a line marked excludeFromShoppingList entirely, rather than carrying a flag through', () => {
    const brine = recipe('Pickled carrots', [
      ing('Carrots', { quantity: '2' }),
      ing('Water', { quantity: '3/4 cup', excludeFromShoppingList: true }),
    ]);
    const recipesById = new Map([[brine.id, brine]]);
    const entries = [entry('2026-08-11', brine.id)]; // Tuesday

    const result = collectPlannedIngredients(entries, recipesById, RANGE);

    expect(result.map(r => r.name)).toEqual(['Carrots']);
  });

  it('scales each entry by its own factor, leaving the others alone', () => {
    const ragu = recipe('Ragù', [ing('Onions', { quantity: '2' }), ing('Salt', { quantity: 'a pinch' })]);
    const recipesById = new Map([[ragu.id, ragu]]);
    const entries = [
      entry('2026-08-11', ragu.id, { recipeScale: 2 }),   // Tuesday, doubled
      entry('2026-08-13', ragu.id),                        // Thursday, as written
    ];

    const result = collectPlannedIngredients(entries, recipesById, RANGE);

    expect(result.map(r => [r.source, r.quantity])).toEqual([
      ['Tue Ragù', '4'],
      ['Tue Ragù', 'a pinch'], // rule 3: what can't be scaled passes through
      ['Thu Ragù', '2'],
      ['Thu Ragù', 'a pinch'],
    ]);
  });

  it('carries the line as written and its scale on a scaled entry only', () => {
    // The scaled text is shopping notation, which cost and nutrition can't
    // multiply out of: a "14 oz can" at 1.5x stays one can.
    const chili = recipe('Chili', [ing('Black beans', { quantity: '14 oz can' })]);
    const recipesById = new Map([[chili.id, chili]]);
    const entries = [
      entry('2026-08-11', chili.id, { recipeScale: 1.5 }),
      entry('2026-08-13', chili.id),
    ];

    const [scaled, plain] = collectPlannedIngredients(entries, recipesById, RANGE);

    expect(scaled.quantity).toBe('14 oz can');
    expect(scaled.unscaled).toEqual({ quantity: '14 oz can', factor: 1.5 });
    expect('unscaled' in plain).toBe(false);
  });

  it('skips a free-text meal — it has no ingredient list', () => {
    const entries = [entry('2026-08-11', null, { title: 'Takeout' })];
    expect(collectPlannedIngredients(entries, new Map(), RANGE)).toEqual([]);
  });

  it('skips an entry whose recipe no longer resolves, rather than throwing', () => {
    const entries = [entry('2026-08-11', 'gone', { title: 'Whatever it was' })];
    expect(collectPlannedIngredients(entries, new Map(), RANGE)).toEqual([]);
  });

  it('re-filters by range rather than trusting the caller\'s entries are already scoped', () => {
    const ragu = recipe('Ragù', [ing('Onions')]);
    const recipesById = new Map([[ragu.id, ragu]]);
    const entries = [entry('2026-01-01', ragu.id)]; // well outside RANGE
    expect(collectPlannedIngredients(entries, recipesById, RANGE)).toEqual([]);
  });

  it('skips an entry already marked cooked', () => {
    const ragu = recipe('Ragù', [ing('Onions', { quantity: '2' })]);
    const recipesById = new Map([[ragu.id, ragu]]);
    const entries = [entry('2026-08-11', ragu.id, { cookedAt: '2026-08-11T18:00:00.000Z' })];
    expect(collectPlannedIngredients(entries, recipesById, RANGE)).toEqual([]);
  });

  it('carries the ingredient\'s own aisle hint through', () => {
    const ragu = recipe('Ragù', [ing('Basil', { aisle: 'Produce' })]);
    const recipesById = new Map([[ragu.id, ragu]]);
    const entries = [entry('2026-08-11', ragu.id)];
    expect(collectPlannedIngredients(entries, recipesById, RANGE)[0].aisle).toBe('Produce');
  });

  it('gives each night its own side when one recipe is planned twice', () => {
    const mash = recipe('Mash', [ing('Butter')]);
    const roast = recipe('Roast potatoes', [ing('Oil')]);
    const steak = recipe('Steak dinner', [ing('Steak')]);
    steak.components = [
      { id: 'c-mash', recipeId: mash.id, name: 'Mash', choiceGroup: 'Side' },
      { id: 'c-roast', recipeId: roast.id, name: 'Roast potatoes', choiceGroup: 'Side' },
    ];
    const recipesById = new Map([[steak.id, steak], [mash.id, mash], [roast.id, roast]]);
    const entries = [
      entry('2026-08-11', steak.id), // Tuesday, no pick — the default
      entry('2026-08-14', steak.id, { recipeChoices: ['c-roast'] }), // Friday, roast
    ];

    const result = collectPlannedIngredients(entries, recipesById, RANGE);

    expect(result.map(r => [r.name, r.source])).toEqual([
      ['Steak', 'Tue Steak dinner'],
      ['Butter', 'Tue Mash'],
      ['Steak', 'Fri Steak dinner'],
      ['Oil', 'Fri Roast potatoes'],
    ]);
  });

  it('brings a component\'s ingredients along, sourced to the part that wants them', () => {
    const mash = recipe('Mash', [ing('Potatoes', { quantity: '1 kg' })]);
    const steak = recipe('Steak with mash', [ing('Steak', { quantity: '2' })]);
    steak.components = [{ id: 'c1', recipeId: mash.id, name: 'Mash', choiceGroup: null }];
    const recipesById = new Map([[steak.id, steak], [mash.id, mash]]);
    const entries = [entry('2026-08-11', steak.id)]; // Tuesday

    const result = collectPlannedIngredients(entries, recipesById, RANGE);

    expect(result.map(r => [r.name, r.source, r.recipeTitle])).toEqual([
      ['Steak', 'Tue Steak with mash', 'Steak with mash'],
      ['Potatoes', 'Tue Mash', 'Mash'],
    ]);
  });
});

describe('hasShoppableMeals', () => {
  const soup = recipe('Soup', [ing('Stock')]);
  const recipesById = new Map([[soup.id, soup]]);

  it('is true for one uncooked meal whose recipe resolves', () => {
    expect(hasShoppableMeals([entry('2026-08-11', soup.id)], recipesById, RANGE)).toBe(true);
  });

  it('is false for an empty week', () => {
    expect(hasShoppableMeals([], recipesById, RANGE)).toBe(false);
  });

  it('is false when every meal is already cooked — the sheet would find nothing', () => {
    const entries = [entry('2026-08-11', soup.id, { cookedAt: '2026-08-11T19:00:00.000Z' })];
    expect(hasShoppableMeals(entries, recipesById, RANGE)).toBe(false);
  });

  it('is false for a free-text meal, which has no ingredients to add', () => {
    expect(hasShoppableMeals([entry('2026-08-11', null)], recipesById, RANGE)).toBe(false);
  });

  it('is false when the recipe no longer resolves', () => {
    expect(hasShoppableMeals([entry('2026-08-11', 'deleted')], recipesById, RANGE)).toBe(false);
  });

  it('ignores entries outside the range — a day scope reads its own day only', () => {
    const entries = [entry('2026-08-11', soup.id)];
    const tuesday = { startKey: '2026-08-11', endKey: '2026-08-11' };
    const wednesday = { startKey: '2026-08-12', endKey: '2026-08-12' };
    expect(hasShoppableMeals(entries, recipesById, tuesday)).toBe(true);
    expect(hasShoppableMeals(entries, recipesById, wednesday)).toBe(false);
  });

  it('agrees with collectPlannedIngredients on the same set', () => {
    const mixed = [
      entry('2026-08-11', soup.id, { cookedAt: '2026-08-11T19:00:00.000Z' }),
      entry('2026-08-12', null),
    ];
    expect(collectPlannedIngredients(mixed, recipesById, RANGE)).toHaveLength(0);
    expect(hasShoppableMeals(mixed, recipesById, RANGE)).toBe(false);
  });
});

describe('plannedIngredientsForRecipe', () => {
  it('maps each ingredient, tagged with the recipe as its own source', () => {
    const ragu = recipe('Ragù', [ing('Onions', { quantity: '2' }), ing('Garlic', { quantity: '3 cloves' })]);
    expect(plannedIngredientsForRecipe(ragu)).toEqual([
      { name: 'Onions', nameKey: 'onions', quantity: '2', aisle: null, source: 'Ragù', recipeId: ragu.id, recipeTitle: 'Ragù', choiceGroup: null, swappedFrom: null },
      { name: 'Garlic', nameKey: 'garlic', quantity: '3 cloves', aisle: null, source: 'Ragù', recipeId: ragu.id, recipeTitle: 'Ragù', choiceGroup: null, swappedFrom: null },
    ]);
  });

  it('carries an optional ingredient through, and writes the key only when it is set', () => {
    const tea = recipe('Iced tea', [ing('Tea bags'), ing('Mint sprigs', { purpose: 'garnish', optional: true })]);
    const result = plannedIngredientsForRecipe(tea);
    expect('optional' in result[0]).toBe(false);
    expect(result[1].optional).toBe(true);
  });

  it('drops the optional flag for a line the resolution picked', () => {
    const mint = ing('Mint sprigs', { purpose: 'garnish', optional: true });
    const tea = recipe('Iced tea', [ing('Tea bags'), mint]);
    expect('optional' in plannedIngredientsForRecipe(tea, undefined, { chosen: [mint.id] })[1]).toBe(false);
  });

  it('scales every quantity by the factor it is given', () => {
    const ragu = recipe('Ragù', [ing('Onions', { quantity: '2' }), ing('Garlic', { quantity: '3 cloves' })]);
    expect(plannedIngredientsForRecipe(ragu, undefined, undefined, 2).map(p => p.quantity))
      .toEqual(['4', '6 cloves']);
    expect(plannedIngredientsForRecipe(ragu, undefined, undefined, 0.5).map(p => p.quantity))
      .toEqual(['1', '1 1/2 cloves']);
  });

  it('drops a line marked excludeFromShoppingList entirely, rather than carrying a flag through', () => {
    const brine = recipe('Pickled carrots', [
      ing('Carrots', { quantity: '2' }),
      ing('Water', { quantity: '3/4 cup', excludeFromShoppingList: true }),
    ]);
    expect(plannedIngredientsForRecipe(brine).map(p => p.name)).toEqual(['Carrots']);
  });

  it('scales the quantity but not the prep clause riding with it', () => {
    const ragu = recipe('Ragù', [ing('Ginger', { quantity: '1 tsp', prep: 'minced' })]);
    expect(plannedIngredientsForRecipe(ragu, undefined, undefined, 2)[0].quantity)
      .toBe('2 tsp, minced');
  });

  it('scales a component\'s lines with the parent\'s factor', () => {
    const mash = recipe('Mash', [ing('Potatoes', { quantity: '1 kg' })]);
    const steak = recipe('Steak with mash', [ing('Steak', { quantity: '2' })]);
    steak.components = [{ id: 'c1', recipeId: mash.id, name: 'Mash', choiceGroup: null }];
    const recipesById = new Map([[steak.id, steak], [mash.id, mash]]);
    expect(plannedIngredientsForRecipe(steak, recipesById, undefined, 2).map(p => p.quantity))
      .toEqual(['4', '2 kg']);
  });

  it('is unchanged at a factor of 1, and treats a junk factor as 1', () => {
    const ragu = recipe('Ragù', [ing('Onions', { quantity: '2' })]);
    for (const factor of [1, 0, -1, NaN]) {
      expect(plannedIngredientsForRecipe(ragu, undefined, undefined, factor)[0].quantity).toBe('2');
    }
  });

  it('folds prep into the quantity, same as RecipeDetailScreen\'s own add', () => {
    const ragu = recipe('Ragù', [ing('Ginger', { quantity: '1 tsp', prep: 'minced' })]);
    expect(plannedIngredientsForRecipe(ragu)[0].quantity).toBe('1 tsp, minced');
  });

  it('folds purpose into the quantity as a "for" clause', () => {
    const ragu = recipe('Margarita night', [ing('Limes', { quantity: '6', purpose: 'margaritas' })]);
    expect(plannedIngredientsForRecipe(ragu)[0].quantity).toBe('6, for margaritas');
  });

  it('folds both prep and purpose into the quantity, prep first', () => {
    const ragu = recipe('Ragù', [ing('Flour', { quantity: '2 cups', prep: 'sifted', purpose: 'gideong' })]);
    expect(plannedIngredientsForRecipe(ragu)[0].quantity).toBe('2 cups, sifted, for gideong');
  });

  it('carries the aisle hint through', () => {
    const ragu = recipe('Ragù', [ing('Basil', { aisle: 'Produce' })]);
    expect(plannedIngredientsForRecipe(ragu)[0].aisle).toBe('Produce');
  });

  it('flattens a sectioned recipe — the section label does not carry over', () => {
    const cake = recipe('Layer Cake', [
      ing('Flour', { quantity: '2 cups', section: 'For the cake' }),
      ing('Butter', { quantity: '1 cup', section: 'For the frosting' }),
    ]);
    const planned = plannedIngredientsForRecipe(cake);
    expect(planned).toEqual([
      { name: 'Flour', nameKey: 'flour', quantity: '2 cups', aisle: null, source: 'Layer Cake', recipeId: cake.id, recipeTitle: 'Layer Cake', choiceGroup: null, swappedFrom: null },
      { name: 'Butter', nameKey: 'butter', quantity: '1 cup', aisle: null, source: 'Layer Cake', recipeId: cake.id, recipeTitle: 'Layer Cake', choiceGroup: null, swappedFrom: null },
    ]);
    expect(planned.some(p => 'section' in p)).toBe(false);
  });

  it('is empty for a recipe with no ingredients', () => {
    expect(plannedIngredientsForRecipe(recipe('Toast', []))).toEqual([]);
  });

  // #1571 — the rule is pinned in standingSwaps.test.ts; what matters here is
  // that a swapped line reaches the shopping row still saying what the recipe
  // wrote, and that it groups under the substitute's key rather than the
  // original's.
  it('carries a standing swap through to the classified row', () => {
    const oats = recipe('Overnight oats', [ing('Milk', { quantity: '1 cup' })]);
    const swaps = new Map([['milk', {
      link: {
        itemId: 'i-milk', subItemId: 'i-oat', note: null,
        createdAt: '2026-01-01T00:00:00.000Z', ratioFrom: null, ratioTo: null, standing: true,
      },
      from: { name: 'Milk', nameKey: 'milk', aisle: null } as never,
      to: { name: 'Oat milk', nameKey: 'oat milk', aisle: 'Dairy' } as never,
    }]]);

    const planned = plannedIngredientsForRecipe(oats, undefined, undefined, 1, swaps);
    expect(planned[0]).toMatchObject({ name: 'Oat milk', nameKey: 'oat milk', swappedFrom: 'Milk' });

    const row = classifyPlanned(planned, [], new Date(), [], null, [])[0];
    expect(row).toMatchObject({ nameKey: 'oat milk', name: 'Oat milk', swappedFrom: 'Milk' });
  });

  describe('a choice left for the shelf', () => {
    const chiliWithPeppers = () => recipe('Chili', [
      ing('Beans'),
      ing('Serrano', { choiceGroup: 'Pepper' }),
      ing('Jalapeño', { choiceGroup: 'Pepper' }),
    ]);

    it('resolves to the default when nothing is left undecided', () => {
      const chili = chiliWithPeppers();
      const planned = plannedIngredientsForRecipe(chili);
      expect(planned.map(p => p.name)).toEqual(['Beans', 'Serrano']);
      expect(planned.every(p => p.choiceGroup === null)).toBe(true);
    });

    it('brings every option through, each tagged with the group', () => {
      const chili = chiliWithPeppers();
      const key = choiceGroupKey(chili.id, 'Pepper');
      const planned = plannedIngredientsForRecipe(chili, undefined, { undecided: [key] });
      expect(planned.map(p => [p.name, p.choiceGroup])).toEqual([
        ['Beans', null],
        ['Serrano', key],
        ['Jalapeño', key],
      ]);
    });

    it('sends a left-open group as no choice when this meal replaced its other option', () => {
      const chili = chiliWithPeppers();
      const key = choiceGroupKey(chili.id, 'Pepper');
      const jalapeno = chili.ingredients[2];
      const planned = plannedIngredientsForRecipe(chili, undefined, {
        undecided: [key],
        overrides: [{ targetId: jalapeno.id, replacement: null }],
      });
      expect(planned.map(p => [p.name, p.choiceGroup])).toEqual([['Beans', null], ['Serrano', null]]);
    });

    it('leaves the recipe\'s other groups resolved', () => {
      const chili = chiliWithPeppers();
      chili.ingredients.push(
        ing('Cheddar', { choiceGroup: 'Cheese' }),
        ing('Manchego', { choiceGroup: 'Cheese' }),
      );
      const planned = plannedIngredientsForRecipe(chili, undefined, {
        undecided: [choiceGroupKey(chili.id, 'Pepper')],
      });
      expect(planned.map(p => p.name)).toEqual(['Beans', 'Serrano', 'Jalapeño', 'Cheddar']);
    });

    it('is scoped to the recipe, so a component\'s same-named group is untouched', () => {
      const salsa = recipe('Salsa', [
        ing('Poblano', { choiceGroup: 'Pepper' }),
        ing('Ancho', { choiceGroup: 'Pepper' }),
      ]);
      const chili = chiliWithPeppers();
      chili.components = [{ id: 'c1', recipeId: salsa.id, name: 'Salsa', choiceGroup: null }];
      const byId = new Map([[chili.id, chili], [salsa.id, salsa]]);
      const planned = plannedIngredientsForRecipe(chili, byId, {
        undecided: [choiceGroupKey(chili.id, 'Pepper')],
      });
      expect(planned.map(p => p.name)).toEqual(['Beans', 'Serrano', 'Jalapeño', 'Poblano']);
    });

    it('does not open a component group — that would be two dishes, not two rows', () => {
      const mash = recipe('Mash', [ing('Potatoes')]);
      const roast = recipe('Roast potatoes', [ing('Oil')]);
      const steak = recipe('Steak dinner', [ing('Steak')]);
      steak.components = [
        { id: 'c-mash', recipeId: mash.id, name: 'Mash', choiceGroup: 'Side' },
        { id: 'c-roast', recipeId: roast.id, name: 'Roast potatoes', choiceGroup: 'Side' },
      ];
      const byId = new Map([[steak.id, steak], [mash.id, mash], [roast.id, roast]]);
      const planned = plannedIngredientsForRecipe(steak, byId, {
        undecided: [choiceGroupKey(steak.id, 'Side')],
      });
      expect(planned.map(p => p.name)).toEqual(['Steak', 'Potatoes']);
    });
  });

  it('includes a component\'s ingredients, each sourced to the recipe it\'s written on', () => {
    const mash = recipe('Mash', [ing('Potatoes'), ing('Butter', { quantity: '50 g' })]);
    const steak = recipe('Steak with mash', [ing('Steak')]);
    steak.components = [{ id: 'c1', recipeId: mash.id, name: 'Mash', choiceGroup: null }];

    const result = plannedIngredientsForRecipe(steak, new Map([[steak.id, steak], [mash.id, mash]]));

    expect(result.map(r => [r.name, r.source])).toEqual([
      ['Steak', 'Steak with mash'],
      ['Potatoes', 'Mash'],
      ['Butter', 'Mash'],
    ]);
    expect(result[2].recipeId).toBe(mash.id);
  });

  it('shops for the alternative this meal picked, not both', () => {
    const mash = recipe('Mash', [ing('Potatoes'), ing('Butter')]);
    const roast = recipe('Roast potatoes', [ing('Potatoes'), ing('Oil')]);
    const steak = recipe('Steak dinner', [ing('Steak')]);
    steak.components = [
      { id: 'c-mash', recipeId: mash.id, name: 'Mash', choiceGroup: 'Side' },
      { id: 'c-roast', recipeId: roast.id, name: 'Roast potatoes', choiceGroup: 'Side' },
    ];
    const recipesById = new Map([[steak.id, steak], [mash.id, mash], [roast.id, roast]]);

    const onDefault = plannedIngredientsForRecipe(steak, recipesById);
    expect(onDefault.map(r => r.name)).toEqual(['Steak', 'Potatoes', 'Butter']);

    const onRoast = plannedIngredientsForRecipe(steak, recipesById, { chosen: ['c-roast'] });
    expect(onRoast.map(r => r.name)).toEqual(['Steak', 'Potatoes', 'Oil']);
  });

  it('stands for itself when the caller has no library to resolve against', () => {
    const steak = recipe('Steak with mash', [ing('Steak')]);
    steak.components = [{ id: 'c1', recipeId: 'r-mash', name: 'Mash', choiceGroup: null }];

    expect(plannedIngredientsForRecipe(steak).map(r => r.name)).toEqual(['Steak']);
  });
});

describe('parseQuantityAmount', () => {
  it('parses a number and a unit word', () => {
    expect(parseQuantityAmount('2 lb')).toEqual({ amount: 2, unit: 'lb' });
    expect(parseQuantityAmount('1.5kg')).toEqual({ amount: 1.5, unit: 'kg' });
  });

  it('parses a bare number as an empty unit', () => {
    expect(parseQuantityAmount('3')).toEqual({ amount: 3, unit: '' });
  });

  // These used to be refused, on the grounds that summing fractions with
  // unlike denominators was arithmetic this module shouldn't be doing. Recipe
  // scaling settled that by making the arithmetic exact (recipeScale's
  // rationals) — and made refusing untenable, since a halved recipe *produces*
  // fractions and every merged row would otherwise degrade to rule 5's list.
  it('parses a fraction and a mixed number, summing them exactly', () => {
    expect(parseQuantityAmount('1/2')).toEqual({ amount: 0.5, unit: '' });
    expect(parseQuantityAmount('1 1/2 cups')).toEqual({ amount: 1.5, unit: 'cups' });
    expect(mergeQuantities(['1/2 cup', '1/4 cup'])).toBe('3/4 cup');
    expect(mergeQuantities(['1 1/2 cups', '1/2 cup'])).toBe('2 cups');
    expect(mergeQuantities(['1/3 cup', '1/3 cup', '1/3 cup'])).toBe('1 cup');
    expect(mergeQuantities(['1/3 cup', '1/4 cup'])).toBe('7/12 cup');
    expect(mergeQuantities(['1 T', '1 T'])).toBe('2 T');
    expect(mergeQuantities(['1 T', '1 t'])).toBe('1 T · 1 t');
  });

  it('still refuses anything that is not a whole amount-plus-unit string', () => {
    expect(parseQuantityAmount('2 14 oz cans')).toBeNull();
    expect(parseQuantityAmount('1 cup, packed')).toBeNull();
  });

  it('refuses empty input and anything that is not a leading number', () => {
    expect(parseQuantityAmount('')).toBeNull();
    expect(parseQuantityAmount('a bunch')).toBeNull();
    expect(parseQuantityAmount('x2')).toBeNull();
  });

  // A percentage is part of a product name ("2% milk"), never an amount —
  // the refusal scaling, converting and comparing all already made, and which
  // this one now shares rather than reading "%" as a unit and summing to
  // "4 %". See quantity.ts.
  it('refuses a percentage', () => {
    expect(parseQuantityAmount('2%')).toBeNull();
    expect(mergeQuantities(['2%', '2%'])).toBe('2% · 2%');
  });
});

describe('mergeQuantities', () => {
  it('drops blanks and returns empty when nothing is left', () => {
    expect(mergeQuantities(['', '  '])).toBe('');
    expect(mergeQuantities([])).toBe('');
  });

  it('returns the one remaining quantity verbatim', () => {
    expect(mergeQuantities(['', '2 lb'])).toBe('2 lb');
  });

  it('sums same-unit quantities rather than concatenating them', () => {
    // "3 lbs", not "3 lb": the unit agrees with the total it sits next to, now
    // that merging and scaling share one pluralization table (recipeScale).
    expect(mergeQuantities(['1 lb', '2 lb'])).toBe('3 lbs');
    expect(mergeQuantities(['2', '3', '1'])).toBe('6'); // empty unit counts as "the same"
  });

  it('sums across singular and plural spellings of one unit', () => {
    // The form scaling itself produces — a halved "1 cup" is "1/2 cup" while
    // the recipe next door still says "2 cups". Same unit, so it sums.
    expect(mergeQuantities(['1/2 cup', '2 cups'])).toBe('2 1/2 cups');
    expect(mergeQuantities(['1 clove', '3 cloves'])).toBe('4 cloves');
  });

  it('still never collapses two units that merely measure alike', () => {
    // Doing so would be a unit conversion, which nothing here claims to do.
    expect(mergeQuantities(['500 g', '1 grams'])).toBe('500 g · 1 grams');
  });

  it('never crosses units — it lists instead', () => {
    expect(mergeQuantities(['2', '1 bunch', '3'])).toBe('2 · 1 bunch · 3');
    expect(mergeQuantities(['1 lb', '2 kg'])).toBe('1 lb · 2 kg');
  });

  it('lists rather than sums the moment any one quantity does not parse', () => {
    expect(mergeQuantities(['2 lb', 'a pinch'])).toBe('2 lb · a pinch');
  });

  it('keeps a fractional sum to two places without float noise', () => {
    expect(mergeQuantities(['1.1 lb', '2.2 lb'])).toBe('3.3 lbs');
  });
});

describe('describeQuantities', () => {
  it('is mergeQuantities\' answer when there is one', () => {
    expect(describeQuantities(['1 lb', '2 lb'])).toBe('3 lbs');
  });

  it('falls back to a source count when every quantity is blank', () => {
    expect(describeQuantities(['', ''])).toBe('×2');
  });

  it('is empty for a single blank quantity — nothing to count', () => {
    expect(describeQuantities([''])).toBe('');
  });
});

describe('classifyPlanned', () => {
  const now = new Date(2026, 7, 12);

  // #2922: the recipe box classifies every recipe against one catalog, so it
  // builds the catalog's lookups once and hands them in.
  describe('with a prebuilt catalog index', () => {
    const catalog = [
      item({ name: 'Serrano peppers', onList: true }),
      item({ name: 'Salt', isStaple: true }),
      item({ name: 'White onion', varietyOfKey: 'onion', lastPurchasedAt: new Date(2026, 7, 10).toISOString() }),
      item({ name: 'Butter', lastPurchasedAt: new Date(2026, 5, 1).toISOString() }),
    ];
    const planned = [
      { name: 'serrano pepper', nameKey: 'serrano pepper', quantity: '2', aisle: null, source: 'Tue Stir-fry' },
      { name: 'salt', nameKey: 'salt', quantity: '', aisle: null, source: 'Tue Stir-fry' },
      { name: 'onion', nameKey: 'onion', quantity: '1', aisle: null, source: 'Thu Soup' },
      { name: 'butter', nameKey: 'butter', quantity: '2 tbsp', aisle: null, source: 'Thu Soup' },
      { name: 'saffron', nameKey: 'saffron', quantity: '1 pinch', aisle: null, source: 'Fri Paella' },
    ];

    it('classifies exactly as building the lookups itself does', () => {
      expect(classifyPlanned(planned, catalog, now, [], null, [], plannedCatalogIndex(catalog)))
        .toEqual(classifyPlanned(planned, catalog, now, [], null, []));
    });

    it('ignores an index built from some other catalog rather than answering from it', () => {
      const stale = plannedCatalogIndex([item({ name: 'Saffron', isStaple: true })]);
      expect(classifyPlanned(planned, catalog, now, [], null, [], stale))
        .toEqual(classifyPlanned(planned, catalog, now, [], null, []));
    });
  });

  it('classifies a name with no catalog row as needToBuy', () => {
    const planned = [{ name: 'Saffron', nameKey: 'saffron', quantity: '1 pinch', aisle: null, source: 'Tue Paella' }];
    const rows = classifyPlanned(planned, [], now, [], null, []);
    expect(rows).toEqual([
      { nameKey: 'saffron', name: 'Saffron', aisle: null, quantity: '1 pinch', sources: ['Tue Paella'], category: 'needToBuy', known: false, reason: null, choiceGroup: null, swappedFrom: null, sourceRecipeId: null, sourceRecipeTitle: null },
    ]);
  });

  // See groceryPlural.ts: the catalog resolves a singular to its plural row,
  // so a sheet that classified the line apart would offer to buy what is
  // already in the trolley.
  it('files a line under the catalog row it is the plural of', () => {
    const items = [item({ name: 'Serrano peppers', onList: true })];
    const planned = [
      { name: 'serrano pepper', nameKey: 'serrano pepper', quantity: '2', aisle: null, source: 'Tue Stir-fry' },
    ];
    const row = classifyPlanned(planned, items, now, [], null, [])[0];
    expect(row.nameKey).toBe('serrano peppers');
    expect(row.name).toBe('Serrano peppers');
    expect(row.category).toBe('alreadyOnList');
    // Not a swap: it is the same thing spelled the other way, so there is no
    // "instead of" to caption.
    expect(row.swappedFrom).toBeNull();
  });

  it('merges a singular and a plural line onto one row', () => {
    const items = [item({ name: 'Serrano peppers', onList: false })];
    const planned = [
      { name: 'serrano pepper', nameKey: 'serrano pepper', quantity: '2', aisle: null, source: 'Tue Stir-fry' },
      { name: 'serrano peppers', nameKey: 'serrano peppers', quantity: '3', aisle: null, source: 'Thu Salsa' },
    ];
    const rows = classifyPlanned(planned, items, now, [], null, []);
    expect(rows).toHaveLength(1);
    // Both meals credited to the one row. Re-filing appends, the same as the
    // variety pass beside it, so the order is the catalog key's group first.
    expect(rows[0].sources).toEqual(expect.arrayContaining(['Tue Stir-fry', 'Thu Salsa']));
    expect(rows[0].sources).toHaveLength(2);
  });

  it('merges a singular and a plural line the catalog has never seen', () => {
    // "onion" in one recipe and "onions" in another are one thing to buy
    // whether or not the catalog has met it yet; they used to be two rows.
    const planned = [
      { name: 'onion', nameKey: 'onion', quantity: '1', aisle: null, source: 'Tue Chili' },
      { name: 'onions', nameKey: 'onions', quantity: '2', aisle: null, source: 'Thu Soup' },
    ];
    const rows = classifyPlanned(planned, [], now, [], null, []);
    expect(rows).toHaveLength(1);
    expect(rows[0].sources).toEqual(expect.arrayContaining(['Tue Chili', 'Thu Soup']));
  });

  it('keeps an item wanted outright out of an either/or that also names it', () => {
    // Dinner needs jalapeños outright; lunch offers "jalapeño or serrano".
    // Joined to the choice, picking serrano at the shelf took off the
    // jalapeños dinner needed.
    const planned = [
      { name: 'jalapeño', nameKey: 'jalapeno', quantity: '2', aisle: null, source: 'Tue Tacos', choiceGroup: 'r-lunch:Pepper' },
      { name: 'jalapeño', nameKey: 'jalapeno', quantity: '1', aisle: null, source: 'Wed Chili', choiceGroup: null },
    ];
    const rows = classifyPlanned(planned, [], now, [], null, []);
    expect(rows).toHaveLength(1);
    expect(rows[0].choiceGroup).toBeNull();
  });

  it('keeps the choice when every contributor offers the item as an option', () => {
    const planned = [
      { name: 'jalapeño', nameKey: 'jalapeno', quantity: '2', aisle: null, source: 'Tue Tacos', choiceGroup: 'r-lunch:Pepper' },
    ];
    expect(classifyPlanned(planned, [], now, [], null, [])[0].choiceGroup).toBe('r-lunch:Pepper');
  });

  it('leaves a line alone when the catalog has nothing a plural apart', () => {
    const planned = [
      { name: 'serrano pepper', nameKey: 'serrano pepper', quantity: '2', aisle: null, source: 'Tue Stir-fry' },
    ];
    const row = classifyPlanned(planned, [item({ name: 'Milk' })], now, [], null, [])[0];
    expect(row.nameKey).toBe('serrano pepper');
    expect(row.category).toBe('needToBuy');
  });

  it('carries an optional line through, and writes the key only when it is set', () => {
    const planned = [
      { name: 'Mint sprigs', nameKey: 'mint sprigs', quantity: '', aisle: null, source: 'Tue Iced tea', optional: true },
    ];
    const row = classifyPlanned(planned, [], now, [], null, [])[0];
    expect(row.optional).toBe(true);

    const plainRow = classifyPlanned(
      [{ name: 'Tea bags', nameKey: 'tea bags', quantity: '4', aisle: null, source: 'Tue Iced tea' }], [], now, [], null, []
    )[0];
    expect('optional' in plainRow).toBe(false);
  });

  // A row several recipes call for is only skippable by default when *none*
  // of them actually need it — one recipe using basil as a garnish must not
  // silently drop the line another recipe cooks with.
  it('only carries optional through when every contributing line agrees', () => {
    const planned = [
      { name: 'Basil', nameKey: 'basil', quantity: '', aisle: null, source: 'Tue Pizza', optional: true },
      { name: 'Basil', nameKey: 'basil', quantity: '2 cups', aisle: null, source: 'Thu Pesto' },
    ];
    const row = classifyPlanned(planned, [], now, [], null, [])[0];
    expect('optional' in row).toBe(false);
  });

  it('classifies a known, off-list row as probablyHave when the pantry guess says so, with its reason', () => {
    const items = [item({
      name: 'Milk', onList: false, purchaseCount: 3,
      createdAt: new Date(2026, 4, 14).toISOString(), // 90 days before `now`
      lastPurchasedAt: new Date(2026, 7, 2).toISOString(), // 10 days before `now`
    })];
    const planned = [{ name: 'Milk', nameKey: 'milk', quantity: '', aisle: null, source: 'Thu Cereal' }];
    const row = classifyPlanned(planned, items, now, [], null, [])[0];
    expect(row.category).toBe('probablyHave');
    expect(row.reason).toBe('last bought Aug 2');
  });

  // #1566 — the substitute caption. The category deliberately does not move:
  // a probablyHave row arrives pre-unticked in both add-to-list sheets, so
  // folding a substitute into it is how you come home without butter.
  describe('substitute captions', () => {
    const onHand = (name: string) =>
      item({ name, onList: false, onHandUntil: new Date(2026, 8, 1).toISOString() });
    const sub = (itemId: string, subItemId: string) => ({
      itemId,
      subItemId,
      note: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      ratioFrom: null,
      ratioTo: null,
      standing: false,
    });
    const plannedButter = [
      { name: 'Butter', nameKey: 'butter', quantity: '100 g', aisle: null, source: 'Wed Cake' },
    ];

    it('says what is in the cupboard without moving the row', () => {
      const butter = item({ name: 'Butter', onList: false });
      const margarine = onHand('Margarine');
      const row = classifyPlanned(plannedButter, [butter, margarine], now, [
        sub(butter.id, margarine.id),
      ], null, [])[0];

      expect(row.category).toBe('needToBuy');
      expect(row.reason).toBe('you have margarine');
    });

    it('stays silent when the app has no pantry opinion about the substitute', () => {
      // The default state of nearly every item — ignorance, not absence.
      const butter = item({ name: 'Butter', onList: false });
      const margarine = item({ name: 'Margarine', onList: false });
      const row = classifyPlanned(plannedButter, [butter, margarine], now, [
        sub(butter.id, margarine.id),
      ], null, [])[0];

      expect(row.reason).toBeNull();
    });

    it('does not read a link backwards', () => {
      // The link says "instead of butter, margarine". Needing margarine with
      // butter in the cupboard is the other direction, which nobody asserted.
      const butter = onHand('Butter');
      const margarine = item({ name: 'Margarine', onList: false });
      const planned = [
        { name: 'Margarine', nameKey: 'margarine', quantity: '', aisle: null, source: 'Wed Cake' },
      ];
      const row = classifyPlanned(planned, [butter, margarine], now, [
        sub(butter.id, margarine.id),
      ], null, [])[0];

      expect(row.category).toBe('needToBuy');
      expect(row.reason).toBeNull();

      // ...and the reverse row is what makes it sayable.
      const mutual = classifyPlanned(planned, [butter, margarine], now, [
        sub(butter.id, margarine.id),
        sub(margarine.id, butter.id),
      ], null, [])[0];
      expect(mutual.reason).toBe('you have butter');
    });

    it('leaves probablyHave\'s own reason alone', () => {
      // Precedence: the row never reaches the needToBuy branch, so the pantry
      // opinion that put it there is what it keeps saying.
      const butter = onHand('Butter');
      const margarine = onHand('Margarine');
      const row = classifyPlanned(plannedButter, [butter, margarine], now, [
        sub(butter.id, margarine.id),
      ], null, [])[0];

      expect(row.category).toBe('probablyHave');
      expect(row.reason).toBe('marked as on hand');
    });

    it('says nothing for a name with no catalog row of its own', () => {
      const planned = [
        { name: 'Saffron', nameKey: 'saffron', quantity: '', aisle: null, source: 'Tue Paella' },
      ];
      expect(classifyPlanned(planned, [], now, [], null, [])[0].reason).toBeNull();
    });

    it('still offers the row on a restock', () => {
      const butter = item({ name: 'Butter', onList: false });
      const margarine = onHand('Margarine');
      const rows = classifyPlanned(plannedButter, [butter, margarine], now, [
        sub(butter.id, margarine.id),
      ], null, []);
      expect(restockRows(rows)).toHaveLength(1);
    });
  });

  it('classifies a known catalog row that is off the list as needToBuy, not probablyHave', () => {
    const items = [item({ name: 'Flour', onList: false })];
    const planned = [{ name: 'Flour', nameKey: 'flour', quantity: '', aisle: null, source: 'Wed Bread' }];
    expect(classifyPlanned(planned, items, now, [], null, [])[0].category).toBe('needToBuy');
  });

  it('classifies a staple, off the list, as staple — with no purchase history needed', () => {
    const items = [item({ name: 'Salt', onList: false, isStaple: true, purchaseCount: 0 })];
    const planned = [{ name: 'Salt', nameKey: 'salt', quantity: '', aisle: null, source: 'Tue Ragù' }];
    expect(classifyPlanned(planned, items, now, [], null, [])[0].category).toBe('staple');
  });

  it('a staple marked out of it is something to buy, until it is bought again', () => {
    const items = [item({ name: 'Salt', onList: false, isStaple: true, onHandUntil: OUT_OF_IT_UNTIL })];
    const planned = [{ name: 'Salt', nameKey: 'salt', quantity: '', aisle: null, source: 'Tue Ragù' }];
    expect(classifyPlanned(planned, items, now, [], null, [])[0].category).toBe('needToBuy');
  });

  it('a staple still wins over the pantry guess', () => {
    const items = [item({
      name: 'Salt', onList: false, isStaple: true, purchaseCount: 3,
      createdAt: new Date(2026, 4, 14).toISOString(),
      lastPurchasedAt: new Date(2026, 7, 2).toISOString(),
    })];
    const planned = [{ name: 'Salt', nameKey: 'salt', quantity: '', aisle: null, source: 'Tue Ragù' }];
    expect(classifyPlanned(planned, items, now, [], null, [])[0].category).toBe('staple');
  });

  it('an on-list staple still classifies by list state, not as a staple', () => {
    const items = [item({ name: 'Salt', onList: true, checked: false, isStaple: true })];
    const planned = [{ name: 'Salt', nameKey: 'salt', quantity: '', aisle: null, source: 'Tue Ragù' }];
    expect(classifyPlanned(planned, items, now, [], null, [])[0].category).toBe('alreadyOnList');
  });

  it('classifies an unchecked on-list row as alreadyOnList', () => {
    const items = [item({ name: 'Milk', onList: true, checked: false })];
    const planned = [{ name: 'Milk', nameKey: 'milk', quantity: '1 gal', aisle: null, source: 'Thu Cereal' }];
    expect(classifyPlanned(planned, items, now, [], null, [])[0].category).toBe('alreadyOnList');
  });

  it('classifies a checked on-list row as inCart', () => {
    const items = [item({ name: 'Eggs', onList: true, checked: true })];
    const planned = [{ name: 'Eggs', nameKey: 'eggs', quantity: '12', aisle: null, source: 'Fri Omelette' }];
    expect(classifyPlanned(planned, items, now, [], null, [])[0].category).toBe('inCart');
  });

  it('marks a row with a catalog row known, and one without unknown', () => {
    const items = [item({ name: 'Flour', onList: false })];
    const planned = [
      { name: 'Flour', nameKey: 'flour', quantity: '', aisle: null, source: 'Wed Bread' },
      { name: 'Saffron', nameKey: 'saffron', quantity: '', aisle: null, source: 'Wed Bread' },
    ];
    const rows = classifyPlanned(planned, items, now, [], null, []);
    expect(rows.find(r => r.nameKey === 'flour')!.known).toBe(true);
    expect(rows.find(r => r.nameKey === 'saffron')!.known).toBe(false);
  });

  it('groups every source sharing a key into one row, merging quantities and collecting sources', () => {
    const planned = [
      { name: 'Onions', nameKey: 'onions', quantity: '2', aisle: null, source: 'Tue Ragù' },
      { name: 'onions', nameKey: 'onions', quantity: '1 bunch', aisle: null, source: 'Thu Curry' },
      { name: 'Onions', nameKey: 'onions', quantity: '3', aisle: null, source: 'Sat Soup' },
    ];
    const rows = classifyPlanned(planned, [], now, [], null, []);
    expect(rows).toHaveLength(1);
    expect(rows[0].quantity).toBe('2 · 1 bunch · 3');
    expect(rows[0].sources).toEqual(['Tue Ragù', 'Thu Curry', 'Sat Soup']);
  });

  it('credits a single-recipe row with its recipe', () => {
    const planned = [
      { name: 'Saffron', nameKey: 'saffron', quantity: '1 pinch', aisle: null, source: 'Tue Paella', recipeId: 'r1', recipeTitle: 'Paella' },
    ];
    const row = classifyPlanned(planned, [], now, [], null, [])[0];
    expect(row.sourceRecipeId).toBe('r1');
    expect(row.sourceRecipeTitle).toBe('Paella');
  });

  it('leaves a row uncredited once it merges ingredients from more than one recipe', () => {
    const planned = [
      { name: 'Onions', nameKey: 'onions', quantity: '2', aisle: null, source: 'Tue Ragù', recipeId: 'r1', recipeTitle: 'Ragù' },
      { name: 'Onions', nameKey: 'onions', quantity: '1', aisle: null, source: 'Thu Curry', recipeId: 'r2', recipeTitle: 'Curry' },
    ];
    const row = classifyPlanned(planned, [], now, [], null, [])[0];
    expect(row.sourceRecipeId).toBeNull();
    expect(row.sourceRecipeTitle).toBeNull();
  });

  it('prefers the live catalog row\'s own name over any source spelling', () => {
    const items = [item({ name: 'Yellow Onions', onList: true })];
    const planned = [
      { name: 'onions', nameKey: 'yellow onions', quantity: '', aisle: null, source: 'Tue Ragù' },
    ];
    // Force the nameKey to line up with the catalog row for this test.
    const withKey = [{ ...planned[0], nameKey: items[0].nameKey }];
    expect(classifyPlanned(withKey, items, now, [], null, [])[0].name).toBe('Yellow Onions');
  });

  it('falls back to the shortest source name when nothing is in the catalog', () => {
    const planned = [
      { name: 'Onion', nameKey: 'onion', quantity: '', aisle: null, source: 'Tue Ragù' },
      { name: 'Onions, diced', nameKey: 'onion', quantity: '', aisle: null, source: 'Thu Curry' },
    ];
    expect(classifyPlanned(planned, [], now, [], null, [])[0].name).toBe('Onion');
  });

  it('carries an aisle hint from any source that has one', () => {
    const planned = [
      { name: 'Basil', nameKey: 'basil', quantity: '', aisle: null, source: 'Tue Ragù' },
      { name: 'Basil', nameKey: 'basil', quantity: '', aisle: 'Produce', source: 'Thu Curry' },
    ];
    expect(classifyPlanned(planned, [], now, [], null, [])[0].aisle).toBe('Produce');
  });

  it('shows a source count rather than an empty pill when every source left quantity blank', () => {
    const planned = [
      { name: 'Salt', nameKey: 'salt', quantity: '', aisle: null, source: 'Tue Ragù' },
      { name: 'Salt', nameKey: 'salt', quantity: '', aisle: null, source: 'Thu Curry' },
      { name: 'Salt', nameKey: 'salt', quantity: '', aisle: null, source: 'Sat Soup' },
    ];
    expect(classifyPlanned(planned, [], now, [], null, [])[0].quantity).toBe('×3');
  });

  // A box (ItemProduct) frozen or marked "Got it" on its own keeps its item in
  // the Pantry after the item's own purchase window lapses. The plan has to read
  // it the same way, or the add sheet ticks a packet sitting in the freezer.
  describe('boxes', () => {
    const box = (itemId: string, overrides: Partial<ItemProduct> = {}): ItemProduct => ({
      id: `p-${++seq}`, itemId, brand: 'Beyond', variant: null, productKey: 'beyond|',
      rating: null, nutrition: null, note: '', purchaseCount: 0, lastPurchasedAt: null,
      gtin: null, onHandUntil: null, expiresAt: null, frozenAt: null, openedAt: null,
      isPortion: false, createdAt: '2026-01-01T00:00:00.000Z',
      ...overrides,
    });
    const plannedBeef = [
      { name: 'Vegan ground beef', nameKey: 'vegan ground beef', quantity: '1 lb', aisle: null, source: 'Mon Tacos' },
    ];

    it('counts an item whose only claim is a frozen box as probably had', () => {
      const beef = item({ name: 'Vegan ground beef' });
      const frozen = box(beef.id, { frozenAt: new Date(2026, 6, 18).toISOString() });

      expect(classifyPlanned(plannedBeef, [beef], now, [], null, [frozen])[0].category).toBe('probablyHave');
      // Without the boxes it falls back to the item alone, which has nothing.
      expect(classifyPlanned(plannedBeef, [beef], now, [], null, [])[0].category).toBe('needToBuy');
    });

    it('ignores another item\'s boxes', () => {
      const beef = item({ name: 'Vegan ground beef' });
      const frozen = box('someone-else', { frozenAt: new Date(2026, 6, 18).toISOString() });

      expect(classifyPlanned(plannedBeef, [beef], now, [], null, [frozen])[0].category).toBe('needToBuy');
    });

    it('lets a variety answered only by a box cover the generic line', () => {
      const white = item({ name: 'White onion', varietyOfKey: 'onion' });
      const gotIt = box(white.id, { onHandUntil: new Date(2026, 8, 1).toISOString() });
      const planned = [{ name: 'onion', nameKey: 'onion', quantity: '1', aisle: null, source: 'Tue Ragù' }];

      const row = classifyPlanned(planned, [white], now, [], null, [gotIt])[0];
      expect(row.nameKey).toBe('white onion');
      expect(row.category).toBe('probablyHave');
    });
  });

  // Varieties (GroceryItem.varietyOfKey) — a generic line covered by a
  // declared variety becomes that variety's row, so every downstream read and
  // write lands on a real catalog row. See itemVarieties.ts.
  describe('varieties', () => {
    const onHandDate = new Date(2026, 8, 1).toISOString();
    const plannedOnion = [
      { name: 'onion', nameKey: 'onion', quantity: '1', aisle: null, source: 'Tue Ragù' },
    ];

    it('re-files a generic line under the variety the pantry vouches for', () => {
      const white = item({ name: 'White onion', varietyOfKey: 'onion', onHandUntil: onHandDate });
      const row = classifyPlanned(plannedOnion, [white], now, [], null, [])[0];

      expect(row.nameKey).toBe('white onion');
      expect(row.name).toBe('White onion');
      expect(row.category).toBe('probablyHave');
      expect(row.known).toBe(true);
      // The recipe's own word survives as provenance, same as a standing swap.
      expect(row.swappedFrom).toBe('onion');
    });

    it('reads a variety already on the list as covering the ask', () => {
      const white = item({ name: 'White onion', varietyOfKey: 'onion', onList: true });
      const row = classifyPlanned(plannedOnion, [white], now, [], null, [])[0];
      expect(row.category).toBe('alreadyOnList');
      expect(row.nameKey).toBe('white onion');
    });

    it('lets an exact generic row that answers win outright', () => {
      const onion = item({ name: 'Onion', onHandUntil: onHandDate });
      const white = item({ name: 'White onion', varietyOfKey: 'onion', onList: true });
      const row = classifyPlanned(plannedOnion, [onion, white], now, [], null, [])[0];
      expect(row.nameKey).toBe('onion');
      expect(row.category).toBe('probablyHave');
      expect(row.swappedFrom).toBeNull();
    });

    it('re-files a line spelled the other way from the declared generic (#2941)', () => {
      // "White onions" can only offer "onions" as its generic, and "1 large
      // onion" is the same ask.
      const whites = item({ name: 'White onions', varietyOfKey: 'onions', onHandUntil: onHandDate });
      const row = classifyPlanned(plannedOnion, [whites], now, [], null, [])[0];
      expect(row.nameKey).toBe('white onions');
      expect(row.category).toBe('probablyHave');
      expect(row.swappedFrom).toBe('onion');
    });

    it('leaves the ask an honest needToBuy when no variety answers', () => {
      // Declared, but the app has no reason to believe you have it — and a
      // generic "onion" is also the right thing to put in the trolley.
      const white = item({ name: 'White onion', varietyOfKey: 'onion', onList: false });
      const row = classifyPlanned(plannedOnion, [white], now, [], null, [])[0];
      expect(row.nameKey).toBe('onion');
      expect(row.category).toBe('needToBuy');
    });

    it('merges a re-filed generic line into the variety’s own group', () => {
      const white = item({ name: 'White onion', varietyOfKey: 'onion', onHandUntil: onHandDate });
      const planned = [
        ...plannedOnion,
        { name: 'White onion', nameKey: 'white onion', quantity: '2', aisle: null, source: 'Thu Curry' },
      ];
      const rows = classifyPlanned(planned, [white], now, [], null, []);
      expect(rows).toHaveLength(1);
      expect(rows[0].sources).toEqual(['Thu Curry', 'Tue Ragù']);
      expect(rows[0].quantity).toBe('3');
    });

    it('scopes both halves of the re-file to the trolley being added to', () => {
      // The row's own key is on the *home* list; the variety is in the rental's
      // trolley. Reading `onList` bare in the guard would refuse to re-file and
      // then classify "onion" as needToBuy — buying an onion that's already in
      // the cart. Both halves have to read the same trolley.
      const onion = item({ name: 'Onion', onList: true });
      const white = item({ name: 'White onion', varietyOfKey: 'onion', onList: false });
      const away = new Map([[white.id, false]]);

      const row = classifyPlanned(plannedOnion, [onion, white], now, [], away, [])[0];
      expect(row.nameKey).toBe('white onion');
      expect(row.category).toBe('alreadyOnList');
    });

    it('captions a specific ask with the on-hand family, without moving it', () => {
      const onion = item({ name: 'Onion', onHandUntil: onHandDate });
      const white = item({ name: 'White onion', varietyOfKey: 'onion', onHandUntil: onHandDate });
      const red = item({ name: 'Red onion', varietyOfKey: 'onion' });
      const planned = [
        { name: 'red onion', nameKey: 'red onion', quantity: '1', aisle: null, source: 'Tue Ragù' },
      ];
      const row = classifyPlanned(planned, [onion, white, red], now, [], null, [])[0];

      expect(row.category).toBe('needToBuy');
      expect(row.reason).toBe('you have onion or white onion');
    });

    it('lets a hand-authored substitute caption outrank the family one', () => {
      const white = item({ name: 'White onion', varietyOfKey: 'onion', onHandUntil: onHandDate });
      const red = item({ name: 'Red onion', varietyOfKey: 'onion' });
      const shallot = item({ name: 'Shallot', onHandUntil: onHandDate });
      const planned = [
        { name: 'red onion', nameKey: 'red onion', quantity: '', aisle: null, source: 'Tue Ragù' },
      ];
      const link = {
        itemId: red.id,
        subItemId: shallot.id,
        note: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        ratioFrom: null,
        ratioTo: null,
        standing: false,
      };
      const row = classifyPlanned(planned, [white, red, shallot], now, [link], null, [])[0];
      expect(row.reason).toBe('you have shallot');
    });
  });
});

describe('groupBySourceRecipe', () => {
  it('clusters rows under their shared recipe, in first-seen order', () => {
    const rows = [
      classifiedRow({ nameKey: 'onions', name: 'Onions', sourceRecipeId: 'r1', sourceRecipeTitle: 'Ragù' }),
      classifiedRow({ nameKey: 'rice', name: 'Rice', sourceRecipeId: 'r2', sourceRecipeTitle: 'Paella' }),
      classifiedRow({ nameKey: 'garlic', name: 'Garlic', sourceRecipeId: 'r1', sourceRecipeTitle: 'Ragù' }),
    ];
    const groups = groupBySourceRecipe(rows);
    expect(groups).toEqual([
      { recipeId: 'r1', recipeTitle: 'Ragù', rows: [rows[0], rows[2]] },
      { recipeId: 'r2', recipeTitle: 'Paella', rows: [rows[1]] },
    ]);
  });

  it('collects rows with no single recipe into one trailing, untitled group', () => {
    const rows = [
      classifiedRow({ nameKey: 'onions', name: 'Onions', sourceRecipeId: 'r1', sourceRecipeTitle: 'Ragù' }),
      classifiedRow({ nameKey: 'salt', name: 'Salt', sourceRecipeId: null, sourceRecipeTitle: null }),
      classifiedRow({ nameKey: 'pepper', name: 'Pepper', sourceRecipeId: null, sourceRecipeTitle: null }),
    ];
    const groups = groupBySourceRecipe(rows);
    expect(groups).toEqual([
      { recipeId: 'r1', recipeTitle: 'Ragù', rows: [rows[0]] },
      { recipeId: null, recipeTitle: null, rows: [rows[1], rows[2]] },
    ]);
  });

  it('is empty for an empty input, and a single untitled group when nothing is credited', () => {
    expect(groupBySourceRecipe([])).toEqual([]);
    const rows = [classifiedRow({ nameKey: 'salt', name: 'Salt' })];
    expect(groupBySourceRecipe(rows)).toEqual([{ recipeId: null, recipeTitle: null, rows }]);
  });
});

describe('restockRows', () => {
  const now = new Date(2026, 7, 12);

  const planned = (name: string) => ({
    name, nameKey: groceryNameKey(name), quantity: '', aisle: null, source: 'Tue Mash',
  });

  it('keeps a known item that is off the list', () => {
    const items = [item({ name: 'Yukon Gold potatoes', onList: false })];
    const rows = restockRows(classifyPlanned([planned('Yukon Gold potatoes')], items, now, [], null, []));
    expect(rows.map(r => r.name)).toEqual(['Yukon Gold potatoes']);
  });

  it('drops a name the app has never seen — the whole reason it exists', () => {
    // Every line of a dish cooked for the first time is needToBuy. Offering to
    // restock 1/4 tsp of black pepper on the strength of that is the bug.
    const rows = restockRows(classifyPlanned(
      [planned('ground black pepper'), planned('sea salt')],
      [],
      now, [], null, []
    ));
    expect(rows).toEqual([]);
  });

  it('drops anything already handled — on the list, in the cart, a staple, or probably still around', () => {
    const items = [
      item({ name: 'Milk', onList: true, checked: false }),
      item({ name: 'Eggs', onList: true, checked: true }),
      item({ name: 'Salt', onList: false, isStaple: true }),
      item({
        name: 'Butter', onList: false, purchaseCount: 3,
        createdAt: new Date(2026, 4, 14).toISOString(),
        lastPurchasedAt: new Date(2026, 7, 2).toISOString(),
      }),
    ];
    const rows = restockRows(classifyPlanned(
      [planned('Milk'), planned('Eggs'), planned('Salt'), planned('Butter')],
      items,
      now, [], null, []
    ));
    expect(rows).toEqual([]);
  });

  it('names only the defensible lines out of a mixed recipe', () => {
    const items = [
      item({ name: 'Yukon Gold potatoes', onList: false }),
      item({ name: 'vegan butter', onList: false }),
      item({ name: 'sea salt', onList: false, isStaple: true }),
    ];
    const rows = restockRows(classifyPlanned(
      [planned('Yukon Gold potatoes'), planned('vegan butter'), planned('sea salt'), planned('garlic powder')],
      items,
      now, [], null, []
    ));
    expect(rows.map(r => r.name).sort()).toEqual(['Yukon Gold potatoes', 'vegan butter']);
  });
});

describe('consumedRows', () => {
  const now = new Date(2026, 7, 12);

  const planned = (name: string) => ({
    name, nameKey: groceryNameKey(name), quantity: '', aisle: null, source: 'Tue Chili',
  });

  /** Bought often enough, and recently enough, for the cadence guess to hold. */
  const stocked = (name: string) => item({
    name,
    onList: false,
    purchaseCount: 3,
    createdAt: new Date(2026, 4, 14).toISOString(),
    lastPurchasedAt: new Date(2026, 7, 2).toISOString(),
  });

  it('names what the app currently claims you have', () => {
    const rows = consumedRows(classifyPlanned([planned('Butter')], [stocked('Butter')], now, [], null, []));
    expect(rows.map(r => r.name)).toEqual(['Butter']);
  });

  it('carries probablyHaveReason so the sheet can say why it asked', () => {
    const rows = consumedRows(classifyPlanned([planned('Butter')], [stocked('Butter')], now, [], null, []));
    expect(rows[0].reason).toMatch(/^last bought /);
  });

  it('takes an explicit "Got it" as readily as the cadence guess', () => {
    // A fortnight-old assertion is exactly the stale claim a cook should be
    // able to take back, so it's asked about like any other.
    const asserted = item({
      name: 'Soy sauce',
      onList: false,
      onHandUntil: new Date(2026, 7, 20).toISOString(),
    });
    const rows = consumedRows(classifyPlanned([planned('Soy sauce')], [asserted], now, [], null, []));
    expect(rows.map(r => r.name)).toEqual(['Soy sauce']);
  });

  it('drops a name the app has never seen — it can only take away a claim it made', () => {
    const rows = consumedRows(classifyPlanned([planned('gochujang')], [], now, [], null, []));
    expect(rows).toEqual([]);
  });

  it('drops a staple, which is a standing fact rather than a guess about this week', () => {
    const items = [item({ name: 'Salt', onList: false, isStaple: true })];
    expect(consumedRows(classifyPlanned([planned('Salt')], items, now, [], null, []))).toEqual([]);
  });

  it('drops anything already being restocked', () => {
    const items = [
      item({ name: 'Milk', onList: true, checked: false }),
      item({ name: 'Eggs', onList: true, checked: true }),
    ];
    const rows = consumedRows(classifyPlanned([planned('Milk'), planned('Eggs')], items, now, [], null, []));
    expect(rows).toEqual([]);
  });

  it('drops an item already marked out of — there is no claim left to take back', () => {
    const out = item({
      name: 'Butter',
      onList: false,
      purchaseCount: 3,
      createdAt: new Date(2026, 4, 14).toISOString(),
      lastPurchasedAt: new Date(2026, 7, 2).toISOString(),
      onHandUntil: new Date(0).toISOString(),
    });
    expect(consumedRows(classifyPlanned([planned('Butter')], [out], now, [], null, []))).toEqual([]);
  });

  it('is disjoint from restockRows, and the two cover every known line', () => {
    // The property the whole design leans on: answering here moves a row from
    // this set into that one, so the buy offer follows from the consumption
    // answer rather than being asked up front.
    const items = [stocked('Butter'), item({ name: 'Onions', onList: false })];
    const classified = classifyPlanned(
      [planned('Butter'), planned('Onions'), planned('gochujang')],
      items,
      now, [], null, []
    );
    const consumed = consumedRows(classified).map(r => r.nameKey);
    const restock = restockRows(classified).map(r => r.nameKey);

    expect(consumed).toEqual(['butter']);
    expect(restock).toEqual(['onions']);
    expect(consumed.filter(k => restock.includes(k))).toEqual([]);
    expect([...consumed, ...restock].sort()).toEqual(
      classified.filter(r => r.known).map(r => r.nameKey).sort()
    );
  });
});

describe('mealCreditIds', () => {
  it("is the meal's recipe and every recipe inside it (#2912)", () => {
    const salsa = recipe('Salsa', []);
    const beans = recipe('Beans', []);
    const tacos = { ...recipe('Tacos', []), components: [makeComponent(salsa), makeComponent(beans, 'Side')] };
    const byId = new Map([tacos, salsa, beans].map(r => [r.id, r]));

    expect([...mealCreditIds(tacos.id, byId)].sort()).toEqual([beans.id, salsa.id, tacos.id].sort());
  });

  it('is just the id for a recipe that has since been deleted', () => {
    expect([...mealCreditIds('gone', new Map())]).toEqual(['gone']);
  });
});

describe('rowsLeftBehind', () => {
  const home = (i: GroceryItem, checked = false): GroceryListEntry => ({
    itemId: i.id, listId: null, checked, sortOrder: 0, choiceGroup: null, pinned: false, checkedAt: null, addedAt: i.createdAt,
  });
  const credited = (name: string, recipeId: string, overrides: Partial<GroceryItem> = {}) =>
    item({ name, sourceRecipeId: recipeId, sourceRecipeTitle: 'Tacos', quantity: '8', quantityFromRecipe: true, ...overrides });

  it('offers the unticked rows only the gone recipe put on the list (#2912)', () => {
    const tortillas = credited('Tortillas', 'r-tacos');
    const seasoning = credited('Taco seasoning', 'r-tacos', { quantity: null, quantityFromRecipe: false });
    const milk = item({ name: 'Milk' });
    const rows = rowsLeftBehind({
      goneRecipeIds: new Set(['r-tacos']),
      neededRecipeIds: new Set(),
      items: [tortillas, seasoning, milk],
      listEntries: [home(tortillas), home(seasoning), home(milk)],
    });

    expect(rows).toEqual([
      { itemId: tortillas.id, listId: null, name: 'Tortillas' },
      { itemId: seasoning.id, listId: null, name: 'Taco seasoning' },
    ]);
  });

  it('keeps a row a recipe still planned is credited with', () => {
    // The salsa is a component of both the tacos that went and the nachos
    // still on Friday.
    const salsa = credited('Tomatoes', 'r-salsa');
    expect(rowsLeftBehind({
      goneRecipeIds: new Set(['r-tacos', 'r-salsa']),
      neededRecipeIds: new Set(['r-nachos', 'r-salsa']),
      items: [salsa],
      listEntries: [home(salsa)],
    })).toEqual([]);
  });

  it('keeps a row in the cart, in two trolleys, or with an amount typed by hand', () => {
    const ticked = credited('Tortillas', 'r-tacos');
    const twoLists = credited('Cheese', 'r-tacos');
    const typed = credited('Limes', 'r-tacos', { quantity: '6', quantityFromRecipe: false });
    const rows = rowsLeftBehind({
      goneRecipeIds: new Set(['r-tacos']),
      neededRecipeIds: new Set(),
      items: [ticked, twoLists, typed],
      listEntries: [
        home(ticked, true),
        home(twoLists), { ...home(twoLists), listId: 'airbnb' },
        home(typed),
      ],
    });

    expect(rows).toEqual([]);
  });

  it('names the trolley a row is in, so the offer takes it off that one', () => {
    const tortillas = credited('Tortillas', 'r-tacos');
    const rows = rowsLeftBehind({
      goneRecipeIds: new Set(['r-tacos']),
      neededRecipeIds: new Set(),
      items: [tortillas],
      listEntries: [{ ...home(tortillas), listId: 'airbnb' }],
    });

    expect(rows).toEqual([{ itemId: tortillas.id, listId: 'airbnb', name: 'Tortillas' }]);
  });

  it('offers nothing off the list, or with no credit to match', () => {
    const parked = credited('Tortillas', 'r-tacos');
    const uncredited = item({ name: 'Rice' });
    expect(rowsLeftBehind({
      goneRecipeIds: new Set(['r-tacos']),
      neededRecipeIds: new Set(),
      items: [parked, uncredited],
      listEntries: [home(uncredited)],
    })).toEqual([]);
  });
});

describe('describeLeftBehind', () => {
  const row = (name: string) => ({ itemId: name, listId: null, name });

  it('names up to three, and counts the rest', () => {
    expect(describeLeftBehind([row('Tortillas')])).toBe('Tortillas');
    expect(describeLeftBehind([row('Tortillas'), row('Salsa')])).toBe('Tortillas and Salsa');
    expect(describeLeftBehind([row('Tortillas'), row('Salsa'), row('Limes')])).toBe('Tortillas, Salsa and Limes');
    expect(describeLeftBehind([row('Tortillas'), row('Salsa'), row('Limes'), row('Cheese')]))
      .toBe('Tortillas, Salsa and 2 more');
  });
});

describe('what a cooking opened', () => {
  it('reads the lines the app already claims you have, through the meal\'s own recipe', () => {
    const oil = item({ name: 'olive oil', lastPurchasedAt: new Date().toISOString(), purchaseCount: 3 });
    const r = recipe('Pasta', [ing('olive oil'), ing('spaghetti')]);
    const rows = cookedConsumption(entry('2026-03-02', r.id), [r], [oil], [], new Date(), []);
    expect(rows.map(x => x.name)).toEqual(['olive oil']);
    expect(cookedConsumption(entry('2026-03-02', null), [r], [oil], [], new Date(), [])).toEqual([]);
  });

  it('marks nothing opened for an either-one pair the meal never answered, and the item that was used once it has', () => {
    const now = new Date().toISOString();
    const butter = item({ name: 'butter', lastPurchasedAt: now, purchaseCount: 3 });
    const vegan = item({ name: 'vegan butter', lastPurchasedAt: now, purchaseCount: 3 });
    const links = ['a', 'b'].map((_, i) => ({
      itemId: i === 0 ? butter.id : vegan.id,
      subItemId: i === 0 ? vegan.id : butter.id,
      note: null, createdAt: now, ratioFrom: null, ratioTo: null, standing: false, either: true,
    }));
    const r = recipe('Banana bread', [ing('butter')]);
    expect(cookedConsumption(entry('2026-03-02', r.id), [r], [butter, vegan], links, new Date(), [])).toEqual([]);
    const answered = entry('2026-03-02', r.id, { itemPicks: [{ pair: 'butter|vegan butter', use: 'vegan butter' }] });
    expect(cookedConsumption(answered, [r], [butter, vegan], links, new Date(), []).map(x => x.nameKey)).toEqual(['vegan butter']);
  });

  it('resolves rows back to catalog ids, leaving out one already open and one with no row', () => {
    const oil = item({ name: 'olive oil' });
    const salt = item({ name: 'salt', openedAt: '2026-01-01T00:00:00.000Z' });
    const rows = [classifiedRow({ nameKey: oil.nameKey, name: 'olive oil' }), classifiedRow({ nameKey: salt.nameKey, name: 'salt' }), classifiedRow({ nameKey: 'saffron', name: 'saffron' })];
    expect(cookOpenedIds(rows, [oil, salt])).toEqual([oil.id]);
  });

  it('dates the opening on a past meal\'s own day at noon, and now otherwise', () => {
    const now = new Date(2026, 2, 5, 18);
    expect(openedAtForCook({ date: '2026-03-02' }, '2026-03-05', now)).toEqual(new Date(2026, 2, 2, 12));
    expect(openedAtForCook({ date: '2026-03-05' }, '2026-03-05', now)).toBe(now);
  });
});
