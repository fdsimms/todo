import { useRecipeStore } from '../store/useRecipeStore';
import {
  dbGetAllRecipes,
  dbInsertRecipe,
  dbUpdateRecipe,
  dbDeleteRecipe,
  dbBatchUpdateRecipeUpNextOrders,
} from '../db/database';
import type { Recipe, RecipeIngredient } from '../types';
import { LEFTOVER_KEEP_DAYS_MAX, RECIPE_STEP_NOTE_MAX_LENGTH } from '../types';
import { groceryNameKey } from '../utils/groceryParse';
import { makeIngredient } from '../utils/recipeUtils';
import { deleteRecipeImage } from '../utils/recipePhoto';
import { resetStore } from '../testSupport/resetStore';

// Only the file delete is stubbed, so a test can see which photos a delete
// cleans up; everything else in the module is the real thing.
jest.mock('../utils/recipePhoto', () => ({
  ...jest.requireActual('../utils/recipePhoto'),
  deleteRecipeImage: jest.fn(),
}));
jest.mock('../db/database', () => ({
  dbGetAllRecipes: jest.fn().mockReturnValue([]),
  dbGetAllCookbooks: jest.fn().mockReturnValue([]),
  dbInsertCookbook: jest.fn(),
  dbUpdateCookbook: jest.fn(),
  dbDeleteCookbook: jest.fn(),
  dbInsertRecipe: jest.fn(),
  dbUpdateRecipe: jest.fn(),
  dbDeleteRecipe: jest.fn(),
  dbTransaction: jest.fn((fn: () => void) => fn()),
  dbBatchUpdateRecipeUpNextOrders: jest.fn(),
}));

// The meal plan is what a rename or a delete owes a write to (its entries
// point at recipes by id), and the store reaches it lazily. Mocked here for
// the reason useMealPlanStore.test.ts mocks this store back: what's pinned is
// what the recipe store asks of it, and the meal plan's own suite covers what
// it then does.
const mockMealPlan = {
  retitleRecipeEntries: jest.fn(),
  reconcileRecipeSlots: jest.fn(),
};
jest.mock('../store/useMealPlanStore', () => ({
  useMealPlanStore: { getState: () => mockMealPlan },
}));

// The step timers a delete stops, mocked for the same reason as the meal plan.
const mockStepTimers = { removeForRecipe: jest.fn() };
jest.mock('../store/useStepTimerStore', () => ({
  useStepTimerStore: { getState: () => mockStepTimers },
}));

let seq = 0;
function makeRecipe(name: string, overrides: Partial<Recipe> = {}): Recipe {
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
    ingredients: [],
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
    ...overrides,
  };
}

function seed(recipes: Recipe[]) {
  useRecipeStore.setState({ recipes, cookbooks: [], initialized: true });
  useRecipeStore.getState().clearUndoHistory();
}

beforeEach(() => {
  jest.clearAllMocks();
  (dbGetAllRecipes as jest.Mock).mockReturnValue([]);
  resetStore(useRecipeStore);
  seed([]);
});

describe('initialize', () => {
  it('loads what the db holds', () => {
    const ragu = makeRecipe('Ragu');
    (dbGetAllRecipes as jest.Mock).mockReturnValue([ragu]);

    useRecipeStore.getState().initialize();

    expect(useRecipeStore.getState().recipes).toEqual([ragu]);
    expect(useRecipeStore.getState().initialized).toBe(true);
  });
});

describe('addRecipe', () => {
  it('inserts a recipe keyed on the catalog normaliser', () => {
    const recipe = useRecipeStore.getState().addRecipe('  Sausage   ragù ')!;

    expect(recipe.name).toBe('Sausage ragù');
    expect(recipe.nameKey).toBe('sausage ragu');
    expect(recipe.ingredients).toEqual([]);
    expect(dbInsertRecipe).toHaveBeenCalledTimes(1);
  });

  it('refuses an empty name', () => {
    expect(useRecipeStore.getState().addRecipe('   ')).toBeNull();
    expect(dbInsertRecipe).not.toHaveBeenCalled();
  });

  it('refuses a name that already exists, however it is spelled', () => {
    seed([makeRecipe('Ragu', { nameKey: 'ragu' })]);
    expect(useRecipeStore.getState().addRecipe('RAGU')).toBeNull();
    expect(useRecipeStore.getState().recipes).toHaveLength(1);
  });

  it('allows a name another book already has', () => {
    // Six Seasons and Plenty can each have a Lentil Soup: a name is unique per
    // book, not across the box.
    const plenty = { id: 'b-plenty', title: 'Plenty', titleKey: 'plenty|', author: null, sortOrder: 1, createdAt: '' };
    seed([makeRecipe('Lentil soup', { nameKey: 'lentil soup', cookbookId: 'b-six' })]);
    useRecipeStore.setState({ cookbooks: [plenty] });

    const created = useRecipeStore.getState().addRecipe('Lentil Soup', plenty.id);

    expect(created).not.toBeNull();
    expect(useRecipeStore.getState().recipes).toHaveLength(2);
  });

  it('creates a recipe already linked to the book it names, mirroring it', () => {
    const plenty = { id: 'b-plenty', title: 'Plenty', titleKey: 'plenty|yotam ottolenghi', author: 'Yotam Ottolenghi', sortOrder: 1, createdAt: '' };
    useRecipeStore.setState({ cookbooks: [plenty] });

    const created = useRecipeStore.getState().addRecipe('Lentil soup', plenty.id)!;

    expect(created).toMatchObject({ cookbookId: 'b-plenty', source: 'Plenty', author: 'Yotam Ottolenghi', sourceType: 'cookbook' });
  });

  it('refuses a name already in the same book, and a bookless one among bookless ones', () => {
    const plenty = { id: 'b-plenty', title: 'Plenty', titleKey: 'plenty|', author: null, sortOrder: 1, createdAt: '' };
    seed([
      makeRecipe('Lentil soup', { nameKey: 'lentil soup', cookbookId: 'b-plenty' }),
      makeRecipe('Ragu', { nameKey: 'ragu' }),
    ]);
    useRecipeStore.setState({ cookbooks: [plenty] });

    expect(useRecipeStore.getState().addRecipe('lentil soup', 'b-plenty')).toBeNull();
    expect(useRecipeStore.getState().addRecipe('Ragu')).toBeNull();
    // A bookless recipe is not a clash for a book, nor the other way round.
    expect(useRecipeStore.getState().addRecipe('Ragu', 'b-plenty')).not.toBeNull();
    expect(useRecipeStore.getState().addRecipe('Lentil soup')).not.toBeNull();
  });

  it('hands each new recipe the next sort order', () => {
    useRecipeStore.getState().addRecipe('One');
    const second = useRecipeStore.getState().addRecipe('Two')!;
    expect(second.sortOrder).toBe(2);
  });
});

describe('renameRecipe', () => {
  it('moves the name and the key together', () => {
    const r = makeRecipe('Ragu', { nameKey: 'ragu' });
    seed([r]);

    expect(useRecipeStore.getState().renameRecipe(r.id, 'Sausage ragu')).toBe(true);

    const updated = useRecipeStore.getState().recipeById(r.id)!;
    expect(updated.name).toBe('Sausage ragu');
    expect(updated.nameKey).toBe('sausage ragu');
  });

  it('allows a capitalisation-only rename, which keeps the same key', () => {
    const r = makeRecipe('ragu', { nameKey: 'ragu' });
    seed([r]);

    expect(useRecipeStore.getState().renameRecipe(r.id, 'Ragu')).toBe(true);
    expect(useRecipeStore.getState().recipeById(r.id)!.name).toBe('Ragu');
  });

  it('refuses a collision with another recipe', () => {
    const a = makeRecipe('Ragu', { nameKey: 'ragu' });
    const b = makeRecipe('Soup', { nameKey: 'soup' });
    seed([a, b]);

    expect(useRecipeStore.getState().renameRecipe(b.id, 'ragu')).toBe(false);
    expect(useRecipeStore.getState().recipeById(b.id)!.name).toBe('Soup');
  });

  it('allows a rename onto a name only another book has', () => {
    const a = makeRecipe('Lentil soup', { nameKey: 'lentil soup', cookbookId: 'b-six' });
    const b = makeRecipe('Soup', { nameKey: 'soup', cookbookId: 'b-plenty' });
    seed([a, b]);

    expect(useRecipeStore.getState().renameRecipe(b.id, 'Lentil soup')).toBe(true);
  });

  it('refuses a rename onto a name its own book already has', () => {
    const a = makeRecipe('Lentil soup', { nameKey: 'lentil soup', cookbookId: 'b-plenty' });
    const b = makeRecipe('Soup', { nameKey: 'soup', cookbookId: 'b-plenty' });
    seed([a, b]);

    expect(useRecipeStore.getState().renameRecipe(b.id, 'Lentil soup')).toBe(false);
  });

  it('refuses an empty name', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    expect(useRecipeStore.getState().renameRecipe(r.id, '  ')).toBe(false);
  });

  it('retitles the meals planned from it, with the cleaned name', () => {
    // The plan shows the live name, but the calendar event and the "Make X"
    // task read each entry's captured title, which kept the old name for good.
    const r = makeRecipe('Chicken thing', { nameKey: 'chicken thing' });
    seed([r]);

    useRecipeStore.getState().renameRecipe(r.id, '  Lemon garlic chicken ');

    expect(mockMealPlan.retitleRecipeEntries).toHaveBeenCalledWith(r.id, 'Lemon garlic chicken');
  });

  it('leaves the plan alone when the rename is refused', () => {
    const a = makeRecipe('Ragu', { nameKey: 'ragu' });
    const b = makeRecipe('Soup', { nameKey: 'soup' });
    seed([a, b]);

    useRecipeStore.getState().renameRecipe(b.id, 'ragu');
    useRecipeStore.getState().renameRecipe(b.id, '   ');

    expect(mockMealPlan.retitleRecipeEntries).not.toHaveBeenCalled();
  });
});

describe('field setters', () => {
  it('trims notes and normalises an empty url to null', () => {
    const r = makeRecipe('Ragu');
    seed([r]);

    useRecipeStore.getState().setNotes(r.id, '  low and slow  ');
    useRecipeStore.getState().setSourceUrl(r.id, '   ');

    const updated = useRecipeStore.getState().recipeById(r.id)!;
    expect(updated.notes).toBe('low and slow');
    expect(updated.sourceUrl).toBeNull();
  });

  it('trims a source name and normalises an empty one to null', () => {
    const r = makeRecipe('Ragu');
    seed([r]);

    useRecipeStore.getState().setSourceName(r.id, '  NYT Cooking  ');
    expect(useRecipeStore.getState().recipeById(r.id)!.sourceName).toBe('NYT Cooking');

    useRecipeStore.getState().setSourceName(r.id, '   ');
    expect(useRecipeStore.getState().recipeById(r.id)!.sourceName).toBeNull();
  });

  it('persists the Backfill screen\'s don\'t-ask-again list', () => {
    const r = makeRecipe('Ragu');
    seed([r]);

    useRecipeStore.getState().setRecipeBackfillDismissedFields(r.id, ['prepTime']);
    expect(useRecipeStore.getState().recipeById(r.id)!.backfillDismissedFields).toEqual(['prepTime']);
    expect(dbUpdateRecipe).toHaveBeenCalled();
  });

  it('ignores a dismissal for a recipe that is not there', () => {
    seed([makeRecipe('Ragu')]);
    expect(() =>
      useRecipeStore.getState().setRecipeBackfillDismissedFields('nope', ['servings'])
    ).not.toThrow();
  });

  it('clamps servings into range and allows clearing it', () => {
    const r = makeRecipe('Ragu');
    seed([r]);

    useRecipeStore.getState().setServings(r.id, 400);
    expect(useRecipeStore.getState().recipeById(r.id)!.servings).toBe(99);

    useRecipeStore.getState().setServings(r.id, 0);
    expect(useRecipeStore.getState().recipeById(r.id)!.servings).toBe(1);

    useRecipeStore.getState().setServings(r.id, null);
    expect(useRecipeStore.getState().recipeById(r.id)!.servings).toBeNull();
  });

  it('stores a servingsMax range and clamps it too', () => {
    const r = makeRecipe('Ragu');
    seed([r]);

    useRecipeStore.getState().setServings(r.id, 4, 600);
    const stored = useRecipeStore.getState().recipeById(r.id)!;
    expect(stored.servings).toBe(4);
    expect(stored.servingsMax).toBe(99);
  });

  it('drops a servingsMax that does not exceed servings', () => {
    const r = makeRecipe('Ragu');
    seed([r]);

    useRecipeStore.getState().setServings(r.id, 4, 4);
    expect(useRecipeStore.getState().recipeById(r.id)!.servingsMax).toBeNull();

    useRecipeStore.getState().setServings(r.id, 4, 2);
    expect(useRecipeStore.getState().recipeById(r.id)!.servingsMax).toBeNull();
  });

  it('drops servingsMax when servings is cleared', () => {
    const r = makeRecipe('Ragu');
    seed([r]);

    useRecipeStore.getState().setServings(r.id, 4, 6);
    expect(useRecipeStore.getState().recipeById(r.id)!.servingsMax).toBe(6);

    useRecipeStore.getState().setServings(r.id, null);
    expect(useRecipeStore.getState().recipeById(r.id)!.servingsMax).toBeNull();
  });

  it('sets and clears the yield', () => {
    const r = makeRecipe('Bread');
    seed([r]);

    useRecipeStore.getState().setRecipeYield(r.id, '  2 loaves  ');
    expect(useRecipeStore.getState().recipeById(r.id)!.recipeYield).toBe('2 loaves');

    useRecipeStore.getState().setRecipeYield(r.id, '');
    expect(useRecipeStore.getState().recipeById(r.id)!.recipeYield).toBeNull();

    useRecipeStore.getState().setRecipeYield(r.id, null);
    expect(useRecipeStore.getState().recipeById(r.id)!.recipeYield).toBeNull();
  });

  it('sets, clamps and clears the cooked weight', () => {
    const r = makeRecipe('Lasagne');
    seed([r]);

    useRecipeStore.getState().setCookedWeight(r.id, 1450.4);
    expect(useRecipeStore.getState().recipeById(r.id)!.cookedWeightG).toBe(1450);

    // A dish weighing nothing would divide a plate by nothing, so it reads as
    // no weight rather than as a weight of zero.
    useRecipeStore.getState().setCookedWeight(r.id, 0);
    expect(useRecipeStore.getState().recipeById(r.id)!.cookedWeightG).toBeNull();

    useRecipeStore.getState().setCookedWeight(r.id, 900);
    useRecipeStore.getState().setCookedWeight(r.id, null);
    expect(useRecipeStore.getState().recipeById(r.id)!.cookedWeightG).toBeNull();
  });

  it('sets and clears the leftover keep-for window', () => {
    const r = makeRecipe('Mash');
    seed([r]);

    useRecipeStore.getState().setLeftoverKeepDays(r.id, 5);
    expect(useRecipeStore.getState().recipeById(r.id)!.leftoverKeepDays).toBe(5);

    // Zero is a real answer — a dish that has to be eaten the day it's made —
    // so only null hands the question back to the standard window.
    useRecipeStore.getState().setLeftoverKeepDays(r.id, 0);
    expect(useRecipeStore.getState().recipeById(r.id)!.leftoverKeepDays).toBe(0);

    useRecipeStore.getState().setLeftoverKeepDays(r.id, null);
    expect(useRecipeStore.getState().recipeById(r.id)!.leftoverKeepDays).toBeNull();
  });

  it('clamps a keep-for window into the sayable range', () => {
    const r = makeRecipe('Mash');
    seed([r]);

    useRecipeStore.getState().setLeftoverKeepDays(r.id, 500);
    expect(useRecipeStore.getState().recipeById(r.id)!.leftoverKeepDays).toBe(LEFTOVER_KEEP_DAYS_MAX);

    useRecipeStore.getState().setLeftoverKeepDays(r.id, -4);
    expect(useRecipeStore.getState().recipeById(r.id)!.leftoverKeepDays).toBe(0);
  });

  it('sets an oven temperature in either unit and clears it with null', () => {
    const r = makeRecipe('Banana bread');
    seed([r]);

    useRecipeStore.getState().setOvenTemp(r.id, 350);
    expect(useRecipeStore.getState().recipeById(r.id)).toMatchObject({ ovenTemp: 350, ovenTempUnit: 'F' });

    // The unit rides along, and a later call without one keeps it.
    useRecipeStore.getState().setOvenTemp(r.id, 180, 'C');
    useRecipeStore.getState().setOvenTemp(r.id, 190);
    expect(useRecipeStore.getState().recipeById(r.id)).toMatchObject({ ovenTemp: 190, ovenTempUnit: 'C' });

    useRecipeStore.getState().setOvenTemp(r.id, null);
    expect(useRecipeStore.getState().recipeById(r.id)!.ovenTemp).toBeNull();
  });

  it('points the oven at one of the recipe’s steps, and only while it has a temperature', () => {
    const r = makeRecipe('Focaccia');
    seed([r]);
    const store = useRecipeStore.getState();
    store.addStep(r.id, 'Mix.');
    const late = store.addStep(r.id, 'Heat the oven.')!;

    store.setOvenTemp(r.id, 450, 'F', late.id);
    expect(useRecipeStore.getState().recipeById(r.id)!.ovenTempStepId).toBe(late.id);

    // Omitted keeps it; null sends it back to preheating before cooking starts.
    store.setOvenTemp(r.id, 425);
    expect(useRecipeStore.getState().recipeById(r.id)!.ovenTempStepId).toBe(late.id);
    store.setOvenTemp(r.id, 425, undefined, null);
    expect(useRecipeStore.getState().recipeById(r.id)!.ovenTempStepId).toBeNull();

    // A step that isn't this recipe's is not kept, and clearing the temperature clears the step.
    store.setOvenTemp(r.id, 425, undefined, 'elsewhere');
    expect(useRecipeStore.getState().recipeById(r.id)!.ovenTempStepId).toBeNull();
    store.setOvenTemp(r.id, 425, undefined, late.id);
    store.setOvenTemp(r.id, null);
    expect(useRecipeStore.getState().recipeById(r.id)!.ovenTempStepId).toBeNull();
  });

  it('drops the oven’s step when that step is deleted, keeping the temperature', () => {
    const r = makeRecipe('Focaccia');
    seed([r]);
    const store = useRecipeStore.getState();
    store.addStep(r.id, 'Mix.');
    const late = store.addStep(r.id, 'Heat the oven.')!;
    store.setOvenTemp(r.id, 450, 'F', late.id);

    store.removeStep(r.id, late.id);
    expect(useRecipeStore.getState().recipeById(r.id)).toMatchObject({ ovenTemp: 450, ovenTempStepId: null });
  });

  it('refuses an oven temperature no oven does rather than storing it', () => {
    const r = makeRecipe('Banana bread');
    seed([r]);

    useRecipeStore.getState().setOvenTemp(r.id, 3500);
    expect(useRecipeStore.getState().recipeById(r.id)!.ovenTemp).toBeNull();
    // 350 is a fine Fahrenheit setting and an impossible Celsius one.
    useRecipeStore.getState().setOvenTemp(r.id, 350, 'C');
    expect(useRecipeStore.getState().recipeById(r.id)!.ovenTemp).toBeNull();
  });

  it('sets and clears the meal type', () => {
    const r = makeRecipe('Ragu');
    seed([r]);

    useRecipeStore.getState().setMealType(r.id, 'dinner');
    expect(useRecipeStore.getState().recipeById(r.id)!.mealType).toBe('dinner');

    useRecipeStore.getState().setMealType(r.id, null);
    expect(useRecipeStore.getState().recipeById(r.id)!.mealType).toBeNull();
  });

  it('sets and clears the vote', () => {
    const r = makeRecipe('Ragu');
    seed([r]);

    useRecipeStore.getState().setVote(r.id, 'loved');
    expect(useRecipeStore.getState().recipeById(r.id)!.vote).toBe('loved');

    useRecipeStore.getState().setVote(r.id, 'liked');
    expect(useRecipeStore.getState().recipeById(r.id)!.vote).toBe('liked');

    useRecipeStore.getState().setVote(r.id, 'never');
    expect(useRecipeStore.getState().recipeById(r.id)!.vote).toBe('never');

    useRecipeStore.getState().setVote(r.id, null);
    expect(useRecipeStore.getState().recipeById(r.id)!.vote).toBeNull();
  });

  it('cleans and de-duplicates tags on the way in', () => {
    const r = makeRecipe('Ragu');
    seed([r]);

    useRecipeStore.getState().setTags(r.id, [' Weeknight ', 'weeknight', 'Make   Ahead', '  ']);
    expect(useRecipeStore.getState().recipeById(r.id)!.tags).toEqual(['weeknight', 'make ahead']);
  });

  it('clears tags', () => {
    const r = makeRecipe('Ragu', { tags: ['weeknight'] });
    seed([r]);

    useRecipeStore.getState().setTags(r.id, []);
    expect(useRecipeStore.getState().recipeById(r.id)!.tags).toEqual([]);
  });

  it("doesn't write when the tags come back the same", () => {
    const r = makeRecipe('Ragu', { tags: ['weeknight', 'thai'] });
    seed([r]);

    useRecipeStore.getState().setTags(r.id, ['Weeknight', 'thai']);
    expect(dbUpdateRecipe).not.toHaveBeenCalled();
  });

  it('treats a reorder as a change', () => {
    const r = makeRecipe('Ragu', { tags: ['weeknight', 'thai'] });
    seed([r]);

    useRecipeStore.getState().setTags(r.id, ['thai', 'weeknight']);
    expect(useRecipeStore.getState().recipeById(r.id)!.tags).toEqual(['thai', 'weeknight']);
  });

  it('ignores an id that no longer resolves', () => {
    seed([]);
    useRecipeStore.getState().setNotes('gone', 'x');
    expect(dbUpdateRecipe).not.toHaveBeenCalled();
  });
});

