/**
 * Deterministic ids for rows the app spawns on its own (#1551).
 *
 * Completing a recurring task creates its successor. Do that on two devices
 * while they are apart and each mints a random id, so the merge produces two
 * successors where there should be one — and neither is "wrong" under
 * last-writer-wins, because they are different rows.
 *
 * The fix is to stop the duplicate existing rather than to detect it
 * afterwards. A spawned row's id is derived from the completion it came from,
 * so both devices independently compute the **same** id, the two copies are
 * one row, and the ordinary merge collapses them with no dedupe pass at all.
 *
 * **Why not detect and dedupe.** The obvious rule — live rows sharing a
 * `previousOccurrenceId` are duplicates, keep one — deletes real tasks. A
 * completion can legitimately spawn several rows pointing at it: the
 * every-Nth-time milestone task alongside the successor, and a series rollover
 * inserting the whole next set of dates. Any dedupe would also have to pick
 * the same survivor on both devices, or they delete each other's copy and the
 * task disappears entirely. Deriving the id sidesteps all of it.
 *
 * Only ever used for rows the app writes unattended. Anything a person
 * creates still goes through `generateId()` — two tasks typed on two devices
 * are genuinely two tasks, and giving them a derived id would merge them.
 */

/**
 * A stable id for a seed string. Same seed, same id, on any device, forever.
 *
 * FNV-1a over two 32-bit lanes rather than a real hash: this needs to be
 * deterministic and well-spread, not unguessable, and pulling a crypto
 * dependency into the completion path to hash a short string would be a poor
 * trade. Two lanes give ~64 bits, which is far more than the few thousand
 * spawned rows an install will ever hold.
 *
 * The `d` prefix marks a derived id in the database, so it's obvious on sight
 * whether a row was typed by a person or written by the app.
 */
export function derivedId(seed: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i++) {
    const c = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return `d${h1.toString(36)}${h2.toString(36)}`;
}

/** Whether an id was derived rather than randomly generated. */
export function isDerivedId(id: string): boolean {
  return id.startsWith('d');
}

/**
 * The seeds, named in one place so two of them can't accidentally collide.
 *
 * Each has to be unique per *logical row*, not per spawn attempt: completing
 * a task, undoing it, and completing it again should reuse the same id, since
 * that is the same occurrence either way and reusing it keeps the undo clean.
 */
