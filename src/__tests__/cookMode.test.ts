import {
  clampStepIndex,
  cookNotesPanel,
  cookSteps,
  cookTextMetrics,
  describeStepPosition,
  hasMiseEnPlace,
  moveCook,
  parseCookTextSize,
  stepsFromNotes,
} from '../utils/cookMode';
import { recipeMap } from '../utils/recipeComponents';
import type { Recipe, RecipeComponent, RecipeStep } from '../types';

let seq = 0;

function step(text: string): RecipeStep {
  return { id: `s-${++seq}`, text };
}

function recipe(id: string, name: string, overrides: Partial<Recipe> = {}): Recipe {
  return {
    backfillDismissedFields: [],
    id,
    name,
    nameKey: name.toLowerCase(),
    notes: '',
    sourceUrl: null,
    sourceName: null,
    author: null,
    source: null,
    servings: null,
    mealType: null,
    tags: [],
    ingredients: [],
    emptySections: [],
    emptyStepSections: [],
    components: [],
    blanks: [],
    prepTasks: [],
    steps: [],
    sortOrder: ++seq,
    createdAt: '2026-01-01T00:00:00.000Z',
    servingsMax: null,
    recipeYield: null,
    cookedWeightG: null,
    leftoverKeepDays: null, ovenTemp: null, ovenTempUnit: 'F', ovenTempStepId: null,
    imagePath: null,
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
    cookCount: 0,
    lastCookedAt: null,
    vote: null,
    upNext: false,
    upNextOrder: 0,
  };
}

function link(recipeId: string, name: string, choiceGroup: string | null = null): RecipeComponent {
  return { id: `c-${++seq}`, recipeId, name, choiceGroup };
}

describe('stepsFromNotes', () => {
  it('is empty for a blank blob', () => {
    expect(stepsFromNotes('')).toEqual([]);
    expect(stepsFromNotes('   \n  \n ')).toEqual([]);
  });

  it('splits a blob with blank lines on the blank lines, keeping wrapped lines together', () => {
    const notes = [
      'Bring a large pot of salted water to a boil',
      'and add the potatoes.',
      '',
      'Drain, then mash with the butter.',
    ].join('\n');
    expect(stepsFromNotes(notes)).toEqual([
      'Bring a large pot of salted water to a boil\nand add the potatoes.',
      'Drain, then mash with the butter.',
    ]);
  });

  it('splits a blob with no blank lines on every newline', () => {
    expect(stepsFromNotes('Preheat the oven.\nSift the flour.\nBake for 20 minutes.')).toEqual([
      'Preheat the oven.',
      'Sift the flour.',
      'Bake for 20 minutes.',
    ]);
  });

  it('reads CRLF blank lines as blank lines rather than falling through to the newline split', () => {
    const notes = 'Sear the steak\r\nfor three minutes a side.\r\n\r\nRest it before slicing.';
    expect(stepsFromNotes(notes)).toEqual([
      'Sear the steak\r\nfor three minutes a side.',
      'Rest it before slicing.',
    ]);
  });

  it('never splits a blob with no line breaks — one step, sentences left alone', () => {
    const notes = 'Add 1.5 cups of stock. Simmer until reduced. Season to taste.';
    expect(stepsFromNotes(notes)).toEqual([notes]);
  });

  it('takes a leading enumerator off, since cook mode numbers the steps itself', () => {
    expect(
      stepsFromNotes('1. Preheat the oven.\n2) Sift the flour.\n(3) Bake.\nStep 4: Cool.\n- Serve.\n• Eat.')
    ).toEqual(['Preheat the oven.', 'Sift the flour.', 'Bake.', 'Cool.', 'Serve.', 'Eat.']);
  });

  it('leaves a leading number that is part of the instruction alone', () => {
    expect(stepsFromNotes('350 degrees, fan off.\n2 cups flour, sifted.\n1.5 cups of stock.')).toEqual([
      '350 degrees, fan off.',
      '2 cups flour, sifted.',
      '1.5 cups of stock.',
    ]);
  });

  it('refuses a strip that would leave nothing behind', () => {
    expect(stepsFromNotes('Preheat.\n1.')).toEqual(['Preheat.', '1.']);
  });
});

