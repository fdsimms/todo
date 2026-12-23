import type { FoodLogEntry } from '../types';
import {
  dailyProduceProgress,
  dayProduce,
  formatServings,
  produceContributions,
  produceKindOf,
  roundToHalf,
  servingsFromGrams,
} from '../utils/produceServings';

jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => ({ dayResetTime: '00:00' }) },
}));

let seq = 0;

function entry(label: string, over: Partial<FoodLogEntry> = {}): FoodLogEntry {
  seq += 1;
  return {
    id: `e${seq}`,
    dayKey: '2026-09-10',
    atISO: '2026-09-10T12:00:00.000Z',
    slot: 'lunch',
    label,
    recipeId: null,
    itemId: null,
    productId: null,
    mealPlanEntryId: null,
    quantity: '1 serving',
    grams: 80,
    nutrition: {
      basis: 'perServing',
      servingGrams: 80,
      servingText: null,
      amounts: { calorieKcal: 50, fiberG: 2 },
      portions: [],
      source: 'fdc',
      sourceId: null,
      recordedAt: '2026-09-10T12:00:00.000Z',
    },
    healthSampleIds: [],
    sortOrder: 0,
    createdAt: '2026-09-10T12:00:00.000Z',
    ...over,
  };
}

/** A described meal the app estimated, with the split it came back with. */
function estimate(label: string, words: string, lines: string[], factor = 1): FoodLogEntry {
  const base = entry(label, { grams: null, quantity: words });
  return {
    ...base,
    nutrition: {
      ...base.nutrition,
      source: 'estimated',
      servingGrams: null,
      servingText: words,
      amounts: { calorieKcal: 100 * Math.max(1, lines.length) * factor },
      ...(lines.length > 0 ? { breakdown: lines.map(l => ({ label: l, amounts: { calorieKcal: 100 * factor } })) } : {}),
    },
  };
}

describe('produceKindOf', () => {
  it.each([
    ['Broccoli', 'vegetable'],
    ['Cherry tomatoes', 'vegetable'],
    ['Red onion', 'vegetable'],
    ['Sweet potato', 'vegetable'],
    ['Bell pepper', 'vegetable'],
    ['Green beans', 'vegetable'],
    ['Peas', 'vegetable'],
    ['Banana', 'fruit'],
    ['Strawberries', 'fruit'],
    ['Avocado', 'fruit'],
    ['Dried apricots', 'dried'],
    ['Raisins', 'dried'],
    ['Black beans', 'legume'],
    ['Chickpeas', 'legume'],
    ['Red lentils', 'legume'],
    ['Split pea', 'legume'],
  ] as const)('reads %s as %s', (name, kind) => {
    expect(produceKindOf(name)).toBe(kind);
  });

  it.each([
    'Potato',
    'Baked potatoes',
    'Orange juice',
    'Tomato sauce',
    'French fries',
    'Strawberry jam',
    'Garlic',
    'Fresh basil',
    'Black pepper',
    'Jelly beans',
    'Chicken breast',
    'Rice',
  ])('does not count %s', name => {
    expect(produceKindOf(name)).toBeNull();
  });

  it.each(['Garden salad', 'Vegetable soup', 'Veggie stir fry', 'Fruit smoothie'])(
    'calls %s a mixed dish, whose split the name does not say',
    name => {
      expect(produceKindOf(name)).toBe('mixed');
    },
  );
});

describe('produceKindOf with a food database category', () => {
  it('classifies a name the lexicon does not know', () => {
    expect(produceKindOf('Pomelo, raw')).toBeNull();
    expect(produceKindOf('Pomelo, raw', 'Fruits and Fruit Juices')).toBe('fruit');
    expect(produceKindOf('Kohlrabi greens', 'Vegetables and Vegetable Products')).toBe('vegetable');
    expect(produceKindOf('Mung bean sprouts', 'Legumes and Legume Products')).toBe('legume');
  });

  it('never overrides an exclusion, so a category cannot count a potato, a juice or a sauce', () => {
    expect(produceKindOf('Potatoes, baked', 'Vegetables and Vegetable Products')).toBeNull();
    expect(produceKindOf('Orange juice', 'Fruits and Fruit Juices')).toBeNull();
    expect(produceKindOf('Tomato sauce', 'Vegetables and Vegetable Products')).toBeNull();
  });

  it('keeps a dried fruit dried, since its category is the fresh fruit', () => {
    expect(produceKindOf('Pomelo, dried', 'Fruits and Fruit Juices')).toBe('dried');
  });

  it('ignores a category that is not produce', () => {
    expect(produceKindOf('Cheddar', 'Dairy and Egg Products')).toBeNull();
  });
});