describe('ingredients', () => {
  it('adds a typed line, quantity split out', () => {
    const r = makeRecipe('Ragu');
    seed([r]);

    const added = useRecipeStore.getState().addIngredient(r.id, '2 lb chicken thighs')!;

    expect(added.name).toBe('chicken thighs');
    expect(added.quantity).toBe('2 lb');
    expect(useRecipeStore.getState().recipeById(r.id)!.ingredients).toHaveLength(1);
  });

  it('refuses a duplicate rather than adding a second row for one shelf item', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    useRecipeStore.getState().addIngredient(r.id, 'Garlic');

    expect(useRecipeStore.getState().addIngredient(r.id, ' GARLIC ')).toBeNull();
    expect(useRecipeStore.getState().recipeById(r.id)!.ingredients).toHaveLength(1);
  });

  it('adds the same ingredient again under another heading (#2917)', () => {
    const r = makeRecipe('Carnitas tacos');
    seed([r]);
    useRecipeStore.getState().addIngredient(r.id, '3 cloves garlic', 'For the marinade');

    expect(useRecipeStore.getState().addIngredient(r.id, '2 cloves garlic', 'For the sauce')).not.toBeNull();
    const rows = useRecipeStore.getState().recipeById(r.id)!.ingredients;
    expect(rows.map(i => [i.section, i.quantity])).toEqual([
      ['For the marinade', '3 cloves'],
      ['For the sauce', '2 cloves'],
    ]);
  });

  it('recognizes clove/cloves as a unit', () => {
    const r = makeRecipe('Ragu');
    seed([r]);

    const added = useRecipeStore.getState().addIngredient(r.id, '3 cloves garlic')!;

    expect(added.name).toBe('garlic');
    expect(added.quantity).toBe('3 cloves');
  });

  it('adds a pasted block and reports how many were new', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    useRecipeStore.getState().addIngredient(r.id, 'Garlic');

    const added = useRecipeStore.getState().addIngredientsFromText(r.id, '- Garlic\n- 2 onions\n- 1 bunch parsley');

    expect(added).toBe(2);
    expect(useRecipeStore.getState().recipeById(r.id)!.ingredients.map(i => i.name))
      .toEqual(['Garlic', 'onions', 'parsley']);
  });

  it('writes nothing when a paste adds nothing new', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    useRecipeStore.getState().addIngredient(r.id, 'Garlic');
    jest.clearAllMocks();

    expect(useRecipeStore.getState().addIngredientsFromText(r.id, 'garlic')).toBe(0);
    expect(dbUpdateRecipe).not.toHaveBeenCalled();
  });
});

describe('addEmptySection / removeEmptySection', () => {
  it('declares a heading with nothing under it yet', () => {
    const r = makeRecipe('Cake');
    seed([r]);

    expect(useRecipeStore.getState().addEmptySection(r.id, ' For serving ')).toBe(true);
    expect(useRecipeStore.getState().recipeById(r.id)!.emptySections).toEqual(['For serving']);
  });

  it('refuses a blank name', () => {
    const r = makeRecipe('Cake');
    seed([r]);

    expect(useRecipeStore.getState().addEmptySection(r.id, '   ')).toBe(false);
    expect(useRecipeStore.getState().recipeById(r.id)!.emptySections).toEqual([]);
  });

  it('refuses a heading a row already uses', () => {
    const r = makeRecipe('Cake', {
      ingredients: [{
        id: 'i1', name: 'Flour', nameKey: 'flour', quantity: '', aisle: null, prep: null,
        purpose: null, section: 'For the cake', choiceGroup: null,
      }],
    });
    seed([r]);

    expect(useRecipeStore.getState().addEmptySection(r.id, 'For the cake')).toBe(false);
  });

  it('refuses a heading already declared', () => {
    const r = makeRecipe('Cake');
    seed([r]);
    useRecipeStore.getState().addEmptySection(r.id, 'For serving');

    expect(useRecipeStore.getState().addEmptySection(r.id, 'For serving')).toBe(false);
    expect(useRecipeStore.getState().recipeById(r.id)!.emptySections).toEqual(['For serving']);
  });

  it('un-declares a heading', () => {
    const r = makeRecipe('Cake');
    seed([r]);
    useRecipeStore.getState().addEmptySection(r.id, 'For serving');

    useRecipeStore.getState().removeEmptySection(r.id, 'For serving');

    expect(useRecipeStore.getState().recipeById(r.id)!.emptySections).toEqual([]);
  });

  it('is a no-op for a heading that was never declared', () => {
    const r = makeRecipe('Cake');
    seed([r]);
    jest.clearAllMocks();

    useRecipeStore.getState().removeEmptySection(r.id, 'Never declared');

    expect(dbUpdateRecipe).not.toHaveBeenCalled();
  });

  it('prunes a declared heading the moment a row adopts the same label', () => {
    const r = makeRecipe('Cake');
    seed([r]);
    useRecipeStore.getState().addEmptySection(r.id, 'For serving');

    useRecipeStore.getState().addIngredient(r.id, 'Candles', 'For serving');

    const recipe = useRecipeStore.getState().recipeById(r.id)!;
    expect(recipe.emptySections).toEqual([]);
    expect(recipe.ingredients[0].section).toBe('For serving');
  });

  it('leaves other declared headings alone when one gets used', () => {
    const r = makeRecipe('Cake');
    seed([r]);
    useRecipeStore.getState().addEmptySection(r.id, 'For serving');
    useRecipeStore.getState().addEmptySection(r.id, 'For the frosting');

    useRecipeStore.getState().addIngredient(r.id, 'Candles', 'For serving');

    expect(useRecipeStore.getState().recipeById(r.id)!.emptySections).toEqual(['For the frosting']);
  });
});

describe('addStructuredIngredients', () => {
  const struct = (name: string, overrides: Partial<RecipeIngredient> = {}): RecipeIngredient => ({
    id: `s-${name}`, name, nameKey: name.toLowerCase(), quantity: '', aisle: null, prep: null, purpose: null, section: null, choiceGroup: null, ...overrides,
  });

  it('merges already-parsed ingredients, reporting how many were new', () => {
    const r = makeRecipe('Ragu');
    seed([r]);

    const added = useRecipeStore.getState().addStructuredIngredients(r.id, [
      struct('Ground beef', { nameKey: 'ground beef', quantity: '2 lb', aisle: 'Meat' }),
      struct('Garlic', { nameKey: 'garlic' }),
    ]);

    expect(added).toBe(2);
    const ingredients = useRecipeStore.getState().recipeById(r.id)!.ingredients;
    expect(ingredients.map(i => i.name)).toEqual(['Ground beef', 'Garlic']);
    expect(ingredients[0].quantity).toBe('2 lb');
    expect(ingredients[0].aisle).toBe('Meat');
  });

  it('keeps the existing row on a key collision rather than overwriting it', () => {
    const r = makeRecipe('Ragu', {
      ingredients: [{ id: 'i1', name: 'Garlic', nameKey: 'garlic', quantity: '3 cloves', aisle: null, prep: null, purpose: null, section: null, choiceGroup: null }],
    });
    seed([r]);

    const added = useRecipeStore.getState().addStructuredIngredients(r.id, [
      struct('garlic', { nameKey: 'garlic', quantity: '1 bulb' }),
    ]);

    expect(added).toBe(0);
    expect(useRecipeStore.getState().recipeById(r.id)!.ingredients[0].quantity).toBe('3 cloves');
  });

  it('shrugs at an unknown recipe id', () => {
    seed([]);
    expect(useRecipeStore.getState().addStructuredIngredients('gone', [struct('Garlic')])).toBe(0);
  });

  it('moves the key when a patch changes the name', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    const ingredient = useRecipeStore.getState().addIngredient(r.id, 'Tomatos')!;

    useRecipeStore.getState().updateIngredient(r.id, ingredient.id, { name: 'Tomatoes' });

    const updated = useRecipeStore.getState().recipeById(r.id)!.ingredients[0];
    expect(updated.name).toBe('Tomatoes');
    expect(updated.nameKey).toBe('tomatoes');
  });

  it('keeps a key a catalog rename repointed the line to through an edit that leaves the label alone', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    const ingredient = useRecipeStore.getState().addIngredient(r.id, 'Tomatos')!;
    useRecipeStore.getState().remapIngredientKey('tomatos', 'tomatoes');

    useRecipeStore.getState().updateIngredient(r.id, ingredient.id, { quantity: '2 cans' });

    const kept = useRecipeStore.getState().recipeById(r.id)!.ingredients[0];
    expect(kept).toMatchObject({ name: 'Tomatos', nameKey: 'tomatoes', catalogKey: 'tomatoes', quantity: '2 cans' });

    // Changing the label retires the repoint: the key follows the new name.
    useRecipeStore.getState().updateIngredient(r.id, ingredient.id, { name: 'Plum tomatoes' });
    const renamed = useRecipeStore.getState().recipeById(r.id)!.ingredients[0];
    expect(renamed.nameKey).toBe('plum tomatoes');
    expect(renamed.catalogKey).toBeUndefined();
  });

  it('patches quantity and aisle without touching the key', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    const ingredient = useRecipeStore.getState().addIngredient(r.id, 'Garlic')!;

    useRecipeStore.getState().updateIngredient(r.id, ingredient.id, { quantity: '1 bulb', aisle: 'Produce' });

    const updated = useRecipeStore.getState().recipeById(r.id)!.ingredients[0];
    expect(updated.quantity).toBe('1 bulb');
    expect(updated.aisle).toBe('Produce');
    expect(updated.nameKey).toBe('garlic');
  });

  it('removes one', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    const ingredient = useRecipeStore.getState().addIngredient(r.id, 'Garlic')!;

    useRecipeStore.getState().removeIngredient(r.id, ingredient.id);

    expect(useRecipeStore.getState().recipeById(r.id)!.ingredients).toEqual([]);
  });

  it('frees the last option of a choice group when the others are removed', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    const a = useRecipeStore.getState().addIngredient(r.id, 'Salt')!;
    const b = useRecipeStore.getState().addIngredient(r.id, 'Sea salt')!;
    useRecipeStore.getState().updateIngredient(r.id, a.id, { choiceGroup: 'Salt' });
    useRecipeStore.getState().updateIngredient(r.id, b.id, { choiceGroup: 'Salt' });
    expect(useRecipeStore.getState().recipeById(r.id)!.ingredients.map(i => i.choiceGroup)).toEqual(['Salt', 'Salt']);

    useRecipeStore.getState().removeIngredient(r.id, b.id);

    expect(useRecipeStore.getState().recipeById(r.id)!.ingredients[0].choiceGroup).toBeNull();
  });

  it('frees a lone choice group already stored when the recipes load', () => {
    const r = makeRecipe('Ragu');
    (dbGetAllRecipes as jest.Mock).mockReturnValueOnce([
      { ...r, ingredients: [{ ...makeIngredient('Salt'), choiceGroup: 'Salt' }] },
    ]);

    useRecipeStore.getState().initialize();

    expect(useRecipeStore.getState().recipeById(r.id)!.ingredients[0].choiceGroup).toBeNull();
  });

  it('reorders, and keeps anything the caller did not name', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    const a = useRecipeStore.getState().addIngredient(r.id, 'Garlic')!;
    const b = useRecipeStore.getState().addIngredient(r.id, 'Onions')!;
    const c = useRecipeStore.getState().addIngredient(r.id, 'Parsley')!;

    // A stale list naming only two must not delete the third.
    useRecipeStore.getState().reorderIngredients(r.id, [c.id, a.id], new Map());

    expect(useRecipeStore.getState().recipeById(r.id)!.ingredients.map(i => i.id))
      .toEqual([c.id, a.id, b.id]);
  });

  it('applies the caller-resolved section for every ingredient in one write', () => {
    const r = makeRecipe('Cake');
    seed([r]);
    const a = useRecipeStore.getState().addIngredient(r.id, 'Flour')!;
    const b = useRecipeStore.getState().addIngredient(r.id, 'Cream cheese')!;

    useRecipeStore.getState().reorderIngredients(
      r.id, [a.id, b.id],
      new Map([[a.id, 'For the cake'], [b.id, 'For the frosting']]),
    );

    const ingredients = useRecipeStore.getState().recipeById(r.id)!.ingredients;
    expect(ingredients.find(i => i.id === a.id)!.section).toBe('For the cake');
    expect(ingredients.find(i => i.id === b.id)!.section).toBe('For the frosting');
  });

  it('leaves a row\'s section untouched when the caller has no opinion for it', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    const a = useRecipeStore.getState().addIngredient(r.id, 'Garlic')!;
    useRecipeStore.getState().updateIngredient(r.id, a.id, { section: 'For the sauce' });

    useRecipeStore.getState().reorderIngredients(r.id, [a.id], new Map());

    expect(useRecipeStore.getState().recipeById(r.id)!.ingredients[0].section).toBe('For the sauce');
  });
});