describe('cookNotesPanel', () => {
  it('is null when the notes are the method, so the steps are not shown twice', () => {
    expect(cookNotesPanel(recipe('r', 'Soup', { notes: 'Simmer for an hour.' }))).toBeNull();
  });

  it('is null for a recipe with steps and blank notes', () => {
    expect(cookNotesPanel(recipe('r', 'Soup', { steps: [step('Simmer.')], notes: ' \n ' }))).toBeNull();
  });

  it('returns the trimmed notes and the first non-blank line as the preview', () => {
    const panel = cookNotesPanel(
      recipe('r', 'Soup', { steps: [step('Simmer.')], notes: '\n  Double the garlic.\n\nFreezes well.\n' })
    );
    expect(panel).toEqual({ text: 'Double the garlic.\n\nFreezes well.', preview: 'Double the garlic.' });
  });
});

describe('cookSteps', () => {
  it('reads a plain recipe’s own steps in order', () => {
    const r = recipe('r1', 'Salmon', { steps: [step('Heat the pan'), step('Cook the fish')] });
    const out = cookSteps(r, recipeMap([r]));
    expect(out.map(s => s.text)).toEqual(['Heat the pan', 'Cook the fish']);
    expect(out.every(s => s.whole && !s.fromNotes)).toBe(true);
    expect(out.map(s => s.id)).toEqual(r.steps.map(s => s.id));
  });

  it('falls back to the notes blob for a recipe with no structured steps', () => {
    const r = recipe('r1', 'Steak', { notes: 'Get the pan hot.\nSear three minutes a side.' });
    const out = cookSteps(r, recipeMap([r]));
    expect(out.map(s => s.text)).toEqual(['Get the pan hot.', 'Sear three minutes a side.']);
    expect(out.every(s => s.fromNotes)).toBe(true);
    // Synthesized, and never a RecipeStep id — nothing writes these back.
    expect(out.map(s => s.id)).toEqual(['r1:notes:0', 'r1:notes:1']);
  });

  it('carries a step’s kept note, and never one for a step read out of notes', () => {
    const r = recipe('r1', 'Salmon', {
      steps: [{ ...step('Heat the pan'), note: 'Hotter than feels right.' }, step('Cook the fish')],
    });
    const out = cookSteps(r, recipeMap([r]));
    expect(out[0].note).toBe('Hotter than feels right.');
    expect(out[1].note).toBeNull();

    // A notes step has no row to hold one, the same reason its id is
    // synthesized — see CookStep.note.
    const blob = recipe('r2', 'Steak', { notes: 'Get the pan hot.\nSear it.' });
    expect(cookSteps(blob, recipeMap([blob])).every(s => s.note === null)).toBe(true);
  });

  it('prefers structured steps over notes on the same recipe', () => {
    const r = recipe('r1', 'Steak', { notes: 'Old method blob.', steps: [step('Sear it')] });
    expect(cookSteps(r, recipeMap([r])).map(s => s.text)).toEqual(['Sear it']);
  });

  it('takes a component’s steps too, after the root’s, attributed to the component', () => {
    const mash = recipe('r2', 'Mashed potatoes', { steps: [step('Boil the potatoes')] });
    const steak = recipe('r1', 'Steak', {
      steps: [step('Sear the steak')],
      components: [link(mash.id, 'Mashed potatoes')],
    });
    const out = cookSteps(steak, recipeMap([steak, mash]));
    expect(out.map(s => s.text)).toEqual(['Sear the steak', 'Boil the potatoes']);
    expect(out.map(s => s.whole)).toEqual([true, false]);
    expect(out.map(s => s.recipe.name)).toEqual(['Steak', 'Mashed potatoes']);
  });

  it('falls back to notes per node, so a component with only notes still contributes', () => {
    const mash = recipe('r2', 'Mashed potatoes', { notes: 'Boil them.\nMash them.' });
    const steak = recipe('r1', 'Steak', {
      steps: [step('Sear the steak')],
      components: [link(mash.id, 'Mashed potatoes')],
    });
    const out = cookSteps(steak, recipeMap([steak, mash]));
    expect(out.map(s => s.text)).toEqual(['Sear the steak', 'Boil them.', 'Mash them.']);
    expect(out.map(s => s.fromNotes)).toEqual([false, true, true]);
  });

  it('reads only the chosen option of an either/or component', () => {
    const mash = recipe('r2', 'Mashed potatoes', { steps: [step('Boil the potatoes')] });
    const roast = recipe('r3', 'Roast potatoes', { steps: [step('Heat the oil')] });
    const steak = recipe('r1', 'Steak', {
      steps: [step('Sear the steak')],
      components: [link(mash.id, 'Mashed potatoes', 'Potatoes'), link(roast.id, 'Roast potatoes', 'Potatoes')],
    });
    const byId = recipeMap([steak, mash, roast]);
    // Unresolved reads the default — the group's first link in list order.
    expect(cookSteps(steak, byId).map(s => s.text)).toEqual(['Sear the steak', 'Boil the potatoes']);
    const chosen = { chosen: [steak.components[1].id] };
    expect(cookSteps(steak, byId, chosen).map(s => s.text)).toEqual(['Sear the steak', 'Heat the oil']);
  });

  it('opens a heading where a step’s section first differs from the one before it', () => {
    const r = recipe('r1', 'Stir fry', {
      steps: [
        { ...step('Press the tofu'), section: 'For the tofu' },
        { ...step('Fry the tofu'), section: 'For the tofu' },
        { ...step('Make the sauce'), section: 'For the sauce' },
        step('Plate it up'),
      ],
    });
    const out = cookSteps(r, recipeMap([r]));
    expect(out.map(s => s.section)).toEqual(['For the tofu', null, 'For the sauce', null]);
  });

  it('is null for a step read out of notes, which has no section to read', () => {
    const r = recipe('r1', 'Steak', { notes: 'Get the pan hot.\nSear it.' });
    expect(cookSteps(r, recipeMap([r])).every(s => s.section === null)).toBe(true);
  });

  it('reopens a heading at a dish boundary even when the label collides with the one before it', () => {
    const mash = recipe('r2', 'Mashed potatoes', { steps: [{ ...step('Boil the potatoes'), section: 'Sauce' }] });
    const steak = recipe('r1', 'Steak', {
      steps: [{ ...step('Reduce the pan sauce'), section: 'Sauce' }],
      components: [link(mash.id, 'Mashed potatoes')],
    });
    const out = cookSteps(steak, recipeMap([steak, mash]));
    // Both open "Sauce" — the root's own line and the component's first —
    // because they're separate recipes' vocabularies, not a continuation.
    expect(out.map(s => s.section)).toEqual(['Sauce', 'Sauce']);
  });

  it('is empty for a recipe with neither steps nor notes', () => {
    const r = recipe('r1', 'Nothing written down');
    expect(cookSteps(r, recipeMap([r]))).toEqual([]);
  });

  it('contributes a shared component once, not once per parent path', () => {
    const mash = recipe('r3', 'Mash', { steps: [step('Boil')] });
    const plate = recipe('r2', 'Plate', { steps: [step('Warm it')], components: [link(mash.id, 'Mash')] });
    const root = recipe('r1', 'Dinner', {
      steps: [step('Start')],
      components: [link(plate.id, 'Plate'), link(mash.id, 'Mash')],
    });
    expect(cookSteps(root, recipeMap([root, plate, mash])).map(s => s.text)).toEqual([
      'Start',
      'Warm it',
      'Boil',
    ]);
  });
});