describe('servingsFromGrams', () => {
  const none = { vegetable: 0, fruit: 0, dried: 0, legume: 0 };

  it('counts 80 g of either as one serving', () => {
    expect(servingsFromGrams({ ...none, vegetable: 160, fruit: 80 })).toEqual({ vegetable: 2, fruit: 1 });
  });

  it('counts 30 g of dried fruit as one fruit serving', () => {
    expect(servingsFromGrams({ ...none, dried: 60 }).fruit).toBe(2);
  });

  it('counts beans as a vegetable, but never for more than one serving a day', () => {
    expect(servingsFromGrams({ ...none, legume: 40 }).vegetable).toBe(0.5);
    expect(servingsFromGrams({ ...none, legume: 400, vegetable: 80 }).vegetable).toBe(2);
  });
});

describe('dayProduce', () => {
  it('adds grams across entries before turning them into servings', () => {
    const day = dayProduce([
      entry('Carrots', { grams: 40 }),
      entry('Spinach', { grams: 40 }),
      entry('Apple', { grams: 160 }),
    ]);
    expect(day).toEqual({ vegetable: 1, fruit: 2, unmeasured: 0 });
  });

  it('applies the bean cap across the whole day, not per entry', () => {
    const day = dayProduce([
      entry('Black beans', { grams: 160 }),
      entry('Lentils', { grams: 160 }),
    ]);
    expect(day.vegetable).toBe(1);
  });

  it('reads the category kept on an entry that logged a database food', () => {
    const panel = {
      basis: 'per100g' as const,
      servingGrams: null,
      servingText: null,
      amounts: { calorieKcal: 38 },
      portions: [],
      source: 'fdc' as const,
      sourceId: '1',
      recordedAt: '2026-09-10T12:00:00.000Z',
      foodCategory: 'Fruits and Fruit Juices',
    };
    const day = dayProduce([entry('Pomelo, raw', { grams: 160, sourcePanel: panel })]);
    expect(day).toEqual({ vegetable: 0, fruit: 2, unmeasured: 0 });
  });

  it('counts a food that is not produce as nothing, without calling it unmeasured', () => {
    expect(dayProduce([entry('Chicken breast'), entry('Rice')])).toEqual({ vegetable: 0, fruit: 0, unmeasured: 0 });
  });

  it('reports a produce food with no weight as unmeasured rather than as none', () => {
    const day = dayProduce([entry('Broccoli', { grams: null }), entry('Apple', { grams: 80 })]);
    expect(day).toEqual({ vegetable: 0, fruit: 1, unmeasured: 1 });
  });

  it('counts an estimated meal by its parts, not by its name', () => {
    const plate = estimate('Chicken with rice and broccoli', '1 plate', ['grilled chicken (~150 g)', 'rice (~180 g)', 'steamed broccoli (~120 g)']);
    expect(dayProduce([plate])).toEqual({ vegetable: 1.5, fruit: 0, unmeasured: 0 });
    // A name with no produce in it no longer hides the parts that are.
    const breakfast = estimate('Breakfast plate', '2 eggs, 80 g banana, 40 g spinach', ['eggs', 'banana', 'spinach']);
    expect(dayProduce([breakfast])).toEqual({ vegetable: 0.5, fruit: 1, unmeasured: 0 });
  });

  it('counts the parts it can weigh and still says one of them could not be', () => {
    const plate = estimate('Steak dinner', '1 plate', ['steak, 200 g', 'green beans, 160 g', 'side salad']);
    expect(dayProduce([plate])).toEqual({ vegetable: 2, fruit: 0, unmeasured: 1 });
    const { counted, unmeasured } = produceContributions([plate]);
    expect(counted).toEqual([{ entry: plate, vegetable: 2, fruit: 0, partly: true }]);
    expect(unmeasured).toEqual([]);
  });

  it('does not read a weight apiece as the weight of the part', () => {
    const snack = estimate('Clementines and nuts', '1 snack', ['3 clementines, 70 g each', 'almonds, 30 g']);
    expect(dayProduce([snack])).toEqual({ vegetable: 0, fruit: 0, unmeasured: 1 });
  });

  it('follows an estimate whose amount was changed', () => {
    const whole = estimate('Broccoli and rice', '1 bowl', ['broccoli, 160 g', 'rice, 200 g']);
    const half = { ...estimate('Broccoli and rice', '50% of 1 bowl', ['broccoli, 160 g', 'rice, 200 g'], 0.5), sourcePanel: whole.nutrition };
    expect(dayProduce([half])).toEqual({ vegetable: 1, fruit: 0, unmeasured: 0 });
  });

  it('weighs a one-food estimate by the weight its words open with', () => {
    expect(dayProduce([estimate('Steamed broccoli', '160 g steamed broccoli', [])])).toEqual({ vegetable: 2, fruit: 0, unmeasured: 0 });
    expect(dayProduce([estimate('Banana', '1 medium', [])])).toEqual({ vegetable: 0, fruit: 0, unmeasured: 1 });
  });

  it('reports a mixed dish with no recipe as unmeasured', () => {
    expect(dayProduce([entry('Garden salad')]).unmeasured).toBe(1);
  });

  it('skips water and other nutrient-only entries', () => {
    const water = entry('Water', {
      slot: null,
      grams: null,
      nutrition: {
        basis: 'perServing',
        servingGrams: null,
        servingText: null,
        amounts: { waterMl: 1500 },
        portions: [],
        source: 'manual',
        sourceId: null,
        recordedAt: '2026-09-10T12:00:00.000Z',
      },
    });
    expect(dayProduce([water])).toEqual({ vegetable: 0, fruit: 0, unmeasured: 0 });
  });

  describe('a recipe entry', () => {
    const logged = entry('Stew', { recipeId: 'r1', quantity: '1 serving', grams: null });

    it('takes its grams from the resolver', () => {
      const day = dayProduce([logged], () => ({ vegetable: 160, fruit: 0, dried: 0, legume: 0 }));
      expect(day).toEqual({ vegetable: 2, fruit: 0, unmeasured: 0 });
    });

    it('is unmeasured when the resolver cannot say, and when there is no resolver', () => {
      expect(dayProduce([logged], () => null).unmeasured).toBe(1);
      expect(dayProduce([logged]).unmeasured).toBe(1);
    });
  });
});

