import type { Recipe } from '../types';

/**
 * Puts back the rows a removal took off a recipe, into the recipe as it stands
 * now.
 *
 * Undo elsewhere restores the row it snapshotted, which works because the row
 * is the thing that was deleted. Here the row is one line of a recipe, and only
 * removals register an undo: an ingredient added or a step reworded since isn't
 * on the stack. Writing the old recipe back would silently take those with it.
 */

const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * `before` and `after` are the list either side of the removal, `now` is the
 * list being undone into. A removed row goes back behind the row it used to
 * follow (or the nearest one above it that is still there). A row the removal
 * changed in passing (a choice group left with one option, a dish re-anchored)
 * gets its old value back unless it has been edited since.
 */
export function undoRowRemoval<T extends { id: string }>(
  before: readonly T[],
  after: readonly T[],
  now: readonly T[]
): T[] {
  const beforeById = new Map(before.map(row => [row.id, row]));
  const afterById = new Map(after.map(row => [row.id, row]));
  const next = now.map(row => {
    const was = beforeById.get(row.id);
    const left = afterById.get(row.id);
    return was && left && was !== left && same(row, left) ? was : row;
  });
  before.forEach((row, index) => {
    if (afterById.has(row.id) || next.some(r => r.id === row.id)) return;
    let at = 0;
    for (let i = index - 1; i >= 0; i--) {
      const found = next.findIndex(r => r.id === before[i]!.id);
      if (found >= 0) {
        at = found + 1;
        break;
      }
    }
    next.splice(at, 0, row);
  });
  return next;
}

/** `undoRowRemoval` over every list a recipe removal can touch. */
export function undoRecipeRemoval(before: Recipe, after: Recipe, now: Recipe): Recipe {
  return {
    ...now,
    ingredients: undoRowRemoval(before.ingredients, after.ingredients, now.ingredients),
    components: undoRowRemoval(before.components, after.components, now.components),
    steps: undoRowRemoval(before.steps, after.steps, now.steps),
    prepTasks: undoRowRemoval(before.prepTasks, after.prepTasks, now.prepTasks),
    // Removing the step the oven is set at sends the temperature back to
    // "before you start". It follows the step home, unless it has been moved.
    ovenTempStepId: now.ovenTempStepId === after.ovenTempStepId ? before.ovenTempStepId : now.ovenTempStepId,
  };
}
