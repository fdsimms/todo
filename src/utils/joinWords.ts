/**
 * Names in a sentence: "Rewards", "Rewards and Workouts", "Groceries, Rewards
 * and Workouts". For a phrase somebody would say aloud. Separate facts about a
 * row are not a list: they go one per line (`factLines`, `FactRow`).
 */
export function joinAnd(parts: readonly string[]): string {
  return join(parts, 'and');
}

/** The same for a choice: "Work, Vacation or Family". */
export function joinOr(parts: readonly string[]): string {
  return join(parts, 'or');
}

function join(parts: readonly string[], word: 'and' | 'or'): string {
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} ${word} ${parts[parts.length - 1]}`;
}
