import {
  describeFoodAction,
  logsFood,
  searchFoodActions,
  usualFoodActions,
  type SearchFoodSources,
} from '../utils/searchFood';
import { piecePortion, withPieceWeight } from '../utils/pieceWeight';
import type { FoodLogEntry, FoodNutrition, SavedMeal } from '../types';

const NOW = new Date(2026, 3, 10, 9);

const panel: FoodNutrition = {
  basis: 'perServing',
  servingGrams: 50,
  servingText: '1 egg',
  amounts: { calorieKcal: 70 },
  portions: [{ amount: 1, label: 'egg', grams: 50 }],
  source: 'manual',
  sourceId: null,
  recordedAt: '2026-04-01T00:00:00.000Z',
};

let seq = 0;
function entry(day: number, overrides: Partial<FoodLogEntry> = {}): FoodLogEntry {
  seq += 1;
  return {
    id: `e-${seq}`,
    dayKey: `2026-04-${String(day).padStart(2, '0')}`,
    atISO: new Date(2026, 3, day, 8).toISOString(),
    slot: 'breakfast',
    label: 'Banana',
    recipeId: null,
    itemId: null,
    productId: null,
    mealPlanEntryId: null,
    quantity: '1 medium',
    grams: 118,
    nutrition: { ...panel, servingGrams: 118, portions: [], amounts: { calorieKcal: 105 } },
    healthSampleIds: [],
    sortOrder: 0,
    createdAt: '2026-04-02T00:00:00.000Z',
    ...overrides,
  };
}

// A logged entry's panel states the helping as it was typed.
const egg = (day: number, quantity = '1 egg') =>
  entry(day, { label: 'Eggs', itemId: 'egg', quantity, grams: 50, nutrition: { ...panel, servingText: quantity } });

function meal(overrides: Partial<SavedMeal> = {}): SavedMeal {
  return {
    id: 'shake',
    name: 'Protein shake',
    items: [{
      label: 'Whey', recipeId: null, itemId: null, productId: null,
      quantity: '1 scoop', grams: 30, nutrition: { ...panel, amounts: { calorieKcal: 120 } },
    }],
    createdAt: '2026-04-01T00:00:00.000Z',
    ...overrides,
  } as SavedMeal;
}

function sources(overrides: Partial<SearchFoodSources> = {}): SearchFoodSources {
  return {
    entries: [],
    meals: [],
    panelFor: () => panel,
    dishFor: () => null,
    withAlcohol: n => n,
    slot: 'breakfast',
    todayKey: '2026-04-10',
    now: NOW,
    ...overrides,
  };
}

describe('searchFoodActions', () => {
  it('offers the last helping of a food named from the start of a word', () => {
    const [row] = searchFoodActions('banana', sources({ entries: [entry(8)] }));
    expect(row.measurement).toMatchObject({ label: 'Banana', quantity: '1 medium', grams: 118 });
    expect(describeFoodAction(row)).toMatchObject({ title: 'Log Banana', meta: ['1 medium', '105 cal', 'Breakfast'] });
  });

  it('needs three letters for a bare name, and a word start', () => {
    const s = sources({ entries: [entry(8)] });
    expect(searchFoodActions('ba', s)).toEqual([]);
    expect(searchFoodActions('nana', s)).toEqual([]);
    expect(searchFoodActions('ate ba', s)).toHaveLength(1);
  });

  it('counts a typed number in the unit it was last logged in', () => {
    const [row] = searchFoodActions('2 eggs', sources({ entries: [egg(8)] }));
    expect(row.measurement).toMatchObject({ quantity: '2 egg', itemId: 'egg', grams: 100 });
  });

  it('measures a typed weight', () => {
    const [row] = searchFoodActions('150g eggs', sources({ entries: [egg(8)] }));
    expect(row.measurement).toMatchObject({ quantity: '150g', grams: 150 });
  });

  it('opens the sheet for a count of something last weighed', () => {
    const [row] = searchFoodActions('2 eggs', sources({ entries: [egg(8, '100g')] }));
    expect(logsFood(row)).toBe(false);
    expect(describeFoodAction(row).meta).toEqual(['Opens the add sheet']);
  });

  it('logs a saved meal, and asks on the sheet when it has a choice', () => {
    const [row] = searchFoodActions('protein', sources({ meals: [meal()] }));
    expect(row.meal?.id).toBe('shake');
    const either = meal();
    either.items = [{ ...either.items[0], choice: 'Milk' }, { ...either.items[0], choice: 'Milk' }];
    expect(logsFood(searchFoodActions('protein', sources({ meals: [either] }))[0])).toBe(false);
  });

  it('offers at most two rows', () => {
    const entries = ['Rice', 'Rice cake', 'Rice pudding'].map(label => entry(8, { label }));
    expect(searchFoodActions('rice', sources({ entries }))).toHaveLength(2);
  });
});

describe('a saved piece weight', () => {
  const pieced = withPieceWeight({ ...panel, basis: 'per100g', amounts: { calorieKcal: 250 }, portions: [] }, 7, 70)!;
  const chicken = entry(8, { label: 'Popcorn chicken', itemId: 'pc', quantity: '100g', grams: 100, nutrition: { ...pieced, servingText: '100g' } });
  const s = () => sources({ entries: [chicken], panelFor: () => pieced });

  it.each(['7 popcorn chicken', '7 pieces of popcorn chicken', '7 pieces popcorn chicken'])('logs %s as 70 g', query => {
    const [row] = searchFoodActions(query, s());
    expect(row.measurement).toMatchObject({ quantity: '7 pieces', grams: 70 });
  });

  it('replaces the old piece row', () => {
    const again = withPieceWeight(pieced, 1, 12)!;
    expect(again.portions).toEqual([{ amount: 1, label: 'piece', grams: 12, custom: true }]);
    expect(piecePortion(again)?.grams).toBe(12);
  });

  it('is refused where a piece could not be measured', () => {
    expect(withPieceWeight({ ...panel, servingGrams: null, portions: [] }, 1, 10)).toBeNull();
    expect(withPieceWeight(pieced, 0, 10)).toBeNull();
  });
});

describe('usualFoodActions', () => {
  it('needs two logs at this meal', () => {
    expect(usualFoodActions(sources({ entries: [entry(8)] }))).toEqual([]);
    const [row] = usualFoodActions(sources({ entries: [entry(8), entry(9)] }));
    expect(row).toMatchObject({ name: 'Banana', usual: true });
    expect(describeFoodAction(row).title).toBe('Banana');
  });

  it('leaves out what was already logged at this meal today', () => {
    expect(usualFoodActions(sources({ entries: [entry(8), entry(9), entry(10)] }))).toEqual([]);
  });

  it('leaves out another meal’s habits', () => {
    expect(usualFoodActions(sources({ entries: [entry(8), entry(9)], slot: 'dinner' }))).toEqual([]);
  });
});