describe('formatting', () => {
  it('rounds to the nearest half', () => {
    expect(roundToHalf(2.3)).toBe(2.5);
    expect(roundToHalf(2.2)).toBe(2);
    expect(roundToHalf(0.1)).toBe(0);
  });

  it('drops a trailing .0', () => {
    expect(formatServings(2)).toBe('2');
    expect(formatServings(2.6)).toBe('2.5');
    expect(formatServings(0)).toBe('0');
  });
});

describe('dailyProduceProgress', () => {
  it('adds vegetables and fruit toward five', () => {
    expect(dailyProduceProgress(2, 1)).toBeCloseTo(0.6);
    expect(dailyProduceProgress(0, 0)).toBe(0);
  });

  it('stops at a full bar rather than overflowing', () => {
    expect(dailyProduceProgress(4, 3)).toBe(1);
  });
});

describe('produceContributions', () => {
  it('lists the entries behind both figures, largest first, and the unmeasured ones apart', () => {
    const entries = [
      entry('Carrot', { grams: 80 }),
      entry('Broccoli', { grams: 160 }),
      entry('Apple', { grams: 120 }),
      entry('Spinach', { grams: null }),
      entry('Chicken', { grams: 150 }),
    ];
    const { counted, unmeasured } = produceContributions(entries);
    expect(counted.map(c => c.entry.label)).toEqual(['Broccoli', 'Apple', 'Carrot']);
    expect(counted[1].fruit).toBeCloseTo(1.5);
    expect(counted[1].vegetable).toBe(0);
    expect(unmeasured.map(e => e.label)).toEqual(['Spinach']);
  });

  it('adds up to dayProduce, including the daily bean cap', () => {
    const entries = [
      entry('Lentils', { grams: 160 }),
      entry('Chickpeas', { grams: 160 }),
      entry('Carrot', { grams: 80 }),
      entry('Apple', { grams: 80 }),
    ];
    const { counted } = produceContributions(entries);
    const day = dayProduce(entries);
    expect(counted.reduce((n, c) => n + c.vegetable, 0)).toBeCloseTo(day.vegetable);
    expect(counted.reduce((n, c) => n + c.fruit, 0)).toBeCloseTo(day.fruit);
    expect(day.vegetable).toBeCloseTo(2);
  });
});