describe('prepTasks', () => {
  it('adds one, defaulting to a day before with no reminder', () => {
    const r = makeRecipe('Ragu');
    seed([r]);

    const added = useRecipeStore.getState().addPrepTask(r.id, '  Defrost the chicken  ')!;

    expect(added.title).toBe('Defrost the chicken');
    expect(added.offsetDays).toBe(-1);
    expect(added.reminderOffsetMinutes).toBeNull();
    expect(useRecipeStore.getState().recipeById(r.id)!.prepTasks).toEqual([added]);
  });

  it('refuses a blank title', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    expect(useRecipeStore.getState().addPrepTask(r.id, '   ')).toBeNull();
    expect(useRecipeStore.getState().recipeById(r.id)!.prepTasks).toEqual([]);
  });

  it('patches the offset and reminder', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    const task = useRecipeStore.getState().addPrepTask(r.id, 'Marinate')!;

    useRecipeStore.getState().updatePrepTask(r.id, task.id, { offsetDays: -2, reminderOffsetMinutes: 30 });

    const updated = useRecipeStore.getState().recipeById(r.id)!.prepTasks[0];
    expect(updated.offsetDays).toBe(-2);
    expect(updated.reminderOffsetMinutes).toBe(30);
  });

  it('removes one', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    const task = useRecipeStore.getState().addPrepTask(r.id, 'Marinate')!;

    useRecipeStore.getState().removePrepTask(r.id, task.id);

    expect(useRecipeStore.getState().recipeById(r.id)!.prepTasks).toEqual([]);
  });

  it('shrugs at a recipe or prep task id it does not hold', () => {
    seed([]);
    expect(useRecipeStore.getState().addPrepTask('gone', 'Marinate')).toBeNull();

    const r = makeRecipe('Ragu');
    seed([r]);
    useRecipeStore.getState().updatePrepTask(r.id, 'gone', { offsetDays: -2 });
    useRecipeStore.getState().removePrepTask(r.id, 'gone');
    expect(useRecipeStore.getState().recipeById(r.id)!.prepTasks).toEqual([]);
  });
});

describe('steps', () => {
  it('adds one, trimmed', () => {
    const r = makeRecipe('Ragu');
    seed([r]);

    const added = useRecipeStore.getState().addStep(r.id, '  Preheat the oven to 400°F  ')!;

    expect(added.text).toBe('Preheat the oven to 400°F');
    expect(useRecipeStore.getState().recipeById(r.id)!.steps).toEqual([added]);
  });

  it('refuses a blank step', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    expect(useRecipeStore.getState().addStep(r.id, '   ')).toBeNull();
    expect(useRecipeStore.getState().recipeById(r.id)!.steps).toEqual([]);
  });

  it('updates the text', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    const step = useRecipeStore.getState().addStep(r.id, 'Preheat the oven')!;

    useRecipeStore.getState().updateStep(r.id, step.id, 'Preheat the oven to 425°F');

    expect(useRecipeStore.getState().recipeById(r.id)!.steps[0].text).toBe('Preheat the oven to 425°F');
  });

  it('editing a step down to nothing removes it, the same as an empty add', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    const step = useRecipeStore.getState().addStep(r.id, 'Preheat the oven')!;

    useRecipeStore.getState().updateStep(r.id, step.id, '   ');

    expect(useRecipeStore.getState().recipeById(r.id)!.steps).toEqual([]);
  });

  it('removes one', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    const step = useRecipeStore.getState().addStep(r.id, 'Preheat the oven')!;

    useRecipeStore.getState().removeStep(r.id, step.id);

    expect(useRecipeStore.getState().recipeById(r.id)!.steps).toEqual([]);
  });

  it('reorders, and keeps anything the caller did not name', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    const a = useRecipeStore.getState().addStep(r.id, 'Preheat the oven')!;
    const b = useRecipeStore.getState().addStep(r.id, 'Chop the onions')!;
    const c = useRecipeStore.getState().addStep(r.id, 'Brown the meat')!;

    // A stale list naming only two must not delete the third.
    useRecipeStore.getState().reorderSteps(r.id, [c.id, a.id]);

    expect(useRecipeStore.getState().recipeById(r.id)!.steps.map(s => s.id))
      .toEqual([c.id, a.id, b.id]);
  });

  it('sets and clears the timer length cook mode offers for a step', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    const step = useRecipeStore.getState().addStep(r.id, 'Sear the meat in one layer')!;

    useRecipeStore.getState().setStepTimerSeconds(r.id, step.id, 240);
    expect(useRecipeStore.getState().recipeById(r.id)!.steps[0].timerSeconds).toBe(240);

    // Cleared back to absent, not stored as null: a step nobody set a length on
    // serializes exactly as it did before the field existed.
    useRecipeStore.getState().setStepTimerSeconds(r.id, step.id, null);
    expect(useRecipeStore.getState().recipeById(r.id)!.steps[0]).toEqual({ id: step.id, text: 'Sear the meat in one layer' });
  });

  it('treats a length outside the timer range as a clear', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    const step = useRecipeStore.getState().addStep(r.id, 'Sear the meat')!;
    useRecipeStore.getState().setStepTimerSeconds(r.id, step.id, 240);
    useRecipeStore.getState().setStepTimerSeconds(r.id, step.id, 1);
    expect(useRecipeStore.getState().recipeById(r.id)!.steps[0].timerSeconds).toBeUndefined();
  });

  it('keeps and clears a note on a step', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    const step = useRecipeStore.getState().addStep(r.id, 'Simmer until it darkens')!;

    useRecipeStore.getState().setStepNote(r.id, step.id, '  Two hours is not too long.  ');
    expect(useRecipeStore.getState().recipeById(r.id)!.steps[0].note)
      .toBe('Two hours is not too long.');

    // Absent rather than an empty string once cleared, same as the duration
    // above — see RecipeStep.note.
    useRecipeStore.getState().setStepNote(r.id, step.id, null);
    expect(useRecipeStore.getState().recipeById(r.id)!.steps[0])
      .toEqual({ id: step.id, text: 'Simmer until it darkens' });
    useRecipeStore.getState().setStepNote(r.id, step.id, '   ');
    expect(useRecipeStore.getState().recipeById(r.id)!.steps[0].note).toBeUndefined();
  });

  it('ties a step to its recipe\'s own either/or options, and clears it back to absent', () => {
    const line = (name: string, choiceGroup: string | null): RecipeIngredient =>
      ({ ...makeIngredient(name)!, choiceGroup });
    const serrano = line('serrano', 'Pepper');
    const jalapeno = line('jalapeño', 'Pepper');
    const salt = line('salt', null);
    const r = { ...makeRecipe('Salsa'), ingredients: [serrano, jalapeno, salt] };
    seed([r]);
    const step = useRecipeStore.getState().addStep(r.id, 'Seed the jalapeño')!;

    // Only real options are kept: the plain line and a made-up id are dropped.
    useRecipeStore.getState().setStepOnlyWhen(r.id, step.id, [jalapeno.id, salt.id, 'gone', jalapeno.id]);
    expect(useRecipeStore.getState().recipeById(r.id)!.steps[0].onlyWhen).toEqual([jalapeno.id]);

    useRecipeStore.getState().setStepOnlyWhen(r.id, step.id, null);
    expect(useRecipeStore.getState().recipeById(r.id)!.steps[0])
      .toEqual({ id: step.id, text: 'Seed the jalapeño' });
    useRecipeStore.getState().setStepOnlyWhen('gone', 'also gone', [serrano.id]);
  });

  it('truncates a note past the cap rather than refusing it', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    const step = useRecipeStore.getState().addStep(r.id, 'Simmer')!;
    useRecipeStore.getState().setStepNote(r.id, step.id, 'x'.repeat(RECIPE_STEP_NOTE_MAX_LENGTH + 50));
    expect(useRecipeStore.getState().recipeById(r.id)!.steps[0].note)
      .toHaveLength(RECIPE_STEP_NOTE_MAX_LENGTH);
  });

  it('shrugs at a recipe or step id it does not hold', () => {
    seed([]);
    expect(useRecipeStore.getState().addStep('gone', 'Preheat the oven')).toBeNull();
    useRecipeStore.getState().setStepTimerSeconds('gone', 'also gone', 240);
    useRecipeStore.getState().setStepNote('gone', 'also gone', 'nothing to keep it on');

    const r = makeRecipe('Ragu');
    seed([r]);
    useRecipeStore.getState().updateStep(r.id, 'gone', 'Preheat the oven');
    useRecipeStore.getState().removeStep(r.id, 'gone');
    expect(useRecipeStore.getState().recipeById(r.id)!.steps).toEqual([]);
  });

  it('files a new step under a section, trimmed and capped, and leaves it absent with none given', () => {
    const r = makeRecipe('Ragu');
    seed([r]);

    const withSection = useRecipeStore.getState().addStep(r.id, 'Simmer the sauce', '  For the sauce  ')!;
    expect(withSection.section).toBe('For the sauce');

    const withoutSection = useRecipeStore.getState().addStep(r.id, 'Plate it up')!;
    expect(withoutSection.section).toBeUndefined();
  });
});

describe('addEmptyStepSection / removeEmptyStepSection', () => {
  it('declares a heading with nothing under it yet', () => {
    const r = makeRecipe('Ragu');
    seed([r]);

    expect(useRecipeStore.getState().addEmptyStepSection(r.id, ' For the tofu ')).toBe(true);
    expect(useRecipeStore.getState().recipeById(r.id)!.emptyStepSections).toEqual(['For the tofu']);
  });

  it('refuses a blank name', () => {
    const r = makeRecipe('Ragu');
    seed([r]);

    expect(useRecipeStore.getState().addEmptyStepSection(r.id, '   ')).toBe(false);
  });

  it('refuses a heading a step already uses', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    useRecipeStore.getState().addStep(r.id, 'Simmer the sauce', 'For the sauce');

    expect(useRecipeStore.getState().addEmptyStepSection(r.id, 'For the sauce')).toBe(false);
  });

  it('refuses a heading already declared', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    useRecipeStore.getState().addEmptyStepSection(r.id, 'For the sauce');

    expect(useRecipeStore.getState().addEmptyStepSection(r.id, 'For the sauce')).toBe(false);
  });

  it('un-declares a heading', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    useRecipeStore.getState().addEmptyStepSection(r.id, 'For the sauce');

    useRecipeStore.getState().removeEmptyStepSection(r.id, 'For the sauce');

    expect(useRecipeStore.getState().recipeById(r.id)!.emptyStepSections).toEqual([]);
  });

  it('is a no-op for a heading that was never declared', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    jest.clearAllMocks();

    useRecipeStore.getState().removeEmptyStepSection(r.id, 'Never declared');

    expect(dbUpdateRecipe).not.toHaveBeenCalled();
  });

  it('prunes a declared heading the moment a step adopts the same label', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    useRecipeStore.getState().addEmptyStepSection(r.id, 'For the sauce');

    useRecipeStore.getState().addStep(r.id, 'Simmer the sauce', 'For the sauce');

    const recipe = useRecipeStore.getState().recipeById(r.id)!;
    expect(recipe.emptyStepSections).toEqual([]);
    expect(recipe.steps[0].section).toBe('For the sauce');
  });
});

describe('reorderSteps with sections', () => {
  it('applies the resolved section for each step in the same write as the order', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    const a = useRecipeStore.getState().addStep(r.id, 'Simmer the sauce')!;
    const b = useRecipeStore.getState().addStep(r.id, 'Press the tofu')!;

    useRecipeStore.getState().reorderSteps(r.id, [b.id, a.id], new Map([
      [b.id, 'For the tofu'],
      [a.id, 'For the sauce'],
    ]));

    const steps = useRecipeStore.getState().recipeById(r.id)!.steps;
    expect(steps.map(s => s.id)).toEqual([b.id, a.id]);
    expect(steps[0].section).toBe('For the tofu');
    expect(steps[1].section).toBe('For the sauce');
  });

  it('clears a section when the map resolves it to null', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    const a = useRecipeStore.getState().addStep(r.id, 'Simmer the sauce', 'For the sauce')!;

    useRecipeStore.getState().reorderSteps(r.id, [a.id], new Map([[a.id, null]]));

    expect(useRecipeStore.getState().recipeById(r.id)!.steps[0].section).toBeUndefined();
  });

  it('keeps a step\'s current section when no map is given, same as a plain reorder', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    const a = useRecipeStore.getState().addStep(r.id, 'Simmer the sauce', 'For the sauce')!;
    const b = useRecipeStore.getState().addStep(r.id, 'Press the tofu')!;

    useRecipeStore.getState().reorderSteps(r.id, [b.id, a.id]);

    const steps = useRecipeStore.getState().recipeById(r.id)!.steps;
    expect(steps.map(s => s.id)).toEqual([b.id, a.id]);
    expect(steps.find(s => s.id === a.id)!.section).toBe('For the sauce');
  });
});

