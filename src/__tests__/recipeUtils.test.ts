import {
  parseRecipeIngredients,
  normalizeIngredient,
  makeIngredient,
  splitPrep,
  ingredientsFromText,
  splitImportedAlternatives,
  mergeIngredients,
  duplicateIngredientIn,
  blockedIngredientNote,
  alreadyInRecipeNote,
  blockedReviewRows,
  remapIngredientKeyIn,
  recipeFacts,
  recipeRowFacts,
  cleanRecipeName,
  recipeByName,
  sharedRecipeNameKeys,
  recipeInBook,
  recipeNameKey,
  rankRecipes,
  parsePrepTasks,
  normalizePrepTask,
  parseSteps,
  normalizeStep,
  resolvePrepTaskDraft,
  prepTaskDraftsForMeal,
  prepOfferMessage,
  describeCookHistory,
  describeLastCooked,
  applyMeasuredCookTime,
  applyMeasuredPrepTime,
  avgCookMinutes,
  avgPrepMinutes,
  cookTimeFacts,
  prepTimeFacts,
  describeAttribution,
  totalMinutes,
  distinctRecipeValues,
  filterRecipeSuggestions,
  sortRecipesForDisplay,
  sortRecipesBy,
  groupRecipesByMealType,
  flattenRecipeMealTypeSections,
  recipeListItemKey,
  recipeSectionKey,
  resolveRecipeMealTypeDrop,
  rankRecipeSuggestions,
  scoreRecipeAgainstCatalog,
  suggestRecipesForEmptyNight,
  countLikelyInPantry,
  countLikelyInPantryByRecipe,
  samePantryCatalog,
  pantryCoverageForRecipe,
  pantryCoverageFacts,
  formatServingsRange,
  parseServingsRange,
  looksLikeBareUrl,
  recipeHasMethod,
  recipeHasPrepTasks,
  recipeHasAttribution,
  defaultChoiceGroupLabel,
} from '../utils/recipeUtils';
import { splitIngredientAnd } from '../utils/recipeUtils';
import type { GroceryItem, ItemSubLink, Recipe, RecipeBlank, RecipeComponent, RecipeIngredient, RecipePrepTask } from '../types';
import { RECIPE_INGREDIENT_QUANTITY_MAX_LENGTH, RECIPE_STEP_NOTE_MAX_LENGTH } from '../types';

/** A local wall-clock time as the ISO instant the app stores, so the suite reads the same in any zone. */
const localIso = (local: string) => new Date(local).toISOString();

// recipeUtils now reaches mealPlanGroceries.ts (for countLikelyInPantry) and,
// through it, mealPlan.ts → dateUtils.ts → the settings store — which
// nothing here needs. Same mock as mealPlanGroceries.test.ts.
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => ({ dayResetTime: '00:00' }) },
}));

let seq = 0;
function ing(name: string, overrides: Partial<RecipeIngredient> = {}): RecipeIngredient {
  return {
    id: `ing-${++seq}`,
    name,
    nameKey: name.toLowerCase(),
    quantity: '',
    aisle: null,
    prep: null,
    purpose: null,
    section: null,
    choiceGroup: null,
    ...overrides,
  };
}

function component(recipeId: string, name: string, choiceGroup: string | null = null): RecipeComponent {
  return { id: `c-${++seq}`, recipeId, name, choiceGroup };
}

