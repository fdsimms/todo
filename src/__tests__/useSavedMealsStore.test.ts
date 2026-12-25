import { useSavedMealsStore } from '../store/useSavedMealsStore';
import { useFoodLogStore } from '../store/useFoodLogStore';
import { dbDeleteSavedMeal, dbGetSavedMeals, dbInsertSavedMeal } from '../db/database';
import type { FoodLogEntry, FoodNutrition, SavedMeal } from '../types';

// useFoodLogStore cancels a deleted meal's check-in, which reaches the notification module.
jest.mock('../utils/checkInRecording', () => ({ cancelCheckInFor: jest.fn() }));
jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
// What logMeal measures a saved food against. Empty unless a test fills it,
// so a food logs the figures it was saved with; savedMealFigures.test.ts covers
// the measuring itself.
let mockCatalog: unknown[] = [];
jest.mock('../store/useGroceryStore', () => ({
  useGroceryStore: { getState: () => ({ items: mockCatalog, itemProducts: [], itemSubs: [] }) },
}));
jest.mock('../store/useRecipeStore', () => ({ useRecipeStore: { getState: () => ({ recipes: [] }) } }));

/** Standing in for the tables rather than for one call, same shape useFoodLogStore.test.ts keeps. */
const mockFoodLogRows: { dayKey: string }[] = [];
let mockSavedMealRows: SavedMeal[] = [];

jest.mock('../db/database', () => ({
  dbGetFoodLogEntries: jest.fn((startKey: string, endKey: string) =>
    mockFoodLogRows.filter(r => r.dayKey >= startKey && r.dayKey <= endKey)),
  dbGetFoodLogEntry: jest.fn(() => null),
  dbCountFoodLogEntries: jest.fn(() => 0),
  dbGetUnloggedDays: jest.fn(() => []),
  dbSetDayUnlogged: jest.fn(),
  dbInsertFoodLogEntry: jest.fn((entry: { dayKey: string }) => { mockFoodLogRows.push(entry); }),
  dbUpdateFoodLogEntry: jest.fn(),
  dbDeleteFoodLogEntry: jest.fn(),
  dbBulkDeleteFoodLogEntries: jest.fn(),
  dbBulkSetFoodLogSlot: jest.fn(),
  dbBulkUpdateFoodLogPlacement: jest.fn(),
  dbGetSavedMeals: jest.fn(() => mockSavedMealRows),
  dbInsertSavedMeal: jest.fn((meal: SavedMeal) => { mockSavedMealRows.push(meal); }),
  dbUpdateSavedMealItems: jest.fn((id: string, items: unknown[]) => {
    mockSavedMealRows = mockSavedMealRows.map(m => (m.id === id ? { ...m, items: items as SavedMeal['items'] } : m));
  }),
  dbUpdateSavedMealName: jest.fn((id: string, name: string) => {
    mockSavedMealRows = mockSavedMealRows.map(m => (m.id === id ? { ...m, name } : m));
  }),
  dbDeleteSavedMeal: jest.fn((id: string) => {
    mockSavedMealRows = mockSavedMealRows.filter(m => m.id !== id);
  }),
}));

jest.mock('../utils/healthFoodSync', () => ({
  logFoodEntryToHealth: jest.fn(() => Promise.resolve({ outcome: 'unavailable', sampleIds: [] })),
  retractFoodEntryFromHealth: jest.fn(() => Promise.resolve(true)),
}));

const mockSettingsState = {
  healthFoodWriteRefusalSeen: false,
  setHealthFoodWriteRefusalSeen: jest.fn((seen: boolean) => {
    mockSettingsState.healthFoodWriteRefusalSeen = seen;
  }),
};
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => mockSettingsState },
}));

// Kept out of the real store, the same reason useFoodLogStore.test.ts mocks
// both: the real useTaskStore drags expo-notifications into this node
// environment, and nothing here exercises the written-to-Health path that
// would reach either.
jest.mock('../store/useTaskStore', () => ({
  useTaskStore: { getState: () => ({ checkHealthTasks: jest.fn(), syncMealStripCoins: jest.fn() }) },
}));