describe('remapIngredientKey', () => {
  it('rewrites every recipe that referenced the old key, and only those', () => {
    const ragu = makeRecipe('Ragu', {
      ingredients: [
        { id: 'i1', name: 'Tomatos', nameKey: 'tomatos', quantity: '', aisle: null, prep: null, purpose: null, section: null, choiceGroup: null },
      ],
    });
    const soup = makeRecipe('Soup', {
      ingredients: [
        { id: 'i2', name: 'Carrots', nameKey: 'carrots', quantity: '', aisle: null, prep: null, purpose: null, section: null, choiceGroup: null },
      ],
    });
    seed([ragu, soup]);

    useRecipeStore.getState().remapIngredientKey('tomatos', 'tomatoes');

    expect(useRecipeStore.getState().recipeById(ragu.id)!.ingredients[0].nameKey).toBe('tomatoes');
    expect(useRecipeStore.getState().recipeById(soup.id)!.ingredients[0].nameKey).toBe('carrots');
    expect(dbUpdateRecipe).toHaveBeenCalledTimes(1);
  });

  it('writes nothing when nothing referenced the old key', () => {
    seed([makeRecipe('Ragu')]);
    useRecipeStore.getState().remapIngredientKey('tomatos', 'tomatoes');
    expect(dbUpdateRecipe).not.toHaveBeenCalled();
  });
});

describe('undoing a removal', () => {
  const store = () => useRecipeStore.getState();
  const now = (id: string) => store().recipeById(id)!;

  it('puts an ingredient back in its place, with what it took with it', () => {
    const [flour, milk, oat] = ['Flour', 'Milk', 'Oat milk'].map(name => makeIngredient(name)!);
    const r = makeRecipe('Pancakes', {
      ingredients: [flour!, { ...milk!, choiceGroup: 'Milk' }, { ...oat!, choiceGroup: 'Milk' }],
    });
    seed([r]);

    store().removeIngredient(r.id, milk!.id);
    expect(now(r.id).ingredients.map(i => i.choiceGroup)).toEqual([null, null]);
    expect(store().lastAction).toMatchObject({ label: 'Removed “Milk”', destructive: true });

    store().undoLastAction();
    expect(now(r.id).ingredients).toEqual(r.ingredients);
    expect(dbUpdateRecipe).toHaveBeenLastCalledWith(expect.objectContaining({ ingredients: r.ingredients }));

    store().redoLastUndone();
    expect(now(r.id).ingredients.map(i => i.name)).toEqual(['Flour', 'Oat milk']);
  });

  it('keeps an ingredient added after the removal', () => {
    const [flour, milk] = ['Flour', 'Milk'].map(name => makeIngredient(name)!);
    const r = makeRecipe('Pancakes', { ingredients: [flour!, milk!] });
    seed([r]);

    store().removeIngredient(r.id, flour!.id);
    store().addIngredient(r.id, 'Eggs');
    store().undoLastAction();

    expect(now(r.id).ingredients.map(i => i.name)).toEqual(['Flour', 'Milk', 'Eggs']);
  });

  it('puts several back with one undo', () => {
    const rows = ['Flour', 'Milk', 'Eggs'].map(name => makeIngredient(name)!);
    const r = makeRecipe('Pancakes', { ingredients: rows });
    seed([r]);

    store().bulkRemoveIngredients(r.id, [rows[0]!.id, rows[2]!.id]);
    expect(store().lastAction!.label).toBe('Removed 2 ingredients');
    store().undoLastAction();

    expect(now(r.id).ingredients).toEqual(rows);
  });

  it('puts a step, a prep task and a dish back', () => {
    const side = makeRecipe('Salad');
    const r = makeRecipe('Steak');
    seed([side, r]);
    store().addStep(r.id, 'Salt it');
    const second = store().addStep(r.id, 'Sear it')!;
    const prep = store().addPrepTask(r.id, 'Thaw the steak')!;
    store().addComponent(r.id, side.id);
    const before = now(r.id);

    store().removeStep(r.id, second.id);
    expect(store().lastAction!.label).toBe('Removed step 2');
    store().removePrepTask(r.id, prep.id);
    expect(store().lastAction!.label).toBe('Removed “Thaw the steak”');
    store().removeComponent(r.id, before.components[0]!.id);
    expect(store().lastAction!.label).toBe('Removed “Salad”');

    store().undoLastAction();
    store().undoLastAction();
    store().undoLastAction();
    expect(now(r.id)).toEqual(before);
  });

  it('shrugs when the recipe has gone', () => {
    const milk = makeIngredient('Milk')!;
    const r = makeRecipe('Pancakes', { ingredients: [milk] });
    seed([r]);
    store().removeIngredient(r.id, milk.id);
    store().deleteRecipe(r.id);
    store().undoLastAction();
    expect(store().recipes).toEqual([]);
  });
});

describe('addComponent / removeComponent', () => {
  it('links a recipe as a part of another, capturing its name', () => {
    const steak = makeRecipe('Steak');
    const mash = makeRecipe('Mash');
    seed([steak, mash]);

    expect(useRecipeStore.getState().addComponent(steak.id, mash.id)).toBe(true);

    const components = useRecipeStore.getState().recipeById(steak.id)!.components;
    expect(components).toHaveLength(1);
    expect(components[0]).toMatchObject({ recipeId: mash.id, name: 'Mash' });
    expect(dbUpdateRecipe).toHaveBeenCalledTimes(1);
  });

  it('lets one component be shared by several recipes', () => {
    const steak = makeRecipe('Steak');
    const salmon = makeRecipe('Salmon');
    const mash = makeRecipe('Mash');
    seed([steak, salmon, mash]);

    useRecipeStore.getState().addComponent(steak.id, mash.id);
    useRecipeStore.getState().addComponent(salmon.id, mash.id);

    expect(useRecipeStore.getState().recipeById(steak.id)!.components[0].recipeId).toBe(mash.id);
    expect(useRecipeStore.getState().recipeById(salmon.id)!.components[0].recipeId).toBe(mash.id);
  });

  it('refuses a duplicate link, itself, an unknown id, and a loop', () => {
    const steak = makeRecipe('Steak');
    const mash = makeRecipe('Mash');
    seed([steak, mash]);
    useRecipeStore.getState().addComponent(steak.id, mash.id);
    (dbUpdateRecipe as jest.Mock).mockClear();

    expect(useRecipeStore.getState().addComponent(steak.id, mash.id)).toBe(false);
    expect(useRecipeStore.getState().addComponent(steak.id, steak.id)).toBe(false);
    expect(useRecipeStore.getState().addComponent(steak.id, 'gone')).toBe(false);
    expect(useRecipeStore.getState().addComponent('gone', mash.id)).toBe(false);
    // Mash already reaches Steak, so this would close the loop.
    expect(useRecipeStore.getState().addComponent(mash.id, steak.id)).toBe(false);
    expect(dbUpdateRecipe).not.toHaveBeenCalled();
  });

  it('unlinks by the component’s own id, including one whose recipe is gone', () => {
    const mash = makeRecipe('Mash');
    const steak = makeRecipe('Steak');
    seed([steak, mash]);
    useRecipeStore.getState().addComponent(steak.id, mash.id);
    const componentId = useRecipeStore.getState().recipeById(steak.id)!.components[0].id;
    useRecipeStore.getState().deleteRecipe(mash.id);

    useRecipeStore.getState().removeComponent(steak.id, componentId);

    expect(useRecipeStore.getState().recipeById(steak.id)!.components).toEqual([]);
  });

  it('shrugs at an unknown recipe or component id', () => {
    const steak = makeRecipe('Steak');
    seed([steak]);

    useRecipeStore.getState().removeComponent(steak.id, 'gone');
    useRecipeStore.getState().removeComponent('gone', 'gone');

    expect(dbUpdateRecipe).not.toHaveBeenCalled();
  });
});

describe('updateIngredient and choice-group labels', () => {
  const withGroup = () => {
    const r = makeRecipe('Salsa', {
      ingredients: [
        { id: 'i0', name: 'Tomatoes', nameKey: 'tomatoes', quantity: '6', aisle: null, prep: null, purpose: null, section: null, choiceGroup: null },
        { id: 'i1', name: 'Serrano', nameKey: 'serrano', quantity: '2', aisle: null, prep: null, purpose: null, section: null, choiceGroup: 'Serrano or Jalapeño' },
        { id: 'i2', name: 'Jalapeño', nameKey: 'jalapeno', quantity: '2', aisle: null, prep: null, purpose: null, section: null, choiceGroup: 'Serrano or Jalapeño' },
      ],
    });
    seed([r]);
    return r;
  };

  it('carries a renamed member into the group label, on every member, while the label is still the auto join', () => {
    const r = withGroup();

    useRecipeStore.getState().updateIngredient(r.id, 'i1', { name: 'Habanero' });

    const ingredients = useRecipeStore.getState().recipeById(r.id)!.ingredients;
    expect(ingredients.find(i => i.id === 'i1')!.choiceGroup).toBe('Habanero or Jalapeño');
    expect(ingredients.find(i => i.id === 'i2')!.choiceGroup).toBe('Habanero or Jalapeño');
  });

  it('leaves a custom group label alone once renameChoiceGroup has set it', () => {
    const r = withGroup();
    useRecipeStore.getState().renameChoiceGroup(r.id, 'Serrano or Jalapeño', 'Pepper');

    useRecipeStore.getState().updateIngredient(r.id, 'i1', { name: 'Habanero' });

    const ingredients = useRecipeStore.getState().recipeById(r.id)!.ingredients;
    expect(ingredients.find(i => i.id === 'i1')!.choiceGroup).toBe('Pepper');
    expect(ingredients.find(i => i.id === 'i2')!.choiceGroup).toBe('Pepper');
  });

  it('does not touch a choice group when the patch leaves the name unchanged', () => {
    const r = withGroup();

    useRecipeStore.getState().updateIngredient(r.id, 'i1', { quantity: '3' });

    const ingredients = useRecipeStore.getState().recipeById(r.id)!.ingredients;
    expect(ingredients.find(i => i.id === 'i1')!.choiceGroup).toBe('Serrano or Jalapeño');
    expect(ingredients.find(i => i.id === 'i2')!.choiceGroup).toBe('Serrano or Jalapeño');
  });
});

describe('splitIngredientAlternatives', () => {
  const withLine = (name: string, overrides: Partial<RecipeIngredient> = {}) => {
    const r = makeRecipe('Salsa', {
      ingredients: [
        { id: 'i0', name: 'Tomatoes', nameKey: 'tomatoes', quantity: '6', aisle: null, prep: null, purpose: null, section: null, choiceGroup: null },
        { id: 'i1', name, nameKey: name.toLowerCase(), quantity: '2', aisle: 'Produce', prep: 'sliced', purpose: null, section: 'For the salsa', choiceGroup: null, ...overrides },
      ],
    });
    seed([r]);
    return r;
  };

  it('replaces the line with one row per name, in its place', () => {
    const r = withLine('Serrano or jalapeño');

    expect(useRecipeStore.getState().splitIngredientAlternatives(
      r.id, 'i1', ['Serrano', 'Jalapeño'], 'Serrano or jalapeño'
    )).toBe(2);

    const ingredients = useRecipeStore.getState().recipeById(r.id)!.ingredients;
    expect(ingredients.map(i => i.name)).toEqual(['Tomatoes', 'Serrano', 'Jalapeño']);
    // Each alternative gets a clean catalog key — the whole point of splitting.
    // (groceryNameKey folds the accent, same as it does for a typed item.)
    expect(ingredients.map(i => i.nameKey)).toEqual(['tomatoes', 'serrano', 'jalapeno']);
    expect(ingredients.map(i => i.choiceGroup))
      .toEqual([null, 'Serrano or jalapeño', 'Serrano or jalapeño']);
  });

  it('files every new row under the one group, and keeps the slot’s details', () => {
    const r = withLine('Serrano or jalapeño');

    useRecipeStore.getState().splitIngredientAlternatives(
      r.id, 'i1', ['Serrano', 'Jalapeño'], 'Pepper'
    );

    const [, serrano, jalapeno] = useRecipeStore.getState().recipeById(r.id)!.ingredients;
    for (const row of [serrano, jalapeno]) {
      expect(row.choiceGroup).toBe('Pepper');
      // Alternatives for one slot inherit what was true of that slot.
      expect(row.quantity).toBe('2');
      expect(row.aisle).toBe('Produce');
      expect(row.prep).toBe('sliced');
      expect(row.section).toBe('For the salsa');
    }
  });

  it('keeps the original id on the first option, so a stored pick still resolves', () => {
    const r = withLine('Serrano or jalapeño');

    useRecipeStore.getState().splitIngredientAlternatives(r.id, 'i1', ['Serrano', 'Jalapeño'], 'Pepper');

    const ingredients = useRecipeStore.getState().recipeById(r.id)!.ingredients;
    expect(ingredients[1].id).toBe('i1');
    expect(ingredients[2].id).not.toBe('i1');
  });

  it('drops an option the recipe already lists rather than duplicating it', () => {
    const r = makeRecipe('Salsa', {
      ingredients: [
        { id: 'i0', name: 'Serrano', nameKey: 'serrano', quantity: '', aisle: null, prep: null, purpose: null, section: null, choiceGroup: null },
        { id: 'i1', name: 'Serrano or jalapeño', nameKey: 'serrano or jalapeño', quantity: '', aisle: null, prep: null, purpose: null, section: null, choiceGroup: null },
      ],
    });
    seed([r]);

    // Only "Jalapeño" survives, which is a group of one — not a choice, so
    // nothing is written and the line is left as the user typed it.
    expect(useRecipeStore.getState().splitIngredientAlternatives(
      r.id, 'i1', ['Serrano', 'Jalapeño'], 'Pepper'
    )).toBe(0);
    expect(dbUpdateRecipe).not.toHaveBeenCalled();
    expect(useRecipeStore.getState().recipeById(r.id)!.ingredients).toHaveLength(2);
  });

  it('refuses a blank group, a single name, and unknown ids', () => {
    const r = withLine('Serrano or jalapeño');
    (dbUpdateRecipe as jest.Mock).mockClear();

    expect(useRecipeStore.getState().splitIngredientAlternatives(r.id, 'i1', ['Serrano', 'Jalapeño'], '  ')).toBe(0);
    expect(useRecipeStore.getState().splitIngredientAlternatives(r.id, 'i1', ['Serrano'], 'Pepper')).toBe(0);
    expect(useRecipeStore.getState().splitIngredientAlternatives(r.id, 'gone', ['A', 'B'], 'Pepper')).toBe(0);
    expect(useRecipeStore.getState().splitIngredientAlternatives('gone', 'i1', ['A', 'B'], 'Pepper')).toBe(0);
    expect(dbUpdateRecipe).not.toHaveBeenCalled();
  });
});

describe('splitIngredientAnd', () => {
  const base = { aisle: null, prep: null, purpose: null, section: null, choiceGroup: null };
  const withLine = (name: string, overrides: Partial<RecipeIngredient> = {}, extra: RecipeIngredient[] = []) => {
    const r = makeRecipe('Dough', {
      ingredients: [
        { id: 'i0', name: 'Yeast', nameKey: 'yeast', quantity: '1 tsp', ...base },
        {
          id: 'i1', name, nameKey: name.toLowerCase(), quantity: '1 cup', ...base,
          aisle: 'Baking', prep: 'sifted', section: 'Dry', optional: true, ...overrides,
        },
        ...extra,
      ],
    });
    seed([r]);
    return r;
  };

  it('replaces the line with one row per part, in its place, none of them a choice', () => {
    const r = withLine('flour and 1 cup sugar');

    expect(useRecipeStore.getState().splitIngredientAnd(r.id, 'i1')).toBe(2);

    const ingredients = useRecipeStore.getState().recipeById(r.id)!.ingredients;
    expect(ingredients.map(i => i.name)).toEqual(['Yeast', 'flour', 'sugar']);
    expect(ingredients.map(i => i.nameKey)).toEqual(['yeast', 'flour', 'sugar']);
    expect(ingredients.map(i => i.quantity)).toEqual(['1 tsp', '1 cup', '1 cup']);
    expect(ingredients.every(i => i.choiceGroup === null)).toBe(true);
  });

  it('keeps the original id and aisle on the first part, and the shared facts on all', () => {
    const r = withLine('flour and sugar');

    useRecipeStore.getState().splitIngredientAnd(r.id, 'i1');

    const [, flour, sugar] = useRecipeStore.getState().recipeById(r.id)!.ingredients;
    expect(flour.id).toBe('i1');
    expect(sugar.id).not.toBe('i1');
    expect(flour.aisle).toBe('Baking');
    expect(sugar.aisle).toBeNull();
    for (const row of [flour, sugar]) {
      expect(row.prep).toBe('sifted');
      expect(row.section).toBe('Dry');
      expect(row.optional).toBe(true);
    }
    expect(sugar.quantity).toBe('');
  });

  it('refuses without writing when a part is already a line, or the line is a choice', () => {
    const taken = withLine('flour and yeast');
    (dbUpdateRecipe as jest.Mock).mockClear();
    expect(useRecipeStore.getState().splitIngredientAnd(taken.id, 'i1')).toBe(0);

    const grouped = withLine('flour and sugar', { choiceGroup: 'Sweetener' });
    expect(useRecipeStore.getState().splitIngredientAnd(grouped.id, 'i1')).toBe(0);

    const plain = withLine('flour');
    expect(useRecipeStore.getState().splitIngredientAnd(plain.id, 'i1')).toBe(0);
    expect(useRecipeStore.getState().splitIngredientAnd(plain.id, 'gone')).toBe(0);
    expect(useRecipeStore.getState().splitIngredientAnd('gone', 'i1')).toBe(0);
    expect(dbUpdateRecipe).not.toHaveBeenCalled();
  });
});

