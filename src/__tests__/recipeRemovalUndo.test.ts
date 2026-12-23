import { undoRecipeRemoval, undoRowRemoval } from '../utils/recipeRemovalUndo';
import type { Recipe } from '../types';

type Row = { id: string; text: string };
const row = (id: string, text = id): Row => ({ id, text });

describe('undoRowRemoval', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(id => row(id));

  it('puts a row back where it was', () => {
    expect(undoRowRemoval([a, b, c], [a, c], [a, c])).toEqual([a, b, c]);
    expect(undoRowRemoval([a, b, c], [b, c], [b, c])).toEqual([a, b, c]);
  });

  it('puts several back in their old order', () => {
    expect(undoRowRemoval([a, b, c, d], [a], [a])).toEqual([a, b, c, d]);
    expect(undoRowRemoval([a, b], [], [])).toEqual([a, b]);
  });

  it('keeps what was added, reworded and removed since', () => {
    const added = row('new');
    const reworded = { ...a, text: 'A, chopped' };
    // c went by hand after b did, so undoing b leaves c gone.
    expect(undoRowRemoval([a, b, c], [a, c], [reworded, added])).toEqual([reworded, b, added]);
  });

  it('does not double a row that is already back', () => {
    expect(undoRowRemoval([a, b], [a], [a, b])).toEqual([a, b]);
  });

  it('gives a row the removal changed its old value, unless it was edited since', () => {
    const freed = { ...a, text: 'freed' };
    expect(undoRowRemoval([a, b], [freed], [freed])).toEqual([a, b]);
    // A sync hands back an equal row that isn't the same object.
    expect(undoRowRemoval([a, b], [freed], [{ ...freed }])).toEqual([a, b]);
    const edited = { ...a, text: 'edited' };
    expect(undoRowRemoval([a, b], [freed], [edited])).toEqual([edited, b]);
  });
});

describe('undoRecipeRemoval', () => {
  const recipe = (over: Partial<Recipe>): Recipe =>
    ({ ingredients: [], components: [], steps: [], prepTasks: [], ovenTempStepId: null, notes: '', ...over }) as unknown as Recipe;
  const steps = [row('s1'), row('s2')] as unknown as Recipe['steps'];

  it('sends the oven temperature back to its step, unless it was moved', () => {
    const before = recipe({ steps, ovenTempStepId: 's2' });
    const after = recipe({ steps: [steps[0]!], ovenTempStepId: null });
    expect(undoRecipeRemoval(before, after, after)).toMatchObject({ steps, ovenTempStepId: 's2' });
    expect(undoRecipeRemoval(before, after, { ...after, ovenTempStepId: 's1' }).ovenTempStepId).toBe('s1');
  });

  it('leaves the rest of the recipe as it is now', () => {
    const before = recipe({ steps, notes: 'old' });
    const after = recipe({ steps: [steps[0]!], notes: 'old' });
    expect(undoRecipeRemoval(before, after, { ...after, notes: 'new' }).notes).toBe('new');
  });
});
