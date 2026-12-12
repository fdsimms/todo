import { medicationKey } from './medicationLog';

/** A subtask line of a medicines checklist, as far as the plan needs to see it. */
export interface ChecklistLine {
  id: string;
  title: string;
  completed: boolean;
}

export interface MedicationChecklistPlan {
  /** Names to add as new unchecked lines. */
  add: string[];
  /** Unchecked lines to delete: a medicine you no longer take. */
  removeIds: string[];
  /** The task's `medicationChecklistSeen` after the plan is applied. */
  seen: string[];
  /** Whether the plan does anything at all (lines to add or remove, or a changed `seen`). */
  changed: boolean;
}

/**
 * What a task made from a `medicationChecklist` item should change to match the
 * medicines you take now (`medicationVocabulary`, archived ones left out).
 *
 * - **A medicine not in `seen` is added** unless some line already names it,
 *   checked or not, so a template that spelled one out by hand doesn't double.
 * - **A medicine in `seen` that is no longer current loses its line if the line
 *   is unchecked.** A checked line stays: it records that you packed it.
 *   Only names the checklist itself offered are ever removed, so a line a
 *   template or a person typed ("Pill organizer") is never touched.
 * - **`seen` keeps what was offered, so a line you delete by hand stays
 *   deleted.** A medicine that stops being current leaves `seen`, so taking it
 *   again later brings its line back.
 */
export function medicationChecklistPlan(
  seen: readonly string[],
  lines: readonly ChecklistLine[],
  current: readonly string[],
): MedicationChecklistPlan {
  const currentByKey = new Map<string, string>();
  current.forEach(name => {
    const key = medicationKey(name);
    if (key && !currentByKey.has(key)) currentByKey.set(key, name);
  });
  const seenSet = new Set(seen);
  const lineKeys = new Set(lines.map(l => medicationKey(l.title)));

  const add: string[] = [];
  const nextSeen: string[] = [];
  currentByKey.forEach((name, key) => {
    nextSeen.push(key);
    if (!seenSet.has(key) && !lineKeys.has(key)) add.push(name);
  });

  const gone = new Set(seen.filter(key => !currentByKey.has(key)));
  const removeIds = gone.size === 0
    ? []
    : lines.filter(l => !l.completed && gone.has(medicationKey(l.title))).map(l => l.id);

  const changed = add.length > 0
    || removeIds.length > 0
    || nextSeen.length !== seen.length
    || nextSeen.some(key => !seenSet.has(key));
  return { add, removeIds, seen: nextSeen, changed };
}
