import type { FoodNutrition, GroceryItem, ItemProduct, Recipe, RecipeIngredient, SavedMeal, SavedMealItem } from '../types';
import { groceryNameKey } from '../utils/groceryParse';
import { currentSavedMeal, currentSavedMealItems, currentSavedMeals, type SavedMealSources } from '../utils/savedMealFigures';

// Same mock recipeNutrition.test.ts uses: the recipe rollup reaches the
// settings store for dayResetTime through mealPlan → dateUtils.
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => ({ dayResetTime: '00:00' }) },
}));

const NOW = new Date('2026-12-03T12:00:00');

function panel(overrides: Partial<FoodNutrition> = {}): FoodNutrition {
  return {
    basis: 'per100g',
    servingGrams: null,
    servingText: null,
    amounts: { calorieKcal: 100, proteinG: 20 },
    source: 'manual',
    sourceId: null,
    portions: [],
    recordedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

/** Only what the measuring reads: an id and a panel. */
function catalogItem(id: string, nutrition: FoodNutrition | null): GroceryItem {
  return { id, name: id, nameKey: id, nutrition } as unknown as GroceryItem;
}

function product(id: string, itemId: string, nutrition: FoodNutrition | null): ItemProduct {
  return { id, itemId, nutrition } as unknown as ItemProduct;
}

function sources(overrides: Partial<SavedMealSources> = {}): SavedMealSources {
  return { items: [], products: [], recipes: [], itemSubs: [], ...overrides };
}

/** A helping saved from the catalog: 200 g of a food that was 100 kcal per 100 g then. */
function savedItem(overrides: Partial<SavedMealItem> = {}): SavedMealItem {
  return {
    label: 'Chicken',
    recipeId: null,
    itemId: 'chicken',
    productId: null,
    quantity: '200 g',
    grams: 200,
    nutrition: panel({ basis: 'perServing', servingText: '200 g', servingGrams: 200, amounts: { calorieKcal: 200, proteinG: 40 } }),
    ...overrides,
  };
}

function meal(items: SavedMealItem[]): SavedMeal {
  return { id: 'm1', name: 'Lunch', items, createdAt: '2026-01-01T00:00:00.000Z' };
}

describe('currentSavedMealItems', () => {
  it('measures a catalog food against its panel as it is now, at the saved amount', () => {
    const [food] = currentSavedMealItems(
      [savedItem()],
      sources({ items: [catalogItem('chicken', panel({ amounts: { calorieKcal: 150, proteinG: 30, waterMl: 60 } }))] }),
      NOW,
    );
    expect(food.current).toBe(true);
    expect(food.item.nutrition.amounts).toEqual({ calorieKcal: 300, proteinG: 60, waterMl: 120 });
    expect(food.item.quantity).toBe('200 g');
    expect(food.item.grams).toBe(200);
  });

  it('reads a brand\'s own panel over the item\'s', () => {
    const [food] = currentSavedMealItems(
      [savedItem({ productId: 'box' })],
      sources({
        items: [catalogItem('chicken', panel({ amounts: { calorieKcal: 150 } }))],
        products: [product('box', 'chicken', panel({ amounts: { calorieKcal: 50 } }))],
      }),
      NOW,
    );
    expect(food.item.nutrition.amounts.calorieKcal).toBe(100);
  });

  it('counts servings against a per-serving panel ("2 serving" of a paste at 700 mg a teaspoon)', () => {
    const saved = savedItem({
      label: 'Vegetable base',
      itemId: 'base',
      quantity: '2 serving',
      grams: 12,
      nutrition: panel({ basis: 'perServing', servingText: '2 serving', servingGrams: 12, amounts: { sodiumMg: 1200 } }),
    });
    const [food] = currentSavedMealItems(
      [saved],
      sources({ items: [catalogItem('base', panel({ basis: 'perServing', servingGrams: 6, servingText: '1 tsp (6 g)', amounts: { sodiumMg: 700 } }))] }),
      NOW,
    );
    expect(food.current).toBe(true);
    expect(food.item.nutrition.amounts.sodiumMg).toBe(1400);
  });

  it('adds what the food is made up with on top of its measured figures', () => {
    const [food] = currentSavedMealItems(
      [savedItem({ extra: { waterMl: 240 } })],
      sources({ items: [catalogItem('chicken', panel({ amounts: { calorieKcal: 150 } }))] }),
      NOW,
    );
    expect(food.item.nutrition.amounts).toEqual({ calorieKcal: 300, waterMl: 240 });
  });

  it('keeps the saved figures for a food whose row is gone', () => {
    const saved = savedItem();
    const [food] = currentSavedMealItems([saved], sources(), NOW);
    expect(food).toEqual({ item: saved, current: false });
  });

  it('keeps the saved figures for a food that was described rather than looked up', () => {
    const saved = savedItem({ itemId: null, label: 'Burrito bowl', quantity: '1 bowl', grams: null });
    const [food] = currentSavedMealItems([saved], sources({ items: [catalogItem('chicken', panel())] }), NOW);
    expect(food).toEqual({ item: saved, current: false });
  });

  it('keeps the saved figures when the panel can no longer read the amount', () => {
    // A per-serving panel with no weight cannot say what 200 g is.
    const saved = savedItem();
    const [food] = currentSavedMealItems(
      [saved],
      sources({ items: [catalogItem('chicken', panel({ basis: 'perServing', servingGrams: null, servingText: '1 piece' }))] }),
      NOW,
    );
    expect(food).toEqual({ item: saved, current: false });
  });

  it('keeps the saved figures for a food whose row has no panel now', () => {
    const saved = savedItem();
    const [food] = currentSavedMealItems([saved], sources({ items: [catalogItem('chicken', null)] }), NOW);
    expect(food.current).toBe(false);
  });
});

describe('a dish in a saved meal', () => {
  function ing(name: string, quantity: string): RecipeIngredient {
    return { id: `ing-${name}`, name, nameKey: groceryNameKey(name), quantity, aisle: null, prep: null, purpose: null, section: null, choiceGroup: null };
  }

  function dish(servings: number | null): Recipe {
    return {
      id: 'soup',
      name: 'Soup',
      nameKey: 'soup',
      ingredients: [ing('Lentils', '400 g')],
      components: [],
      blanks: [],
      servings,
      servingsMax: null,
      cookedWeightG: null,
    } as unknown as Recipe;
  }

  const lentils = { ...catalogItem('lentils', panel({ amounts: { calorieKcal: 100 } })), name: 'Lentils', nameKey: groceryNameKey('Lentils') } as GroceryItem;

  const savedDish = savedItem({
    label: 'Soup',
    recipeId: 'soup',
    itemId: null,
    quantity: '1 serving',
    grams: null,
    nutrition: panel({ basis: 'perServing', source: 'estimated', servingText: '1 serving', amounts: { calorieKcal: 50 } }),
  });

  it('works a serving out from the recipe as it is now', () => {
    const [food] = currentSavedMealItems([savedDish], sources({ items: [lentils], recipes: [dish(4)] }), NOW);
    expect(food.current).toBe(true);
    expect(food.item.nutrition.amounts.calorieKcal).toBe(100);
  });

  it('keeps the saved figures rather than log the whole dish when the recipe no longer says how many it serves', () => {
    const [food] = currentSavedMealItems([savedDish], sources({ items: [lentils], recipes: [dish(null)] }), NOW);
    expect(food).toEqual({ item: savedDish, current: false });
  });
});

describe('currentSavedMeal', () => {
  it('hands back the same meal when nothing in it can be measured', () => {
    const saved = meal([savedItem({ itemId: null })]);
    expect(currentSavedMeal(saved, sources(), NOW)).toBe(saved);
  });

  it('updates the measurable foods and leaves the rest', () => {
    const described = savedItem({ itemId: null, label: 'Toast', quantity: '2 slices', grams: null });
    const saved = meal([savedItem(), described]);
    const now = currentSavedMeal(saved, sources({ items: [catalogItem('chicken', panel({ amounts: { calorieKcal: 50 } }))] }), NOW);
    expect(now.items[0].nutrition.amounts.calorieKcal).toBe(100);
    expect(now.items[1]).toBe(described);
    // The stored meal is untouched: only the copy logs the new figures.
    expect(saved.items[0].nutrition.amounts.calorieKcal).toBe(200);
  });

  it('reads every meal against one set of lookups', () => {
    const now = currentSavedMeals(
      [meal([savedItem()]), { ...meal([savedItem({ quantity: '100 g', grams: 100, nutrition: panel({ basis: 'perServing', servingText: '100 g', servingGrams: 100, amounts: { calorieKcal: 100 } }) })]), id: 'm2' }],
      sources({ items: [catalogItem('chicken', panel({ amounts: { calorieKcal: 50 } }))] }),
      NOW,
    );
    expect(now.map(m => m.items[0].nutrition.amounts.calorieKcal)).toEqual([100, 50]);
  });
});