describe('cookSteps with conditional steps', () => {
  const serrano = { id: 'i-s', name: 'serrano', nameKey: 'serrano', quantity: '', aisle: null, prep: null, purpose: null, section: null, choiceGroup: 'Pepper' };
  const jalapeno = { id: 'i-j', name: 'jalapeño', nameKey: 'jalapeño', quantity: '', aisle: null, prep: null, purpose: null, section: null, choiceGroup: 'Pepper' };

  const build = () => {
    const steps: RecipeStep[] = [
      { id: 'a', text: 'Chop the pepper.' },
      { id: 'b', text: 'Seed the jalapeño.', onlyWhen: ['i-j'] },
      { id: 'c', text: 'Keep the serrano whole.', onlyWhen: ['i-s'] },
      { id: 'd', text: 'Serve.' },
    ];
    return recipe('r', 'Salsa', { ingredients: [serrano, jalapeno], steps });
  };

  it('drops the steps for the option that is not cooked', () => {
    const r = build();
    expect(cookSteps(r, recipeMap([r])).map(s => s.id)).toEqual(['a', 'c', 'd']);
    expect(cookSteps(r, recipeMap([r]), { chosen: ['i-j'] }).map(s => s.id)).toEqual(['a', 'b', 'd']);
  });

  it('hands a section heading to the next shown step when its opener is hidden', () => {
    const r = recipe('r', 'Salsa', {
      ingredients: [serrano, jalapeno],
      steps: [
        { id: 'a', text: 'Hidden opener.', section: 'Peppers', onlyWhen: ['i-j'] },
        { id: 'b', text: 'Shown.', section: 'Peppers' },
      ],
    });
    const out = cookSteps(r, recipeMap([r]));
    expect(out.map(s => s.id)).toEqual(['b']);
    expect(out[0].section).toBe('Peppers');
  });

  it('does not fall back to notes when every step is filtered out', () => {
    const r = recipe('r', 'Salsa', {
      ingredients: [serrano, jalapeno],
      notes: 'Some old notes.',
      steps: [{ id: 'a', text: 'Only for jalapeño.', onlyWhen: ['i-j'] }],
    });
    expect(cookSteps(r, recipeMap([r]))).toEqual([]);
  });
});

