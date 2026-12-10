import type { SavedMeal, SavedMealItem } from '../types';

/**
 * Either/or foods inside a saved meal: the broth is one of three, and which
 * one goes in the log is decided each time the meal is logged.
 *
 * **A group is the items sharing a `SavedMealItem.choice` name**, the way a
 * recipe's `choiceGroup` is a label rather than an id. The name is shown over
 * the options ("Broth"), so it is the identity too: a second id would be one
 * more thing to keep in step with nothing to show for it. Two names that read
 * the same ("Broth", "broth ") are one group (`choiceKey`).
 *
 * **An unanswered choice is never defaulted**, the rule `itemEither.ts` already
 * holds for an either-one pair: the log refuses and the screen asks. A pick is
 * the index of the chosen item in `meal.items`, which is stable for as long as
 * a screen holds the meal it was picked from.
 *
 * **One option left is not a choice.** A group of one is read as an ordinary
 * item, so deleting options down to one needs no clean-up, and a stored name
 * on a lone item is harmless.
 */

/**
 * The pick that answers a group with none of its options: no broth today. It
 * is an answer, not a default, so it is chosen like any option and logs
 * nothing from the group.
 */
export const NO_OPTION = -1;

/** The picks made so far: a group's `choiceKey` to the index of the chosen item, or `NO_OPTION`. */
export type ChoicePicks = Record<string, number>;

/** One group of options: its name as typed, and the indexes of its items. */
export interface ChoiceGroup {
  key: string;
  label: string;
  indexes: number[];
}

/** What two groups are compared on, so "Broth" and " broth" are one. */
export function choiceKey(label: string): string {
  return label.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** The name a group is shown under, tidied the same way it is keyed. */
export function choiceLabel(label: string): string {
  return label.trim().replace(/\s+/g, ' ');
}

/** The groups with at least two options, in the order their first option appears. */
export function choiceGroups(items: readonly Pick<SavedMealItem, 'choice'>[]): ChoiceGroup[] {
  const byKey = new Map<string, ChoiceGroup>();
  items.forEach((item, index) => {
    const label = item.choice ? choiceLabel(item.choice) : '';
    if (!label) return;
    const key = choiceKey(label);
    const group = byKey.get(key);
    if (group) group.indexes.push(index);
    else byKey.set(key, { key, label, indexes: [index] });
  });
  return [...byKey.values()].filter(g => g.indexes.length >= 2);
}

/** Whether logging this meal has a question in it. */
export function hasChoices(meal: Pick<SavedMeal, 'items'>): boolean {
  return choiceGroups(meal.items).length > 0;
}

/** The groups a set of picks has not answered, or answered with an index outside the group. */
export function unansweredChoices(items: readonly Pick<SavedMealItem, 'choice'>[], picks: ChoicePicks): ChoiceGroup[] {
  return choiceGroups(items).filter(g => {
    const pick = picks[g.key];
    return pick === undefined || (pick !== NO_OPTION && !g.indexes.includes(pick));
  });
}

export type ChoiceResolution =
  | { ok: true; items: SavedMealItem[] }
  | { ok: false; unanswered: ChoiceGroup[] };

/**
 * The items a log writes: every item outside a group, and the picked one of
 * each group (none of a group answered `NO_OPTION`). The group name is dropped
 * from what comes out, since a logged food is no longer one of several.
 */
export function resolveChoices(items: readonly SavedMealItem[], picks: ChoicePicks): ChoiceResolution {
  const unanswered = unansweredChoices(items, picks);
  if (unanswered.length > 0) return { ok: false, unanswered };
  const grouped = new Map<number, string>();
  for (const g of choiceGroups(items)) for (const i of g.indexes) grouped.set(i, g.key);
  const kept: SavedMealItem[] = [];
  items.forEach((item, i) => {
    const key = grouped.get(i);
    if (key !== undefined && picks[key] !== i) return;
    const { choice: _drop, ...rest } = item;
    kept.push(rest);
  });
  return { ok: true, items: kept };
}

/**
 * The single group a one-tap answer can settle: a task row shows its options
 * as chips only when there is exactly one question. Two or more go to the
 * review sheet, which asks them together.
 */
export function singleChoiceGroup(meal: Pick<SavedMeal, 'items'>): ChoiceGroup | null {
  const groups = choiceGroups(meal.items);
  return groups.length === 1 ? groups[0] : null;
}

/**
 * Puts an item into a group alongside another. The first option of a new group
 * gets the name too, since the group is the name. Returns the items with the
 * name written on `index` and on `added`, which is appended after it.
 */
export function withOption(
  items: readonly SavedMealItem[],
  index: number,
  added: SavedMealItem,
  label: string,
): SavedMealItem[] {
  const name = choiceLabel(label);
  const next = items.map((item, i) => (i === index ? { ...item, choice: name } : item));
  next.splice(index + 1, 0, { ...added, choice: name });
  return next;
}

/** An item taken out of its group ("Not a choice"), leaving the rest of the group as it was. */
export function withoutChoice(item: SavedMealItem): SavedMealItem {
  const { choice: _drop, ...rest } = item;
  return rest;
}

export type NamedPicks =
  | { ok: true; picks: ChoicePicks }
  | { ok: false; reason: string };

/**
 * Picks given by name rather than by index, for a caller that reads the meal
 * as text (the MCP's `log_saved_meal`): a group's name to the label of the
 * option that was had. A refusal names every group still to answer with its
 * options, so the caller can fix the call without another look at the meal.
 */
export function picksFromLabels(items: readonly SavedMealItem[], named: Record<string, string>): NamedPicks {
  const picks: ChoicePicks = {};
  const wanted = new Map(Object.entries(named).map(([group, label]) => [choiceKey(group), label.trim().toLowerCase()]));
  const groups = choiceGroups(items);
  for (const key of wanted.keys()) {
    if (!groups.some(g => g.key === key)) {
      const known = groups.map(g => `"${g.label}"`).join(', ');
      return { ok: false, reason: `This meal has no choice called "${key}".${known ? ` Its choices are ${known}.` : ' It has no choices.'}` };
    }
  }
  const problems: string[] = [];
  for (const group of groups) {
    const options = group.indexes.map(i => items[i].label);
    const label = wanted.get(group.key);
    if (label === undefined) {
      problems.push(`${group.label}: say which one was had (${options.join(', ')})`);
      continue;
    }
    const matches = group.indexes.filter(i => items[i].label.trim().toLowerCase() === label);
    if (matches.length === 1) picks[group.key] = matches[0];
    else problems.push(`${group.label}: ${matches.length === 0 ? `no option called "${label}"` : `more than one option called "${label}"`} (${options.join(', ')})`);
  }
  if (problems.length > 0) return { ok: false, reason: `Pick one option for each choice in this meal. ${problems.join('. ')}.` };
  return { ok: true, picks };
}

/**
 * Every item under one name given another, for "Rename" on a group. Items are
 * matched by `choiceKey`, so the whole group moves together however its
 * members were typed.
 */
export function renameChoice<T extends Pick<SavedMealItem, 'choice'>>(items: readonly T[], fromKey: string, label: string): T[] {
  const name = choiceLabel(label);
  return items.map(item => (item.choice && choiceKey(item.choice) === fromKey ? { ...item, choice: name } : item));
}