jest.mock('../store/useHealthStore', () => ({
  useHealthStore: { getState: () => ({ refresh: jest.fn(() => Promise.resolve()) }) },
}));

jest.mock('../utils/dateUtils', () => ({
  dayKeyOf: jest.fn((d: Date) => {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }),
  getCurrentDayStart: jest.fn(() => new Date(2026, 3, 2)),
  getLogicalDayKey: jest.fn((d: Date) => {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }),
}));

function nutrition(calorieKcal: number): FoodNutrition {
  return {
    basis: 'perServing',
    servingGrams: null,
    servingText: '1 cup',
    amounts: { calorieKcal },
    source: 'manual',
    sourceId: null,
    portions: [],
    recordedAt: new Date(2026, 3, 1).toISOString(),
  };
}

function makeEntry(overrides: Partial<FoodLogEntry> = {}): FoodLogEntry {
  return {
    id: 'e1',
    dayKey: '2026-04-01',
    atISO: new Date(2026, 3, 1, 8).toISOString(),
    slot: 'breakfast',
    label: 'Milk',
    recipeId: null,
    itemId: 'item-milk',
    productId: null,
    mealPlanEntryId: null,
    quantity: '1 cup',
    grams: 240,
    nutrition: nutrition(150),
    healthSampleIds: [],
    sortOrder: 0,
    createdAt: new Date(2026, 3, 1).toISOString(),
    ...overrides,
  };
}

beforeEach(() => {
  mockFoodLogRows.length = 0;
  mockSavedMealRows = [];
  useSavedMealsStore.setState({ meals: [], initialized: false });
  useFoodLogStore.setState({
    entries: [], rangeStart: null, rangeEnd: null,
    windowEntries: [], windowStart: null, windowEnd: null,
    insightEntries: [], insightStart: null, insightEnd: null,
    totalCount: 0, initialized: false,
  });
  jest.clearAllMocks();
});