describe('clampStepIndex', () => {
  it('is -1 for an empty method — the one case with no step to be on', () => {
    expect(clampStepIndex(0, 0)).toBe(-1);
    expect(clampStepIndex(3, 0)).toBe(-1);
  });

  it('pulls a stale index back onto the last step when the method shrinks', () => {
    expect(clampStepIndex(7, 3)).toBe(2);
  });

  it('floors a negative or non-finite index at the first step', () => {
    expect(clampStepIndex(-1, 3)).toBe(0);
    expect(clampStepIndex(NaN, 3)).toBe(0);
  });

  it('leaves an index already in range alone', () => {
    expect(clampStepIndex(1, 3)).toBe(1);
  });
});

describe('moveCook', () => {
  const ctx = { stepCount: 3, hasMise: true };
  const at = (rawIndex: number, finished = false) => ({ rawIndex, finished });

  it('goes from the ingredients through the steps to the end, and back', () => {
    expect(moveCook(at(-1), 'next', ctx)).toEqual(at(0));
    expect(moveCook(at(0), 'next', ctx)).toEqual(at(1));
    expect(moveCook(at(2), 'next', ctx)).toEqual(at(2, true));
    expect(moveCook(at(2, true), 'back', ctx)).toEqual(at(2));
    expect(moveCook(at(1), 'back', ctx)).toEqual(at(0));
    expect(moveCook(at(0), 'back', ctx)).toEqual(at(-1));
  });

  it('stays where it is at either end', () => {
    expect(moveCook(at(2, true), 'next', ctx)).toEqual(at(2, true));
    expect(moveCook(at(-1), 'back', ctx)).toEqual(at(-1));
    expect(moveCook(at(0), 'back', { ...ctx, hasMise: false })).toEqual(at(0));
    expect(moveCook(at(0), 'next', { stepCount: 0, hasMise: true })).toEqual(at(0));
  });

  it('reads an index past a method that lost steps as its last one', () => {
    expect(moveCook(at(7), 'next', ctx)).toEqual(at(2, true));
    expect(moveCook(at(7), 'back', ctx)).toEqual(at(1));
  });

  it('has ingredients to go back to when there is anything to gather', () => {
    expect(hasMiseEnPlace({ ingredients: 0, blanks: 0, ovenSetups: 0 })).toBe(false);
    expect(hasMiseEnPlace({ ingredients: 0, blanks: 0, ovenSetups: 1 })).toBe(true);
  });
});

describe('describeStepPosition', () => {
  it('counts from one, because the cook is being told where they are', () => {
    expect(describeStepPosition(0, 8)).toBe('Step 1 of 8');
    expect(describeStepPosition(2, 8)).toBe('Step 3 of 8');
  });

  it('clamps rather than reporting a step past the end', () => {
    expect(describeStepPosition(9, 3)).toBe('Step 3 of 3');
  });

  it('says nothing at all when there is no method', () => {
    expect(describeStepPosition(0, 0)).toBe('');
  });
});

describe('cook text size', () => {
  it('reads a stored value, and falls back to large for a missing or stale one', () => {
    expect(parseCookTextSize('small')).toBe('small');
    expect(parseCookTextSize('xlarge')).toBe('xlarge');
    expect(parseCookTextSize(null)).toBe('large');
    expect(parseCookTextSize('huge')).toBe('large');
  });

  it('keeps large at the size cook mode has always used and grows with each step', () => {
    expect(cookTextMetrics('large')).toEqual({ fontSize: 28, lineHeight: 38 });
    expect(cookTextMetrics('nonsense')).toEqual({ fontSize: 28, lineHeight: 38 });
    const sizes = (['small', 'medium', 'large', 'xlarge'] as const).map(s => cookTextMetrics(s).fontSize);
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
  });
});

describe('stepsFromNotes: "Step 1 - Preheat"', () => {
  it('takes a dash after a step number off with the number', () => {
    expect(stepsFromNotes('Step 1 - Preheat the oven.\nStep 2 – Mix.')).toEqual(['Preheat the oven.', 'Mix.']);
  });
});