describe('mergeChoiceGroup', () => {
  const withGroup = () => {
    const r = makeRecipe('Salsa', {
      ingredients: [
        { id: 'i0', name: 'Tomatoes', nameKey: 'tomatoes', quantity: '6', aisle: null, prep: null, purpose: null, section: null, choiceGroup: null },
        { id: 'i1', name: 'Serrano', nameKey: 'serrano', quantity: '2', aisle: 'Produce', prep: 'sliced', purpose: null, section: 'For the salsa', choiceGroup: 'Pepper' },
        { id: 'i2', name: 'Jalapeño', nameKey: 'jalapeno', quantity: '2', aisle: 'Produce', prep: 'sliced', purpose: null, section: 'For the salsa', choiceGroup: 'Pepper' },
      ],
    });
    seed([r]);
    return r;
  };

  it('undoes a split: one row named after every member, the rest removed', () => {
    const r = withGroup();

    expect(useRecipeStore.getState().mergeChoiceGroup(r.id, 'i1')).toBe(true);

    const ingredients = useRecipeStore.getState().recipeById(r.id)!.ingredients;
    expect(ingredients.map(i => i.name)).toEqual(['Tomatoes', 'Serrano or Jalapeño']);
    expect(ingredients[1].nameKey).toBe(groceryNameKey('Serrano or Jalapeño'));
    expect(ingredients[1].choiceGroup).toBeNull();
    // The surviving row is the one the caller named, and keeps its own details.
    expect(ingredients[1].id).toBe('i1');
    expect(ingredients[1].quantity).toBe('2');
    expect(ingredients[1].prep).toBe('sliced');
  });

  it('merges from any member, not just the group default', () => {
    const r = withGroup();

    expect(useRecipeStore.getState().mergeChoiceGroup(r.id, 'i2')).toBe(true);

    const ingredients = useRecipeStore.getState().recipeById(r.id)!.ingredients;
    expect(ingredients.map(i => i.id)).toEqual(['i0', 'i2']);
    expect(ingredients[1].name).toBe('Serrano or Jalapeño');
  });

  it('refuses a row with no group, a group of one, and unknown ids', () => {
    const r = withGroup();
    (dbUpdateRecipe as jest.Mock).mockClear();

    expect(useRecipeStore.getState().mergeChoiceGroup(r.id, 'i0')).toBe(false);
    expect(useRecipeStore.getState().mergeChoiceGroup(r.id, 'gone')).toBe(false);
    expect(useRecipeStore.getState().mergeChoiceGroup('gone', 'i1')).toBe(false);
    expect(dbUpdateRecipe).not.toHaveBeenCalled();
  });
});

describe('renameChoiceGroup', () => {
  it('renames a used recipe in the group too, and counts its label as taken', () => {
    const r = makeRecipe('Bowl', {
      ingredients: [
        { id: 'i1', name: 'Rice', nameKey: 'rice', quantity: '', aisle: null, prep: null, purpose: null, section: null, choiceGroup: 'Base' },
      ],
      components: [
        { id: 'c1', recipeId: 'pilaf', name: 'Pilaf', choiceGroup: 'Base' },
        { id: 'c2', recipeId: 'chili', name: 'Chili', choiceGroup: 'Side' },
      ],
    });
    seed([r]);

    expect(useRecipeStore.getState().renameChoiceGroup(r.id, 'Base', 'Side')).toBeNull();
    expect(useRecipeStore.getState().renameChoiceGroup(r.id, 'Base', 'Starch')).toBe('Starch');

    const after = useRecipeStore.getState().recipeById(r.id)!;
    expect(after.ingredients[0].choiceGroup).toBe('Starch');
    expect(after.components.map(c => c.choiceGroup)).toEqual(['Starch', 'Side']);
  });

  const withGroup = () => {
    const r = makeRecipe('Salsa', {
      ingredients: [
        { id: 'i0', name: 'Tomatoes', nameKey: 'tomatoes', quantity: '6', aisle: null, prep: null, purpose: null, section: null, choiceGroup: null },
        { id: 'i1', name: 'Serrano', nameKey: 'serrano', quantity: '2', aisle: null, prep: null, purpose: null, section: null, choiceGroup: 'Pepper' },
        { id: 'i2', name: 'Jalapeño', nameKey: 'jalapeno', quantity: '2', aisle: null, prep: null, purpose: null, section: null, choiceGroup: 'Pepper' },
      ],
    });
    seed([r]);
    return r;
  };

  it('renames every ingredient in the group, not just one', () => {
    const r = withGroup();

    expect(useRecipeStore.getState().renameChoiceGroup(r.id, 'Pepper', 'Chili pepper')).toBe('Chili pepper');

    const ingredients = useRecipeStore.getState().recipeById(r.id)!.ingredients;
    expect(ingredients.map(i => i.choiceGroup)).toEqual([null, 'Chili pepper', 'Chili pepper']);
  });

  it('leaves ingredients in a different group untouched', () => {
    const r = makeRecipe('Salsa', {
      ingredients: [
        { id: 'i1', name: 'Serrano', nameKey: 'serrano', quantity: '', aisle: null, prep: null, purpose: null, section: null, choiceGroup: 'Pepper' },
        { id: 'i2', name: 'Cheddar', nameKey: 'cheddar', quantity: '', aisle: null, prep: null, purpose: null, section: null, choiceGroup: 'Cheese' },
      ],
    });
    seed([r]);

    useRecipeStore.getState().renameChoiceGroup(r.id, 'Pepper', 'Chili pepper');

    const ingredients = useRecipeStore.getState().recipeById(r.id)!.ingredients;
    expect(ingredients.find(i => i.id === 'i2')!.choiceGroup).toBe('Cheese');
  });

  it('refuses a blank name, a no-op rename, an unused label, and an unknown recipe', () => {
    const r = withGroup();
    (dbUpdateRecipe as jest.Mock).mockClear();

    expect(useRecipeStore.getState().renameChoiceGroup(r.id, 'Pepper', '  ')).toBeNull();
    expect(useRecipeStore.getState().renameChoiceGroup(r.id, 'Pepper', 'Pepper')).toBeNull();
    expect(useRecipeStore.getState().renameChoiceGroup(r.id, 'Cheese', 'Cheeses')).toBeNull();
    expect(useRecipeStore.getState().renameChoiceGroup('gone', 'Pepper', 'Chili pepper')).toBeNull();
    expect(dbUpdateRecipe).not.toHaveBeenCalled();
  });

  it('refuses a name another group in the recipe already has, which would fold the two together', () => {
    const r = makeRecipe('Salsa', {
      ingredients: [
        { id: 'i1', name: 'Serrano', nameKey: 'serrano', quantity: '', aisle: null, prep: null, purpose: null, section: null, choiceGroup: 'Pepper' },
        { id: 'i2', name: 'Cheddar', nameKey: 'cheddar', quantity: '', aisle: null, prep: null, purpose: null, section: null, choiceGroup: 'Cheese' },
      ],
    });
    seed([r]);

    expect(useRecipeStore.getState().renameChoiceGroup(r.id, 'Pepper', 'Cheese')).toBeNull();

    const ingredients = useRecipeStore.getState().recipeById(r.id)!.ingredients;
    expect(ingredients.map(i => i.choiceGroup)).toEqual(['Pepper', 'Cheese']);
  });
});

describe('a long either/or group keeps its short default name', () => {
  const GREENS = 'Dandelion greens or 2 more';
  const withLongGroup = (label: string) => {
    const r = makeRecipe('Salad', {
      ingredients: ['Dandelion greens', 'Mustard greens', 'Spinach'].map((name, n) => ({
        id: `g${n}`, name, nameKey: name.toLowerCase(), quantity: '', aisle: null, prep: null,
        purpose: null, section: null, choiceGroup: label,
      })),
    });
    seed([r]);
    return r;
  };

  it('follows a renamed member while the label is still the short default', () => {
    const r = withLongGroup(GREENS);

    useRecipeStore.getState().updateIngredient(r.id, 'g0', { name: 'Kale' });

    const labels = useRecipeStore.getState().recipeById(r.id)!.ingredients.map(i => i.choiceGroup);
    // Short enough once "Kale" replaces the long name, so it reads in full again.
    expect(labels).toEqual(Array(3).fill('Kale or Mustard greens or Spinach'));
  });

  it('repairs a label an older split clipped mid-word, but not one the user typed', () => {
    const clipped = withLongGroup('Dandelion greens or Mustard greens or Sp');
    useRecipeStore.getState().updateIngredient(clipped.id, 'g0', { name: 'Kale' });
    expect(useRecipeStore.getState().recipeById(clipped.id)!.ingredients[1].choiceGroup)
      .toBe('Kale or Mustard greens or Spinach');

    const typed = withLongGroup('Greens');
    useRecipeStore.getState().updateIngredient(typed.id, 'g0', { name: 'Kale' });
    expect(useRecipeStore.getState().recipeById(typed.id)!.ingredients[1].choiceGroup).toBe('Greens');
  });
});

describe('setComponentAmountUsed', () => {
  const seedPair = () => {
    const steak = makeRecipe('Steak');
    const mash = makeRecipe('Mash');
    seed([steak, mash]);
    useRecipeStore.getState().addComponent(steak.id, mash.id);
    return { steak, link: useRecipeStore.getState().recipeById(steak.id)!.components[0] };
  };

  it('stores a trimmed amount, and clears it with null or blank so the key is absent', () => {
    const { steak, link } = seedPair();
    useRecipeStore.getState().setComponentAmountUsed(steak.id, link.id, '  1 tbsp ');
    expect(useRecipeStore.getState().recipeById(steak.id)!.components[0].amountUsed).toBe('1 tbsp');
    useRecipeStore.getState().setComponentAmountUsed(steak.id, link.id, '   ');
    expect('amountUsed' in useRecipeStore.getState().recipeById(steak.id)!.components[0]).toBe(false);
  });

  it('ignores a link that does not exist', () => {
    const { steak } = seedPair();
    useRecipeStore.getState().setComponentAmountUsed(steak.id, 'nope', '1 cup');
    expect(useRecipeStore.getState().recipeById(steak.id)!.components[0].amountUsed).toBeUndefined();
  });
});

describe('addBlank / updateBlank / removeBlank', () => {
  it('adds a blank, labelled by its kind when no label is typed, and persists it', () => {
    const bowl = makeRecipe('Any Grain Bowl');
    seed([bowl]);
    const blank = useRecipeStore.getState().addBlank(bowl.id, { kind: 'grain', max: 1, quantity: '1 cup' });
    expect(blank).toMatchObject({ label: 'Grains & starches', kind: 'grain', max: 1, quantity: '1 cup', options: [] });
    expect(useRecipeStore.getState().recipeById(bowl.id)!.blanks).toEqual([blank]);
    expect(dbUpdateRecipe).toHaveBeenCalledWith(expect.objectContaining({ id: bowl.id, blanks: [blank] }));
  });

  it('refuses a blank that says nothing, and a recipe it does not hold', () => {
    const bowl = makeRecipe('Bowl');
    seed([bowl]);
    expect(useRecipeStore.getState().addBlank(bowl.id, { kind: null, max: null })).toBeNull();
    expect(useRecipeStore.getState().addBlank('gone', { kind: 'grain', max: 1 })).toBeNull();
    expect(useRecipeStore.getState().recipeById(bowl.id)!.blanks).toEqual([]);
  });

  it('edits a blank in place, repaired like a stored one, and refuses an edit that would empty it', () => {
    const bowl = makeRecipe('Bowl');
    seed([bowl]);
    const blank = useRecipeStore.getState().addBlank(bowl.id, { label: 'Cheese', kind: null, max: 1, options: ['feta'] })!;
    useRecipeStore.getState().updateBlank(bowl.id, blank.id, { max: null, options: ['feta', 'Feta', 'cheddar'] });
    expect(useRecipeStore.getState().recipeById(bowl.id)!.blanks[0]).toEqual({
      ...blank, max: null, options: ['feta', 'cheddar'],
    });
    useRecipeStore.getState().updateBlank(bowl.id, blank.id, { label: '  ' });
    expect(useRecipeStore.getState().recipeById(bowl.id)!.blanks[0].label).toBe('Cheese');
  });

  it('removes a blank by id', () => {
    const bowl = makeRecipe('Bowl');
    seed([bowl]);
    const blank = useRecipeStore.getState().addBlank(bowl.id, { kind: 'nuts', max: null })!;
    useRecipeStore.getState().removeBlank(bowl.id, 'nope');
    expect(useRecipeStore.getState().recipeById(bowl.id)!.blanks).toHaveLength(1);
    useRecipeStore.getState().removeBlank(bowl.id, blank.id);
    expect(useRecipeStore.getState().recipeById(bowl.id)!.blanks).toEqual([]);
  });
});

describe('setComponentChoiceGroup / makeComponentDefault', () => {
  // Steak, with mash and roast potatoes both linked — the state the user is in
  // right before saying "these two are alternatives".
  const seedSides = () => {
    const steak = makeRecipe('Steak');
    const mash = makeRecipe('Mash');
    const roast = makeRecipe('Roast potatoes');
    seed([steak, mash, roast]);
    useRecipeStore.getState().addComponent(steak.id, mash.id);
    useRecipeStore.getState().addComponent(steak.id, roast.id);
    const components = useRecipeStore.getState().recipeById(steak.id)!.components;
    return { steak, mash, roast, mashLink: components[0], roastLink: components[1] };
  };

  it('files a component under a label, and takes it back out with null', () => {
    const { steak, mashLink } = seedSides();

    useRecipeStore.getState().setComponentChoiceGroup(steak.id, mashLink.id, '  Side  ');
    expect(useRecipeStore.getState().recipeById(steak.id)!.components[0].choiceGroup).toBe('Side');

    useRecipeStore.getState().setComponentChoiceGroup(steak.id, mashLink.id, null);
    expect(useRecipeStore.getState().recipeById(steak.id)!.components[0].choiceGroup).toBeNull();
  });

  it('treats a blank label as no group rather than a group called nothing', () => {
    const { steak, mashLink } = seedSides();

    useRecipeStore.getState().setComponentChoiceGroup(steak.id, mashLink.id, '   ');

    expect(useRecipeStore.getState().recipeById(steak.id)!.components[0].choiceGroup).toBeNull();
  });

  it('shrugs at an unknown recipe or component id', () => {
    const { steak } = seedSides();
    (dbUpdateRecipe as jest.Mock).mockClear();

    useRecipeStore.getState().setComponentChoiceGroup(steak.id, 'gone', 'Side');
    useRecipeStore.getState().setComponentChoiceGroup('gone', 'gone', 'Side');

    expect(dbUpdateRecipe).not.toHaveBeenCalled();
  });

  it('promotes a component to the front of its own group only', () => {
    const rub = makeRecipe('Rub');
    const { steak, mashLink, roastLink } = seedSides();
    useRecipeStore.setState({ recipes: [...useRecipeStore.getState().recipes, rub] });
    useRecipeStore.getState().addComponent(steak.id, rub.id);
    useRecipeStore.getState().setComponentChoiceGroup(steak.id, mashLink.id, 'Side');
    useRecipeStore.getState().setComponentChoiceGroup(steak.id, roastLink.id, 'Side');

    useRecipeStore.getState().makeComponentDefault(steak.id, roastLink.id);

    // The rub is ungrouped and keeps its place at the end; only the two options
    // swap, so the group's first entry is now the roast.
    expect(useRecipeStore.getState().recipeById(steak.id)!.components.map(c => c.name))
      .toEqual(['Roast potatoes', 'Mash', 'Rub']);
  });

  it('does nothing for an ungrouped component, or one already first', () => {
    const { steak, mashLink, roastLink } = seedSides();
    useRecipeStore.getState().setComponentChoiceGroup(steak.id, mashLink.id, 'Side');
    useRecipeStore.getState().setComponentChoiceGroup(steak.id, roastLink.id, 'Side');
    (dbUpdateRecipe as jest.Mock).mockClear();

    useRecipeStore.getState().makeComponentDefault(steak.id, mashLink.id);
    expect(dbUpdateRecipe).not.toHaveBeenCalled();

    useRecipeStore.getState().setComponentChoiceGroup(steak.id, roastLink.id, null);
    (dbUpdateRecipe as jest.Mock).mockClear();
    useRecipeStore.getState().makeComponentDefault(steak.id, roastLink.id);
    expect(dbUpdateRecipe).not.toHaveBeenCalled();
  });
});

