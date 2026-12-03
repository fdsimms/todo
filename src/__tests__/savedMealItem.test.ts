import type { FoodNutrition } from '../types';
import { savedMealItemAsEntry, withExtraAmounts } from '../utils/savedMealItem';

function panel(amounts: FoodNutrition['amounts']): FoodNutrition {
  return {
    basis: 'perServing', servingGrams: 12, servingText: '2 tsp', amounts,
    source: 'manual', sourceId: null, portions: [], recordedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('withExtraAmounts', () => {
  it('adds each extra figure to the food\'s own, a key on either side counted', () => {
    const out = withExtraAmounts(panel({ sodiumMg: 1400, waterMl: 5 }), { waterMl: 240, potassiumMg: 10 });
    expect(out.amounts).toEqual({ sodiumMg: 1400, waterMl: 245, potassiumMg: 10 });
    // The helping's weight is the food's own; the water was not weighed with it.
    expect(out.servingGrams).toBe(12);
  });

  it('hands the figures back unchanged with no extra', () => {
    const p = panel({ sodiumMg: 1400 });
    expect(withExtraAmounts(p, null)).toBe(p);
    expect(withExtraAmounts(p, {})).toBe(p);
  });
});

describe('savedMealItemAsEntry', () => {
  it('reads an item as the entry logging it would write', () => {
    const entry = savedMealItemAsEntry({
      label: 'Broth base', recipeId: null, itemId: 'base', productId: null, quantity: '2 tsp', grams: 12,
      nutrition: panel({ sodiumMg: 1400 }),
    });
    expect(entry).toMatchObject({ label: 'Broth base', itemId: 'base', quantity: '2 tsp', grams: 12, sourcePanel: null });
  });
});