describe('useSavedMealsStore', () => {
  it('reads every saved meal on initialize', () => {
    mockSavedMealRows = [{ id: 'm1', name: 'Usual breakfast', items: [], createdAt: '' }];
    useSavedMealsStore.getState().initialize();
    expect(useSavedMealsStore.getState().meals).toHaveLength(1);
    expect(useSavedMealsStore.getState().initialized).toBe(true);
  });

  describe('addFromEntries', () => {
    it('bundles the given entries into a new saved meal, dropping their placement', () => {
      const entry = makeEntry();
      const meal = useSavedMealsStore.getState().addFromEntries('Usual breakfast', [entry]);
      expect(meal).not.toBeNull();
      expect(meal?.name).toBe('Usual breakfast');
      expect(meal?.items).toEqual([{
        label: 'Milk',
        recipeId: null,
        itemId: 'item-milk',
        productId: null,
        quantity: '1 cup',
        grams: 240,
        nutrition: entry.nutrition,
      }]);
      expect(dbInsertSavedMeal).toHaveBeenCalledTimes(1);
      expect(useSavedMealsStore.getState().meals).toHaveLength(1);
    });

    it('keeps the panel an entry kept, and adds no key for one that kept none', () => {
      // #2914: without it, a database food nobody filed came back from a
      // saved meal as an entry that could only be renamed.
      const kept: FoodNutrition = { ...nutrition(165), basis: 'per100g', source: 'fdc', sourceId: '171077' };
      const meal = useSavedMealsStore.getState().addFromEntries('Lunch', [
        makeEntry({ label: 'Chicken breast, roasted', itemId: null, sourcePanel: kept }),
        makeEntry({ label: 'Milk', sourcePanel: null }),
      ]);
      expect(meal?.items[0].sourcePanel).toEqual(kept);
      // An ordinary item's stored JSON is left as it always was.
      expect(meal?.items[1]).not.toHaveProperty('sourcePanel');
    });

    it('refuses a blank name, same as addEntry refuses a blank label', () => {
      const meal = useSavedMealsStore.getState().addFromEntries('   ', [makeEntry()]);
      expect(meal).toBeNull();
      expect(dbInsertSavedMeal).not.toHaveBeenCalled();
    });

    it('refuses an empty selection', () => {
      const meal = useSavedMealsStore.getState().addFromEntries('Nothing', []);
      expect(meal).toBeNull();
      expect(dbInsertSavedMeal).not.toHaveBeenCalled();
    });
  });

  describe('removeMeal', () => {
    it('deletes the meal from the table and the store', () => {
      useSavedMealsStore.getState().addFromEntries('Usual breakfast', [makeEntry()]);
      const id = useSavedMealsStore.getState().meals[0].id;
      useSavedMealsStore.getState().removeMeal(id);
      expect(dbDeleteSavedMeal).toHaveBeenCalledWith(id);
      expect(useSavedMealsStore.getState().meals).toHaveLength(0);
    });
  });

  describe('logMeal', () => {
    afterEach(() => { mockCatalog = []; });

    describe('either/or foods', () => {
      const food = (label: string, choice?: string) => {
        const { recipeId, productId, quantity, grams, nutrition } = makeEntry({ label });
        return { label, recipeId, itemId: null, productId, quantity, grams, nutrition, ...(choice ? { choice } : {}) };
      };
      const brothMeal = () => useSavedMealsStore.getState().addMeal('Bouillon broth', [
        food('Better Than Bouillon', 'Broth'),
        food('Chicken stock', 'Broth'),
        food('Oats'),
      ])!;

      it('logs only the picked option, with the foods outside the choice', () => {
        const written = useSavedMealsStore.getState().logMeal(brothMeal(), 'breakfast', new Date(2026, 3, 5, 8), { picks: { broth: 1 } });
        expect(written.map(e => e.label)).toEqual(['Chicken stock', 'Oats']);
      });

      it('logs nothing while a choice is unanswered, never a default option', () => {
        const written = useSavedMealsStore.getState().logMeal(brothMeal(), 'breakfast', new Date(2026, 3, 5, 8));
        expect(written).toEqual([]);
        expect(mockFoodLogRows).toHaveLength(0);
      });

      it('keeps every option in the saved meal after a log', () => {
        const meal = brothMeal();
        useSavedMealsStore.getState().logMeal(meal, 'breakfast', new Date(2026, 3, 5, 8), { picks: { broth: 0 } });
        expect(useSavedMealsStore.getState().meals[0].items.map(i => i.label)).toEqual(['Better Than Bouillon', 'Chicken stock', 'Oats']);
      });
    });

    it('holds each food from Health only when asked to', () => {
      const meal = useSavedMealsStore.getState().addFromEntries('Toast', [makeEntry({ label: 'Toast' }), makeEntry({ label: 'Jam' })])!;
      const at = new Date(2026, 3, 5, 8);
      const held = useSavedMealsStore.getState().logMeal(meal, 'breakfast', at, { holdFromHealth: true });
      expect(held.map(e => typeof e.healthHeldUntil)).toEqual(['string', 'string']);
      // A task checked off passes nothing: the meal is eaten.
      expect(useSavedMealsStore.getState().logMeal(meal, 'breakfast', at)[0].healthHeldUntil).toBeUndefined();
    });

    it('logs a catalog food at its panel as it is now, then multiplies by servings', () => {
      const meal = useSavedMealsStore.getState().addFromEntries('Milk', [makeEntry({
        label: 'Milk',
        itemId: 'item-milk',
        quantity: '240 g',
        nutrition: { ...nutrition(150), servingText: '240 g', servingGrams: 240 },
      })]);
      // The milk's panel was corrected since: 50 kcal per 100 g, so 120 for the helping.
      mockCatalog = [{ id: 'item-milk', nutrition: { ...nutrition(50), basis: 'per100g', servingText: null } }];
      const written = useSavedMealsStore.getState().logMeal(meal as SavedMeal, 'breakfast', new Date(2026, 3, 5, 8), { servings: 2 });
      expect(written).toHaveLength(1);
      expect(written[0].nutrition.amounts.calorieKcal).toBe(240);
      expect(written[0].quantity).toBe('480 g');
      // The saved meal itself still holds the figures it was saved with.
      expect(useSavedMealsStore.getState().meals[0].items[0].nutrition.amounts.calorieKcal).toBe(150);
    });

    it('writes one new food log entry per item, at the given slot and moment', () => {
      const meal = useSavedMealsStore.getState().addFromEntries('Usual breakfast', [
        makeEntry({ label: 'Milk' }),
        makeEntry({ label: 'Greek yogurt', itemId: 'item-yogurt', nutrition: nutrition(120) }),
      ]);
      expect(meal).not.toBeNull();

      const at = new Date(2026, 3, 5, 9);
      const written = useSavedMealsStore.getState().logMeal(meal as SavedMeal, 'lunch', at);

      expect(written).toHaveLength(2);
      expect(written.every(e => e.slot === 'lunch')).toBe(true);
      expect(written.every(e => e.dayKey === '2026-04-05')).toBe(true);
      expect(written.map(e => e.label)).toEqual(['Milk', 'Greek yogurt']);
      // Each write is a fresh row — re-logging the meal must not resurrect the
      // ids of whatever it was originally saved from.
      expect(new Set(written.map(e => e.id)).size).toBe(2);
    });

    it('stamps each entry with the meal it came from and that meal\'s name at the time', () => {
      const meal = useSavedMealsStore.getState().addFromEntries('Usual lunch', [
        makeEntry({ label: 'Milk' }),
        makeEntry({ label: 'Greek yogurt' }),
      ]);
      const written = useSavedMealsStore.getState().logMeal(meal as SavedMeal, 'lunch', new Date(2026, 3, 5, 12));
      expect(written.map(e => e.savedMealId)).toEqual([(meal as SavedMeal).id, (meal as SavedMeal).id]);
      expect(written.map(e => e.savedMealName)).toEqual(['Usual lunch', 'Usual lunch']);
      // One moment for the whole meal, which is what groups its entries.
      expect(new Set(written.map(e => e.atISO)).size).toBe(1);
    });

    it('stamps each entry with the task logging it when asked to', () => {
      const meal = useSavedMealsStore.getState().addFromEntries('Metamucil', [makeEntry({ label: 'Metamucil' })]);
      const written = useSavedMealsStore.getState().logMeal(meal as SavedMeal, 'breakfast', new Date(2026, 3, 5, 8), { taskId: 't-1', undoable: false });
      expect(written).toHaveLength(1);
      expect(written[0].taskId).toBe('t-1');
    });

    it('links each entry to the planned meal it answers when told which one', () => {
      const meal = useSavedMealsStore.getState().addFromEntries('Protein shake', [
        makeEntry({ label: 'Protein powder' }),
        makeEntry({ label: 'Oat milk' }),
      ]);
      const linked = useSavedMealsStore.getState().logMeal(meal as SavedMeal, 'breakfast', new Date(2026, 3, 5, 8), { mealPlanEntryId: 'plan-1' });
      expect(linked.map(e => e.mealPlanEntryId)).toEqual(['plan-1', 'plan-1']);
      const unlinked = useSavedMealsStore.getState().logMeal(meal as SavedMeal, 'breakfast', new Date(2026, 3, 6, 8));
      expect(unlinked.map(e => e.mealPlanEntryId)).toEqual([null, null]);
    });

    it('hands each item\'s kept panel to the entry it logs, so that entry can be corrected too', () => {
      const kept: FoodNutrition = { ...nutrition(165), basis: 'per100g', source: 'fdc', sourceId: '171077' };
      const whole: FoodNutrition = { ...nutrition(900), source: 'estimated' };
      const meal = useSavedMealsStore.getState().addFromEntries('Lunch', [
        makeEntry({ label: 'Chicken breast, roasted', itemId: null, sourcePanel: kept }),
        makeEntry({ label: 'Burrito', itemId: null, nutrition: { ...whole, amounts: { calorieKcal: 450 } }, sourcePanel: whole }),
        makeEntry({ label: 'Milk' }),
      ]);

      const written = useSavedMealsStore.getState().logMeal(meal as SavedMeal, 'lunch', new Date(2026, 3, 5, 12));
      // Verbatim, an estimate's whole included: the same helping logged again
      // is the same share of the same meal.
      expect(written.map(e => e.sourcePanel)).toEqual([kept, whole, null]);
    });

    it('logs a meal saved before items kept a panel as entries that kept none', () => {
      const meal: SavedMeal = {
        id: 'm-old',
        name: 'Old lunch',
        items: [{
          label: 'Chicken breast, roasted',
          recipeId: null,
          itemId: null,
          productId: null,
          quantity: '200 g',
          grams: 200,
          nutrition: nutrition(330),
        }],
        createdAt: '',
      };
      const written = useSavedMealsStore.getState().logMeal(meal, null, new Date(2026, 3, 5));
      expect(written).toHaveLength(1);
      expect(written[0].sourcePanel).toBeNull();
    });

    it('skips an item addEntry itself would refuse, same as any other caller', () => {
      const meal: SavedMeal = {
        id: 'm1',
        name: 'Broken meal',
        items: [{
          label: '',
          recipeId: null,
          itemId: null,
          productId: null,
          quantity: '1 cup',
          grams: null,
          nutrition: nutrition(100),
        }],
        createdAt: '',
      };
      const written = useSavedMealsStore.getState().logMeal(meal, null, new Date(2026, 3, 5));
      expect(written).toHaveLength(0);
    });
  });

  describe('replaceItems', () => {
    it('rewrites the items of a saved meal and keeps its name and id', () => {
      const meal = useSavedMealsStore.getState().addFromEntries('Usual breakfast', [makeEntry()])!;
      const items = [{ ...meal.items[0], quantity: '2 cups', grams: 480 }];
      expect(useSavedMealsStore.getState().replaceItems(meal.id, items)).toBe(true);
      const stored = useSavedMealsStore.getState().meals[0];
      expect(stored.id).toBe(meal.id);
      expect(stored.name).toBe('Usual breakfast');
      expect(stored.items[0].quantity).toBe('2 cups');
      expect(mockSavedMealRows[0].items[0].quantity).toBe('2 cups');
    });

    it('refuses an empty list rather than leaving a meal that logs nothing', () => {
      const meal = useSavedMealsStore.getState().addFromEntries('Usual breakfast', [makeEntry()])!;
      expect(useSavedMealsStore.getState().replaceItems(meal.id, [])).toBe(false);
      expect(useSavedMealsStore.getState().meals[0].items).toHaveLength(1);
    });

    it('refuses a meal that is not there', () => {
      expect(useSavedMealsStore.getState().replaceItems('missing', [])).toBe(false);
    });
  });

  describe('renameMeal', () => {
    it('renames the meal, trimmed, and keeps its id and items', () => {
      const meal = useSavedMealsStore.getState().addFromEntries('Usual breakfast', [makeEntry()])!;
      expect(useSavedMealsStore.getState().renameMeal(meal.id, '  Weekday breakfast ')).toBe(true);
      const stored = useSavedMealsStore.getState().meals[0];
      expect(stored.id).toBe(meal.id);
      expect(stored.name).toBe('Weekday breakfast');
      expect(stored.items).toHaveLength(1);
      expect(mockSavedMealRows[0].name).toBe('Weekday breakfast');
    });

    it('refuses a blank name and a meal that is not there', () => {
      const meal = useSavedMealsStore.getState().addFromEntries('Usual breakfast', [makeEntry()])!;
      expect(useSavedMealsStore.getState().renameMeal(meal.id, '   ')).toBe(false);
      expect(useSavedMealsStore.getState().renameMeal('missing', 'Lunch')).toBe(false);
      expect(useSavedMealsStore.getState().meals[0].name).toBe('Usual breakfast');
    });
  });
});