describe('deleteRecipe', () => {
  it('drops the row', () => {
    const r = makeRecipe('Ragu');
    seed([r]);

    useRecipeStore.getState().deleteRecipe(r.id);

    expect(dbDeleteRecipe).toHaveBeenCalledWith(r.id);
    expect(useRecipeStore.getState().recipes).toEqual([]);
  });

  it('reconciles the planned meals\' tasks once the recipe has left the list', () => {
    // So Thursday's "Make Chili" stops asking to make a recipe that's gone.
    const r = makeRecipe('Chili');
    seed([r]);
    mockMealPlan.reconcileRecipeSlots.mockImplementation(() => {
      // Read at call time: the reconcile resolves the recipe against the list.
      expect(useRecipeStore.getState().recipes).toEqual([]);
    });

    useRecipeStore.getState().deleteRecipe(r.id);

    expect(mockMealPlan.reconcileRecipeSlots).toHaveBeenCalledWith([r.id]);
    mockMealPlan.reconcileRecipeSlots.mockReset();
  });

  it('stops the recipe’s step timers, which nothing on screen could reach once it’s gone', () => {
    const r = makeRecipe('Risotto');
    seed([r]);
    mockStepTimers.removeForRecipe.mockClear();

    useRecipeStore.getState().deleteRecipe(r.id);

    expect(mockStepTimers.removeForRecipe).toHaveBeenCalledWith(r.id);
  });

  it('leaves a parent’s link dangling rather than editing a recipe the user didn’t touch', () => {
    const steak = makeRecipe('Steak');
    const mash = makeRecipe('Mash');
    seed([steak, mash]);
    useRecipeStore.getState().addComponent(steak.id, mash.id);

    useRecipeStore.getState().deleteRecipe(mash.id);

    expect(useRecipeStore.getState().recipeById(steak.id)!.components).toEqual([
      expect.objectContaining({ recipeId: mash.id, name: 'Mash' }),
    ]);
  });
});

describe('bulkDeleteRecipes', () => {
  it('deletes each recipe\'s photo file, as a single delete does', () => {
    // It used to leave every bulk-deleted recipe's image on disk for good.
    const a = { ...makeRecipe('Ragu'), imagePath: 'recipe-images/a.jpg' };
    const b = { ...makeRecipe('Soup'), imagePath: 'recipe-images/b.jpg' };
    seed([a, b]);

    useRecipeStore.getState().bulkDeleteRecipes([a.id]);

    expect(deleteRecipeImage).toHaveBeenCalledWith('recipe-images/a.jpg');
    expect(deleteRecipeImage).not.toHaveBeenCalledWith('recipe-images/b.jpg');
  });

  it('stops each deleted recipe’s step timers', () => {
    const a = makeRecipe('Ragu');
    const b = makeRecipe('Soup');
    seed([a, b]);
    mockStepTimers.removeForRecipe.mockClear();

    useRecipeStore.getState().bulkDeleteRecipes([a.id]);

    expect(mockStepTimers.removeForRecipe.mock.calls).toEqual([[a.id]]);
  });

  it('drops every named row, in one db call each, and leaves the rest', () => {
    const a = makeRecipe('Ragu');
    const b = makeRecipe('Soup');
    const c = makeRecipe('Stew');
    seed([a, b, c]);

    useRecipeStore.getState().bulkDeleteRecipes([a.id, c.id]);

    expect(dbDeleteRecipe).toHaveBeenCalledTimes(2);
    expect(dbDeleteRecipe).toHaveBeenCalledWith(a.id);
    expect(dbDeleteRecipe).toHaveBeenCalledWith(c.id);
    expect(useRecipeStore.getState().recipes.map(r => r.id)).toEqual([b.id]);
  });

  it('reconciles the planned meals\' tasks for every recipe it deleted', () => {
    const a = makeRecipe('Ragu');
    const b = makeRecipe('Soup');
    seed([a, b]);

    useRecipeStore.getState().bulkDeleteRecipes([a.id, 'not-a-recipe']);

    expect(mockMealPlan.reconcileRecipeSlots).toHaveBeenCalledWith([a.id]);
  });

  it('writes nothing for an empty selection', () => {
    seed([makeRecipe('Ragu')]);
    useRecipeStore.getState().bulkDeleteRecipes([]);
    expect(dbDeleteRecipe).not.toHaveBeenCalled();
    expect(useRecipeStore.getState().recipes).toHaveLength(1);
  });
});

describe('bulkSetVote', () => {
  it('sets the vote on every named recipe and leaves the rest alone', () => {
    const a = makeRecipe('Ragu');
    const b = makeRecipe('Soup', { vote: 'loved' });
    const c = makeRecipe('Stew');
    seed([a, b, c]);

    useRecipeStore.getState().bulkSetVote([a.id, c.id], 'loved');

    expect(useRecipeStore.getState().recipeById(a.id)!.vote).toBe('loved');
    expect(useRecipeStore.getState().recipeById(b.id)!.vote).toBe('loved');
    expect(useRecipeStore.getState().recipeById(c.id)!.vote).toBe('loved');
    expect(dbUpdateRecipe).toHaveBeenCalledTimes(2);
  });

  it('clears the vote on every named recipe', () => {
    const a = makeRecipe('Ragu', { vote: 'loved' });
    const b = makeRecipe('Soup', { vote: 'loved' });
    seed([a, b]);

    useRecipeStore.getState().bulkSetVote([a.id, b.id], null);

    expect(useRecipeStore.getState().recipeById(a.id)!.vote).toBeNull();
    expect(useRecipeStore.getState().recipeById(b.id)!.vote).toBeNull();
  });

  it('writes nothing when every named recipe already matches', () => {
    const r = makeRecipe('Ragu', { vote: 'loved' });
    seed([r]);

    useRecipeStore.getState().bulkSetVote([r.id], 'loved');

    expect(dbUpdateRecipe).not.toHaveBeenCalled();
  });
});

describe('setUpNext', () => {
  it('adds a recipe to the shelf, stamping upNextOrder one past the current max', () => {
    const a = makeRecipe('Ragu', { upNext: true, upNextOrder: 3 });
    const b = makeRecipe('Soup');
    seed([a, b]);

    useRecipeStore.getState().setUpNext(b.id, true);

    const updated = useRecipeStore.getState().recipeById(b.id)!;
    expect(updated.upNext).toBe(true);
    expect(updated.upNextOrder).toBe(4);
    expect(dbUpdateRecipe).toHaveBeenCalled();
  });

  it('removes a recipe from the shelf without touching its old order', () => {
    const a = makeRecipe('Ragu', { upNext: true, upNextOrder: 2 });
    seed([a]);

    useRecipeStore.getState().setUpNext(a.id, false);

    const updated = useRecipeStore.getState().recipeById(a.id)!;
    expect(updated.upNext).toBe(false);
    expect(updated.upNextOrder).toBe(2);
  });

  it('writes nothing when the recipe already matches', () => {
    const a = makeRecipe('Ragu', { upNext: true, upNextOrder: 1 });
    seed([a]);

    useRecipeStore.getState().setUpNext(a.id, true);

    expect(dbUpdateRecipe).not.toHaveBeenCalled();
  });

  it('shrugs at an unknown recipe id', () => {
    seed([]);
    expect(() => useRecipeStore.getState().setUpNext('gone', true)).not.toThrow();
  });
});

describe('reorderUpNextRecipes', () => {
  it('renumbers the given order from 1', () => {
    const a = makeRecipe('Ragu', { upNext: true, upNextOrder: 1 });
    const b = makeRecipe('Soup', { upNext: true, upNextOrder: 2 });
    seed([a, b]);

    useRecipeStore.getState().reorderUpNextRecipes([b.id, a.id]);

    expect(useRecipeStore.getState().recipeById(b.id)!.upNextOrder).toBe(1);
    expect(useRecipeStore.getState().recipeById(a.id)!.upNextOrder).toBe(2);
    expect(dbBatchUpdateRecipeUpNextOrders).toHaveBeenCalledWith([
      { id: b.id, upNextOrder: 1 },
      { id: a.id, upNextOrder: 2 },
    ]);
  });

  it('writes nothing for an empty order', () => {
    seed([makeRecipe('Ragu', { upNext: true, upNextOrder: 1 })]);
    useRecipeStore.getState().reorderUpNextRecipes([]);
    expect(dbBatchUpdateRecipeUpNextOrders).not.toHaveBeenCalled();
  });
});

describe('upNextRecipes', () => {
  it('returns only shelved recipes, ordered by upNextOrder', () => {
    const a = makeRecipe('Ragu', { upNext: true, upNextOrder: 2 });
    const b = makeRecipe('Soup', { upNext: true, upNextOrder: 1 });
    const c = makeRecipe('Stew');
    seed([a, b, c]);

    expect(useRecipeStore.getState().upNextRecipes().map(r => r.id)).toEqual([b.id, a.id]);
  });
});

describe('bulkRemoveIngredients', () => {
  it('removes every named ingredient and keeps the rest, in original order', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    const a = useRecipeStore.getState().addIngredient(r.id, 'Garlic')!;
    const b = useRecipeStore.getState().addIngredient(r.id, 'Onions')!;
    const c = useRecipeStore.getState().addIngredient(r.id, 'Parsley')!;

    useRecipeStore.getState().bulkRemoveIngredients(r.id, [a.id, c.id]);

    expect(useRecipeStore.getState().recipeById(r.id)!.ingredients.map(i => i.id)).toEqual([b.id]);
  });

  it('writes nothing when none of the named ingredients are on the recipe', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    useRecipeStore.getState().addIngredient(r.id, 'Garlic');
    jest.clearAllMocks();

    useRecipeStore.getState().bulkRemoveIngredients(r.id, ['gone']);

    expect(dbUpdateRecipe).not.toHaveBeenCalled();
  });

  it('shrugs at an unknown recipe id', () => {
    seed([]);
    expect(() => useRecipeStore.getState().bulkRemoveIngredients('gone', ['x'])).not.toThrow();
  });
});

describe('bulkSetIngredientAisle', () => {
  it('files every named ingredient into the aisle and leaves the rest', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    const a = useRecipeStore.getState().addIngredient(r.id, 'Garlic')!;
    const b = useRecipeStore.getState().addIngredient(r.id, 'Milk')!;
    useRecipeStore.getState().updateIngredient(r.id, b.id, { aisle: 'Dairy' });

    useRecipeStore.getState().bulkSetIngredientAisle(r.id, [a.id], 'Produce');

    const ingredients = useRecipeStore.getState().recipeById(r.id)!.ingredients;
    expect(ingredients.find(i => i.id === a.id)!.aisle).toBe('Produce');
    expect(ingredients.find(i => i.id === b.id)!.aisle).toBe('Dairy');
  });

  it('can clear the aisle back to null', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    const a = useRecipeStore.getState().addIngredient(r.id, 'Garlic')!;
    useRecipeStore.getState().updateIngredient(r.id, a.id, { aisle: 'Produce' });

    useRecipeStore.getState().bulkSetIngredientAisle(r.id, [a.id], null);

    expect(useRecipeStore.getState().recipeById(r.id)!.ingredients[0].aisle).toBeNull();
  });

  it('shrugs at an unknown recipe id', () => {
    seed([]);
    expect(() => useRecipeStore.getState().bulkSetIngredientAisle('gone', ['x'], 'Produce')).not.toThrow();
  });
});

describe('markCooked', () => {
  it('bumps cookCount and stamps lastCookedAt', () => {
    const r = makeRecipe('Ragu', { cookCount: 2, lastCookedAt: '2026-01-01T00:00:00.000Z' });
    seed([r]);

    useRecipeStore.getState().markCooked(r.id);

    const updated = useRecipeStore.getState().recipeById(r.id)!;
    expect(updated.cookCount).toBe(3);
    expect(updated.lastCookedAt).not.toBe('2026-01-01T00:00:00.000Z');
    expect(dbUpdateRecipe).toHaveBeenCalledTimes(1);
  });

  it('shrugs at an unknown recipe id', () => {
    seed([]);
    expect(() => useRecipeStore.getState().markCooked('gone')).not.toThrow();
    expect(dbUpdateRecipe).not.toHaveBeenCalled();
  });

  it('hands back what the two fields were, so an undo can restore them', () => {
    const r = makeRecipe('Ragu', { cookCount: 2, lastCookedAt: '2026-01-01T00:00:00.000Z' });
    seed([r]);

    expect(useRecipeStore.getState().markCooked(r.id))
      .toEqual({ cookCount: 2, lastCookedAt: '2026-01-01T00:00:00.000Z' });
  });

  it('hands back null for a recipe that does not resolve', () => {
    seed([]);
    expect(useRecipeStore.getState().markCooked('gone')).toBeNull();
  });
});

describe('restoreCookStats', () => {
  // Undo's half of the pair. Deliberately not reachable from "mark not
  // cooked": cookCount only rises everywhere else in this app, and un-ticking
  // a meal is a statement about that meal going forward, not a claim that the
  // cooking never happened.
  it('puts a snapshot back', () => {
    const r = makeRecipe('Ragu', { cookCount: 2, lastCookedAt: '2026-01-01T00:00:00.000Z' });
    seed([r]);

    const before = useRecipeStore.getState().markCooked(r.id)!;
    useRecipeStore.getState().restoreCookStats(r.id, before);

    const updated = useRecipeStore.getState().recipeById(r.id)!;
    expect(updated.cookCount).toBe(2);
    expect(updated.lastCookedAt).toBe('2026-01-01T00:00:00.000Z');
  });

  // A never-cooked recipe's snapshot is a null lastCookedAt, and restoring it
  // has to put the null back rather than leave today's stamp on a dish that
  // has still never been made.
  it('restores a null lastCookedAt rather than leaving the stamp', () => {
    const r = makeRecipe('Ragu', { cookCount: 0, lastCookedAt: null });
    seed([r]);

    const before = useRecipeStore.getState().markCooked(r.id)!;
    useRecipeStore.getState().restoreCookStats(r.id, before);

    const updated = useRecipeStore.getState().recipeById(r.id)!;
    expect(updated.cookCount).toBe(0);
    expect(updated.lastCookedAt).toBeNull();
  });

  it('shrugs at an unknown recipe id', () => {
    seed([]);
    expect(() => useRecipeStore.getState().restoreCookStats('gone', { cookCount: 1, lastCookedAt: null }))
      .not.toThrow();
  });
});

