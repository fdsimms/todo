import { cookRecipeNow, recipeSetupDraft } from '../utils/cookRecipeNow';
import type { RecipeOverride } from '../types';

const mockMeals = {
  entriesForDayLive: jest.fn(),
  planMeal: jest.fn(),
  setRecipeScale: jest.fn(),
  setRecipeChoices: jest.fn(),
  setRecipeOverrides: jest.fn(),
  finishCookForRecipe: jest.fn(),
};
jest.mock('../store/useMealPlanStore', () => ({ useMealPlanStore: { getState: () => mockMeals } }));
jest.mock('../store/useRecipeStore', () => ({
  useRecipeStore: { getState: () => ({ recipes: [{ id: 'r1', name: 'Chili' }] }) },
}));
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => ({ dayResetTime: '00:00', mealSlotsEnabled: ['breakfast', 'lunch', 'dinner'] }) },
}));
jest.mock('../utils/dateUtils', () => ({
  ...jest.requireActual('../utils/dateUtils'),
  getLogicalToday: () => new Date(2026, 9, 5),
}));

const override = { targetId: 'i1' } as RecipeOverride;
const asWritten = { scale: 1, choices: [], overrides: [] };
const doubled = { scale: 2, choices: ['i2'], overrides: [override] };
const planned = { id: 'm1', date: '2026-10-05', slot: 'dinner', recipeId: 'r1', cookedAt: null };

beforeEach(() => {
  jest.clearAllMocks();
  mockMeals.entriesForDayLive.mockReturnValue([]);
});

describe('recipeSetupDraft', () => {
  it('passes only what was changed on the page', () => {
    expect(recipeSetupDraft(undefined)).toEqual({});
    expect(recipeSetupDraft(asWritten)).toEqual({});
    expect(recipeSetupDraft({ ...asWritten, scale: 0.5 })).toEqual({ recipeScale: 0.5 });
    expect(recipeSetupDraft(doubled)).toEqual({ recipeScale: 2, recipeChoices: ['i2'], recipeOverrides: [override] });
  });
});

describe('cookRecipeNow', () => {
  it('plans today with the page\'s scale and picks, then finishes the cooking', () => {
    cookRecipeNow('r1', doubled);
    expect(mockMeals.planMeal).toHaveBeenCalledWith(expect.objectContaining({
      date: '2026-10-05', recipeId: 'r1', title: 'Chili', recipeScale: 2, recipeChoices: ['i2'], recipeOverrides: [override],
    }));
    expect(mockMeals.finishCookForRecipe).toHaveBeenCalledWith('r1');
  });

  it('sets up the meal already planned for today instead of planning another', () => {
    mockMeals.entriesForDayLive.mockReturnValue([planned]);
    cookRecipeNow('r1', doubled);
    expect(mockMeals.planMeal).not.toHaveBeenCalled();
    expect(mockMeals.setRecipeScale).toHaveBeenCalledWith('m1', 2);
    expect(mockMeals.setRecipeChoices).toHaveBeenCalledWith('m1', ['i2']);
    expect(mockMeals.setRecipeOverrides).toHaveBeenCalledWith('m1', [override]);
  });

  it('leaves a planned meal\'s own setup alone when the page was never changed, or there was no page', () => {
    mockMeals.entriesForDayLive.mockReturnValue([planned]);
    cookRecipeNow('r1', asWritten);
    cookRecipeNow('r1');
    expect(mockMeals.setRecipeScale).not.toHaveBeenCalled();
    expect(mockMeals.setRecipeChoices).not.toHaveBeenCalled();
    expect(mockMeals.setRecipeOverrides).not.toHaveBeenCalled();
    expect(mockMeals.finishCookForRecipe).toHaveBeenCalledTimes(2);
  });
});
