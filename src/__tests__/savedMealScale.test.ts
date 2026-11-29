import { describeServings, savedMealServings, scaleSavedMeal, scaleSavedMealItem, SERVINGS_RANGE } from '../utils/savedMealScale';
import { canStep, stepCount } from '../utils/stepper';
import type { SavedMeal, SavedMealItem } from '../types';

function item(overrides: Partial<SavedMealItem> = {}): SavedMealItem {
  return {
    label: 'Metamucil',
    recipeId: null,
    itemId: null,
    productId: null,
    quantity: '1 cup',
    grams: 12,
    nutrition: {
      basis: 'perServing',
      servingGrams: 12,
      servingText: '1 cup',
      amounts: { calorieKcal: 45, fiberG: 6 },
      source: 'label',
      sourceId: null,
      portions: [],
      recordedAt: '2026-11-01T08:00:00',
    },
    ...overrides,
  } as SavedMealItem;
}

describe('savedMealServings', () => {
  it('reads absent, null and nonsense as one', () => {
    expect(savedMealServings({})).toBe(1);
    expect(savedMealServings({ logSavedMealServings: null })).toBe(1);
    expect(savedMealServings({ logSavedMealServings: 0 })).toBe(1);
    expect(savedMealServings({ logSavedMealServings: NaN })).toBe(1);
    expect(savedMealServings({ logSavedMealServings: 2.5 })).toBe(2.5);
  });
});

describe('scaleSavedMealItem', () => {
  it('returns the item itself for one serving', () => {
    const i = item();
    expect(scaleSavedMealItem(i, 1)).toBe(i);
  });

  it('multiplies every stated figure and the weight, and leaves absent ones absent', () => {
    const scaled = scaleSavedMealItem(item(), 2);
    expect(scaled.nutrition.amounts).toEqual({ calorieKcal: 90, fiberG: 12 });
    expect(scaled.nutrition.amounts.proteinG).toBeUndefined();
    expect(scaled.grams).toBe(24);
    expect(scaled.nutrition.servingGrams).toBe(24);
    expect(scaled.nutrition.source).toBe('label');
  });

  it('keeps an unknown weight unknown', () => {
    const scaled = scaleSavedMealItem(item({ grams: null, nutrition: { ...item().nutrition, servingGrams: null } }), 1.5);
    expect(scaled.grams).toBeNull();
    expect(scaled.nutrition.servingGrams).toBeNull();
    expect(scaled.nutrition.amounts.calorieKcal).toBe(67.5);
  });

  it('says the amount as a count of the original', () => {
    expect(scaleSavedMealItem(item(), 2).quantity).toBe('2 cups');
    expect(scaleSavedMealItem(item({ quantity: 'a handful' }), 2).quantity).toBe('2 x a handful');
  });
});

describe('scaleSavedMeal', () => {
  it('scales every item', () => {
    const meal: SavedMeal = { id: 'm', name: 'Shake', items: [item(), item({ label: 'Milk', grams: 240 })], createdAt: '2026-11-01T08:00:00' };
    const twice = scaleSavedMeal(meal, 2);
    expect(twice.items.map(i => i.grams)).toEqual([24, 480]);
    expect(scaleSavedMeal(meal, 1)).toBe(meal);
  });
});

describe('servings stepper', () => {
  it('moves by half a serving between a half and twenty', () => {
    expect(stepCount(1, 0.5, SERVINGS_RANGE)).toBe(1.5);
    expect(stepCount(1, -0.5, SERVINGS_RANGE)).toBe(0.5);
    expect(canStep(0.5, -0.5, SERVINGS_RANGE)).toBe(false);
    expect(canStep(20, 0.5, SERVINGS_RANGE)).toBe(false);
  });

  it('describes a count', () => {
    expect(describeServings(1)).toBe('1 serving');
    expect(describeServings(1.5)).toBe('1.5 servings');
    expect(describeServings(2)).toBe('2 servings');
  });
});