describe('setEstimatedMinutes', () => {
  it('sets, rounds and floors at 1 minute', () => {
    const r = makeRecipe('Ragu');
    seed([r]);

    useRecipeStore.getState().setEstimatedMinutes(r.id, 24.6);
    expect(useRecipeStore.getState().recipeById(r.id)!.estimatedMinutes).toBe(25);

    useRecipeStore.getState().setEstimatedMinutes(r.id, 0.2);
    expect(useRecipeStore.getState().recipeById(r.id)!.estimatedMinutes).toBe(1);
  });

  it('clears it with null', () => {
    const r = makeRecipe('Ragu', { estimatedMinutes: 25 });
    seed([r]);
    useRecipeStore.getState().setEstimatedMinutes(r.id, null);
    expect(useRecipeStore.getState().recipeById(r.id)!.estimatedMinutes).toBeNull();
  });
});

describe('cook timer', () => {
  it('starts only when nothing is already running', () => {
    const r = makeRecipe('Ragu');
    seed([r]);

    useRecipeStore.getState().startCookTimer(r.id);
    const started = useRecipeStore.getState().recipeById(r.id)!;
    expect(started.timerStartedAt).not.toBeNull();

    (dbUpdateRecipe as jest.Mock).mockClear();
    useRecipeStore.getState().startCookTimer(r.id);
    expect(dbUpdateRecipe).not.toHaveBeenCalled();
  });

  it('pause banks the elapsed segment without touching the logged history', () => {
    const startedAt = new Date(Date.now() - 90_000).toISOString();
    const r = makeRecipe('Ragu', { timerStartedAt: startedAt });
    seed([r]);

    useRecipeStore.getState().pauseCookTimer(r.id);

    const paused = useRecipeStore.getState().recipeById(r.id)!;
    expect(paused.timerStartedAt).toBeNull();
    expect(paused.timerElapsedSeconds).toBeGreaterThanOrEqual(90);
    expect(paused.lastCookMinutes).toBeNull();
    expect(paused.cookTimeCount).toBe(0);
  });

  it('pause is a no-op when nothing is running', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    useRecipeStore.getState().pauseCookTimer(r.id);
    expect(dbUpdateRecipe).not.toHaveBeenCalled();
  });

  it('reset abandons the current segment unlogged', () => {
    const r = makeRecipe('Ragu', { timerStartedAt: new Date().toISOString(), timerElapsedSeconds: 60 });
    seed([r]);

    useRecipeStore.getState().resetCookTimer(r.id);

    const reset = useRecipeStore.getState().recipeById(r.id)!;
    expect(reset.timerStartedAt).toBeNull();
    expect(reset.timerElapsedSeconds).toBe(0);
    expect(reset.cookTimeCount).toBe(0);
  });

  it('stop banks and logs the session, and backfills a never-set estimate', () => {
    const startedAt = new Date(Date.now() - 18 * 60_000).toISOString();
    const r = makeRecipe('Ragu', { estimatedMinutes: null, timerStartedAt: startedAt });
    seed([r]);

    useRecipeStore.getState().stopCookTimer(r.id);

    const stopped = useRecipeStore.getState().recipeById(r.id)!;
    expect(stopped.timerStartedAt).toBeNull();
    expect(stopped.timerElapsedSeconds).toBe(0);
    expect(stopped.lastCookMinutes).toBe(18);
    expect(stopped.cookTimeCount).toBe(1);
    expect(stopped.totalCookMinutes).toBe(18);
    expect(stopped.estimatedMinutes).toBe(18);
  });

  it('stop never overwrites a typed estimate, and logs banked time from an earlier pause', () => {
    const r = makeRecipe('Ragu', { estimatedMinutes: 25, timerElapsedSeconds: 20 * 60, cookTimeCount: 1, totalCookMinutes: 22 });
    seed([r]);

    useRecipeStore.getState().stopCookTimer(r.id);

    const stopped = useRecipeStore.getState().recipeById(r.id)!;
    expect(stopped.estimatedMinutes).toBe(25);
    expect(stopped.lastCookMinutes).toBe(20);
    expect(stopped.cookTimeCount).toBe(2);
    expect(stopped.totalCookMinutes).toBe(42);
  });

  it('stop is a no-op with nothing running and nothing banked', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    useRecipeStore.getState().stopCookTimer(r.id);
    expect(dbUpdateRecipe).not.toHaveBeenCalled();
  });
});

describe('logManualCookTime', () => {
  it('logs a typed time without touching the timer, and backfills a never-set estimate', () => {
    const r = makeRecipe('Ragu', { estimatedMinutes: null });
    seed([r]);

    useRecipeStore.getState().logManualCookTime(r.id, 22);

    const logged = useRecipeStore.getState().recipeById(r.id)!;
    expect(logged.lastCookMinutes).toBe(22);
    expect(logged.cookTimeCount).toBe(1);
    expect(logged.totalCookMinutes).toBe(22);
    expect(logged.estimatedMinutes).toBe(22);
    expect(logged.timerStartedAt).toBeNull();
  });

  it('never overwrites a typed estimate', () => {
    const r = makeRecipe('Ragu', { estimatedMinutes: 25 });
    seed([r]);

    useRecipeStore.getState().logManualCookTime(r.id, 30);

    expect(useRecipeStore.getState().recipeById(r.id)!.estimatedMinutes).toBe(25);
  });

  it('ignores a zero or negative entry', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    useRecipeStore.getState().logManualCookTime(r.id, 0);
    expect(dbUpdateRecipe).not.toHaveBeenCalled();
  });
});

describe('setPrepMinutes', () => {
  it('sets, rounds and floors at 1 minute, and clears with null', () => {
    const r = makeRecipe('Ragu');
    seed([r]);

    useRecipeStore.getState().setPrepMinutes(r.id, 9.6);
    expect(useRecipeStore.getState().recipeById(r.id)!.prepMinutes).toBe(10);

    useRecipeStore.getState().setPrepMinutes(r.id, 0.2);
    expect(useRecipeStore.getState().recipeById(r.id)!.prepMinutes).toBe(1);

    useRecipeStore.getState().setPrepMinutes(r.id, null);
    expect(useRecipeStore.getState().recipeById(r.id)!.prepMinutes).toBeNull();
  });
});

describe('setSourceType / setSourcePage', () => {
  it('sets a source type independent of the page', () => {
    const r = makeRecipe('Ragu');
    seed([r]);

    useRecipeStore.getState().setSourceType(r.id, 'website');
    expect(useRecipeStore.getState().recipeById(r.id)!.sourceType).toBe('website');
  });

  it('clears the page the moment the type stops being a cookbook', () => {
    const r = makeRecipe('Ragu', { sourceType: 'cookbook', sourcePage: '142' });
    seed([r]);

    useRecipeStore.getState().setSourceType(r.id, 'website');
    const updated = useRecipeStore.getState().recipeById(r.id)!;
    expect(updated.sourceType).toBe('website');
    expect(updated.sourcePage).toBeNull();
  });

  it('keeps the page when the type stays cookbook', () => {
    const r = makeRecipe('Ragu', { sourceType: 'cookbook', sourcePage: '142' });
    seed([r]);

    useRecipeStore.getState().setSourceType(r.id, 'cookbook');
    expect(useRecipeStore.getState().recipeById(r.id)!.sourcePage).toBe('142');
  });

  it('trims and clears the page', () => {
    const r = makeRecipe('Ragu', { sourceType: 'cookbook' });
    seed([r]);

    useRecipeStore.getState().setSourcePage(r.id, '  142  ');
    expect(useRecipeStore.getState().recipeById(r.id)!.sourcePage).toBe('142');

    useRecipeStore.getState().setSourcePage(r.id, '');
    expect(useRecipeStore.getState().recipeById(r.id)!.sourcePage).toBeNull();
  });
});

describe('prep timer', () => {
  it('starts only when nothing is already running', () => {
    const r = makeRecipe('Ragu');
    seed([r]);

    useRecipeStore.getState().startPrepTimer(r.id);
    const started = useRecipeStore.getState().recipeById(r.id)!;
    expect(started.prepTimerStartedAt).not.toBeNull();

    (dbUpdateRecipe as jest.Mock).mockClear();
    useRecipeStore.getState().startPrepTimer(r.id);
    expect(dbUpdateRecipe).not.toHaveBeenCalled();
  });

  it('pause banks the elapsed segment without touching the logged history', () => {
    const startedAt = new Date(Date.now() - 90_000).toISOString();
    const r = makeRecipe('Ragu', { prepTimerStartedAt: startedAt });
    seed([r]);

    useRecipeStore.getState().pausePrepTimer(r.id);

    const paused = useRecipeStore.getState().recipeById(r.id)!;
    expect(paused.prepTimerStartedAt).toBeNull();
    expect(paused.prepTimerElapsedSeconds).toBeGreaterThanOrEqual(90);
    expect(paused.lastPrepMinutes).toBeNull();
    expect(paused.prepTimeCount).toBe(0);
  });

  it('reset abandons the current segment unlogged', () => {
    const r = makeRecipe('Ragu', { prepTimerStartedAt: new Date().toISOString(), prepTimerElapsedSeconds: 60 });
    seed([r]);

    useRecipeStore.getState().resetPrepTimer(r.id);

    const reset = useRecipeStore.getState().recipeById(r.id)!;
    expect(reset.prepTimerStartedAt).toBeNull();
    expect(reset.prepTimerElapsedSeconds).toBe(0);
    expect(reset.prepTimeCount).toBe(0);
  });

  it('stop banks and logs the session, and backfills a never-set prep estimate', () => {
    const startedAt = new Date(Date.now() - 8 * 60_000).toISOString();
    const r = makeRecipe('Ragu', { prepMinutes: null, prepTimerStartedAt: startedAt });
    seed([r]);

    useRecipeStore.getState().stopPrepTimer(r.id);

    const stopped = useRecipeStore.getState().recipeById(r.id)!;
    expect(stopped.prepTimerStartedAt).toBeNull();
    expect(stopped.prepTimerElapsedSeconds).toBe(0);
    expect(stopped.lastPrepMinutes).toBe(8);
    expect(stopped.prepTimeCount).toBe(1);
    expect(stopped.totalPrepMinutes).toBe(8);
    expect(stopped.prepMinutes).toBe(8);
  });

  it('stop never overwrites a typed prep estimate, and is independent of the cook timer', () => {
    const r = makeRecipe('Ragu', {
      prepMinutes: 10,
      prepTimerElapsedSeconds: 12 * 60,
      prepTimeCount: 1,
      totalPrepMinutes: 9,
      estimatedMinutes: 25,
      timerStartedAt: new Date().toISOString(),
    });
    seed([r]);

    useRecipeStore.getState().stopPrepTimer(r.id);

    const stopped = useRecipeStore.getState().recipeById(r.id)!;
    expect(stopped.prepMinutes).toBe(10);
    expect(stopped.lastPrepMinutes).toBe(12);
    expect(stopped.prepTimeCount).toBe(2);
    // Untouched by stopping the prep timer — the cook timer is a separate run.
    expect(stopped.timerStartedAt).not.toBeNull();
    expect(stopped.estimatedMinutes).toBe(25);
  });

  it('stop is a no-op with nothing running and nothing banked', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    useRecipeStore.getState().stopPrepTimer(r.id);
    expect(dbUpdateRecipe).not.toHaveBeenCalled();
  });
});

describe('logManualPrepTime', () => {
  it('logs a typed time without touching the timer, and backfills a never-set prep estimate', () => {
    const r = makeRecipe('Ragu', { prepMinutes: null });
    seed([r]);

    useRecipeStore.getState().logManualPrepTime(r.id, 6);

    const logged = useRecipeStore.getState().recipeById(r.id)!;
    expect(logged.lastPrepMinutes).toBe(6);
    expect(logged.prepTimeCount).toBe(1);
    expect(logged.totalPrepMinutes).toBe(6);
    expect(logged.prepMinutes).toBe(6);
    expect(logged.prepTimerStartedAt).toBeNull();
  });

  it('never overwrites a typed prep estimate', () => {
    const r = makeRecipe('Ragu', { prepMinutes: 10 });
    seed([r]);

    useRecipeStore.getState().logManualPrepTime(r.id, 15);

    expect(useRecipeStore.getState().recipeById(r.id)!.prepMinutes).toBe(10);
  });

  it('ignores a zero or negative entry', () => {
    const r = makeRecipe('Ragu');
    seed([r]);
    useRecipeStore.getState().logManualPrepTime(r.id, -1);
    expect(dbUpdateRecipe).not.toHaveBeenCalled();
  });
});

// ============================================================================
// Cookbooks
// ============================================================================