export const spawnSeed = {
  /** The next occurrence of a recurring or chained task. One per completion. */
  occurrence: (completedTaskId: string) => `occ:${completedTaskId}`,
  /**
   * The follow-up task spawned alongside an occurrence every Nth time. Named
   * for what the feature used to be called (it shipped as "extra task" and
   * was renamed); the seed prefix stays `extra:` so a device mid-sync during
   * the rename still derives the same id for a completion it already saw —
   * same reasoning as the extra_task_* db columns in database.ts.
   */
  extra: (completedTaskId: string) => `extra:${completedTaskId}`,
  /** One row per date when a repeating series rolls over to its next set. */
  seriesDate: (completedTaskId: string, date: string) => `series:${completedTaskId}:${date}`,
  /** A subtask carried onto a fresh occurrence, keyed by the one it copies. */
  subtask: (newParentId: string, sourceSubtaskId: string) => `sub:${newParentId}:${sourceSubtaskId}`,
  /**
   * A task the app generates unattended from a source row — "Make X", "Use up
   * X", a day of the weekly meal-plan nudge. Two devices that each reconcile
   * the same source before ever syncing compute the same id instead of two
   * rows for one source (#1751), the same failure `occurrence` above exists
   * to prevent for a completion's successor.
   *
   * `index` is how many tasks this exact (kind, source) pair has already
   * produced, live or finished — 0 the first time. A source that legitimately
   * earns another task after the last one finished (the same grocery item
   * bought again) is a new occurrence, not a duplicate of the old one, so it
   * needs a new id; counting what already exists is the disambiguator
   * `occurrence` gets for free by keying off the completion it came from.
   * `nextGeneratedTaskId` steps the count past ids already used here, so a
   * purge on one device doesn't move it off the other device's index.
   */
  generated: (kind: string, sourceId: string, index: number) => `gen:${kind}:${sourceId}:${index}`,
  /**
   * The task an Apple Reminders capture became. Every device with import on
   * reads the same iCloud list, and the reminder's own id is EventKit's, which
   * differs per device, so the capture is named by what does travel with it:
   * when it was made, to the second (a copy synced down may not keep the
   * milliseconds), and its title.
   */
  reminderImport: (createdAtSeconds: number, title: string) => `reminder:${createdAtSeconds}:${title}`,
  /**
   * `reminderImport` for a reminder EventKit gave no creation date: named by
   * when iCloud last changed it instead, which every device reading the list
   * agrees on as well. Its own prefix, so it can't meet a creation-time seed
   * that happens to share the second and the title.
   */
  reminderImportModified: (modifiedAtSeconds: number, title: string) => `reminder-mod:${modifiedAtSeconds}:${title}`,
  /** A dose or mood entry a Reminders capture list records, named like `reminderImport`. */
  reminderLog: (kind: 'dose' | 'mood', createdAtSeconds: number, title: string) =>
    `reminder-${kind}:${createdAtSeconds}:${title}`,
  /**
   * The one stack the weekly meal-plan nudge reuses. Which stack that is was
   * device-local (`mealPlanNudgeGroupId`), so two devices that each fired the
   * nudge before syncing made a stack apiece, and the derived day tasks merged
   * into one of them while the other sat empty for good.
   */
  mealPlanNudgeStack: () => 'meal-plan-nudge-stack',
  /**
   * The rows one scheduled template run writes: tasks, subtasks, stacks and a
   * project, counted in the order the run creates each kind. The run's period
   * is what makes it one occurrence, so two devices that both find the same
   * week due before either has heard the other fired it write the same rows
   * rather than two copies of everything (`checkScheduledTemplates`). Given
   * the same template the run is deterministic, so the counts line up; a
   * template edited on one device and not yet the other can still diverge,
   * which costs a duplicate, never a lost row.
   */
  templateRun: (templateId: string, periodKey: string, kind: string, n: number) =>
    `tmpl:${templateId}:${periodKey}:${kind}:${n}`,
  /**
   * One line of a medicines checklist (`medicationChecklistSeen`): keyed by the
   * checklist task and the medicine's `medicationKey`, so two devices adding the
   * same new medicine apart write one row.
   */
  medicationLine: (taskId: string, medicineKey: string) => `medline:${taskId}:${medicineKey}`,
  /**
   * The coins one completion earned. Keyed by the completed row, so two
   * devices completing the same occurrence apart converge on one entry, and a
   * redo after an undo rewrites the same row rather than adding a second.
   */
  coinEarn: (completedTaskId: string) => `coin-earn:${completedTaskId}`,
  /** The coins marking one occurrence missed cost. Same reasoning as `coinEarn`. */
  coinMiss: (missedTaskId: string) => `coin-miss:${missedTaskId}`,
  /** The coins one day of keeping an undone task open cost (`keptCharge.ts`). */
  coinKept: (taskId: string, dayKey: string) => `coin-kept:${taskId}:${dayKey}`,
  /**
   * The coins one tap on a target earned (`Task.coinsPerTap`), keyed by the
   * occurrence and which tap it was, so a redo after an undo rewrites the same
   * row. The tap that reaches the target is the completion and uses `coinEarn`.
   */
  coinTap: (taskId: string, tap: number) => `coin-tap:${taskId}:${tap}`,
  /**
   * The coins one tap earned, keyed by the tap's own row (`quota_changes`). Two
   * phones each logging the second glass while apart wrote the same `coinTap`
   * id, and one of the two payments disappeared at the next sync. `coinTap`
   * stays for taking back a tap paid before taps had rows.
   */
  coinTapRow: (tapId: string) => `coin-tap-row:${tapId}`,
  /**
   * The undo of one daily-target tap (`quota_changes`), keyed by the tap, so
   * two phones taking back the same tap write one row and the count falls by one.
   */
  quotaUndo: (tapId: string) => `quota-undo:${tapId}`,
  /**
   * A daily target's starting point in `quota_changes`, written from the task
   * row the first time a tap is logged on a task with no rows yet. Dated at the
   * epoch, so it sorts under every real change, and derived, so two phones
   * starting the same task write one row.
   */
  quotaBase: (taskId: string) => `quota-base:${taskId}`,
  /** The end of a daily target's day in `quota_changes` (`dbClosingDay`): one row, however many devices close it. */
  quotaClose: (taskId: string) => `quota-close:${taskId}`,
  /**
   * The coins one clean day on a "don't do" habit earned. Keyed by the habit
   * and the day, so collecting a day by hand and the rollover finding it later
   * (or two devices doing either) is one row, and a reopen names what to drop.
   */
  coinClean: (taskId: string, dayKey: string) => `coin-clean:${taskId}:${dayKey}`,
  /**
   * The coins one meal earned while Today shows the meal strip (see
   * `syncMealStripCoins`), keyed by the day and the meal rather than by
   * anything that settled it. Logging lunch and marking it eaten, or two
   * devices each running the pass, are one row, and the pass can tell from
   * the id alone whether that meal has been paid.
   */
  coinMeal: (dayKey: string, slot: string) => `coin-meal:${dayKey}#${slot}`,
  /**
   * The bonus for finishing a project (`projectBonusFor`), keyed by the project
   * so completing it on two phones, or again after reopening it, is one row.
   */
  coinProject: (projectId: string) => `coin-project:${projectId}`,
  /**
   * A meal marked skipped from the meal strip (`MealSkip`). Keyed by the day
   * and the meal, so skipping the same breakfast on two phones is one row and
   * un-skipping on either removes it from both.
   */
  mealSkip: (dayKey: string, slot: string) => `meal-skip:${dayKey}#${slot}`,
  /**
   * One line in the ledger of what the app did unattended. Every device runs
   * the same generators and sweeps, so two devices recording "Added 'Use up
   * spinach'" before they sync showed it twice. Keyed by what was done, to
   * which row (or, for a purge, which cutoff), on which logical day: the same
   * act on the same day is one line wherever it was recorded.
   */
  unattended: (action: string, key: string, dayKey: string) => `unattended:${action}:${key}:${dayKey}`,
  /**
   * The id a stored rule gets when it was saved without one, which nothing the
   * app writes does; a hand-edited or damaged setting could. A random id here
   * changed on every parse and every device, and the tasks a rule generates are
   * keyed by its id, so they were cleared and rewritten. Keyed by what the rule
   * says, which every device reads the same.
   */
  ruleWithoutId: (kind: string, content: string) => `rule:${kind}:${content}`,
  /**
   * The first version of a routine saved before versions were kept, written
   * the first time anything needs it. Every device derives the same id, so a
   * workout stamped with it on one device names the row another device wrote.
   */
  routineVersionInitial: (routineId: string) => `routine-version:${routineId}:initial`,
  /** The same for a program. */
  programVersionInitial: (programId: string) => `program-version:${programId}:initial`,
} as const;