function recipe(name: string, overrides: Partial<Recipe> = {}): Recipe {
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
    createdAt: localIso('2026-01-01T00:00'),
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

describe('parseRecipeIngredients', () => {
  it('reads a stored array', () => {
    const stored = JSON.stringify([
      { id: 'a', name: 'Garlic', nameKey: 'garlic', quantity: '1 bulb', aisle: 'Produce', prep: 'peeled' },
    ]);
    expect(parseRecipeIngredients(stored)).toEqual([
      { id: 'a', name: 'Garlic', nameKey: 'garlic', quantity: '1 bulb', aisle: 'Produce', prep: 'peeled', purpose: null, section: null, choiceGroup: null },
    ]);
  });

  it('defaults the later fields to null for a blob written before they existed', () => {
    const stored = JSON.stringify([{ id: 'a', name: 'Garlic', nameKey: 'garlic', quantity: '1 bulb', aisle: 'Produce' }]);
    expect(parseRecipeIngredients(stored)).toEqual([
      { id: 'a', name: 'Garlic', nameKey: 'garlic', quantity: '1 bulb', aisle: 'Produce', prep: null, purpose: null, section: null, choiceGroup: null },
    ]);
  });

  it('keeps a line’s standing-swap opt-out, and writes the key only when it is set', () => {
    // normalizeIngredient rebuilds the row field by field, so a field it
    // doesn't name is a field that silently stops persisting.
    const optedOut = JSON.parse(JSON.stringify(parseRecipeIngredients(JSON.stringify([
      { id: 'a', name: 'Butter', nameKey: 'butter', quantity: '1 cup', noSwap: true },
    ]))));
    expect(optedOut[0].noSwap).toBe(true);

    // Off for nearly every line in the app, so it isn't stored as `false` on
    // all of them.
    const plain = parseRecipeIngredients(JSON.stringify([
      { id: 'a', name: 'Butter', nameKey: 'butter', quantity: '1 cup' },
    ]));
    expect('noSwap' in plain[0]).toBe(false);
  });

  it('keeps a line’s optional flag, and writes the key only when it is set', () => {
    // Same reasoning as noSwap above: normalizeIngredient rebuilds field by
    // field, and most lines are needed rather than a garnish.
    const optional = JSON.parse(JSON.stringify(parseRecipeIngredients(JSON.stringify([
      { id: 'a', name: 'Mint sprigs', nameKey: 'mint sprigs', quantity: '', optional: true },
    ]))));
    expect(optional[0].optional).toBe(true);

    const plain = parseRecipeIngredients(JSON.stringify([
      { id: 'a', name: 'Mint sprigs', nameKey: 'mint sprigs', quantity: '' },
    ]));
    expect('optional' in plain[0]).toBe(false);
  });

  it('keeps a line’s excludeFromNutrition flag, and writes the key only when it is set', () => {
    // This flag used to be missing from normalizeIngredient's rebuild
    // entirely, so it was silently dropped on every reload — same failure
    // mode noSwap/optional guard against above.
    const excluded = JSON.parse(JSON.stringify(parseRecipeIngredients(JSON.stringify([
      { id: 'a', name: 'Mint sprigs', nameKey: 'mint sprigs', quantity: '', excludeFromNutrition: true },
    ]))));
    expect(excluded[0].excludeFromNutrition).toBe(true);

    const plain = parseRecipeIngredients(JSON.stringify([
      { id: 'a', name: 'Mint sprigs', nameKey: 'mint sprigs', quantity: '' },
    ]));
    expect('excludeFromNutrition' in plain[0]).toBe(false);
  });

  it('keeps cookedInPan when it is true or false, and writes the key only when it is answered', () => {
    // The one tri-state field: `false` is an answer that beats a guess of true,
    // so dropping it on reload would quietly flip the line back.
    const parsed = parseRecipeIngredients(JSON.stringify([
      { id: 'a', name: 'Olive oil', nameKey: 'olive oil', quantity: '', cookedInPan: false },
      { id: 'b', name: 'Olive oil', nameKey: 'olive oil', quantity: '', cookedInPan: true },
      { id: 'c', name: 'Olive oil', nameKey: 'olive oil', quantity: '' },
    ]));
    expect(parsed[0].cookedInPan).toBe(false);
    expect(parsed[1].cookedInPan).toBe(true);
    expect('cookedInPan' in parsed[2]).toBe(false);
  });

  it('keeps a line’s excludeFromShoppingList flag, and writes the key only when it is set', () => {
    // Same rebuild-field-by-field reasoning as noSwap/optional above — a
    // staple like water at a stated amount, not something to shop for.
    const excluded = JSON.parse(JSON.stringify(parseRecipeIngredients(JSON.stringify([
      { id: 'a', name: 'Water', nameKey: 'water', quantity: '3/4 cup', excludeFromShoppingList: true },
    ]))));
    expect(excluded[0].excludeFromShoppingList).toBe(true);

    const plain = parseRecipeIngredients(JSON.stringify([
      { id: 'a', name: 'Water', nameKey: 'water', quantity: '3/4 cup' },
    ]));
    expect('excludeFromShoppingList' in plain[0]).toBe(false);
  });

  it('keeps a permanently dismissed catalog/split suggestion, and writes the key only when it is set', () => {
    // Same rebuild-field-by-field reasoning as noSwap/optional above — a
    // dismissal that stopped surviving a reload of the recipe is the bug
    // this field exists to fix (#2246).
    const dismissed = JSON.parse(JSON.stringify(parseRecipeIngredients(JSON.stringify([
      {
        id: 'a', name: 'Avocados', nameKey: 'avocados', quantity: '2',
        dismissedCatalogSuggestion: 'Avocado oil', dismissedSplitSuggestion: 'Avocados',
      },
    ]))));
    expect(dismissed[0].dismissedCatalogSuggestion).toBe('Avocado oil');
    expect(dismissed[0].dismissedSplitSuggestion).toBe('Avocados');

    const plain = parseRecipeIngredients(JSON.stringify([
      { id: 'a', name: 'Avocados', nameKey: 'avocados', quantity: '2' },
    ]));
    expect('dismissedCatalogSuggestion' in plain[0]).toBe(false);
    expect('dismissedSplitSuggestion' in plain[0]).toBe(false);
  });

  it('reads a stored purpose clause', () => {
    const stored = JSON.stringify([
      { id: 'a', name: 'Limes', nameKey: 'limes', quantity: '3', aisle: 'Produce', prep: null, purpose: 'margaritas' },
    ]);
    expect(parseRecipeIngredients(stored)).toEqual([
      { id: 'a', name: 'Limes', nameKey: 'limes', quantity: '3', aisle: 'Produce', prep: null, purpose: 'margaritas', section: null, choiceGroup: null },
    ]);
  });

  it('reads a stored section label', () => {
    const stored = JSON.stringify([
      { id: 'a', name: 'Flour', nameKey: 'flour', quantity: '2 cups', aisle: null, prep: null, section: 'For the cake' },
    ]);
    expect(parseRecipeIngredients(stored)).toEqual([
      { id: 'a', name: 'Flour', nameKey: 'flour', quantity: '2 cups', aisle: null, prep: null, purpose: null, section: 'For the cake', choiceGroup: null },
    ]);
  });

  it('returns empty for null, corrupt JSON, and a non-array', () => {
    expect(parseRecipeIngredients(null)).toEqual([]);
    expect(parseRecipeIngredients('{not json')).toEqual([]);
    expect(parseRecipeIngredients('{"a":1}')).toEqual([]);
  });

  it('drops rows with no usable name rather than rendering blanks forever', () => {
    const stored = JSON.stringify([{ name: '  ' }, { name: 'Onions' }, null, 7]);
    expect(parseRecipeIngredients(stored).map(i => i.name)).toEqual(['Onions']);
  });

  it('recomputes the key from the name, so a stale stored key can not survive', () => {
    const stored = JSON.stringify([{ id: 'a', name: 'Tomatoes', nameKey: 'wrong', quantity: '', aisle: null }]);
    expect(parseRecipeIngredients(stored)[0].nameKey).toBe('tomatoes');
  });
});

describe('normalizeIngredient', () => {
  it('fills in a missing id and quantity', () => {
    const result = normalizeIngredient({ name: 'Parsley' })!;
    expect(result.id).toBeTruthy();
    expect(result.quantity).toBe('');
    expect(result.aisle).toBeNull();
    expect(result.prep).toBeNull();
    expect(result.section).toBeNull();
  });

  it('treats an empty aisle string as no opinion', () => {
    expect(normalizeIngredient({ name: 'Salt', aisle: '' })!.aisle).toBeNull();
  });

  it('treats an empty or blank prep string as no opinion', () => {
    expect(normalizeIngredient({ name: 'Salt', prep: '' })!.prep).toBeNull();
    expect(normalizeIngredient({ name: 'Salt', prep: '   ' })!.prep).toBeNull();
  });

  it('keeps a stored prep clause', () => {
    expect(normalizeIngredient({ name: 'Garlic', prep: 'minced' })!.prep).toBe('minced');
  });

  it('treats an empty or blank purpose string as no opinion', () => {
    expect(normalizeIngredient({ name: 'Salt', purpose: '' })!.purpose).toBeNull();
    expect(normalizeIngredient({ name: 'Salt', purpose: '   ' })!.purpose).toBeNull();
  });

  it('keeps a stored purpose clause', () => {
    expect(normalizeIngredient({ name: 'Limes', purpose: 'margaritas' })!.purpose).toBe('margaritas');
  });

  it('treats an empty or blank section string as ungrouped', () => {
    expect(normalizeIngredient({ name: 'Salt', section: '' })!.section).toBeNull();
    expect(normalizeIngredient({ name: 'Salt', section: '   ' })!.section).toBeNull();
  });

  it('keeps a stored section label', () => {
    expect(normalizeIngredient({ name: 'Flour', section: 'For the cake' })!.section).toBe('For the cake');
  });

  it('trims a section label to RECIPE_SECTION_MAX_LENGTH', () => {
    const long = 'x'.repeat(100);
    expect(normalizeIngredient({ name: 'Flour', section: long })!.section).toHaveLength(40);
  });

  it('keeps a quantity carrying a parenthetical source count on every read, not just the one an import stored it with', () => {
    // Every stored ingredient is re-run through normalizeIngredient
    // (parseRecipeIngredients), so a quantity clamped to the tighter grocery
    // cap here would re-truncate an already-saved recipe on every load, not
    // just at import time (#recipe-import-units-cutoff).
    const quantity = '1 packet (1/4 ounce, 7 g)';
    expect(normalizeIngredient({ name: 'Active dry yeast', quantity })!.quantity).toBe(quantity);
  });

  it('still clamps a quantity to RECIPE_INGREDIENT_QUANTITY_MAX_LENGTH', () => {
    const long = 'x'.repeat(RECIPE_INGREDIENT_QUANTITY_MAX_LENGTH + 20);
    expect(normalizeIngredient({ name: 'Flour', quantity: long })!.quantity)
      .toHaveLength(RECIPE_INGREDIENT_QUANTITY_MAX_LENGTH);
  });

  it('splits a "such as" clause out of a raw name — an AI extraction or a scraped page never split it itself', () => {
    const result = normalizeIngredient({ name: 'neutral oil, such as avocado oil' })!;
    expect(result.name).toBe('neutral oil');
    expect(result.example).toBe('avocado oil');
    expect(result.nameKey).toBe('neutral oil');
  });

  it('splits a "such as" clause an extraction folded into prep instead', () => {
    const result = normalizeIngredient({ name: 'neutral oil', prep: 'such as avocado oil' })!;
    expect(result.name).toBe('neutral oil');
    expect(result.example).toBe('avocado oil');
    expect(result.prep).toBeNull();
  });

  it('leaves example undefined when there is no such clause', () => {
    expect(normalizeIngredient({ name: 'Garlic' })!.example).toBeUndefined();
  });

  it('keeps a stored example rather than reparsing the (already clean) name', () => {
    const result = normalizeIngredient({ name: 'neutral oil', example: 'avocado oil' })!;
    expect(result.name).toBe('neutral oil');
    expect(result.example).toBe('avocado oil');
  });

  it('is idempotent — normalizing an already-split ingredient a second time changes nothing', () => {
    const once = normalizeIngredient({ name: 'neutral oil, such as avocado oil' })!;
    const twice = normalizeIngredient(once)!;
    expect(twice.name).toBe('neutral oil');
    expect(twice.example).toBe('avocado oil');
  });
});

describe('splitPrep', () => {
  it('splits a trailing comma clause into prep', () => {
    expect(splitPrep('garlic, peeled and sliced')).toEqual({
      name: 'garlic',
      prep: 'peeled and sliced',
    });
    expect(splitPrep('black beans, drained and rinsed')).toEqual({
      name: 'black beans',
      prep: 'drained and rinsed',
    });
  });

  it('keeps everything after the first comma together as one prep clause', () => {
    expect(splitPrep('chicken breast, boneless, skinless')).toEqual({
      name: 'chicken breast',
      prep: 'boneless, skinless',
    });
  });

  it('leaves a name with no comma untouched', () => {
    expect(splitPrep('garlic')).toEqual({ name: 'garlic', prep: null });
  });

  it('does not strip a leading prep word in general — that case is a guess, not a convention match', () => {
    expect(splitPrep('sliced almonds')).toEqual({ name: 'sliced almonds', prep: null });
    expect(splitPrep('ground cumin')).toEqual({ name: 'ground cumin', prep: null });
  });

  it('does strip a leading prep word from the small curated whitelist', () => {
    expect(splitPrep('grated cheddar')).toEqual({ name: 'cheddar', prep: 'grated' });
  });

  it('refuses to empty the name out — a comma right at the start is not a split point', () => {
    expect(splitPrep(', peeled and sliced')).toEqual({ name: ', peeled and sliced', prep: null });
  });
});

describe('makeIngredient', () => {
  it('splits the quantity out so the name stays a clean key', () => {
    const result = makeIngredient('2 lb chicken thighs')!;
    expect(result.name).toBe('chicken thighs');
    expect(result.quantity).toBe('2 lb');
    expect(result.nameKey).toBe('chicken thighs');
  });

  // The ingredient was "boneless", keyed onto nothing in the catalog, so the
  // pantry never saw that the chicken thighs were already in the house.
  it('keeps the product as the name when boneless, skinless leads the line', () => {
    const result = makeIngredient('2 pounds boneless, skinless chicken thighs')!;
    expect(result.name).toBe('chicken thighs');
    expect(result.nameKey).toBe('chicken thighs');
    expect(result.quantity).toBe('2 pounds');
    expect(result.prep).toBe('boneless, skinless');
  });

  it('handles a bare count and a trailing x', () => {
    expect(makeIngredient('3 avocados')!.quantity).toBe('3');
    expect(makeIngredient('eggs x12')!.quantity).toBe('x12');
  });

  it('leaves the aisle to add time rather than baking in a guess', () => {
    // The lexicon knows bananas are Produce, but asserting it here would
    // outrank the user's own filing for ever after.
    expect(makeIngredient('bananas')!.aisle).toBeNull();
  });

  it('leaves a one-line add ungrouped', () => {
    expect(makeIngredient('bananas')!.section).toBeNull();
  });

  it('splits prep out of the name after the quantity is peeled off', () => {
    const result = makeIngredient('5 cloves garlic, peeled and sliced')!;
    expect(result.name).toBe('garlic');
    expect(result.quantity).toBe('5 cloves');
    expect(result.prep).toBe('peeled and sliced');
    expect(result.nameKey).toBe('garlic');
  });

  it('captures a sized container as the quantity, leaving a clean catalog name', () => {
    const result = makeIngredient('2 14 oz cans black beans, drained and rinsed')!;
    expect(result.name).toBe('black beans');
    expect(result.quantity).toBe('2 14 oz cans');
    expect(result.prep).toBe('drained and rinsed');
    expect(result.nameKey).toBe('black beans');
  });

  it('splits a trailing parenthetical left after the quantity into prep', () => {
    const result = makeIngredient('8 oz tempeh (steamed 10 min)')!;
    expect(result.name).toBe('tempeh');
    expect(result.quantity).toBe('8 oz');
    expect(result.prep).toBe('steamed 10 min');
  });

  it('leaves prep null when there is no comma clause', () => {
    expect(makeIngredient('2 lb chicken thighs')!.prep).toBeNull();
  });

  it('splits a trailing "for" purpose clause out of the name', () => {
    const result = makeIngredient('Limes for margaritas')!;
    expect(result.name).toBe('Limes');
    expect(result.purpose).toBe('margaritas');
    expect(result.nameKey).toBe('limes');
  });

  it('splits purpose after the quantity is peeled off', () => {
    const result = makeIngredient('2 cups flour for gideong')!;
    expect(result.name).toBe('flour');
    expect(result.quantity).toBe('2 cups');
    expect(result.purpose).toBe('gideong');
  });

  it('does not split a purpose clause out of a comma-based prep clause', () => {
    const result = makeIngredient('cheese, plus more for topping')!;
    expect(result.name).toBe('cheese');
    expect(result.prep).toBe('plus more for topping');
    expect(result.purpose).toBeNull();
  });

  it('leaves purpose null when there is no "for" clause', () => {
    expect(makeIngredient('2 lb chicken thighs')!.purpose).toBeNull();
  });

  it('returns null for a line that parses to nothing', () => {
    expect(makeIngredient('   ')).toBeNull();
  });

  it('splits a "such as" clause into example, out of the comma clause splitPrep already took', () => {
    const result = makeIngredient('6 tbsp neutral oil, such as avocado oil')!;
    expect(result.name).toBe('neutral oil');
    expect(result.quantity).toBe('6 tbsp');
    expect(result.example).toBe('avocado oil');
    expect(result.prep).toBeNull();
    expect(result.nameKey).toBe('neutral oil');
  });

  it('splits an "e.g." clause the same way', () => {
    expect(makeIngredient('hard cheese, e.g. parmesan')!.example).toBe('parmesan');
  });

  it('splits a "such as" clause with no comma at all', () => {
    const result = makeIngredient('neutral oil such as avocado oil')!;
    expect(result.name).toBe('neutral oil');
    expect(result.example).toBe('avocado oil');
  });

  it('leaves example undefined when there is no such clause', () => {
    expect(makeIngredient('2 lb chicken thighs')!.example).toBeUndefined();
  });

  it('does not read an ordinary comma-prep clause as an example', () => {
    const result = makeIngredient('garlic, peeled and sliced')!;
    expect(result.prep).toBe('peeled and sliced');
    expect(result.example).toBeUndefined();
  });
});

describe('ingredientsFromText', () => {
  it('turns a pasted list into ingredients, bullets and all', () => {
    const result = ingredientsFromText([
      '- 2 lb chicken thighs',
      '* 1 bunch parsley',
      '3. 3 cloves garlic',
    ].join('\n'));

    expect(result.map(i => i.name)).toEqual(['chicken thighs', 'parsley', 'garlic']);
    expect(result.map(i => i.quantity)).toEqual(['2 lb', '1 bunch', '3 cloves']);
  });

  it('dedupes within the paste on the catalog key', () => {
    const result = ingredientsFromText('Salt\n1 tsp salt\nPepper');
    expect(result.map(i => i.name)).toEqual(['Salt', 'Pepper']);
  });

  it('skips blank lines', () => {
    expect(ingredientsFromText('Milk\n\n\nEggs')).toHaveLength(2);
  });

  it('keeps a second use of an ingredient that says what it is for (#2917)', () => {
    // "flour for gideong" is a second use, not the dough's flour typed again.
    const result = ingredientsFromText('2 cups flour\nflour for gideong\n3 cloves garlic, minced\n2 cloves garlic, sliced');
    expect(result.map(i => [i.name, i.quantity, i.prep, i.purpose])).toEqual([
      ['flour', '2 cups', null, null],
      ['flour', '', null, 'gideong'],
      ['garlic', '3 cloves', 'minced', null],
      ['garlic', '2 cloves', 'sliced', null],
    ]);
  });
});

describe('mergeIngredients', () => {
  it('appends what is new', () => {
    const result = mergeIngredients([ing('Garlic')], [ing('Onions')]);
    expect(result.map(i => i.name)).toEqual(['Garlic', 'Onions']);
  });

  it('keeps the existing row on a collision, quantity and all', () => {
    // The existing one may carry a quantity or aisle the user set by hand;
    // replacing it is the quiet overwrite addByName refuses to do.
    const existing = ing('Garlic', { quantity: '1 bulb', aisle: 'Produce' });
    const result = mergeIngredients([existing], [ing('garlic', { quantity: '3 cloves' })]);

    expect(result).toHaveLength(1);
    expect(result[0].quantity).toBe('1 bulb');
    expect(result[0].aisle).toBe('Produce');
  });

  it('dedupes within the incoming batch too', () => {
    const result = mergeIngredients([], [ing('Salt'), ing('salt')]);
    expect(result).toHaveLength(1);
  });

  it('keeps the same ingredient under two headings as two rows (#2917)', () => {
    // Carnitas: garlic in the marinade and again in the sauce. Keyed on the
    // name alone, the sauce's garlic vanished and the shop bought 3 cloves.
    const marinade = ing('garlic', { quantity: '3 cloves', section: 'For the marinade' });
    const sauce = ing('garlic', { quantity: '2 cloves', section: 'For the sauce' });

    const imported = mergeIngredients([], [marinade, sauce]);
    expect(imported.map(i => [i.section, i.quantity])).toEqual([
      ['For the marinade', '3 cloves'],
      ['For the sauce', '2 cloves'],
    ]);
    // And typed by hand onto a recipe that already has the marinade's.
    expect(mergeIngredients([marinade], [sauce])).toHaveLength(2);
  });

  it('keeps the same ingredient with a different prep or purpose as two rows', () => {
    const minced = ing('garlic', { prep: 'minced' });
    expect(mergeIngredients([minced], [ing('garlic', { prep: 'sliced' })])).toHaveLength(2);
    expect(mergeIngredients([ing('flour')], [ing('flour', { purpose: 'for gideong' })])).toHaveLength(2);
    // Prep and purpose are notes, so case alone doesn't make a second use.
    expect(mergeIngredients([minced], [ing('Garlic', { nameKey: 'garlic', prep: 'Minced ' })])).toHaveLength(1);
  });

  it('still treats one heading, one prep and a new amount as the same line', () => {
    // A correction is as likely as a second use, and the existing row's amount
    // may have been set by hand. The add field names the blocking row instead.
    const existing = ing('garlic', { quantity: '3 cloves', section: 'For the sauce' });
    const again = ing('garlic', { quantity: '2 cloves', section: 'For the sauce' });
    expect(mergeIngredients([existing], [again])).toHaveLength(1);
  });
});

describe('duplicateIngredientIn', () => {
  it('names the row that would block an add, and nothing when it would go in', () => {
    const marinade = ing('garlic', { quantity: '3 cloves', section: 'For the marinade' });
    const onion = ing('onion');

    expect(duplicateIngredientIn([onion, marinade], ing('garlic', { section: 'For the marinade' }))).toBe(marinade);
    expect(duplicateIngredientIn([onion, marinade], ing('garlic', { section: 'For the sauce' }))).toBeNull();
  });
});

describe('blockedIngredientNote', () => {
  it('names the one row a refused line collided with, and where it sits', () => {
    const marinade = ing('garlic', { quantity: '3 cloves', section: 'For the marinade' });
    expect(blockedIngredientNote([marinade], 0))
      .toBe('Already in this recipe under For the marinade: 3 cloves garlic. Edit that line to change it.');
    expect(blockedIngredientNote([ing('salt')], 0))
      .toBe('Already in this recipe: salt. Edit that line to change it.');
  });

  it('lists what a paste skipped', () => {
    const rows = [ing('garlic', { quantity: '3 cloves' }), ing('olive oil')];
    expect(blockedIngredientNote(rows, 4)).toBe('Skipped 2 lines already in this recipe: 3 cloves garlic, olive oil.');
    expect(blockedIngredientNote([rows[1]], 4)).toBe('Skipped 1 line already in this recipe: olive oil.');
  });

  it('says nothing when nothing was blocked', () => {
    expect(blockedIngredientNote([], 0)).toBeNull();
  });
});

describe('alreadyInRecipeNote', () => {
  it('is the single-row wording the add field uses', () => {
    const marinade = ing('garlic', { quantity: '3 cloves', section: 'For the marinade' });
    expect(alreadyInRecipeNote(marinade)).toBe(blockedIngredientNote([marinade], 0));
    expect(alreadyInRecipeNote(ing('salt'))).toBe('Already in this recipe: salt. Edit that line to change it.');
  });
});

describe('blockedReviewRows', () => {
  it('names a second line under the same heading, with the first as its blocker', () => {
    const first = ing('olive oil', { quantity: '3 tbsp' });
    const second = ing('olive oil', { quantity: '2 tbsp' });
    const blocked = blockedReviewRows([first, ing('garlic'), second]);
    expect([...blocked.keys()]).toEqual([2]);
    expect(blocked.get(2)).toBe(first);
    expect(alreadyInRecipeNote(blocked.get(2)!))
      .toBe('Already in this recipe: 3 tbsp olive oil. Edit that line to change it.');
  });

  it('names exactly the rows mergeIngredients drops', () => {
    const rows = [
      ing('olive oil', { quantity: '3 tbsp' }),
      ing('olive oil', { quantity: '2 tbsp' }),
      ing('olive oil', { quantity: '1 tbsp', section: 'For the dressing' }),
      ing('garlic', { prep: 'minced' }),
      ing('garlic', { prep: 'sliced' }),
      ing('Garlic', { prep: 'Minced' }),
    ];
    const blocked = blockedReviewRows(rows);
    const kept = mergeIngredients([], rows);
    expect(rows.filter((_, i) => !blocked.has(i))).toEqual(kept);
    expect([...blocked.keys()]).toEqual([1, 5]);
  });

  it('leaves out a row that isn\'t going in, so unticking the first frees the second', () => {
    const first = ing('olive oil', { quantity: '3 tbsp' });
    const second = ing('olive oil', { quantity: '2 tbsp' });
    expect(blockedReviewRows([first, second]).size).toBe(1);
    expect(blockedReviewRows([null, second]).size).toBe(0);
  });

  it('checks against the rows a recipe already has', () => {
    const had = ing('garlic', { quantity: '3 cloves', section: 'For the marinade' });
    const blocked = blockedReviewRows([ing('garlic', { section: 'For the marinade' })], [had]);
    expect(blocked.get(0)).toBe(had);
  });
});

describe('a repointed ingredient key surviving a reload', () => {
  const stored = (r: RecipeIngredient) => JSON.parse(JSON.stringify(r)) as unknown;

  it('keeps the key a catalog rename repointed the line to, while the label is unchanged', () => {
    const r = recipe('Ragu', { ingredients: [ing('Tomatos', { nameKey: 'tomatos' })] });
    const [remapped] = remapIngredientKeyIn([r], 'tomatos', 'tomatoes');
    const reloaded = normalizeIngredient(stored(remapped.ingredients[0]))!;
    expect(reloaded.name).toBe('Tomatos');
    expect(reloaded.nameKey).toBe('tomatoes');
    expect(reloaded.catalogKey).toBe('tomatoes');
    // And again on the load after that.
    expect(normalizeIngredient(stored(reloaded))!.nameKey).toBe('tomatoes');
  });

  it('drops it once an edit has moved the key off it, so a renamed label follows its own name', () => {
    const edited = { ...ing('Plum tomatoes', { nameKey: 'plum tomatoes' }), catalogKey: 'tomatoes' };
    const reloaded = normalizeIngredient(stored(edited))!;
    expect(reloaded.nameKey).toBe('plum tomatoes');
    expect(reloaded.catalogKey).toBeUndefined();
  });

  it('ignores a stored key that merely disagrees with the label, as a blob from an older build can', () => {
    const reloaded = normalizeIngredient({ id: 'x', name: 'Onions', nameKey: 'stale', quantity: '' })!;
    expect(reloaded.nameKey).toBe('onions');
    expect(reloaded.catalogKey).toBeUndefined();
  });

  it('records no catalogKey when the repoint lands on the key the label already has', () => {
    const reloaded = normalizeIngredient({ id: 'x', name: 'Onions', nameKey: 'onions', catalogKey: 'onions', quantity: '' })!;
    expect(reloaded.catalogKey).toBeUndefined();
  });
});

describe('remapIngredientKeyIn', () => {
  it('returns only the recipes that actually changed', () => {
    const hit = recipe('Ragu', { ingredients: [ing('Tomatos', { nameKey: 'tomatos' }), ing('Onions')] });
    const miss = recipe('Soup', { ingredients: [ing('Carrots')] });

    const changed = remapIngredientKeyIn([hit, miss], 'tomatos', 'tomatoes');

    expect(changed).toHaveLength(1);
    expect(changed[0].id).toBe(hit.id);
    expect(changed[0].ingredients.map(i => i.nameKey)).toEqual(['tomatoes', 'onions']);
  });

  it('leaves the ingredient label alone — only the bridge moves', () => {
    const r = recipe('Ragu', { ingredients: [ing('Tomatos', { nameKey: 'tomatos' })] });
    expect(remapIngredientKeyIn([r], 'tomatos', 'tomatoes')[0].ingredients[0].name).toBe('Tomatos');
  });

  it('does not mutate the input', () => {
    const r = recipe('Ragu', { ingredients: [ing('Tomatos', { nameKey: 'tomatos' })] });
    remapIngredientKeyIn([r], 'tomatos', 'tomatoes');
    expect(r.ingredients[0].nameKey).toBe('tomatos');
  });

  it('returns nothing for a no-op remap or an empty key', () => {
    const r = recipe('Ragu', { ingredients: [ing('Onions')] });
    expect(remapIngredientKeyIn([r], 'onions', 'onions')).toEqual([]);
    expect(remapIngredientKeyIn([r], '', 'onions')).toEqual([]);
    expect(remapIngredientKeyIn([r], 'onions', '')).toEqual([]);
  });
});

describe('normalizePrepTask', () => {
  it('fills in a missing id and defaults', () => {
    const t = normalizePrepTask({ title: 'Defrost the chicken' })!;
    expect(t.id).toBeTruthy();
    expect(t.title).toBe('Defrost the chicken');
    expect(t.offsetDays).toBe(0);
    expect(t.reminderOffsetMinutes).toBeNull();
  });

  it('returns null for a row with no usable title', () => {
    expect(normalizePrepTask({ title: '  ' })).toBeNull();
    expect(normalizePrepTask({})).toBeNull();
    expect(normalizePrepTask(null)).toBeNull();
    expect(normalizePrepTask('not an object')).toBeNull();
  });

  it('rounds a fractional offset rather than storing it', () => {
    const t = normalizePrepTask({ title: 'Marinate', offsetDays: -1.6, reminderOffsetMinutes: 29.4 })!;
    expect(t.offsetDays).toBe(-2);
    expect(t.reminderOffsetMinutes).toBe(29);
  });

  it('keeps a stored id and reminder rather than regenerating them', () => {
    const t = normalizePrepTask({ id: 'p1', title: 'Marinate', offsetDays: -1, reminderOffsetMinutes: 30 })!;
    expect(t.id).toBe('p1');
    expect(t.reminderOffsetMinutes).toBe(30);
  });
});

describe('parsePrepTasks', () => {
  it('reads a stored array', () => {
    const stored = JSON.stringify([{ id: 'p1', title: 'Defrost', offsetDays: -2, reminderOffsetMinutes: null }]);
    expect(parsePrepTasks(stored)).toEqual([
      { id: 'p1', title: 'Defrost', offsetDays: -2, reminderOffsetMinutes: null },
    ]);
  });

  it('returns empty for null, corrupt JSON, a non-array, or a blob written before the column existed', () => {
    expect(parsePrepTasks(null)).toEqual([]);
    expect(parsePrepTasks('{not json')).toEqual([]);
    expect(parsePrepTasks('{"a":1}')).toEqual([]);
    expect(parsePrepTasks(undefined)).toEqual([]);
  });

  it('drops rows with no usable title rather than rendering blanks forever', () => {
    const stored = JSON.stringify([{ title: '  ' }, { title: 'Defrost' }, null, 7]);
    expect(parsePrepTasks(stored).map(t => t.title)).toEqual(['Defrost']);
  });
});

describe('normalizeStep', () => {
  it('fills in a missing id and trims the text', () => {
    const s = normalizeStep({ text: '  Preheat the oven to 400°F  ' })!;
    expect(s.id).toBeTruthy();
    expect(s.text).toBe('Preheat the oven to 400°F');
  });

  it('returns null for a row with no usable text', () => {
    expect(normalizeStep({ text: '  ' })).toBeNull();
    expect(normalizeStep({})).toBeNull();
    expect(normalizeStep(null)).toBeNull();
    expect(normalizeStep('not an object')).toBeNull();
  });

  it('keeps a stored id rather than regenerating it', () => {
    const s = normalizeStep({ id: 's1', text: 'Preheat the oven' })!;
    expect(s.id).toBe('s1');
  });

  it('keeps a hand-set timer length', () => {
    expect(normalizeStep({ id: 's1', text: 'Sear the chicken', timerSeconds: 240 })!.timerSeconds).toBe(240);
  });

  it('leaves the field off a step nobody set one on, so an old row round-trips unchanged', () => {
    expect(normalizeStep({ id: 's1', text: 'Preheat the oven' })).toEqual({ id: 's1', text: 'Preheat the oven' });
  });

  it('drops a stored length outside what a step timer can be, rather than repairing it', () => {
    expect(normalizeStep({ id: 's1', text: 'Sear', timerSeconds: 0 })!.timerSeconds).toBeUndefined();
    expect(normalizeStep({ id: 's1', text: 'Sear', timerSeconds: 48 * 3600 })!.timerSeconds).toBeUndefined();
    expect(normalizeStep({ id: 's1', text: 'Sear', timerSeconds: 'soon' })!.timerSeconds).toBeUndefined();
  });

  it('keeps a stored note, trimmed and capped', () => {
    expect(normalizeStep({ id: 's1', text: 'Sear', note: '  Four minutes a side.  ' })!.note)
      .toBe('Four minutes a side.');
    expect(normalizeStep({ id: 's1', text: 'Sear', note: 'x'.repeat(999) })!.note)
      .toHaveLength(RECIPE_STEP_NOTE_MAX_LENGTH);
  });

  it('leaves the note off a step that has none, and ignores a stored non-string', () => {
    expect(normalizeStep({ id: 's1', text: 'Sear', note: '   ' })).toEqual({ id: 's1', text: 'Sear' });
    expect(normalizeStep({ id: 's1', text: 'Sear', note: 7 })).toEqual({ id: 's1', text: 'Sear' });
  });

  it('keeps the options a step is tied to, trimmed and deduped', () => {
    expect(normalizeStep({ id: 's1', text: 'Sear', onlyWhen: [' a ', 'a', 'b'] })!.onlyWhen).toEqual(['a', 'b']);
  });

  it('leaves onlyWhen off a step that has none, and ignores a stored non-array or non-strings', () => {
    expect(normalizeStep({ id: 's1', text: 'Sear', onlyWhen: [] })).toEqual({ id: 's1', text: 'Sear' });
    expect(normalizeStep({ id: 's1', text: 'Sear', onlyWhen: 'a' })).toEqual({ id: 's1', text: 'Sear' });
    expect(normalizeStep({ id: 's1', text: 'Sear', onlyWhen: [3, null, '  '] })).toEqual({ id: 's1', text: 'Sear' });
  });
});

describe('parseSteps', () => {
  it('reads a stored array', () => {
    const stored = JSON.stringify([{ id: 's1', text: 'Preheat the oven' }]);
    expect(parseSteps(stored)).toEqual([{ id: 's1', text: 'Preheat the oven' }]);
  });

  it('returns empty for null, corrupt JSON, a non-array, or a blob written before the column existed', () => {
    expect(parseSteps(null)).toEqual([]);
    expect(parseSteps('{not json')).toEqual([]);
    expect(parseSteps('{"a":1}')).toEqual([]);
    expect(parseSteps(undefined)).toEqual([]);
  });

  it('drops rows with no usable text rather than rendering blanks forever', () => {
    const stored = JSON.stringify([{ text: '  ' }, { text: 'Preheat the oven' }, null, 7]);
    expect(parseSteps(stored).map(s => s.text)).toEqual(['Preheat the oven']);
  });
});

describe('resolvePrepTaskDraft', () => {
  function prepTask(overrides: Partial<RecipePrepTask> = {}): RecipePrepTask {
    return { id: 'p1', title: 'Defrost the chicken', offsetDays: -2, reminderOffsetMinutes: null, ...overrides };
  }

  it('resolves the due date relative to the meal date, noon-normalized', () => {
    const mealDate = new Date(2026, 7, 15); // a Saturday
    const { dueDate } = resolvePrepTaskDraft(prepTask({ offsetDays: -2 }), mealDate);
    const d = new Date(dueDate);
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(7);
    expect(d.getDate()).toBe(13);
    expect(d.getHours()).toBe(12);
  });

  it('offsetDays 0 is the day of the meal', () => {
    const mealDate = new Date(2026, 7, 15);
    const { dueDate } = resolvePrepTaskDraft(prepTask({ offsetDays: 0 }), mealDate);
    expect(new Date(dueDate).getDate()).toBe(15);
  });

  it('has no reminder when reminderOffsetMinutes is null', () => {
    const { reminderTime } = resolvePrepTaskDraft(prepTask({ reminderOffsetMinutes: null }), new Date(2026, 7, 15));
    expect(reminderTime).toBeNull();
  });

  it('the reminder is exactly N minutes before the resolved due date', () => {
    const mealDate = new Date(2026, 7, 15);
    const { dueDate, reminderTime } = resolvePrepTaskDraft(
      prepTask({ offsetDays: -1, reminderOffsetMinutes: 90 }),
      mealDate
    );
    expect(new Date(dueDate).getTime() - new Date(reminderTime!).getTime()).toBe(90 * 60_000);
  });
});

describe('prepTaskDraftsForMeal', () => {
  function prepTask(title: string, overrides: Partial<RecipePrepTask> = {}): RecipePrepTask {
    return { id: `p-${++seq}`, title, offsetDays: -1, reminderOffsetMinutes: null, ...overrides };
  }

  const mealDate = new Date(2026, 7, 15);

  it('is empty for a recipe with no prep steps', () => {
    const r = recipe('Toast');
    expect(prepTaskDraftsForMeal(r, new Map([[r.id, r]]), mealDate)).toEqual([]);
  });

  it('resolves each step against the meal date', () => {
    const r = recipe('Roast', {
      prepTasks: [prepTask('Defrost the beef', { offsetDays: -2 }), prepTask('Salt it', { offsetDays: 0 })],
    });
    const drafts = prepTaskDraftsForMeal(r, new Map([[r.id, r]]), mealDate);
    expect(drafts.map(d => d.title)).toEqual(['Defrost the beef', 'Salt it']);
    expect(new Date(drafts[0].dueDate).getDate()).toBe(13);
    expect(new Date(drafts[1].dueDate).getDate()).toBe(15);
    expect(drafts[0].reminderTime).toBeNull();
  });

  it("carries a reminder through from the step's offset", () => {
    const r = recipe('Roast', { prepTasks: [prepTask('Defrost', { reminderOffsetMinutes: 30 })] });
    const [draft] = prepTaskDraftsForMeal(r, new Map([[r.id, r]]), mealDate);
    expect(new Date(draft.dueDate).getTime() - new Date(draft.reminderTime!).getTime()).toBe(30 * 60_000);
  });

  it("includes a component's steps, anchored on the same meal date", () => {
    const mash = recipe('Mash', { prepTasks: [prepTask('Boil the potatoes', { offsetDays: -1 })] });
    const steak = recipe('Steak with mash', {
      prepTasks: [prepTask('Take the steak out', { offsetDays: 0 })],
      components: [component(mash.id, 'Mash')],
    });
    const drafts = prepTaskDraftsForMeal(steak, new Map([[steak.id, steak], [mash.id, mash]]), mealDate);
    expect(drafts.map(d => d.title)).toEqual(['Take the steak out', 'Boil the potatoes']);
    expect(new Date(drafts[1].dueDate).getDate()).toBe(14);
    expect(drafts.map(d => d.source)).toEqual([null, 'Mash']);
  });

  it("names the component in the offer's text", () => {
    const mash = recipe('Mash', { prepTasks: [prepTask('Boil the potatoes')] });
    const steak = recipe('Steak with mash', {
      prepTasks: [prepTask('Take the steak out')],
      components: [component(mash.id, 'Mash')],
    });
    const byId = new Map([[steak.id, steak], [mash.id, mash]]);
    expect(prepOfferMessage(steak.name, prepTaskDraftsForMeal(steak, byId, mealDate))).toBe(
      'Steak with mash has 2 prep steps:\n• Take the steak out\n• Boil the potatoes (for Mash)\n\nAdd them to your tasks?'
    );
    const onlyMash = recipe('Dinner', { components: [component(mash.id, 'Mash')] });
    expect(prepOfferMessage(onlyMash.name, prepTaskDraftsForMeal(onlyMash, new Map([[onlyMash.id, onlyMash], [mash.id, mash]]), mealDate))).toBe(
      'Dinner has 1 prep step: Boil the potatoes (for Mash). Add it to your tasks?'
    );
  });

  it('ignores a component whose recipe is gone', () => {
    const steak = recipe('Steak with mash', {
      prepTasks: [prepTask('Take the steak out')],
      components: [component('missing', 'Mash')],
    });
    const drafts = prepTaskDraftsForMeal(steak, new Map([[steak.id, steak]]), mealDate);
    expect(drafts.map(d => d.title)).toEqual(['Take the steak out']);
  });

  it('follows a meal’s own component pick, leaving out the unchosen side’s steps', () => {
    const mash = recipe('Mash', { prepTasks: [prepTask('Boil the potatoes', { offsetDays: -1 })] });
    const roast = recipe('Roast potatoes', { prepTasks: [prepTask('Heat the oven', { offsetDays: 0 })] });
    const steak = recipe('Steak dinner', {
      prepTasks: [prepTask('Take the steak out', { offsetDays: 0 })],
      components: [component(mash.id, 'Mash', 'Side'), component(roast.id, 'Roast potatoes', 'Side')],
    });
    const byId = new Map([[steak.id, steak], [mash.id, mash], [roast.id, roast]]);

    const onDefault = prepTaskDraftsForMeal(steak, byId, mealDate);
    expect(onDefault.map(d => d.title)).toEqual(['Take the steak out', 'Boil the potatoes']);

    const roastLinkId = steak.components[1].id;
    const onRoast = prepTaskDraftsForMeal(steak, byId, mealDate, { chosen: [roastLinkId] });
    expect(onRoast.map(d => d.title)).toEqual(['Take the steak out', 'Heat the oven']);
  });
});

describe('a name two recipes share', () => {
  const soup = recipe('Lentil soup', {
    mealType: 'dinner',
    source: 'Plenty',
    sourceType: 'cookbook',
    sourcePage: '112',
  });

  it('leads a row with the book, which an ordinary row leaves out', () => {
    expect(recipeRowFacts(soup, null, { sharedName: true })[0]).toBe('Plenty, p. 112');
    expect(recipeRowFacts(soup)).not.toContain('Plenty, p. 112');
  });

  it('is last on the recipe page', () => {
    const page = recipeFacts(soup);
    expect(page[0]).toBe('Dinner');
    expect(page[page.length - 1]).toBe('Plenty, p. 112');
  });

  it('finds the names more than one recipe has', () => {
    const keys = sharedRecipeNameKeys([
      { nameKey: 'lentil soup' }, { nameKey: 'ragu' }, { nameKey: 'lentil soup' },
    ]);
    expect([...keys]).toEqual(['lentil soup']);
  });
});

describe('recipeFacts', () => {
  it('counts ingredients and singularises one', () => {
    expect(recipeFacts(recipe('A', { ingredients: [ing('Salt')] }))).toEqual(['1 ingredient']);
    expect(recipeFacts(recipe('B', { ingredients: [ing('Salt'), ing('Pepper')] }))).toEqual(['2 ingredients']);
    expect(recipeFacts(recipe('C'))).toEqual(['0 ingredients']);
  });

  it('adds servings only when set', () => {
    expect(recipeFacts(recipe('D', { ingredients: [ing('Salt')], servings: 4 })))
      .toEqual(['1 ingredient', 'Serves 4']);
  });

  it('renders a servings range when servingsMax exceeds servings', () => {
    expect(recipeFacts(recipe('D2', { ingredients: [ing('Salt')], servings: 4, servingsMax: 6 })))
      .toEqual(['1 ingredient', 'Serves 4-6']);
  });

  it('falls back to a plain count when servingsMax does not exceed servings', () => {
    expect(recipeFacts(recipe('D3', { ingredients: [ing('Salt')], servings: 4, servingsMax: 4 })))
      .toEqual(['1 ingredient', 'Serves 4']);
    expect(recipeFacts(recipe('D4', { ingredients: [ing('Salt')], servings: 4, servingsMax: 2 })))
      .toEqual(['1 ingredient', 'Serves 4']);
  });

  it('adds yield only when set, after servings', () => {
    expect(recipeFacts(recipe('D5', { ingredients: [ing('Flour')], recipeYield: '3 cups' })))
      .toEqual(['1 ingredient', 'Makes 3 cups']);
    expect(recipeFacts(recipe('D6', {
      ingredients: [ing('Flour')],
      servings: 8,
      recipeYield: '2 loaves',
    }))).toEqual(['1 ingredient', 'Serves 8', 'Makes 2 loaves']);
  });

  it('adds the source name only when set, after servings', () => {
    expect(recipeFacts(recipe('E', { ingredients: [ing('Salt')], sourceName: 'NYT Cooking' })))
      .toEqual(['1 ingredient', 'NYT Cooking']);
    expect(recipeFacts(recipe('F', {
      ingredients: [ing('Salt')],
      servings: 4,
      sourceName: 'Bon Appétit',
    }))).toEqual(['1 ingredient', 'Serves 4', 'Bon Appétit']);
  });

  it('inserts the pantry count between the ingredient count and servings, singularising one', () => {
    const withServings = recipe('G', { ingredients: [ing('Salt'), ing('Pepper')], servings: 2 });
    expect(recipeFacts(withServings, { probablyHave: 1, viaSubstitute: 0 }))
      .toEqual(['2 ingredients', '1 likely in pantry', 'Serves 2']);
    expect(recipeFacts(withServings, { probablyHave: 6, viaSubstitute: 0 }))
      .toEqual(['2 ingredients', '6 likely in pantry', 'Serves 2']);
  });

  it('omits the pantry phrase for a null, undefined or all-zero count', () => {
    const r = recipe('H', { ingredients: [ing('Salt')] });
    expect(recipeFacts(r)).toEqual(['1 ingredient']);
    expect(recipeFacts(r, null)).toEqual(['1 ingredient']);
    expect(recipeFacts(r, { probablyHave: 0, viaSubstitute: 0 })).toEqual(['1 ingredient']);
  });

  // #1568 — reported as its own clause, never folded into "likely in pantry".
  it('adds the substitute clause independently of the direct pantry count', () => {
    const r = recipe('I', { ingredients: [ing('Salt'), ing('Pepper')] });
    expect(recipeFacts(r, { probablyHave: 6, viaSubstitute: 1 }))
      .toEqual(['2 ingredients', '6 likely in pantry', '1 with a substitute']);
    expect(recipeFacts(r, { probablyHave: 6, viaSubstitute: 2 }))
      .toEqual(['2 ingredients', '6 likely in pantry', '2 with a substitute']);
    // Even with nothing directly on hand, a substitute-only recipe still says so.
    expect(recipeFacts(r, { probablyHave: 0, viaSubstitute: 1 }))
      .toEqual(['2 ingredients', '1 with a substitute']);
  });

  it('adds the duration only when set, after servings and before attribution', () => {
    expect(recipeFacts(recipe('I', { ingredients: [ing('Salt')], estimatedMinutes: 25 })))
      .toEqual(['1 ingredient', 'Takes 25 min']);
    expect(recipeFacts(recipe('J', {
      ingredients: [ing('Salt')],
      servings: 4,
      estimatedMinutes: 90,
      sourceName: 'NYT Cooking',
    }))).toEqual(['1 ingredient', 'Serves 4 in 1 hr 30 min', 'NYT Cooking']);
  });

  it('adds prep + cook as one combined duration', () => {
    expect(recipeFacts(recipe('I2', { ingredients: [ing('Salt')], prepMinutes: 10, estimatedMinutes: 25 })))
      .toEqual(['1 ingredient', 'Takes 35 min']);
    expect(recipeFacts(recipe('I3', { ingredients: [ing('Salt')], prepMinutes: 10 })))
      .toEqual(['1 ingredient', 'Takes 10 min']);
  });

  it('leads with the meal type when set, ahead of the ingredient count', () => {
    expect(recipeFacts(recipe('I', { ingredients: [ing('Salt')], mealType: 'breakfast' })))
      .toEqual(['Breakfast', '1 ingredient']);
    expect(recipeFacts(recipe('J', {
      ingredients: [ing('Salt')],
      mealType: 'dessert',
      servings: 4,
    }))).toEqual(['Dessert', '1 ingredient', 'Serves 4']);
  });

  it('omits the meal type phrase when unset', () => {
    expect(recipeFacts(recipe('K', { ingredients: [ing('Salt')], mealType: null })))
      .toEqual(['1 ingredient']);
  });

  it('says a composed recipe has parts, right after its own ingredient count', () => {
    const composed = recipe('I', {
      ingredients: [ing('Steak')],
      components: [component('r-mash', 'Mash')],
      servings: 2,
    });
    expect(recipeFacts(composed)).toEqual(['1 ingredient', '1 component', 'Serves 2']);
    expect(recipeFacts(recipe('J', {
      components: [component('r-mash', 'Mash'), component('r-gravy', 'Gravy')],
    }))).toEqual(['0 ingredients', '2 components']);
  });

  it('says how many ingredients the components bring when given the library', () => {
    const mash = recipe('Mash', { id: 'r-mash', ingredients: [ing('Potato'), ing('Butter'), ing('Milk')] });
    const composed = recipe('I', {
      ingredients: [ing('Steak')],
      components: [component('r-mash', 'Mash')],
    });
    const byId = new Map([[mash.id, mash], [composed.id, composed]]);
    expect(recipeFacts(composed, null, { recipesById: byId }))
      .toEqual(['1 ingredient', '1 component with 3 ingredients']);
    // No library, no tail: a list row can't resolve the component.
    expect(recipeFacts(composed)).toEqual(['1 ingredient', '1 component']);
  });
});

describe('recipeRowFacts', () => {
  const salt2 = () => recipe('R', { ingredients: [ing('Salt'), ing('Pepper')] });

  it('shows the pantry fraction in place of the ingredient count', () => {
    expect(recipeRowFacts(salt2(), { probablyHave: 1, viaSubstitute: 0, total: 2 }))
      .toEqual(['1 of 2 likely in pantry']);
  });

  it('falls back to the plain count with no pantry match, never "0/n"', () => {
    expect(recipeRowFacts(salt2())).toEqual(['2 ingredients']);
    expect(recipeRowFacts(salt2(), null)).toEqual(['2 ingredients']);
    expect(recipeRowFacts(salt2(), { probablyHave: 0, viaSubstitute: 0, total: 2 })).toEqual(['2 ingredients']);
    expect(recipeRowFacts(recipe('One', { ingredients: [ing('Salt')] }))).toEqual(['1 ingredient']);
  });

  it('falls back to the plain count when the pantry count has no total', () => {
    expect(recipeRowFacts(salt2(), { probablyHave: 1, viaSubstitute: 0 })).toEqual(['2 ingredients']);
  });

  it('leaves out meal type and yield', () => {
    expect(recipeRowFacts(recipe('M', {
      ingredients: [ing('Salt')],
      mealType: 'breakfast',
      servings: 4,
      recipeYield: '3 cups',
    }))).toEqual(['Serves 4', '1 ingredient']);
  });

  it('says the time and leaves out the source', () => {
    expect(recipeRowFacts(recipe('T', {
      ingredients: [ing('Salt')],
      estimatedMinutes: 25,
      sourceName: 'NYT Cooking',
    }), { probablyHave: 1, viaSubstitute: 0, total: 1 })).toEqual(['Takes 25 min', '1 of 1 likely in pantry']);
  });

  it('never adds a substitute into the fraction', () => {
    expect(recipeRowFacts(salt2(), { probablyHave: 1, viaSubstitute: 1, total: 2 }))
      .toEqual(['1 of 2 likely in pantry']);
    expect(recipeRowFacts(salt2(), { probablyHave: 0, viaSubstitute: 2, total: 2 }))
      .toEqual(['2 ingredients']);
  });

  it('uses the components-inclusive total so a composed recipe cannot read 7/5', () => {
    const mash = recipe('Mash', { id: 'r-mash', ingredients: [ing('Potato'), ing('Butter'), ing('Milk')] });
    const composed = recipe('C', {
      ingredients: [ing('Steak')],
      components: [component('r-mash', 'Mash')],
    });
    const byId = new Map([[mash.id, mash], [composed.id, composed]]);
    expect(recipeRowFacts(composed, { probablyHave: 3, viaSubstitute: 0, total: 4 }, { recipesById: byId }))
      .toEqual(['3 of 4 likely in pantry', '1 component with 3 ingredients']);
  });

  it('leads with the source for a shared name', () => {
    const soup = recipe('Soup', { ingredients: [ing('Salt')], sourceName: 'Plenty' });
    expect(recipeRowFacts(soup, null, { sharedName: true })).toEqual(['Plenty', '1 ingredient']);
  });
});

describe('sortRecipesForDisplay', () => {
  it('puts loved recipes first, then sortOrder', () => {
    const a = recipe('A', { sortOrder: 2, vote: null });
    const b = recipe('B', { sortOrder: 1, vote: 'loved' });
    const c = recipe('C', { sortOrder: 0, vote: null });
    expect(sortRecipesForDisplay([a, b, c]).map(r => r.name)).toEqual(['B', 'C', 'A']);
  });

  it('ranks loved, then liked, then no opinion, then never-again last', () => {
    const loved = recipe('Loved', { vote: 'loved', sortOrder: 3 });
    const liked = recipe('Liked', { vote: 'liked', sortOrder: 2 });
    const noOpinion = recipe('No opinion', { vote: null, sortOrder: 1 });
    const never = recipe('Never', { vote: 'never', sortOrder: 0 });
    expect(sortRecipesForDisplay([never, noOpinion, liked, loved]).map(r => r.name))
      .toEqual(['Loved', 'Liked', 'No opinion', 'Never']);
  });

  it('does not mutate the input array', () => {
    const list = [recipe('A', { sortOrder: 1 }), recipe('B', { sortOrder: 0 })];
    const original = [...list];
    sortRecipesForDisplay(list);
    expect(list).toEqual(original);
  });
});

describe('sortRecipesBy', () => {
  it('defaults to sortRecipesForDisplay for "default"', () => {
    const a = recipe('A', { sortOrder: 1, vote: null });
    const b = recipe('B', { sortOrder: 0, vote: 'loved' });
    expect(sortRecipesBy([a, b], 'default').map(r => r.name)).toEqual(['B', 'A']);
  });

  it('sorts quickest first by prep plus cook time, with no time trailing', () => {
    const slow = recipe('Slow', { prepMinutes: 20, estimatedMinutes: 60 });
    const quick = recipe('Quick', { prepMinutes: 5, estimatedMinutes: 10 });
    const cookOnly = recipe('Cook only', { prepMinutes: null, estimatedMinutes: 30 });
    const unknown = recipe('Unknown', { prepMinutes: null, estimatedMinutes: null });
    expect(sortRecipesBy([unknown, slow, cookOnly, quick], 'quickest').map(r => r.name))
      .toEqual(['Quick', 'Cook only', 'Slow', 'Unknown']);
  });

  it('sorts by name A-Z, ignoring vote', () => {
    const a = recipe('Banana Bread', { vote: null });
    const b = recipe('Apple Pie', { vote: 'loved' });
    expect(sortRecipesBy([a, b], 'name').map(r => r.name)).toEqual(['Apple Pie', 'Banana Bread']);
  });

  it('sorts by most recently cooked, with never-cooked trailing', () => {
    const recent = recipe('Recent', { lastCookedAt: localIso('2026-08-01T00:00') });
    const older = recipe('Older', { lastCookedAt: localIso('2026-07-01T00:00') });
    const never = recipe('Never', { lastCookedAt: null });
    expect(sortRecipesBy([never, older, recent], 'cooked-recent').map(r => r.name))
      .toEqual(['Recent', 'Older', 'Never']);
  });

  it('sorts by oldest cooked, with never-cooked still trailing', () => {
    const recent = recipe('Recent', { lastCookedAt: localIso('2026-08-01T00:00') });
    const older = recipe('Older', { lastCookedAt: localIso('2026-07-01T00:00') });
    const never = recipe('Never', { lastCookedAt: null });
    expect(sortRecipesBy([never, recent, older], 'cooked-oldest').map(r => r.name))
      .toEqual(['Older', 'Recent', 'Never']);
  });

  it('sorts by ingredient count, ascending and descending', () => {
    const one = recipe('One', { ingredients: [ing('Salt')] });
    const three = recipe('Three', { ingredients: [ing('Salt'), ing('Pepper'), ing('Oil')] });
    expect(sortRecipesBy([three, one], 'ingredients-asc').map(r => r.name)).toEqual(['One', 'Three']);
    expect(sortRecipesBy([one, three], 'ingredients-desc').map(r => r.name)).toEqual(['Three', 'One']);
  });

  it('does not mutate the input array', () => {
    const list = [recipe('A', { sortOrder: 1 }), recipe('B', { sortOrder: 0 })];
    const original = [...list];
    sortRecipesBy(list, 'name');
    expect(list).toEqual(original);
  });
});

describe('groupRecipesByMealType', () => {
  it('groups into RECIPE_MEAL_TYPES order, dropping meal types with nothing in them', () => {
    const breakfast = recipe('Oatmeal', { mealType: 'breakfast', sortOrder: 0 });
    const dessert = recipe('Cake', { mealType: 'dessert', sortOrder: 0 });
    const dinner = recipe('Stew', { mealType: 'dinner', sortOrder: 0 });
    const sections = groupRecipesByMealType([dessert, breakfast, dinner]);
    expect(sections.map(s => s.title)).toEqual(['Breakfast', 'Dinner', 'Dessert']);
    expect(sections.map(s => s.data.map(r => r.name))).toEqual([['Oatmeal'], ['Stew'], ['Cake']]);
  });

  it('trails untagged recipes in their own section, after every tagged one', () => {
    const untagged = recipe('Mystery', { mealType: null, sortOrder: 0 });
    const lunch = recipe('Salad', { mealType: 'lunch', sortOrder: 0 });
    const sections = groupRecipesByMealType([untagged, lunch]);
    expect(sections.map(s => s.title)).toEqual(['Lunch', 'Untagged']);
    expect(sections[1].mealType).toBeNull();
    expect(sections[1].data.map(r => r.name)).toEqual(['Mystery']);
  });

  it('sorts each section loved-first by sortOrder, same as the flat list', () => {
    const a = recipe('A', { mealType: 'snack', sortOrder: 2, vote: null });
    const b = recipe('B', { mealType: 'snack', sortOrder: 1, vote: 'loved' });
    const sections = groupRecipesByMealType([a, b]);
    expect(sections[0].data.map(r => r.name)).toEqual(['B', 'A']);
  });

  it('returns no sections for an empty recipe list', () => {
    expect(groupRecipesByMealType([])).toEqual([]);
  });

  it('sorts each section with a caller-supplied comparator instead of the loved-first default', () => {
    const a = recipe('Banana', { mealType: 'snack' });
    const b = recipe('Apple', { mealType: 'snack' });
    const sections = groupRecipesByMealType([a, b], list => sortRecipesBy(list, 'name'));
    expect(sections[0].data.map(r => r.name)).toEqual(['Apple', 'Banana']);
  });
});

describe('flattenRecipeMealTypeSections / recipeListItemKey', () => {
  it('interleaves a header row before each section, keyed by mealType', () => {
    const oatmeal = recipe('Oatmeal', { mealType: 'breakfast', sortOrder: 0 });
    const salad = recipe('Salad', { mealType: 'lunch', sortOrder: 0 });
    const sections = groupRecipesByMealType([oatmeal, salad]);
    const items = flattenRecipeMealTypeSections(sections);
    expect(items.map(i => (i.type === 'header' ? `header:${i.title}` : `recipe:${i.recipe.name}`)))
      .toEqual(['header:Breakfast', 'recipe:Oatmeal', 'header:Lunch', 'recipe:Salad']);
    expect(items.map(recipeListItemKey)).toEqual(['h-breakfast', oatmeal.id, 'h-lunch', salad.id]);
  });

  it('keys the untagged header distinctly from a real mealType', () => {
    const mystery = recipe('Mystery', { mealType: null, sortOrder: 0 });
    const items = flattenRecipeMealTypeSections(groupRecipesByMealType([mystery]));
    expect(items[0]).toEqual({ type: 'header', mealType: null, title: 'Untagged' });
    expect(recipeListItemKey(items[0])).toBe('h-untagged');
  });
});

describe('resolveRecipeMealTypeDrop', () => {
  it('re-tags a recipe dropped under a different header', () => {
    const oatmeal = recipe('Oatmeal', { mealType: 'breakfast', sortOrder: 0 });
    const salad = recipe('Salad', { mealType: 'lunch', sortOrder: 0 });
    // Oatmeal dragged out of Breakfast and dropped into Lunch.
    const reordered = flattenRecipeMealTypeSections([
      { mealType: 'breakfast', title: 'Breakfast', data: [] },
      { mealType: 'lunch', title: 'Lunch', data: [salad, oatmeal] },
    ]);
    const { mealTypeUpdates, settled } = resolveRecipeMealTypeDrop(reordered);
    expect(mealTypeUpdates).toEqual([{ id: oatmeal.id, mealType: 'lunch' }]);
    // Breakfast had nothing left, so groupRecipesByMealType drops the section
    // entirely rather than settling on an empty header.
    expect(settled.map(i => (i.type === 'header' ? i.title : i.recipe.name)))
      .toEqual(['Lunch', 'Salad', 'Oatmeal']);
  });

  it('drops a recipe into Untagged when moved under the trailing null header', () => {
    const salad = recipe('Salad', { mealType: 'lunch', sortOrder: 0 });
    const reordered = flattenRecipeMealTypeSections([
      { mealType: null, title: 'Untagged', data: [salad] },
    ]);
    const { mealTypeUpdates } = resolveRecipeMealTypeDrop(reordered);
    expect(mealTypeUpdates).toEqual([{ id: salad.id, mealType: null }]);
  });

  it('reports no updates when the drop leaves every recipe under its own header', () => {
    const oatmeal = recipe('Oatmeal', { mealType: 'breakfast', sortOrder: 0 });
    const reordered = flattenRecipeMealTypeSections(groupRecipesByMealType([oatmeal]));
    const { mealTypeUpdates } = resolveRecipeMealTypeDrop(reordered);
    expect(mealTypeUpdates).toEqual([]);
  });

  it('keeps a hidden (collapsed-section) recipe in `settled` and untouched by the drop', () => {
    // Breakfast is collapsed in RecipesScreen, so its recipe never appears in
    // `reordered` — only Lunch, where Salad is dragged in ahead of Toast.
    const oatmeal = recipe('Oatmeal', { mealType: 'breakfast', sortOrder: 0 });
    const salad = recipe('Salad', { mealType: null, sortOrder: 0 });
    const toast = recipe('Toast', { mealType: 'lunch', sortOrder: 0 });
    const reordered = flattenRecipeMealTypeSections([
      { mealType: 'lunch', title: 'Lunch', data: [salad, toast] },
    ]);
    const { mealTypeUpdates, settled } = resolveRecipeMealTypeDrop(reordered, [oatmeal]);
    expect(mealTypeUpdates).toEqual([{ id: salad.id, mealType: 'lunch' }]);
    expect(settled.map(i => (i.type === 'header' ? i.title : i.recipe.name)))
      .toEqual(['Breakfast', 'Oatmeal', 'Lunch', 'Salad', 'Toast']);
  });
});

describe('recipeSectionKey', () => {
  it('is the mealType itself, or "untagged" for the null section', () => {
    expect(recipeSectionKey('breakfast')).toBe('breakfast');
    expect(recipeSectionKey(null)).toBe('untagged');
  });
});

describe('recipeInBook / recipeByName', () => {
  const named = (id: string, name: string, cookbookId: string | null = null) =>
    ({ id, nameKey: recipeNameKey(name), cookbookId });
  const mine = named('mine', 'Lentil soup');
  const six = named('six', 'Lentil Soup', 'b-six');
  const plenty = named('plenty', 'Lentil soup!', 'b-plenty');

  it('asks one book, so another book\'s recipe of the name is no clash', () => {
    expect(recipeInBook([six, plenty], 'lentil soup', 'b-six')).toBe(six);
    expect(recipeInBook([six, plenty], 'lentil soup', null)).toBeNull();
    expect(recipeInBook([six, mine], 'LENTIL SOUP', null)).toBe(mine);
    expect(recipeInBook([six], '   ', 'b-six')).toBeNull();
  });

  it('prefers the named book, then a sole match, then the bookless one', () => {
    expect(recipeByName([six, plenty, mine], 'Lentil soup', 'b-plenty')).toBe(plenty);
    expect(recipeByName([six], 'Lentil soup')).toBe(six);
    expect(recipeByName([six, plenty], 'Lentil soup', 'b-other')).toBeNull();
    expect(recipeByName([six, plenty, mine], 'Lentil soup')).toBe(mine);
  });

  it('refuses to guess between two books', () => {
    expect(recipeByName([six, plenty], 'Lentil soup')).toBeNull();
  });
});

describe('recipeNameKey', () => {
  it('treats spellings the box can only hold one of as one name', () => {
    // A bare lowercase (what the AI sheets used to compare with) kept these
    // apart, so an idea the box then refused looked new, and the lookup that
    // followed the refusal couldn't find the recipe it was refused for.
    expect(recipeNameKey('Crème brûlée')).toBe(recipeNameKey('creme brulee'));
    expect(recipeNameKey('Chicken & Rice')).toBe(recipeNameKey('chicken rice'));
    expect(recipeNameKey("  Mom's   Chili ")).toBe(recipeNameKey("mom's chili"));
  });

  it('keeps genuinely different names apart', () => {
    expect(recipeNameKey('Chicken tacos')).not.toBe(recipeNameKey('Fish tacos'));
  });

  it('is empty only for a name that is not one', () => {
    expect(recipeNameKey('   ')).toBe('');
  });
});

describe('cleanRecipeName', () => {
  it('trims, collapses whitespace and caps length', () => {
    expect(cleanRecipeName('  Sausage   ragu  ')).toBe('Sausage ragu');
    expect(cleanRecipeName('x'.repeat(200))).toHaveLength(80);
  });

  it('returns empty for a name that is only whitespace', () => {
    expect(cleanRecipeName('   ')).toBe('');
  });
});

describe('rankRecipes', () => {
  const ragu = recipe('Ragu', { nameKey: 'ragu' });
  const roastChicken = recipe('Roast chicken', {
    nameKey: 'roast chicken',
    ingredients: [ing('Fennel', { nameKey: 'fennel' })],
  });
  const chickenPie = recipe('Chicken pie', { nameKey: 'chicken pie' });
  const all = [ragu, roastChicken, chickenPie];

  it('returns everything for an empty query', () => {
    expect(rankRecipes('', all)).toHaveLength(3);
  });

  it('ranks a prefix above a word start', () => {
    const result = rankRecipes('chicken', all);
    expect(result.map(r => r.name)).toEqual(['Chicken pie', 'Roast chicken']);
  });

  it('finds a recipe by an ingredient, but below every name match', () => {
    const fennelRagu = recipe('Ragu', { nameKey: 'ragu', ingredients: [ing('Fennel', { nameKey: 'fennel' })] });
    const fennelSoup = recipe('Fennel soup', { nameKey: 'fennel soup' });

    const result = rankRecipes('fennel', [fennelRagu, fennelSoup]);
    expect(result.map(r => r.name)).toEqual(['Fennel soup', 'Ragu']);
  });

  it('finds a recipe by a tag, under a name match and over an ingredient one', () => {
    const tagged = recipe('Larb', { nameKey: 'larb', tags: ['thai'] });
    const named = recipe('Thai curry', { nameKey: 'thai curry' });
    const usesIt = recipe('Noodles', {
      nameKey: 'noodles',
      ingredients: [ing('Thai basil', { nameKey: 'thai basil' })],
    });

    const result = rankRecipes('thai', [usesIt, tagged, named]);
    expect(result.map(r => r.name)).toEqual(['Thai curry', 'Larb', 'Noodles']);
  });

  it('matches a hyphenated tag typed with its hyphen', () => {
    const gf = recipe('Brownies', { nameKey: 'brownies', tags: ['gluten-free'] });
    expect(rankRecipes('gluten-free', [gf]).map(r => r.name)).toEqual(['Brownies']);
  });

  it('breaks a tie on vote, loved first', () => {
    const a = recipe('Chicken a', { nameKey: 'chicken a' });
    const b = recipe('Chicken b', { nameKey: 'chicken b', vote: 'loved' });
    expect(rankRecipes('chicken', [a, b])[0].name).toBe('Chicken b');
  });

  it('drops what does not match at all', () => {
    expect(rankRecipes('lasagne', all)).toEqual([]);
  });

  it('finds a recipe by its author', () => {
    const cake = recipe('Chocolate cake', { nameKey: 'chocolate cake', author: 'Yotam Ottolenghi' });
    expect(rankRecipes('ottolenghi', [cake, ragu]).map(r => r.name)).toEqual(['Chocolate cake']);
  });

  it('finds a recipe by its source', () => {
    const salmon = recipe('Salmon', { nameKey: 'salmon', source: 'NYT Cooking' });
    expect(rankRecipes('nyt', [salmon, ragu]).map(r => r.name)).toEqual(['Salmon']);
  });

  it('finds a recipe by the legacy sourceName, which nothing backfilled', () => {
    const old = recipe('Short ribs', { nameKey: 'short ribs', sourceName: 'Alison Roman, Nothing Fancy' });
    // Either half of the un-split legacy string finds it.
    expect(rankRecipes('alison', [old]).map(r => r.name)).toEqual(['Short ribs']);
    expect(rankRecipes('nothing fancy', [old]).map(r => r.name)).toEqual(['Short ribs']);
  });

  it('ranks attribution under an ingredient match', () => {
    const byRoman = recipe('Pie', { nameKey: 'pie', author: 'Fennel Roman' });
    const usesIt = recipe('Soup', { nameKey: 'soup', ingredients: [ing('Fennel', { nameKey: 'fennel' })] });
    expect(rankRecipes('fennel', [byRoman, usesIt]).map(r => r.name)).toEqual(['Soup', 'Pie']);
  });

  it('finds a recipe by its notes, below every other kind of match', () => {
    const mentioned = recipe('Pasta', { nameKey: 'pasta', notes: 'Good with leftover chicken.' });
    const named = recipe('Chicken pie', { nameKey: 'chicken pie' });
    expect(rankRecipes('chicken', [mentioned, named]).map(r => r.name)).toEqual(['Chicken pie', 'Pasta']);
  });

  it('does not match a sourceUrl, whose punctuation collapses into one word', () => {
    const linked = recipe('Salmon', {
      nameKey: 'salmon',
      sourceUrl: 'https://cooking.nytimes.com/lemon-garlic-salmon',
    });
    expect(rankRecipes('https', [linked])).toEqual([]);
    expect(rankRecipes('nytimes', [linked])).toEqual([]);
  });

  it('finds a dish by an ingredient that lives on one of its components', () => {
    const mash = recipe('Mash', { nameKey: 'mash', ingredients: [ing('Potatoes', { nameKey: 'potatoes' })] });
    const steak = recipe('Steak dinner', {
      nameKey: 'steak dinner',
      ingredients: [ing('Steak', { nameKey: 'steak' })],
      components: [component(mash.id, 'Mash')],
    });

    expect(rankRecipes('potatoes', [steak, mash]).map(r => r.name)).toEqual(['Mash', 'Steak dinner']);
  });

  it('matches a multi-word query in any order', () => {
    const tofu = recipe('Peanut butter sriracha tofu', { nameKey: 'peanut butter sriracha tofu' });
    expect(rankRecipes('tofu peanut butter', [tofu, ragu]).map(r => r.name))
      .toEqual(['Peanut butter sriracha tofu']);
  });

  it('requires every word of a query to match something', () => {
    const tofu = recipe('Peanut butter sriracha tofu', { nameKey: 'peanut butter sriracha tofu' });
    expect(rankRecipes('tofu peanut anchovy', [tofu])).toEqual([]);
  });

  it('matches words spread across different fields', () => {
    const noodles = recipe('Sesame noodles', {
      nameKey: 'sesame noodles',
      ingredients: [ing('Peanut butter', { nameKey: 'peanut butter' })],
      tags: ['quick'],
    });
    expect(rankRecipes('quick peanut noodles', [noodles, ragu]).map(r => r.name)).toEqual(['Sesame noodles']);
  });

  it('ranks a contiguous phrase above the same words scattered', () => {
    const named = recipe('Peanut butter cookies', { nameKey: 'peanut butter cookies' });
    const scattered = recipe('Butter beans with peanut', { nameKey: 'butter beans with peanut' });
    expect(rankRecipes('peanut butter', [scattered, named]).map(r => r.name))
      .toEqual(['Peanut butter cookies', 'Butter beans with peanut']);
  });

  it('still ranks a word by which field it landed in', () => {
    const named = recipe('Chicken pie', { nameKey: 'chicken pie', notes: 'Best with leek.' });
    const mentioned = recipe('Leek tart', { nameKey: 'leek tart', notes: 'Like the chicken one.' });
    expect(rankRecipes('chicken leek', [mentioned, named]).map(r => r.name))
      .toEqual(['Chicken pie', 'Leek tart']);
  });
});

describe('describeCookHistory', () => {
  it('is empty for a never-cooked recipe', () => {
    expect(describeCookHistory(recipe('Ragù', { cookCount: 0, lastCookedAt: null }))).toBe('');
  });

  it('says "once" for a single cooking', () => {
    const r = recipe('Ragù', { cookCount: 1, lastCookedAt: localIso('2026-07-12T00:00') });
    expect(describeCookHistory(r)).toBe('Cooked once');
  });

  it('counts multiple cookings', () => {
    const r = recipe('Ragù', { cookCount: 4, lastCookedAt: localIso('2026-07-12T00:00') });
    expect(describeCookHistory(r)).toBe('Cooked 4 times');
  });

});

describe('describeLastCooked', () => {
  it('gives the day, or the count when no day was kept', () => {
    expect(describeLastCooked(recipe('Ragù', { cookCount: 4, lastCookedAt: localIso('2026-07-12T00:00') }))).toBe('Last cooked Jul 12');
    expect(describeLastCooked(recipe('Ragù', { cookCount: 2, lastCookedAt: null }))).toBe('Cooked 2 times');
    expect(describeLastCooked(recipe('Ragù', { cookCount: 0, lastCookedAt: null }))).toBe('');
  });
});

describe('applyMeasuredCookTime', () => {
  it('rounds and floors at 1 minute, and advances the counters', () => {
    const r = recipe('Ragù', { estimatedMinutes: 25, cookTimeCount: 2, totalCookMinutes: 50 });
    expect(applyMeasuredCookTime(32.4, r)).toEqual({
      lastCookMinutes: 32,
      cookTimeCount: 3,
      totalCookMinutes: 82,
    });
    expect(applyMeasuredCookTime(0.2, r).lastCookMinutes).toBe(1);
  });

  it('backfills estimatedMinutes only the first time — a typed estimate is never overwritten', () => {
    const untimed = recipe('Ragù', { estimatedMinutes: null, cookTimeCount: 0, totalCookMinutes: 0 });
    expect(applyMeasuredCookTime(18, untimed)).toEqual({
      lastCookMinutes: 18,
      cookTimeCount: 1,
      totalCookMinutes: 18,
      estimatedMinutes: 18,
    });

    const timed = recipe('Ragù', { estimatedMinutes: 25, cookTimeCount: 0, totalCookMinutes: 0 });
    const patch = applyMeasuredCookTime(40, timed);
    expect(patch).not.toHaveProperty('estimatedMinutes');
    expect(patch.lastCookMinutes).toBe(40);
  });
});

describe('avgCookMinutes', () => {
  it('is null before anything has been logged', () => {
    expect(avgCookMinutes(recipe('Ragù', { cookTimeCount: 0, totalCookMinutes: 0 }))).toBeNull();
  });

  it('rounds the mean of the logged sessions', () => {
    expect(avgCookMinutes(recipe('Ragù', { cookTimeCount: 3, totalCookMinutes: 100 }))).toBe(33);
  });
});

describe('cookTimeFacts', () => {
  it('is empty for a recipe with no estimate and no history', () => {
    expect(cookTimeFacts(recipe('Ragù'))).toEqual([]);
  });

  it('shows only the estimate before anything has been logged', () => {
    expect(cookTimeFacts(recipe('Ragù', { estimatedMinutes: 25 }))).toEqual(['Est. 25m']);
  });

  it('adds the single logged time without an average for one session', () => {
    const r = recipe('Ragù', {
      estimatedMinutes: 25,
      lastCookMinutes: 32,
      cookTimeCount: 1,
      totalCookMinutes: 32,
    });
    expect(cookTimeFacts(r)).toEqual(['Est. 25m', 'Took 32m']);
  });

  it('adds "last time" and an average once more than one session has been logged', () => {
    const r = recipe('Ragù', {
      estimatedMinutes: 25,
      lastCookMinutes: 30,
      cookTimeCount: 4,
      totalCookMinutes: 132,
    });
    expect(cookTimeFacts(r)).toEqual(['Est. 25m', 'Took 30m last time', 'Average 33m over 4 cooks']);
  });
});

describe('applyMeasuredPrepTime', () => {
  it('mirrors applyMeasuredCookTime — rounds, floors at 1 minute, advances the counters', () => {
    const r = recipe('Ragù', { prepMinutes: 10, prepTimeCount: 2, totalPrepMinutes: 20 });
    expect(applyMeasuredPrepTime(12.6, r)).toEqual({
      lastPrepMinutes: 13,
      prepTimeCount: 3,
      totalPrepMinutes: 33,
    });
    expect(applyMeasuredPrepTime(0.2, r).lastPrepMinutes).toBe(1);
  });

  it('backfills prepMinutes only the first time', () => {
    const untimed = recipe('Ragù', { prepMinutes: null, prepTimeCount: 0, totalPrepMinutes: 0 });
    expect(applyMeasuredPrepTime(8, untimed)).toEqual({
      lastPrepMinutes: 8,
      prepTimeCount: 1,
      totalPrepMinutes: 8,
      prepMinutes: 8,
    });

    const timed = recipe('Ragù', { prepMinutes: 10, prepTimeCount: 0, totalPrepMinutes: 0 });
    const patch = applyMeasuredPrepTime(15, timed);
    expect(patch).not.toHaveProperty('prepMinutes');
    expect(patch.lastPrepMinutes).toBe(15);
  });
});

describe('avgPrepMinutes', () => {
  it('is null before anything has been logged, and rounds the mean otherwise', () => {
    expect(avgPrepMinutes(recipe('Ragù', { prepTimeCount: 0, totalPrepMinutes: 0 }))).toBeNull();
    expect(avgPrepMinutes(recipe('Ragù', { prepTimeCount: 3, totalPrepMinutes: 100 }))).toBe(33);
  });
});

describe('prepTimeFacts', () => {
  it('mirrors cookTimeFacts\'s phrasing, targeting the prep fields', () => {
    expect(prepTimeFacts(recipe('Ragù'))).toEqual([]);
    expect(prepTimeFacts(recipe('Ragù', { prepMinutes: 10 }))).toEqual(['Est. 10m']);
    expect(prepTimeFacts(recipe('Ragù', {
      prepMinutes: 10,
      lastPrepMinutes: 12,
      prepTimeCount: 1,
      totalPrepMinutes: 12,
    }))).toEqual(['Est. 10m', 'Took 12m']);
    expect(prepTimeFacts(recipe('Ragù', {
      prepMinutes: 10,
      lastPrepMinutes: 8,
      prepTimeCount: 4,
      totalPrepMinutes: 44,
    }))).toEqual(['Est. 10m', 'Took 8m last time', 'Average 11m over 4 preps']);
  });
});

describe('totalMinutes', () => {
  it('is null when neither prep nor cook time is set', () => {
    expect(totalMinutes(recipe('Ragù'))).toBeNull();
  });

  it('sums prep and cook when both are set', () => {
    expect(totalMinutes(recipe('Ragù', { prepMinutes: 10, estimatedMinutes: 25 }))).toBe(35);
  });

  it('treats an unset half as 0 once the other is set', () => {
    expect(totalMinutes(recipe('Ragù', { prepMinutes: 10, estimatedMinutes: null }))).toBe(10);
    expect(totalMinutes(recipe('Ragù', { prepMinutes: null, estimatedMinutes: 25 }))).toBe(25);
  });
});

describe('describeAttribution', () => {
  it('prefers author + source, falling back through source, then legacy sourceName', () => {
    expect(describeAttribution(recipe('R', { author: 'Alison Roman', source: 'Nothing Fancy' })))
      .toBe('by Alison Roman, Nothing Fancy');
    expect(describeAttribution(recipe('R', { author: 'Alison Roman' }))).toBe('by Alison Roman');
    expect(describeAttribution(recipe('R', { source: 'NYT Cooking' }))).toBe('NYT Cooking');
    expect(describeAttribution(recipe('R', { sourceName: 'Legacy Source' }))).toBe('Legacy Source');
    expect(describeAttribution(recipe('R'))).toBeNull();
  });

  it('appends a cookbook page number to the source, only for a cookbook source type', () => {
    expect(describeAttribution(recipe('R', {
      source: 'Nothing Fancy',
      sourceType: 'cookbook',
      sourcePage: '142',
    }))).toBe('Nothing Fancy, p. 142');
    expect(describeAttribution(recipe('R', {
      source: 'Nothing Fancy',
      sourceType: 'website',
      sourcePage: '142',
    }))).toBe('Nothing Fancy');
    expect(describeAttribution(recipe('R', {
      source: 'Nothing Fancy',
      sourceType: 'cookbook',
      sourcePage: null,
      cookbookId: null,
    }))).toBe('Nothing Fancy');
  });
});

describe('distinctRecipeValues / filterRecipeSuggestions', () => {
  it('collects distinct, alpha-sorted, trimmed values across other recipes, excluding one id', () => {
    const a = recipe('A', { source: 'NYT Cooking' });
    const b = recipe('B', { source: 'Bon Appétit' });
    const c = recipe('C', { source: '  NYT Cooking  ' }); // dupe once trimmed
    const d = recipe('D', { source: null });
    const recipes = [a, b, c, d];
    expect(distinctRecipeValues(recipes, undefined, r => r.source))
      .toEqual(['Bon Appétit', 'NYT Cooking']);
    expect(distinctRecipeValues(recipes, a.id, r => r.source))
      .toEqual(['Bon Appétit', 'NYT Cooking']); // c still supplies it once a is excluded
  });

  it('filters to a substring match, excluding an exact match, capped at 8', () => {
    const values = ['NYT Cooking', 'Bon Appétit', 'Nothing Fancy'];
    expect(filterRecipeSuggestions(values, 'cook')).toEqual(['NYT Cooking']);
    expect(filterRecipeSuggestions(values, 'NYT Cooking')).toEqual([]);
    expect(filterRecipeSuggestions(values, '')).toEqual(values);

    const many = Array.from({ length: 10 }, (_, i) => `Source ${i}`);
    expect(filterRecipeSuggestions(many, '')).toHaveLength(8);
  });
});

describe('rankRecipeSuggestions', () => {
  const now = new Date(2026, 7, 12); // Aug 12, 2026

  it('excludes a recipe that has never been cooked', () => {
    const r = recipe('Ragù', { cookCount: 0, lastCookedAt: null });
    expect(rankRecipeSuggestions([r], now)).toEqual([]);
  });

  it('ranks a recently and often cooked recipe above one cooked once long ago', () => {
    const often = recipe('Ragù', {
      cookCount: 8,
      lastCookedAt: new Date(2026, 7, 10).toISOString(), // 2 days ago
    });
    const once = recipe('Fennel soup', {
      cookCount: 1,
      lastCookedAt: new Date(2026, 0, 1).toISOString(), // months ago
    });
    expect(rankRecipeSuggestions([once, often], now).map(r => r.name)).toEqual(['Ragù', 'Fennel soup']);
  });

  it('respects the limit', () => {
    const recipes = ['A', 'B', 'C', 'D'].map(name =>
      recipe(name, { cookCount: 1, lastCookedAt: now.toISOString() })
    );
    expect(rankRecipeSuggestions(recipes, now, 2)).toHaveLength(2);
  });

  it('breaks a tie on name', () => {
    const a = recipe('B recipe', { cookCount: 1, lastCookedAt: now.toISOString() });
    const b = recipe('A recipe', { cookCount: 1, lastCookedAt: now.toISOString() });
    expect(rankRecipeSuggestions([a, b], now).map(r => r.name)).toEqual(['A recipe', 'B recipe']);
  });
});

function item(name: string, overrides: Partial<GroceryItem> & { nameKey?: string } = {}): GroceryItem {
  return {
    id: `gi-${++seq}`,
    name,
    nameKey: overrides.nameKey ?? name.toLowerCase(),
    aisle: 'Other',
    quantity: null,
    note: '',
    onList: false,
    checked: false,
    sortOrder: seq,
    favorite: false,
    purchaseCount: 0,
    lastAddedAt: null,
    lastPurchasedAt: null,
    createdAt: localIso('2026-01-01T00:00'),
    onHandUntil: null,
    sourceRecipeId: null,
    sourceRecipeTitle: null,
    choiceGroup: null,
    ...overrides,
  } as GroceryItem;
}

// #1568 — a substitute link, for the "counts as covered" tests below.
function sub(itemId: string, subItemId: string): ItemSubLink {
  return { itemId, subItemId, note: null, createdAt: localIso('2026-01-01T00:00'), ratioFrom: null, ratioTo: null, standing: false };
}

describe('scoreRecipeAgainstCatalog', () => {
  const now = new Date(2026, 7, 12); // Aug 12, 2026

  it('is zero for a recipe with no ingredients', () => {
    expect(scoreRecipeAgainstCatalog(recipe('Toast', { ingredients: [] }), [], now, [])).toBe(0);
  });

  it('is zero when nothing in the recipe is in the catalog', () => {
    const r = recipe('Ragù', { ingredients: [ing('Saffron', { nameKey: 'saffron' })] });
    expect(scoreRecipeAgainstCatalog(r, [], now, [])).toBe(0);
  });

  it('scores higher for full coverage than partial coverage', () => {
    const full = recipe('Full', { ingredients: [ing('Onions', { nameKey: 'onions' })] });
    const partial = recipe('Partial', {
      ingredients: [ing('Onions', { nameKey: 'onions' }), ing('Saffron', { nameKey: 'saffron' })],
    });
    const items = [item('Onions', { nameKey: 'onions' })];
    expect(scoreRecipeAgainstCatalog(full, items, now, []))
      .toBeGreaterThan(scoreRecipeAgainstCatalog(partial, items, now, []));
  });

  // Varieties (GroceryItem.varietyOfKey) — a generic line the catalog only
  // stocks varieties of is covered, at full credit. See catalogCoverage.
  it('counts a declared variety as covering a generic line', () => {
    const r = recipe('Ragù', { ingredients: [ing('Onion', { nameKey: 'onion' })] });
    const declared = [item('White onion', { nameKey: 'white onion', varietyOfKey: 'onion' })];
    const undeclared = [item('White onion', { nameKey: 'white onion' })];

    expect(scoreRecipeAgainstCatalog(r, declared, now, [])).toBeGreaterThan(0);
    expect(scoreRecipeAgainstCatalog(r, undeclared, now, [])).toBe(0);
  });

  it('gives a variety full credit, unlike a substitute', () => {
    // A substitute is a different thing you would tolerate; a variety *is* the
    // thing the recipe named. A kitchen stocking white onions must not rank
    // below one holding a row called plain "Onion" for the same dish.
    const r = recipe('Ragù', { ingredients: [ing('Onion', { nameKey: 'onion' })] });
    const bought = new Date(2026, 7, 10).toISOString();
    const direct = [item('Onion', { nameKey: 'onion', lastPurchasedAt: bought })];
    const variety = [item('White onion', { nameKey: 'white onion', varietyOfKey: 'onion', lastPurchasedAt: bought })];

    expect(scoreRecipeAgainstCatalog(r, variety, now, [])).toBe(scoreRecipeAgainstCatalog(r, direct, now, []));
  });

  it('reads the freshest of several declared varieties', () => {
    const r = recipe('Ragù', { ingredients: [ing('Onion', { nameKey: 'onion' })] });
    const stale = item('Red onion', { nameKey: 'red onion', varietyOfKey: 'onion', lastPurchasedAt: new Date(2026, 0, 1).toISOString() });
    const fresh = item('White onion', { nameKey: 'white onion', varietyOfKey: 'onion', lastPurchasedAt: new Date(2026, 7, 10).toISOString() });

    expect(scoreRecipeAgainstCatalog(r, [stale, fresh], now, []))
      .toBe(scoreRecipeAgainstCatalog(r, [fresh], now, []));
  });

  it('still prefers a direct row over a variety of the same key', () => {
    // An exact match always wins outright, the same rule classifyPlanned keeps.
    const r = recipe('Ragù', { ingredients: [ing('Onion', { nameKey: 'onion' })] });
    const direct = item('Onion', { nameKey: 'onion', lastPurchasedAt: new Date(2026, 7, 10).toISOString() });
    const variety = item('White onion', { nameKey: 'white onion', varietyOfKey: 'onion', lastPurchasedAt: new Date(2026, 0, 1).toISOString() });

    expect(scoreRecipeAgainstCatalog(r, [direct, variety], now, []))
      .toBe(scoreRecipeAgainstCatalog(r, [direct], now, []));
  });

  it('nudges a recently bought match above a stale one at equal coverage', () => {
    const r = recipe('Ragù', { ingredients: [ing('Onions', { nameKey: 'onions' })] });
    const fresh = [item('Onions', { nameKey: 'onions', lastPurchasedAt: new Date(2026, 7, 10).toISOString() })];
    const stale = [item('Onions', { nameKey: 'onions', lastPurchasedAt: new Date(2026, 0, 1).toISOString() })];
    expect(scoreRecipeAgainstCatalog(r, fresh, now, [])).toBeGreaterThan(scoreRecipeAgainstCatalog(r, stale, now, []));
  });

  it('measures coverage over the components too, not just the parent\'s own lines', () => {
    const mash = recipe('Mash', { ingredients: [ing('Saffron', { nameKey: 'saffron' })] });
    const steak = recipe('Steak dinner', {
      ingredients: [ing('Onions', { nameKey: 'onions' })],
      components: [component(mash.id, 'Mash')],
    });
    const items = [item('Onions', { nameKey: 'onions' })];
    const byId = new Map([[steak.id, steak], [mash.id, mash]]);

    // Half its shopping is unaccounted for once the component counts, so it
    // has to score below the same recipe read on its own.
    expect(scoreRecipeAgainstCatalog(steak, items, now, [], byId))
      .toBeLessThan(scoreRecipeAgainstCatalog(steak, items, now, []));
  });

  // #1103 — recency of last cook nudges the score.
  describe('recency of last cook', () => {
    const items = [item('Onions', { nameKey: 'onions' })];

    it('scores a never-cooked recipe above the same recipe cooked today', () => {
      const neverCooked = recipe('Never', { ingredients: [ing('Onions', { nameKey: 'onions' })] });
      const cookedToday = recipe('Today', {
        ingredients: [ing('Onions', { nameKey: 'onions' })],
        cookCount: 5,
        lastCookedAt: now.toISOString(),
      });
      expect(scoreRecipeAgainstCatalog(neverCooked, items, now, []))
        .toBeGreaterThan(scoreRecipeAgainstCatalog(cookedToday, items, now, []));
    });

    it('recovers toward the never-cooked score as the last cook fades into the past', () => {
      const cookedToday = recipe('Today', {
        ingredients: [ing('Onions', { nameKey: 'onions' })],
        lastCookedAt: now.toISOString(),
      });
      const cookedLongAgo = recipe('Long ago', {
        ingredients: [ing('Onions', { nameKey: 'onions' })],
        lastCookedAt: new Date(now.getTime() - 120 * 86_400_000).toISOString(),
      });
      const neverCooked = recipe('Never', { ingredients: [ing('Onions', { nameKey: 'onions' })] });

      const scoreToday = scoreRecipeAgainstCatalog(cookedToday, items, now, []);
      const scoreLongAgo = scoreRecipeAgainstCatalog(cookedLongAgo, items, now, []);
      const scoreNever = scoreRecipeAgainstCatalog(neverCooked, items, now, []);

      expect(scoreLongAgo).toBeGreaterThan(scoreToday);
      // Never asymptotes past "never cooked" — a cook 120 days ago still
      // reads as a hair less novel than one that's never happened at all.
      expect(scoreLongAgo).toBeLessThan(scoreNever);
      expect(scoreLongAgo).toBeCloseTo(scoreNever, 2);
    });

    it('never discounts a recipe by more than half, however recently it was cooked', () => {
      const cookedThisMinute = recipe('Just now', {
        ingredients: [ing('Onions', { nameKey: 'onions' })],
        lastCookedAt: now.toISOString(),
      });
      const bare = scoreRecipeAgainstCatalog(
        recipe('Bare', { ingredients: [ing('Onions', { nameKey: 'onions' })] }),
        items,
        now, []
      );
      expect(scoreRecipeAgainstCatalog(cookedThisMinute, items, now, [])).toBeGreaterThanOrEqual(bare * 0.5 - 1e-9);
    });

    it('never lets recency alone beat a well-stocked recipe over a poorly-stocked one cooked long ago', () => {
      const wellStocked = recipe('Well stocked', {
        ingredients: [ing('Onions', { nameKey: 'onions' }), ing('Garlic', { nameKey: 'garlic' })],
        lastCookedAt: now.toISOString(), // cooked minutes ago — takes the full discount
      });
      const poorlyStocked = recipe('Poorly stocked', {
        ingredients: [
          ing('Onions', { nameKey: 'onions' }),
          ing('Saffron', { nameKey: 'saffron' }),
          ing('Truffle', { nameKey: 'truffle' }),
          ing('Vanilla', { nameKey: 'vanilla' }),
          ing('Cardamom', { nameKey: 'cardamom' }),
        ],
        lastCookedAt: new Date(now.getTime() - 200 * 86_400_000).toISOString(), // essentially undiscounted
      });
      const stockedItems = [item('Onions', { nameKey: 'onions' }), item('Garlic', { nameKey: 'garlic' })];
      expect(scoreRecipeAgainstCatalog(wellStocked, stockedItems, now, []))
        .toBeGreaterThan(scoreRecipeAgainstCatalog(poorlyStocked, stockedItems, now, []));
    });
  });

  // #1568 — a substitute-covered ingredient counts for less than a direct
  // match. It can't change `matched`/`coverage` at all (a link can only exist
  // between two rows that are already catalog items, so an ingredient with no
  // catalog row can never carry one) — what it can fix is a stale or
  // never-bought row's contribution to the recency average.
  describe('via a substitute', () => {
    const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString();

    it('scores a stale row higher when its linked substitute is genuinely on hand', () => {
      const r = recipe('Cake', { ingredients: [ing('Butter', { nameKey: 'butter' })] });
      const butter = item('Butter', { nameKey: 'butter', purchaseCount: 0 }); // never bought — a 0.5 wash
      const margarine = item('Margarine', {
        nameKey: 'margarine', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(1),
      });
      const withoutLink = scoreRecipeAgainstCatalog(r, [butter, margarine], now, []);
      const withLink = scoreRecipeAgainstCatalog(r, [butter, margarine], now, [], undefined, [sub(butter.id, margarine.id)]);
      expect(withLink).toBeGreaterThan(withoutLink);
    });

    it('never lets a substitute-only recipe outrank the same recipe genuinely fresh', () => {
      const r = recipe('Cake', { ingredients: [ing('Butter', { nameKey: 'butter' })] });
      const staleButter = item('Butter', { nameKey: 'butter', purchaseCount: 0 });
      const freshButter = item('Butter', {
        nameKey: 'butter', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(1),
      });
      const margarine = item('Margarine', {
        nameKey: 'margarine', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(1),
      });
      const viaSubstitute = scoreRecipeAgainstCatalog(r, [staleButter, margarine], now, [], undefined, [
        sub(staleButter.id, margarine.id),
      ]);
      const direct = scoreRecipeAgainstCatalog(r, [freshButter], now, []);
      expect(direct).toBeGreaterThan(viaSubstitute);
    });

    it('does not affect coverage — an ingredient with no catalog row can never carry a link', () => {
      const r = recipe('Ragù', {
        ingredients: [ing('Onions', { nameKey: 'onions' }), ing('Saffron', { nameKey: 'saffron' })],
      });
      const items = [item('Onions', { nameKey: 'onions' })];
      // A link naming a row that doesn't exist is inert — resolve-or-shrug,
      // same as every other cross-row pointer in this feature.
      expect(scoreRecipeAgainstCatalog(r, items, now, [], undefined, [sub('saffron-row-that-does-not-exist', items[0].id)]))
        .toBe(scoreRecipeAgainstCatalog(r, items, now, []));
    });
  });
});

describe('countLikelyInPantry', () => {
  const now = new Date(localIso('2026-08-11T12:00'));
  function daysAgo(n: number): string {
    return new Date(now.getTime() - n * 86_400_000).toISOString();
  }

  it('is null for a recipe with no ingredients', () => {
    expect(countLikelyInPantry(recipe('Toast', { ingredients: [] }), [], now, [])).toBeNull();
  });

  it('is null when nothing reads as probably on hand', () => {
    const r = recipe('Ragù', { ingredients: [ing('Saffron', { nameKey: 'saffron' })] });
    const items = [item('Saffron', { nameKey: 'saffron', purchaseCount: 0 })];
    expect(countLikelyInPantry(r, items, now, [])).toBeNull();
  });

  it('counts only ingredients classifyPlanned puts in probablyHave', () => {
    // Milk: bought every ~30 days, last one 10 days ago — inside cadence.
    const milk = item('Milk', {
      nameKey: 'milk', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(10),
    });
    // Onions: on the list already, so it's alreadyOnList/inCart, not probablyHave.
    const onions = item('Onions', { nameKey: 'onions', onList: true });
    // Saffron: no catalog row at all.
    const r = recipe('Ragù', {
      ingredients: [
        ing('Milk', { nameKey: 'milk' }),
        ing('Onions', { nameKey: 'onions' }),
        ing('Saffron', { nameKey: 'saffron' }),
      ],
    });
    expect(countLikelyInPantry(r, [milk, onions], now, [])).toMatchObject({ probablyHave: 1, viaSubstitute: 0, total: 3 });
  });

  it('counts a staple ("always have it") ingredient as probably on hand', () => {
    const salt = item('Salt', { nameKey: 'salt', isStaple: true, purchaseCount: 0 });
    const r = recipe('Ragù', { ingredients: [ing('Salt', { nameKey: 'salt' })] });
    expect(countLikelyInPantry(r, [salt], now, [])).toMatchObject({ probablyHave: 1, viaSubstitute: 0, total: 1 });
  });

  describe('blanks', () => {
    const grain: RecipeBlank = { id: 'b1', label: 'Grain', kind: null, options: ['rice'], max: 1, quantity: '', excluded: [] };
    const salt = item('Salt', { nameKey: 'salt', isStaple: true, purchaseCount: 0 });
    const withBlank = () => recipe('Grain Bowl', { ingredients: [ing('Salt', { nameKey: 'salt' })], blanks: [grain] });

    it('adds a blank to the denominator, unfilled when nothing in the pantry fits it', () => {
      expect(countLikelyInPantry(withBlank(), [salt], now, [])).toMatchObject({ probablyHave: 1, total: 2 });
    });

    it('counts a blank as covered when a pantry item fits it', () => {
      const rice = item('Rice', { nameKey: 'rice', isStaple: true, purchaseCount: 0 });
      expect(countLikelyInPantry(withBlank(), [salt, rice], now, [])).toMatchObject({ probablyHave: 2, total: 2 });
    });
  });

  it('counts a component\'s ingredients when given the library', () => {
    const milk = item('Milk', {
      nameKey: 'milk', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(10),
    });
    const mash = recipe('Mash', { ingredients: [ing('Milk', { nameKey: 'milk' })] });
    const steak = recipe('Steak dinner', {
      ingredients: [ing('Steak', { nameKey: 'steak' })],
      components: [component(mash.id, 'Mash')],
    });

    expect(countLikelyInPantry(steak, [milk], now, [])).toBeNull();
    expect(countLikelyInPantry(steak, [milk], now, [], new Map([[steak.id, steak], [mash.id, mash]]))).toMatchObject({ probablyHave: 1, viaSubstitute: 0 });
  });

  // #1568 — an ingredient with no pantry match of its own, whose linked
  // substitute the app thinks is on hand, counts as its own clause.
  describe('via a substitute', () => {
    it('counts an ingredient covered only through a linked substitute', () => {
      const butter = item('Butter', { nameKey: 'butter', purchaseCount: 0 });
      const margarine = item('Margarine', {
        nameKey: 'margarine', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(10),
      });
      const r = recipe('Cake', { ingredients: [ing('Butter', { nameKey: 'butter' })] });
      expect(countLikelyInPantry(r, [butter, margarine], now, [], undefined, [sub(butter.id, margarine.id)]))
        .toMatchObject({ probablyHave: 0, viaSubstitute: 1 });
    });

    it('reports both counts, never folded into one', () => {
      const butter = item('Butter', { nameKey: 'butter', purchaseCount: 0 });
      const margarine = item('Margarine', {
        nameKey: 'margarine', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(10),
      });
      const milk = item('Milk', { nameKey: 'milk', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(10) });
      const r = recipe('Cake', {
        ingredients: [ing('Butter', { nameKey: 'butter' }), ing('Milk', { nameKey: 'milk' })],
      });
      expect(countLikelyInPantry(r, [butter, margarine, milk], now, [], undefined, [sub(butter.id, margarine.id)]))
        .toMatchObject({ probablyHave: 1, viaSubstitute: 1 });
    });

    it('does not read the link backwards', () => {
      // The link says "instead of butter, margarine" — needing margarine with
      // butter on hand is the other direction, which nobody asserted.
      const butter = item('Butter', {
        nameKey: 'butter', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(10),
      });
      const margarine = item('Margarine', { nameKey: 'margarine', purchaseCount: 0 });
      const r = recipe('Toast', { ingredients: [ing('Margarine', { nameKey: 'margarine' })] });
      expect(countLikelyInPantry(r, [butter, margarine], now, [], undefined, [sub(butter.id, margarine.id)]))
        .toBeNull();
    });

    it('says nothing when the app has no opinion about the substitute either', () => {
      const butter = item('Butter', { nameKey: 'butter', purchaseCount: 0 });
      const margarine = item('Margarine', { nameKey: 'margarine', purchaseCount: 0 });
      const r = recipe('Cake', { ingredients: [ing('Butter', { nameKey: 'butter' })] });
      expect(countLikelyInPantry(r, [butter, margarine], now, [], undefined, [sub(butter.id, margarine.id)]))
        .toBeNull();
    });

    it('does not double count an ingredient that is already a direct pantry match', () => {
      const butter = item('Butter', {
        nameKey: 'butter', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(10),
      });
      const margarine = item('Margarine', {
        nameKey: 'margarine', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(10),
      });
      const r = recipe('Cake', { ingredients: [ing('Butter', { nameKey: 'butter' })] });
      expect(countLikelyInPantry(r, [butter, margarine], now, [], undefined, [sub(butter.id, margarine.id)]))
        .toMatchObject({ probablyHave: 1, viaSubstitute: 0 });
    });
  });
});

// #2922 — the recipe box counts every recipe at once, building the
// catalog-wide lookups a single time. The answer per recipe must be exactly
// the one-recipe form's, which is what these pin.
describe('countLikelyInPantryByRecipe', () => {
  const now = new Date(localIso('2026-08-11T12:00'));
  function daysAgo(n: number): string {
    return new Date(now.getTime() - n * 86_400_000).toISOString();
  }
  const recent = { purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(10) };

  /** A box exercising every branch the count has: direct, staple, substitute, standing swap, variety, component, choice, nothing, empty. */
  function box() {
    const milk = item('Milk', { nameKey: 'milk', ...recent });
    const oatMilk = item('Oat milk', { nameKey: 'oat milk', ...recent });
    const salt = item('Salt', { nameKey: 'salt', isStaple: true });
    const butter = item('Butter', { nameKey: 'butter' });
    const margarine = item('Margarine', { nameKey: 'margarine', ...recent });
    const whiteOnion = item('White onion', { nameKey: 'white onion', varietyOfKey: 'onion', ...recent });
    const onList = item('Eggs', { nameKey: 'eggs', onList: true, ...recent });
    const saffron = item('Saffron', { nameKey: 'saffron' });
    const items = [milk, oatMilk, salt, butter, margarine, whiteOnion, onList, saffron];
    const subs = [
      sub(butter.id, margarine.id),
      { ...sub(milk.id, oatMilk.id), standing: true },
    ];

    const mash = recipe('Mash', { ingredients: [ing('Milk', { nameKey: 'milk' }), ing('Butter', { nameKey: 'butter' })] });
    const recipes = [
      recipe('Cake', { ingredients: [ing('Butter', { nameKey: 'butter' }), ing('Salt', { nameKey: 'salt' }), ing('Eggs', { nameKey: 'eggs' })] }),
      recipe('Soup', { ingredients: [ing('Onion', { nameKey: 'onion' }), ing('Saffron', { nameKey: 'saffron' })] }),
      recipe('Latte', { ingredients: [ing('Milk', { nameKey: 'milk' })] }),
      mash,
      recipe('Steak dinner', { ingredients: [ing('Steak', { nameKey: 'steak' })], components: [component(mash.id, 'Mash')] }),
      recipe('Either', {
        ingredients: [
          ing('Saffron', { nameKey: 'saffron', choiceGroup: 'spice' }),
          ing('Salt', { nameKey: 'salt', choiceGroup: 'spice' }),
        ],
      }),
      recipe('Paella', { ingredients: [ing('Saffron', { nameKey: 'saffron' })] }),
      recipe('Toast', { ingredients: [] }),
    ];
    return { items, subs, recipes, recipesById: new Map(recipes.map(r => [r.id, r])) };
  }

  it('gives every recipe exactly the count countLikelyInPantry gives it alone', () => {
    const { items, subs, recipes, recipesById } = box();
    const expected = new Map<string, unknown>();
    for (const r of recipes) {
      const count = countLikelyInPantry(r, items, now, [], recipesById, subs);
      if (count !== null) expected.set(r.id, count);
    }
    const counts = countLikelyInPantryByRecipe(recipes, items, now, [], recipesById, subs);
    expect(counts).toEqual(expected);
    // The fixture has to reach the branches it claims to, or the comparison
    // above would pass on a box of nulls.
    expect(counts.size).toBeGreaterThanOrEqual(5);
    expect([...counts.values()].some(c => c.viaSubstitute > 0)).toBe(true);
  });

  it('leaves a recipe with nothing to say out rather than holding a zero for it', () => {
    const { items, subs, recipes, recipesById } = box();
    const counts = countLikelyInPantryByRecipe(recipes, items, now, [], recipesById, subs);
    const paella = recipes.find(r => r.name === 'Paella')!;
    const toast = recipes.find(r => r.name === 'Toast')!;
    expect(counts.has(paella.id)).toBe(false);
    expect(counts.has(toast.id)).toBe(false);
  });

  it('works without the library or the links, as the one-recipe form does', () => {
    const { items, recipes } = box();
    const expected = new Map<string, unknown>();
    for (const r of recipes) {
      const count = countLikelyInPantry(r, items, now, []);
      if (count !== null) expected.set(r.id, count);
    }
    expect(countLikelyInPantryByRecipe(recipes, items, now, [])).toEqual(expected);
  });

  it('is empty for an empty box', () => {
    expect(countLikelyInPantryByRecipe([], [item('Milk', { nameKey: 'milk', ...recent })], now, []).size).toBe(0);
  });
});

// #2922 — the recipe box keeps its pantry counts through a check-off rather
// than recounting every recipe, on the strength of this comparison.
describe('samePantryCatalog', () => {
  const now = new Date(localIso('2026-08-11T12:00'));
  const lastWeek = new Date(now.getTime() - 7 * 86_400_000).toISOString();

  it('is true for the same array', () => {
    const items = [item('Milk')];
    expect(samePantryCatalog(items, items)).toBe(true);
  });

  it('is true when rows differ only in checked, as a check-off leaves them', () => {
    const milk = item('Milk', { onList: true, checked: false });
    const eggs = item('Eggs');
    expect(samePantryCatalog([milk, eggs], [{ ...milk, checked: true }, eggs])).toBe(true);
  });

  it('is false for any other change to a row', () => {
    const milk = item('Milk', { onList: true });
    const before = [milk];
    expect(samePantryCatalog(before, [{ ...milk, onList: false }])).toBe(false);
    expect(samePantryCatalog(before, [{ ...milk, purchaseCount: 1, lastPurchasedAt: lastWeek }])).toBe(false);
    expect(samePantryCatalog(before, [{ ...milk, isStaple: true }])).toBe(false);
    expect(samePantryCatalog(before, [{ ...milk, checked: true, frozenAt: lastWeek }])).toBe(false);
  });

  it('is false when a field appears or disappears, even one it has never heard of', () => {
    const milk = item('Milk');
    expect(samePantryCatalog([milk], [{ ...milk, somethingNew: 1 } as GroceryItem])).toBe(false);
    const { aisle: _aisle, ...withoutAisle } = milk;
    expect(samePantryCatalog([milk], [withoutAisle as GroceryItem])).toBe(false);
  });

  it('is false for a row added, removed or moved', () => {
    const milk = item('Milk');
    const eggs = item('Eggs');
    expect(samePantryCatalog([milk], [milk, eggs])).toBe(false);
    expect(samePantryCatalog([milk, eggs], [milk])).toBe(false);
    expect(samePantryCatalog([milk, eggs], [eggs, milk])).toBe(false);
  });

  it('only says true where the counts really are unchanged', () => {
    // The premise the comparison rests on: checking a listed row off moves no
    // count, including a listed variety answering a generic line.
    const recent = { purchaseCount: 3, createdAt: '2026-05-01T00:00:00.000Z', lastPurchasedAt: lastWeek };
    const milk = item('Milk', { nameKey: 'milk', ...recent });
    const eggs = item('Eggs', { nameKey: 'eggs', onList: true, ...recent });
    const white = item('White onion', { nameKey: 'white onion', varietyOfKey: 'onion', onList: true, ...recent });
    const red = item('Red onion', { nameKey: 'red onion', varietyOfKey: 'onion', ...recent });
    const butter = item('Butter', { nameKey: 'butter' });
    const margarine = item('Margarine', { nameKey: 'margarine', onList: true, ...recent });
    const subs = [sub(butter.id, margarine.id)];
    const recipes = [
      recipe('Soup', { ingredients: [ing('Onion', { nameKey: 'onion' }), ing('Milk', { nameKey: 'milk' })] }),
      recipe('Cake', { ingredients: [ing('Butter', { nameKey: 'butter' }), ing('Eggs', { nameKey: 'eggs' }), ing('Milk', { nameKey: 'milk' })] }),
    ];
    const before = [milk, eggs, white, red, butter, margarine];
    const after = before.map(i => (i.onList ? { ...i, checked: true } : i));
    expect(samePantryCatalog(before, after)).toBe(true);
    const counts = countLikelyInPantryByRecipe(recipes, before, now, [], undefined, subs);
    // Something to lose, or the equality below proves nothing.
    expect(counts.size).toBe(2);
    expect(countLikelyInPantryByRecipe(recipes, after, now, [], undefined, subs)).toEqual(counts);
  });
});

// #1103 — the percentage form of countLikelyInPantry, plus enough of its
// denominator to tell "checked, and it's low" apart from "nothing to check".
describe('pantryCoverageForRecipe', () => {
  const now = new Date(localIso('2026-08-11T12:00'));
  function daysAgo(n: number): string {
    return new Date(now.getTime() - n * 86_400_000).toISOString();
  }

  it('is all-zero with a null percent for a recipe with no ingredients', () => {
    expect(pantryCoverageForRecipe(recipe('Toast', { ingredients: [] }), [], now, []))
      .toEqual({ total: 0, catalogMatches: 0, probablyHave: 0, viaSubstitute: 0, percent: null });
  });

  it('has a null percent when nothing in the recipe has ever been added to the catalog', () => {
    const r = recipe('Ragù', { ingredients: [ing('Saffron', { nameKey: 'saffron' })] });
    expect(pantryCoverageForRecipe(r, [], now, [])).toEqual({ total: 1, catalogMatches: 0, probablyHave: 0, viaSubstitute: 0, percent: null });
  });

  it('is a real 0%, not null, when the catalog knows the ingredient but has no purchase history for it', () => {
    // In the catalog (so catalogMatches counts it) but never bought — no
    // cadence to trust, so it can't read as probably-have.
    const saffron = item('Saffron', { nameKey: 'saffron', purchaseCount: 0 });
    const r = recipe('Ragù', { ingredients: [ing('Saffron', { nameKey: 'saffron' })] });
    expect(pantryCoverageForRecipe(r, [saffron], now, [])).toEqual({ total: 1, catalogMatches: 1, probablyHave: 0, viaSubstitute: 0, percent: 0 });
  });

  it('folds staple ("always have it") ingredients into probablyHave, not just catalogMatches', () => {
    // Salt and pepper are staples — never purchased, so they'd read as
    // needToBuy off probablyHaveReason alone, but isStaple stands for "I
    // always have this" regardless of purchase history.
    const salt = item('Salt', { nameKey: 'salt', isStaple: true, purchaseCount: 0 });
    const pepper = item('Pepper', { nameKey: 'pepper', isStaple: true, purchaseCount: 0 });
    const r = recipe('Ragù', {
      ingredients: [
        ing('Salt', { nameKey: 'salt' }),
        ing('Pepper', { nameKey: 'pepper' }),
        ing('Saffron', { nameKey: 'saffron' }), // no catalog row
      ],
    });
    expect(pantryCoverageForRecipe(r, [salt, pepper], now, []))
      .toEqual({ total: 3, catalogMatches: 2, probablyHave: 2, viaSubstitute: 0, percent: 67 });
  });

  it('computes a percentage over the whole recipe, not just the catalog matches', () => {
    // Milk: bought every ~30 days, last one 10 days ago — reads as probably-have.
    const milk = item('Milk', { nameKey: 'milk', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(10) });
    const r = recipe('Breakfast', {
      ingredients: [
        ing('Milk', { nameKey: 'milk' }),
        ing('Eggs', { nameKey: 'eggs' }), // no catalog row
        ing('Bread', { nameKey: 'bread' }), // no catalog row
        ing('Butter', { nameKey: 'butter' }), // no catalog row
      ],
    });
    const coverage = pantryCoverageForRecipe(r, [milk], now, []);
    expect(coverage).toEqual({ total: 4, catalogMatches: 1, probablyHave: 1, viaSubstitute: 0, percent: 25 });
  });

  it('folds a composed recipe\'s components in, given the library', () => {
    const milk = item('Milk', { nameKey: 'milk', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(10) });
    const mash = recipe('Mash', { ingredients: [ing('Milk', { nameKey: 'milk' })] });
    const steak = recipe('Steak dinner', {
      ingredients: [ing('Steak', { nameKey: 'steak' })],
      components: [component(mash.id, 'Mash')],
    });

    // Standing alone, the parent doesn't even see the mash's milk.
    expect(pantryCoverageForRecipe(steak, [milk], now, []))
      .toEqual({ total: 1, catalogMatches: 0, probablyHave: 0, viaSubstitute: 0, percent: null });

    expect(pantryCoverageForRecipe(steak, [milk], now, [], new Map([[steak.id, steak], [mash.id, mash]])))
      .toEqual({ total: 2, catalogMatches: 1, probablyHave: 1, viaSubstitute: 0, percent: 50 });
  });

  // #1568 — viaSubstitute is counted, but percent stays a direct-match-only
  // number: a substitute is real (user-authored) but not the same fact.
  it('counts a substitute-covered line without folding it into percent', () => {
    const butter = item('Butter', { nameKey: 'butter', purchaseCount: 0 });
    const margarine = item('Margarine', {
      nameKey: 'margarine', purchaseCount: 3, createdAt: daysAgo(90), lastPurchasedAt: daysAgo(10),
    });
    const r = recipe('Cake', {
      ingredients: [ing('Butter', { nameKey: 'butter' }), ing('Eggs', { nameKey: 'eggs' })],
    });
    expect(pantryCoverageForRecipe(r, [butter, margarine], now, [], undefined, [sub(butter.id, margarine.id)]))
      .toEqual({ total: 2, catalogMatches: 1, probablyHave: 0, viaSubstitute: 1, percent: 0 });
  });
});

describe('pantryCoverageFacts', () => {
  it('is null for a recipe with no ingredients', () => {
    expect(pantryCoverageFacts({ total: 0, catalogMatches: 0, probablyHave: 0, viaSubstitute: 0, percent: null })).toEqual([]);
  });

  it('names the degraded state rather than showing 0% when nothing is in the catalog at all', () => {
    expect(pantryCoverageFacts({ total: 3, catalogMatches: 0, probablyHave: 0, viaSubstitute: 0, percent: null }))
      .toEqual(['None of these have been on your list yet']);
  });

  // The wording names catalog membership rather than purchase history, because
  // that's the branch's actual condition: a catalogued-but-never-bought row
  // takes the *other* branch and renders a real 0, so "no purchase history"
  // described both states while only gating one.
  it('still renders a fraction for a catalogued line nobody has bought', () => {
    expect(pantryCoverageFacts({ total: 3, catalogMatches: 3, probablyHave: 0, viaSubstitute: 0, percent: 0 }))
      .toEqual(['0 of 3 likely on hand']);
  });

  it('renders the fraction, including a real 0, once there is history to judge from', () => {
    expect(pantryCoverageFacts({ total: 4, catalogMatches: 1, probablyHave: 1, viaSubstitute: 0, percent: 25 })).toEqual(['1 of 4 likely on hand']);
    expect(pantryCoverageFacts({ total: 1, catalogMatches: 1, probablyHave: 0, viaSubstitute: 0, percent: 0 })).toEqual(['0 of 1 likely on hand']);
  });

  // #1568 — the trailing clause, never folded into the fraction.
  it('appends the substitute clause on its own, whatever the base state is', () => {
    expect(pantryCoverageFacts({ total: 4, catalogMatches: 1, probablyHave: 1, viaSubstitute: 1, percent: 25 }))
      .toEqual(['1 of 4 likely on hand', '1 with a substitute']);
    expect(pantryCoverageFacts({ total: 4, catalogMatches: 1, probablyHave: 1, viaSubstitute: 2, percent: 25 }))
      .toEqual(['1 of 4 likely on hand', '2 with a substitute']);
  });
});

describe('suggestRecipesForEmptyNight', () => {
  const now = new Date(2026, 7, 12);

  it('excludes a recipe with no catalog overlap', () => {
    const r = recipe('Ragù', { ingredients: [ing('Saffron', { nameKey: 'saffron' })] });
    expect(suggestRecipesForEmptyNight([r], [], now, [])).toEqual([]);
  });

  it('excludes a recipe under the coverage floor even with a real overlap', () => {
    const r = recipe('Mostly missing', {
      ingredients: Array.from({ length: 11 }, (_, i) => ing(`Ingredient ${i}`, { nameKey: `ingredient-${i}` })),
    });
    const items = [item('Ingredient 0', { nameKey: 'ingredient-0' })];
    expect(suggestRecipesForEmptyNight([r], items, now, [])).toEqual([]);
  });

  // #1568 — a substitute link can only ever exist between two rows that are
  // already catalog items, so it never grows the denominator a name with no
  // catalog row at all is missing from. It's a nudge to the ranking of
  // recipes that already clear the floor, never a way past the floor itself.
  it('does not let a substitute link push a recipe over the coverage floor', () => {
    const r = recipe('Mostly missing', {
      ingredients: Array.from({ length: 11 }, (_, i) => ing(`Ingredient ${i}`, { nameKey: `ingredient-${i}` })),
    });
    const items = [
      item('Ingredient 0', { nameKey: 'ingredient-0' }),
      item('Ingredient 1', { nameKey: 'ingredient-1' }),
    ];
    expect(
      suggestRecipesForEmptyNight([r], items, now, [], 3, [sub(items[0].id, items[1].id)])
    ).toEqual([]);
  });

  it('ranks full coverage above partial', () => {
    const full = recipe('Full', { ingredients: [ing('Onions', { nameKey: 'onions' })] });
    const partial = recipe('Partial', {
      ingredients: [ing('Onions', { nameKey: 'onions' }), ing('Saffron', { nameKey: 'saffron' })],
    });
    const items = [item('Onions', { nameKey: 'onions' })];
    expect(suggestRecipesForEmptyNight([partial, full], items, now, []).map(r => r.name)).toEqual(['Full', 'Partial']);
  });

  it('respects the limit', () => {
    const items = [item('Onions', { nameKey: 'onions' })];
    const recipes = ['A', 'B', 'C', 'D'].map(name =>
      recipe(name, { ingredients: [ing('Onions', { nameKey: 'onions' })] })
    );
    expect(suggestRecipesForEmptyNight(recipes, items, now, [], 2)).toHaveLength(2);
  });

  it('ranks a recipe cooked last night below the same-coverage one that has never been cooked (#1103)', () => {
    const items = [item('Onions', { nameKey: 'onions' })];
    const cookedLastNight = recipe('Cooked last night', {
      ingredients: [ing('Onions', { nameKey: 'onions' })],
      cookCount: 3,
      lastCookedAt: new Date(now.getTime() - 86_400_000).toISOString(),
    });
    const neverCooked = recipe('Never cooked', { ingredients: [ing('Onions', { nameKey: 'onions' })] });
    expect(suggestRecipesForEmptyNight([cookedLastNight, neverCooked], items, now, []).map(r => r.name))
      .toEqual(['Never cooked', 'Cooked last night']);
  });
});

describe('formatServingsRange', () => {
  it('is null with no servings', () => {
    expect(formatServingsRange(null, null)).toBeNull();
    expect(formatServingsRange(null, 6)).toBeNull();
  });

  it('renders a plain count with no max, or a max that does not exceed it', () => {
    expect(formatServingsRange(4, null)).toBe('4');
    expect(formatServingsRange(4, 4)).toBe('4');
    expect(formatServingsRange(4, 2)).toBe('4');
  });

  it('renders a range when the max exceeds the low end', () => {
    expect(formatServingsRange(4, 6)).toBe('4-6');
  });
});

describe('looksLikeBareUrl', () => {
  it('recognises a pasted link on its own', () => {
    expect(looksLikeBareUrl('https://cooking.nytimes.com/recipes/1020000-chili')).toBe(true);
    expect(looksLikeBareUrl('  http://example.com/x  ')).toBe(true);
    expect(looksLikeBareUrl('www.seriouseats.com/best-chili')).toBe(true);
  });

  it('recognises several links pasted together', () => {
    expect(looksLikeBareUrl('https://a.com/one\n\nhttps://b.com/two')).toBe(true);
  });

  it('lets a real paste through even when it mentions a link', () => {
    expect(looksLikeBareUrl('Chili\n2 cans black beans\nadapted from https://a.com')).toBe(false);
    expect(looksLikeBareUrl('adapted from https://a.com, but with less salt')).toBe(false);
  });

  it('is false for nothing at all, so an empty box is not an error', () => {
    expect(looksLikeBareUrl('')).toBe(false);
    expect(looksLikeBareUrl('   \n  ')).toBe(false);
  });

  it('is false for ordinary text', () => {
    expect(looksLikeBareUrl('2 cups flour')).toBe(false);
  });
});

describe('recipeHasMethod', () => {
  it('is true for a recipe with structured steps', () => {
    expect(recipeHasMethod(recipe('Chilli', {
      steps: [{ id: 's1', text: 'Simmer.' }],
    }))).toBe(true);
  });

  it('is true for a recipe whose method is still a notes blob', () => {
    // Every recipe predating Recipe.steps is this shape, which is most of them.
    expect(recipeHasMethod(recipe('Chilli', { notes: 'Soften the onion, then simmer.' }))).toBe(true);
  });

  it('is false for a recipe with neither', () => {
    expect(recipeHasMethod(recipe('Chilli'))).toBe(false);
    expect(recipeHasMethod(recipe('Chilli', { notes: '   \n ' }))).toBe(false);
  });

  it('shrugs off a missing recipe', () => {
    expect(recipeHasMethod(null)).toBe(false);
    expect(recipeHasMethod(undefined)).toBe(false);
  });
});

describe('recipeHasPrepTasks', () => {
  it('is true for a recipe with a prep task', () => {
    expect(recipeHasPrepTasks(recipe('Chilli', {
      prepTasks: [{ id: 'p1', title: 'Soak the beans', offsetDays: -1, reminderOffsetMinutes: null }],
    }))).toBe(true);
  });

  it('is false for a recipe with none', () => {
    expect(recipeHasPrepTasks(recipe('Chilli'))).toBe(false);
  });

  it('shrugs off a missing recipe', () => {
    expect(recipeHasPrepTasks(null)).toBe(false);
    expect(recipeHasPrepTasks(undefined)).toBe(false);
  });
});

describe('recipeHasAttribution', () => {
  it('is true for any one of the fields on its own', () => {
    // Independent by design — a recipe can name a person and no publication.
    expect(recipeHasAttribution(recipe('Chilli', { sourceUrl: 'https://example.com/c' }))).toBe(true);
    expect(recipeHasAttribution(recipe('Chilli', { source: 'NYT Cooking' }))).toBe(true);
    expect(recipeHasAttribution(recipe('Chilli', { author: 'Alison Roman' }))).toBe(true);
  });

  it('counts the legacy sourceName, which old recipes may still carry alone', () => {
    expect(recipeHasAttribution(recipe('Chilli', { sourceName: 'Alison Roman, Nothing Fancy' })))
      .toBe(true);
  });

  it('is false when every field is empty', () => {
    expect(recipeHasAttribution(recipe('Chilli'))).toBe(false);
  });

  it('shrugs off a missing recipe', () => {
    expect(recipeHasAttribution(null)).toBe(false);
    expect(recipeHasAttribution(undefined)).toBe(false);
  });
});

describe('parseServingsRange', () => {
  it('reads a plain count', () => {
    expect(parseServingsRange('4')).toEqual({ servings: 4, servingsMax: null });
  });

  it('reads a range however it is written', () => {
    for (const text of ['4-6', '4 - 6', '4 to 6', '4–6', 'Serves 4 to 6']) {
      expect(parseServingsRange(text)).toEqual({ servings: 4, servingsMax: 6 });
    }
  });

  // Same rule setServings applies: a top that doesn't beat its bottom is not
  // a range, so it's dropped rather than stored as one.
  it('drops a max that does not beat its min', () => {
    expect(parseServingsRange('6-4')).toEqual({ servings: 6, servingsMax: null });
    expect(parseServingsRange('4-4')).toEqual({ servings: 4, servingsMax: null });
  });

  it('round-trips its own formatting', () => {
    for (const [servings, max] of [[4, null], [4, 6], [10, null]] as const) {
      const text = formatServingsRange(servings, max)!;
      expect(parseServingsRange(text)).toEqual({ servings, servingsMax: max });
    }
  });

  it('is null when there is no usable number', () => {
    expect(parseServingsRange('')).toBeNull();
    expect(parseServingsRange('a few')).toBeNull();
    expect(parseServingsRange('0')).toBeNull();
  });
});

describe('defaultChoiceGroupLabel', () => {
  it('joins the options with "or" while that fits the label cap', () => {
    expect(defaultChoiceGroupLabel(['Serrano', 'Jalapeño'])).toBe('Serrano or Jalapeño');
    expect(defaultChoiceGroupLabel(['Shishito', 'Jalapeño pepper'])).toBe('Shishito or Jalapeño pepper');
  });

  it('names the first option and a count instead of clipping a word', () => {
    const label = defaultChoiceGroupLabel(['Dandelion greens', 'Mustard greens', 'Spinach']);
    expect(label).toBe('Dandelion greens or 2 more');
  });

  it('shortens a first option that is itself too long, and never exceeds the cap', () => {
    const label = defaultChoiceGroupLabel([
      'Extra virgin cold pressed olive oil from the first harvest', 'Butter', 'Ghee',
    ]);
    expect(label.length).toBeLessThanOrEqual(40);
    expect(label.endsWith(' or 2 more')).toBe(true);
  });

  it('ignores blanks and handles a single or empty list', () => {
    expect(defaultChoiceGroupLabel(['  ', 'Butter'])).toBe('Butter');
    expect(defaultChoiceGroupLabel([])).toBe('');
  });
});

describe('splitIngredientAnd', () => {
  const line = (name: string, quantity = '') => splitIngredientAnd({ name, quantity });

  it('keeps each amount with the thing it was written beside', () => {
    expect(line('flour and 1 cup sugar', '1 cup')).toEqual([
      { name: 'flour', quantity: '1 cup' },
      { name: 'sugar', quantity: '1 cup' },
    ]);
  });

  it('gives a part with no amount of its own none, rather than sharing the first', () => {
    expect(line('flour and sugar', '1 cup')).toEqual([
      { name: 'flour', quantity: '1 cup' },
      { name: 'sugar', quantity: '' },
    ]);
  });

  it('splits a bare pair with no amounts at all', () => {
    expect(line('salt and pepper')).toEqual([
      { name: 'salt', quantity: '' },
      { name: 'pepper', quantity: '' },
    ]);
  });

  it('hands a trailing "to taste" to every part without an amount', () => {
    expect(line('salt and pepper to taste')).toEqual([
      { name: 'salt', quantity: 'to taste' },
      { name: 'pepper', quantity: 'to taste' },
    ]);
    expect(line('salt and 1 tsp pepper to taste', '')).toEqual([
      { name: 'salt', quantity: 'to taste' },
      { name: 'pepper', quantity: '1 tsp' },
    ]);
  });

  it('refuses a later part carrying a number that is not an amount', () => {
    expect(line('lemon juice and zest of 1 lemon')).toBeNull();
  });

  it('is null for a line that does not split', () => {
    expect(line('half and half', '1 cup')).toBeNull();
    expect(line('garlic')).toBeNull();
  });
});

describe('splitImportedAlternatives', () => {
  type Row = {
    name: string; quantity: string; aisle: string; section: string | null; prep: string | null;
    choiceGroup?: string | null; purpose?: string;
  };
  const row = (name: string, extra: Partial<Row> = {}): Row => ({
    name, quantity: '1 tbsp', aisle: 'Pantry', section: null, prep: null, ...extra,
  });

  it('turns an "x or y" row into one row per option sharing a choice group', () => {
    const out = splitImportedAlternatives([row('red shatta or rose harissa', { prep: 'chopped', section: 'Sauce' })]);
    expect(out.map(r => r.name)).toEqual(['red shatta', 'rose harissa']);
    expect(new Set(out.map(r => r.choiceGroup)).size).toBe(1);
    expect(out[0].choiceGroup).toBe('red shatta or rose harissa');
    // The slot's amount, prep, section and aisle are true of each option.
    for (const r of out) {
      expect(r).toMatchObject({ quantity: '1 tbsp', aisle: 'Pantry', prep: 'chopped', section: 'Sauce' });
    }
  });

  it('keeps fields only one path carries, and the order of the rows around it', () => {
    const out = splitImportedAlternatives([
      row('garlic'),
      row('butter or margarine', { purpose: 'for frying' }),
      row('salt'),
    ]);
    expect(out.map(r => r.name)).toEqual(['garlic', 'butter', 'margarine', 'salt']);
    expect(out[1]).toMatchObject({ purpose: 'for frying' });
    expect(out[0].choiceGroup).toBeUndefined();
  });

  it('returns a row that is already a choice, or not a safe split, untouched', () => {
    const grouped = row('butter or margarine', { choiceGroup: 'Fat' });
    const stock = row('chicken or vegetable stock');
    const out = splitImportedAlternatives([grouped, stock]);
    expect(out).toEqual([grouped, stock]);
  });

  it('feeds normalizeIngredient a choice group it keeps', () => {
    const [first] = splitImportedAlternatives([row('butter or margarine')]);
    expect(normalizeIngredient(first)?.choiceGroup).toBe('butter or margarine');
  });
});