describe('cookbooks', () => {
  it('finds a book already on the shelf rather than making a second', () => {
    const first = useRecipeStore.getState().ensureCookbook('Plenty', 'Yotam Ottolenghi')!;
    const again = useRecipeStore.getState().ensureCookbook(' plenty ', 'Yotam Ottolenghi')!;

    expect(again.id).toBe(first.id);
    expect(useRecipeStore.getState().cookbooks).toHaveLength(1);
    expect(useRecipeStore.getState().ensureCookbook('   ')).toBeNull();
  });

  it('lets two same-named recipes share a book after a merge, rather than failing it', () => {
    // Names are unique per book at add and rename only; a merge of two books
    // that each had one is allowed to leave both, since nothing below the
    // store refuses it and failing the merge would strand the loser.
    const a = makeRecipe('Lentil soup', { nameKey: 'lentil soup' });
    const b = makeRecipe('Lentil soup', { nameKey: 'lentil soup' });
    seed([a, b]);
    const six = useRecipeStore.getState().linkNewCookbook(a.id, 'Six Seasons')!;
    const copy = useRecipeStore.getState().linkNewCookbook(b.id, 'Six seasons!', 'Joshua McFadden')!;

    expect(useRecipeStore.getState().mergeCookbooks(six.id, copy.id)).toBe(true);
    expect(useRecipeStore.getState().recipes.filter(r => r.cookbookId === six.id)).toHaveLength(2);
  });

  it('creates a book and mirrors it onto the recipe', () => {
    const cake = makeRecipe('Carrot cake');
    seed([cake]);

    const book = useRecipeStore.getState().linkNewCookbook(cake.id, 'Sweet', 'Yotam Ottolenghi');

    expect(book).toBeTruthy();
    const saved = useRecipeStore.getState().recipeById(cake.id)!;
    expect(saved.cookbookId).toBe(book!.id);
    // The mirror is what keeps every existing reader on plain strings.
    expect(saved.source).toBe('Sweet');
    expect(saved.author).toBe('Yotam Ottolenghi');
    expect(saved.sourceType).toBe('cookbook');
  });

  it('finds the book already on the shelf rather than adding a second one', () => {
    const cake = makeRecipe('Carrot cake');
    const shortbread = makeRecipe('Shortbread');
    seed([cake, shortbread]);

    const first = useRecipeStore.getState().linkNewCookbook(cake.id, 'Sweet', 'Yotam Ottolenghi');
    const second = useRecipeStore.getState().linkNewCookbook(shortbread.id, ' sweet ', 'Yotam Ottolenghi');

    expect(second!.id).toBe(first!.id);
    expect(useRecipeStore.getState().cookbooks).toHaveLength(1);
  });

  it('holds two different books that share a title', () => {
    const a = makeRecipe('A');
    const b = makeRecipe('B');
    seed([a, b]);

    const clark = useRecipeStore.getState().linkNewCookbook(a.id, 'Dinner', 'Melissa Clark');
    const sodha = useRecipeStore.getState().linkNewCookbook(b.id, 'Dinner', 'Meera Sodha');

    expect(sodha!.id).not.toBe(clark!.id);
    expect(useRecipeStore.getState().cookbooks).toHaveLength(2);
  });

  it('refuses a book with no title', () => {
    const cake = makeRecipe('Carrot cake');
    seed([cake]);
    expect(useRecipeStore.getState().linkNewCookbook(cake.id, '   ')).toBeNull();
    expect(useRecipeStore.getState().cookbooks).toHaveLength(0);
  });

  it('renames the book everywhere at once — the whole point of the row', () => {
    const cake = makeRecipe('Carrot cake');
    const shortbread = makeRecipe('Shortbread');
    seed([cake, shortbread]);
    const book = useRecipeStore.getState().linkNewCookbook(cake.id, 'Sweet', null)!;
    useRecipeStore.getState().linkNewCookbook(shortbread.id, 'Sweet', null);

    expect(useRecipeStore.getState().renameCookbook(book.id, 'Sweet', 'Yotam Ottolenghi')).toBe(true);

    const store = useRecipeStore.getState();
    expect(store.recipeById(cake.id)!.author).toBe('Yotam Ottolenghi');
    expect(store.recipeById(shortbread.id)!.author).toBe('Yotam Ottolenghi');
  });

  it('refuses a rename that collides with another book on the shelf', () => {
    const a = makeRecipe('A');
    const b = makeRecipe('B');
    seed([a, b]);
    const clark = useRecipeStore.getState().linkNewCookbook(a.id, 'Dinner', 'Melissa Clark')!;
    useRecipeStore.getState().linkNewCookbook(b.id, 'Sweet', 'Yotam Ottolenghi');

    expect(useRecipeStore.getState().renameCookbook(clark.id, 'Sweet', 'Yotam Ottolenghi')).toBe(false);
    expect(useRecipeStore.getState().recipeById(a.id)!.source).toBe('Dinner');
  });

  it('keeps the attribution when the book is deleted', () => {
    const cake = makeRecipe('Carrot cake');
    seed([cake]);
    const book = useRecipeStore.getState().linkNewCookbook(cake.id, 'Sweet', 'Yotam Ottolenghi')!;

    useRecipeStore.getState().deleteCookbook(book.id);

    const saved = useRecipeStore.getState().recipeById(cake.id)!;
    expect(saved.cookbookId).toBeNull();
    // Losing the book must not lose the fact that the recipe came from it.
    expect(saved.source).toBe('Sweet');
    expect(saved.author).toBe('Yotam Ottolenghi');
  });

  it('merges: repoints every recipe onto the survivor and drops the loser', () => {
    const clarkRecipe = makeRecipe('Chocolate cake');
    const sodhaRecipe = makeRecipe('Chocolate cake, take two');
    seed([clarkRecipe, sodhaRecipe]);
    const clark = useRecipeStore.getState().linkNewCookbook(clarkRecipe.id, 'Dinner', 'Melissa Clark')!;
    const sodha = useRecipeStore.getState().linkNewCookbook(sodhaRecipe.id, 'Dinner', 'Meera Sodha')!;

    expect(useRecipeStore.getState().mergeCookbooks(clark.id, sodha.id)).toBe(true);

    const store = useRecipeStore.getState();
    expect(store.cookbooks).toHaveLength(1);
    expect(store.cookbooks[0].id).toBe(clark.id);
    // The loser's recipe now mirrors the survivor, not what it used to say.
    const saved = store.recipeById(sodhaRecipe.id)!;
    expect(saved.cookbookId).toBe(clark.id);
    expect(saved.author).toBe('Melissa Clark');
    expect(store.recipeById(clarkRecipe.id)!.cookbookId).toBe(clark.id);
  });

  it('refuses to merge a book into itself', () => {
    const cake = makeRecipe('Carrot cake');
    seed([cake]);
    const book = useRecipeStore.getState().linkNewCookbook(cake.id, 'Sweet', null)!;

    expect(useRecipeStore.getState().mergeCookbooks(book.id, book.id)).toBe(false);
    expect(useRecipeStore.getState().cookbooks).toHaveLength(1);
  });

  it('shrugs at a merge naming a book that does not exist', () => {
    const cake = makeRecipe('Carrot cake');
    seed([cake]);
    const book = useRecipeStore.getState().linkNewCookbook(cake.id, 'Sweet', null)!;

    expect(useRecipeStore.getState().mergeCookbooks(book.id, 'missing')).toBe(false);
    expect(useRecipeStore.getState().mergeCookbooks('missing', book.id)).toBe(false);
  });

  it('unlinks when an attribution is genuinely retyped over the book', () => {
    const cake = makeRecipe('Carrot cake');
    seed([cake]);
    useRecipeStore.getState().linkNewCookbook(cake.id, 'Sweet', 'Yotam Ottolenghi');

    useRecipeStore.getState().setSource(cake.id, 'Dining In');

    const saved = useRecipeStore.getState().recipeById(cake.id)!;
    expect(saved.cookbookId).toBeNull();
    expect(saved.source).toBe('Dining In');
  });

  it('keeps the link when a setter rewrites the value it already had', () => {
    // RecipeEditor.save() fires every source setter whether or not the user
    // touched them, so a no-op rewrite must not quietly break the link.
    const cake = makeRecipe('Carrot cake');
    seed([cake]);
    const book = useRecipeStore.getState().linkNewCookbook(cake.id, 'Sweet', 'Yotam Ottolenghi')!;

    useRecipeStore.getState().setSource(cake.id, 'Sweet');
    useRecipeStore.getState().setAuthor(cake.id, 'Yotam Ottolenghi');
    useRecipeStore.getState().setSourceType(cake.id, 'cookbook');

    expect(useRecipeStore.getState().recipeById(cake.id)!.cookbookId).toBe(book.id);
  });

  it('unlinks when the recipe stops being from a cookbook at all', () => {
    const cake = makeRecipe('Carrot cake');
    seed([cake]);
    useRecipeStore.getState().linkNewCookbook(cake.id, 'Sweet', 'Yotam Ottolenghi');

    useRecipeStore.getState().setSourceType(cake.id, 'website');

    expect(useRecipeStore.getState().recipeById(cake.id)!.cookbookId).toBeNull();
  });

  it('clears the page when a recipe moves to a different book (#2921)', () => {
    // Page 42 of Plenty is not page 42 of Jerusalem.
    const salad = makeRecipe('Salad');
    const hummus = makeRecipe('Hummus');
    seed([salad, hummus]);
    useRecipeStore.getState().linkNewCookbook(salad.id, 'Plenty', 'Yotam Ottolenghi');
    useRecipeStore.getState().setSourcePage(salad.id, '42');
    const jerusalem = useRecipeStore.getState().linkNewCookbook(hummus.id, 'Jerusalem', 'Yotam Ottolenghi')!;

    useRecipeStore.getState().linkCookbook(salad.id, jerusalem.id);

    const saved = useRecipeStore.getState().recipeById(salad.id)!;
    expect(saved.cookbookId).toBe(jerusalem.id);
    expect(saved.sourcePage).toBeNull();
  });

  it('clears the page when a find-or-create link moves the recipe too', () => {
    const salad = makeRecipe('Salad');
    seed([salad]);
    useRecipeStore.getState().linkNewCookbook(salad.id, 'Plenty', 'Yotam Ottolenghi');
    useRecipeStore.getState().setSourcePage(salad.id, '42');

    useRecipeStore.getState().linkNewCookbook(salad.id, 'Jerusalem', 'Yotam Ottolenghi');

    expect(useRecipeStore.getState().recipeById(salad.id)!.sourcePage).toBeNull();
  });

  it('keeps the page on a link that stays in the same book, and through a rename or merge', () => {
    const salad = makeRecipe('Salad');
    const soup = makeRecipe('Soup');
    seed([salad, soup]);
    const plenty = useRecipeStore.getState().linkNewCookbook(salad.id, 'Plenty', 'Yotam Ottolenghi')!;
    useRecipeStore.getState().setSourcePage(salad.id, '42');
    const copy = useRecipeStore.getState().linkNewCookbook(soup.id, 'Plenty', null)!;
    useRecipeStore.getState().setSourcePage(soup.id, '7');

    // What RecipeEditor does on every save.
    useRecipeStore.getState().linkNewCookbook(salad.id, 'Plenty', 'Yotam Ottolenghi');
    useRecipeStore.getState().linkCookbook(salad.id, plenty.id);
    expect(useRecipeStore.getState().recipeById(salad.id)!.sourcePage).toBe('42');

    useRecipeStore.getState().renameCookbook(plenty.id, 'Plenty More', 'Yotam Ottolenghi');
    expect(useRecipeStore.getState().recipeById(salad.id)!.sourcePage).toBe('42');

    // "These are the same book", so its pages are still its pages.
    useRecipeStore.getState().mergeCookbooks(plenty.id, copy.id);
    expect(useRecipeStore.getState().recipeById(soup.id)!.sourcePage).toBe('7');
  });

  it('keeps a page read off a photo when the book is named afterwards', () => {
    const salsa = makeRecipe('Salsa verde');
    seed([salsa]);
    useRecipeStore.getState().setSourceType(salsa.id, 'cookbook');
    useRecipeStore.getState().setSourcePage(salsa.id, '45');

    useRecipeStore.getState().linkNewCookbook(salsa.id, 'Plenty', 'Yotam Ottolenghi');

    expect(useRecipeStore.getState().recipeById(salsa.id)!.sourcePage).toBe('45');
  });

  it('shrugs at a link naming a book that is gone', () => {
    seed([makeRecipe('Carrot cake')]);
    expect(useRecipeStore.getState().cookbookById('missing')).toBeUndefined();
    expect(useRecipeStore.getState().cookbookById(null)).toBeUndefined();
  });
});

describe('setSourcePage', () => {
  const cases: [string, string | null][] = [
    ['p. 142', '142'],
    ['p.142', '142'],
    ['p 142', '142'],
    ['page 142', '142'],
    ['Pages 112-115', '112-115'],
    ['pp. 112-115', '112-115'],
    ['142', '142'],
    // Free text otherwise — some books print roman numerals, and "p" must not
    // be chewed off the front of a word that merely starts with one.
    ['xii', 'xii'],
    ['pie chart', 'pie chart'],
    ['  ', null],
  ];

  it.each(cases)('stores %p as %p', (typed, expected) => {
    const cake = makeRecipe('Carrot cake');
    seed([cake]);
    useRecipeStore.getState().setSourcePage(cake.id, typed);
    // Every reader prefixes "p." itself, so storing one renders "p. p. 142".
    expect(useRecipeStore.getState().recipeById(cake.id)!.sourcePage).toBe(expected);
  });
});

describe('component placement', () => {
  // Dinner with two ingredients and the mash linked, the state right before a
  // drag lands the mash between them.
  const seedDinner = () => {
    const dinner = makeRecipe('Dinner');
    const mash = makeRecipe('Mash');
    const rub = makeRecipe('Rub');
    seed([dinner, mash, rub]);
    const steak = useRecipeStore.getState().addIngredient(dinner.id, 'Steak')!;
    const salt = useRecipeStore.getState().addIngredient(dinner.id, 'Salt')!;
    useRecipeStore.getState().addComponent(dinner.id, mash.id);
    useRecipeStore.getState().addComponent(dinner.id, rub.id);
    const links = useRecipeStore.getState().recipeById(dinner.id)!.components;
    return { dinner, steak, salt, mashLink: links[0], rubLink: links[1] };
  };
  const placeOf = (recipeId: string, linkId: string) =>
    useRecipeStore.getState().recipeById(recipeId)!.components.find(c => c.id === linkId)!.placement;

  it('writes the order, the sections and the placements in one save', () => {
    const { dinner, steak, salt, mashLink, rubLink } = seedDinner();
    (dbUpdateRecipe as jest.Mock).mockClear();

    useRecipeStore.getState().reorderIngredients(
      dinner.id,
      [steak.id, salt.id],
      new Map([[steak.id, null], [salt.id, 'Sides'], [rubLink.id, null], [mashLink.id, 'Sides']]),
      {
        order: [rubLink.id, mashLink.id],
        placements: new Map([
          [rubLink.id, { before: salt.id, section: null }],
          [mashLink.id, { before: null, section: 'Sides' }],
        ]),
      },
    );

    expect(dbUpdateRecipe).toHaveBeenCalledTimes(1);
    const saved = useRecipeStore.getState().recipeById(dinner.id)!;
    expect(saved.components.map(c => c.id)).toEqual([rubLink.id, mashLink.id]);
    expect(placeOf(dinner.id, rubLink.id)).toEqual({ before: salt.id, section: null });
    expect(placeOf(dinner.id, mashLink.id)).toEqual({ before: null, section: 'Sides' });
  });

  it('leaves the components alone when the caller sends none', () => {
    const { dinner, steak, salt, mashLink } = seedDinner();
    useRecipeStore.getState().reorderIngredients(dinner.id, [salt.id, steak.id], new Map());
    expect(placeOf(dinner.id, mashLink.id)).toBeUndefined();
  });

  it('places a component in a choice group like any other, and the array follows the drop', () => {
    const { dinner, steak, salt, mashLink, rubLink } = seedDinner();
    useRecipeStore.getState().setComponentChoiceGroup(dinner.id, mashLink.id, 'Side');

    useRecipeStore.getState().reorderIngredients(dinner.id, [steak.id, salt.id], new Map(), {
      order: [rubLink.id, mashLink.id],
      placements: new Map([
        [rubLink.id, { before: steak.id, section: null }],
        [mashLink.id, { before: salt.id, section: null }],
      ]),
    });

    const links = useRecipeStore.getState().recipeById(dinner.id)!.components;
    expect(links.map(c => c.id)).toEqual([rubLink.id, mashLink.id]);
    expect(links[1]).toMatchObject({ choiceGroup: 'Side', placement: { before: salt.id, section: null } });
  });

  it('keeps a placement when the link joins or leaves a choice group', () => {
    const { dinner, salt, mashLink } = seedDinner();
    useRecipeStore.getState().reorderIngredients(dinner.id, [salt.id], new Map(), {
      order: [mashLink.id],
      placements: new Map([[mashLink.id, { before: salt.id, section: 'Sides' }]]),
    });

    useRecipeStore.getState().setComponentChoiceGroup(dinner.id, mashLink.id, 'Side');
    expect(placeOf(dinner.id, mashLink.id)).toEqual({ before: salt.id, section: 'Sides' });

    useRecipeStore.getState().setComponentChoiceGroup(dinner.id, mashLink.id, null);
    expect(placeOf(dinner.id, mashLink.id)).toEqual({ before: salt.id, section: 'Sides' });
  });

  it('moves a part to the next line when the line under it is removed, one or many', () => {
    const { dinner, steak, salt, mashLink, rubLink } = seedDinner();
    useRecipeStore.getState().reorderIngredients(dinner.id, [steak.id, salt.id], new Map(), {
      order: [mashLink.id, rubLink.id],
      placements: new Map([
        [mashLink.id, { before: steak.id, section: null }],
        [rubLink.id, { before: salt.id, section: null }],
      ]),
    });

    useRecipeStore.getState().removeIngredient(dinner.id, steak.id);
    expect(placeOf(dinner.id, mashLink.id)?.before).toBe(salt.id);

    useRecipeStore.getState().bulkRemoveIngredients(dinner.id, [salt.id]);
    expect(placeOf(dinner.id, mashLink.id)?.before).toBeNull();
    expect(placeOf(dinner.id, rubLink.id)?.before).toBeNull();
  });

  it('retires a declared empty heading once a component is placed under it', () => {
    const { dinner, salt, mashLink } = seedDinner();
    useRecipeStore.getState().addEmptySection(dinner.id, 'Sides');
    expect(useRecipeStore.getState().recipeById(dinner.id)!.emptySections).toEqual(['Sides']);

    useRecipeStore.getState().reorderIngredients(dinner.id, [salt.id], new Map(), {
      order: [mashLink.id],
      placements: new Map([[mashLink.id, { before: null, section: 'Sides' }]]),
    });

    expect(useRecipeStore.getState().recipeById(dinner.id)!.emptySections).toEqual([]);
  });

  it('refuses to declare a heading a placed component already sits under', () => {
    const { dinner, salt, mashLink } = seedDinner();
    useRecipeStore.getState().reorderIngredients(dinner.id, [salt.id], new Map(), {
      order: [mashLink.id],
      placements: new Map([[mashLink.id, { before: null, section: 'Sides' }]]),
    });

    expect(useRecipeStore.getState().addEmptySection(dinner.id, 'Sides')).toBe(false);
  });
});
