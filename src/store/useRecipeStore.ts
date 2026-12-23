import { create } from 'zustand';
import type { ComponentPlacement, Cookbook, Recipe, RecipeBlank, RecipeIngredient, RecipeMealType, RecipePrepTask, RecipeSourceType, RecipeStep, RecipeVote } from '../types';
import { GROCERY_NAME_MAX_LENGTH, GROCERY_QUANTITY_MAX_LENGTH, RECIPE_PAGE_MAX_LENGTH, RECIPE_SECTION_MAX_LENGTH, RECIPE_STEP_NOTE_MAX_LENGTH, STEP_ONLY_WHEN_MAX, TITLE_MAX_LENGTH } from '../types';
import {
  dbGetAllRecipes,
  dbInsertRecipe,
  dbUpdateRecipe,
  dbDeleteRecipe,
  dbBatchUpdateRecipeUpNextOrders,
  dbGetAllCookbooks,
  dbInsertCookbook,
  dbUpdateCookbook,
  dbDeleteCookbook,
  dbTransaction,
} from '../db/database';
import { generateId } from '../utils/id';
import { MAX_STEP_TIMER_SECONDS, MIN_STEP_TIMER_SECONDS } from '../utils/stepTimers';
import { groceryNameKey } from '../utils/groceryParse';
import { deleteRecipeImage } from '../utils/recipePhoto';
import {
  applyMeasuredCookTime,
  applyMeasuredPrepTime,
  cleanChoiceGroup,
  dropLoneChoiceGroups,
  defaultChoiceGroupLabel,
  cleanRecipeName,
  cleanRecipeSource,
  cleanSourcePage,
  cookbookKey,
  ingredientsFromText,
  makeIngredient,
  mergeIngredients,
  recipeInBook,
  recipeNameKey,
  remapIngredientKeyIn,
  splitIngredientAnd,
} from '../utils/recipeUtils';
import { choiceGroupRenameTaken, cookbookRenameTaken, recipeRenameTaken } from '../utils/nameTaken';
import { cookTimerElapsed, prepTimerElapsed } from '../utils/recipeTimer';
import { clampKeepDays } from '../utils/leftovers';
import { clampCookedWeight } from '../utils/mealLog';
import { normalizeRecipeTags } from '../utils/recipeTags';
import { componentPlacement, makeComponent, reanchorComponents, recipeMap, wouldCreateRecipeCycle } from '../utils/recipeComponents';
import { sectionsOf } from '../utils/recipeSections';
import { makeBlank, normalizeBlank } from '../utils/recipeBlanks';
import { pageAfterCookbookLink } from '../utils/cookbookRecipes';
import { cleanOvenTemp, type OvenTempUnit } from '../utils/ovenTemp';
import { keepUnchanged } from '../utils/structuralSharing';
import { undoRecipeRemoval } from '../utils/recipeRemovalUndo';
import { UndoableAction, UndoHistoryActions, undoHistoryActions } from '../utils/undoHistory';

/**
 * The recipe library.
 *
 * A separate store from useGroceryStore, which is the opposite call to the one
 * shops got — and deliberately so. Shops live inside the grocery store because
 * they're grocery *configuration*, read by the same screens on every render. A
 * recipe is its own document with its own screens, and the only thing it shares
 * with the catalog is a key. Keeping them apart also keeps the dependency
 * one-way at the point that matters: this store never touches grocery_items,
 * and the one write in the other direction (renameItem keeping ingredient keys
 * in step) goes through remapIngredientKey rather than reaching into rows.
 *
 * Thin on purpose — the logic lives in recipeUtils where jest can reach it.
 */
/** What a cooking bumped, kept so an undo can hand it straight back. */
export interface CookStats {
  cookCount: number;
  lastCookedAt: string | null;
}

/**
 * A recipe's two timers and what stopping them logs, as they stood before a
 * finished cook stopped them. Undoing "Cooked X" hands it back, so the timer
 * runs on from where it was and the logged minutes come off again.
 */
export type CookTimerSnapshot = Pick<Recipe,
  | 'timerStartedAt' | 'timerElapsedSeconds' | 'lastCookMinutes' | 'cookTimeCount' | 'totalCookMinutes'
  | 'estimatedMinutes' | 'prepTimerStartedAt' | 'prepTimerElapsedSeconds' | 'lastPrepMinutes'
  | 'prepTimeCount' | 'totalPrepMinutes' | 'prepMinutes'>;

interface RecipeStore extends UndoHistoryActions {
  /**
   * The top of `undoStack`, mirrored. See useTaskStore's own note. Only a row
   * taken off a recipe registers here (an ingredient, a step, a dish, a prep
   * task); deleting a recipe or a cookbook asks first and has no undo.
   */
  lastAction: UndoableAction | null;
  undoStack: UndoableAction[];
  redoStack: UndoableAction[];
  recipes: Recipe[];
  /**
   * The books recipes come out of. They live here rather than in a store of
   * their own for the reason `shops` live in useGroceryStore: a cookbook is
   * recipe configuration, read by the same screens, and a `useCookbookStore`
   * sitting next to `useRecipeStore` is a name nobody would reliably pick
   * between.
   */
  cookbooks: Cookbook[];
  initialized: boolean;

  initialize: () => void;

  /**
   * Null when the name is empty or already taken in that book — the caller
   * shows why. A name is unique per book (`recipeInBook`), so `cookbookId`
   * is part of the question: "Lentil Soup" for Plenty is refused only when
   * Plenty already has one. When the book resolves, the recipe is created
   * already linked to it (mirrored the way `linkCookbook` mirrors).
   */
  addRecipe: (name: string, cookbookId?: string | null) => Recipe | null;
  /**
   * False on an empty name or a collision with another recipe in the same
   * book. A rename that
   * lands also retitles the meals planned from it (see
   * useMealPlanStore.retitleRecipeEntries).
   */
  renameRecipe: (id: string, name: string) => boolean;
  setNotes: (id: string, notes: string) => void;
  setSourceUrl: (id: string, url: string | null) => void;
  /** @deprecated superseded by setAuthor/setSource (#1266); kept for old callers. */
  setSourceName: (id: string, source: string | null) => void;
  /**
   * Both drop any cookbook link, because typing a byline by hand over one is
   * how you say "it isn't that book". Leaving the link would put the book's
   * title straight back on the next `renameCookbook`, silently undoing an edit
   * the user watched land.
   */
  setAuthor: (id: string, author: string | null) => void;
  setSource: (id: string, source: string | null) => void;
  /**
   * Clears `sourcePage` the moment the type stops being 'cookbook' — the same
   * rule `setServings` follows for a max that no longer beats its min: a page
   * number only means anything alongside the book it's a page of. Drops the
   * cookbook link on the same terms, since a linked recipe *is* from a book.
   */
  setSourceType: (id: string, sourceType: RecipeSourceType | null) => void;
  /** A cookbook page number ("142", "112-115"). Free text, not validated as numeric — some books print "xii". */
  setSourcePage: (id: string, sourcePage: string | null) => void;

  /**
   * Finds the book by title+author or creates it, then points the recipe at
   * it — the one entry point an import uses, since it has a title read off a
   * page and no idea whether the shelf already holds it.
   *
   * Mirrors the book's title/author down onto the recipe and sets
   * `sourceType: 'cookbook'`, so every existing reader of an attribution keeps
   * working on plain strings. Null only when the title is empty.
   */
  linkNewCookbook: (recipeId: string, title: string, author?: string | null) => Cookbook | null;
  /**
   * The book with this title and author, created when the shelf doesn't have
   * it yet. `linkNewCookbook`'s find-or-create half, for a caller that needs
   * the book *before* the recipe exists, to ask `addRecipe` about the right
   * book. Null only when the title is empty.
   */
  ensureCookbook: (title: string, author?: string | null) => Cookbook | null;
  /**
   * Points a recipe at a book already on the shelf, mirroring it down. Null id
   * unlinks. Both link actions clear `sourcePage` when the recipe named a
   * different book (see `pageAfterCookbookLink`): a page of one book is not a
   * page of another.
   */
  linkCookbook: (recipeId: string, cookbookId: string | null) => void;
  /**
   * Renames the book everywhere at once — the whole point of the entity. False
   * on an empty title or a collision with another book on the shelf.
   */
  renameCookbook: (id: string, title: string, author: string | null) => boolean;
  /**
   * Unlinks its recipes rather than deleting them, and leaves their mirrored
   * source/author in place: losing the book must not lose the fact that a
   * recipe came from it.
   */
  deleteCookbook: (id: string) => void;
  /**
   * "These are the same book" — repoints every recipe linked to `loserId`
   * onto `survivorId`, re-mirroring `source`/`author` the same way
   * `linkCookbook` does, then deletes the loser (unlinking, not cascading,
   * same as `deleteCookbook` — moot here since every one of its recipes was
   * just repointed, but the underlying delete is the same call).
   *
   * False when either id doesn't resolve, or they're the same book;
   * otherwise true. There's no titleKey collision to fail on the way
   * `renameCookbook` can: two rows sharing this call's destination is exactly
   * what it exists to fix.
   */
  mergeCookbooks: (survivorId: string, loserId: string) => boolean;
  /**
   * `servingsMax` is the top of a range ("serves 4-6") and is optional — omit
   * it (or pass null) for a plain count. A max at or below `servings` isn't a
   * range, so it's dropped rather than stored as one.
   */
  setServings: (id: string, servings: number | null, servingsMax?: number | null) => void;
  /** What the recipe makes when a person-count doesn't fit — "3 cups", "2 dozen cookies". */
  setRecipeYield: (id: string, recipeYield: string | null) => void;
  /**
   * What the finished dish weighs, as the recipe is written. null clears it
   * back to "nobody has weighed this", which is what every recipe says until
   * somebody does.
   *
   * **Takes the as-written weight, not what a scaled cooking weighed.** A
   * caller holding a scale (the cook recap, which knows the meal's own
   * `recipeScale`) divides first through `asWrittenCookedWeight`, so the two
   * halves of that conversion stay in `mealLog.ts` next to each other rather
   * than one of them living here.
   *
   * Clamped rather than validated at the call site, the same call
   * `setLeftoverKeepDays` makes. See Recipe.cookedWeightG.
   */
  setCookedWeight: (id: string, grams: number | null) => void;
  /**
   * Persists the Backfill screen's "don't ask again" list for one recipe —
   * same mechanism as `setItemBackfillDismissedFields` one store over, and
   * through the generic recipe save for the same reason: recipes already have
   * one, so there is no dedicated column setter to add.
   */
  setRecipeBackfillDismissedFields: (id: string, fields: string[]) => void;
  /**
   * How long this dish's leftovers keep. null hands the question back to the
   * standard window, which is what every recipe says until told otherwise.
   *
   * Clamped to the stepper's own range rather than validated, the same call
   * setServings makes. **Changes nothing already in the fridge** — see
   * leftoverKeepDaysFor: this is the number the log sheet opens on, not a rule
   * applied to containers whose day was decided when they went in.
   */
  setLeftoverKeepDays: (id: string, days: number | null) => void;
  /**
   * Null clears it. A figure that isn't a plausible oven setting for the unit
   * (`cleanOvenTemp`) clears it too, rather than storing a number cook mode
   * would then read out as "Preheat oven to 3500°F".
   *
   * `stepId` is the step the oven comes on at: omitted keeps the current one,
   * null means before cooking starts, and an id that isn't one of this recipe's
   * steps is null too. Clearing the temperature clears it.
   */
  setOvenTemp: (id: string, degrees: number | null, unit?: OvenTempUnit, stepId?: string | null) => void;
  /**
   * Sets or clears a recipe's attached photo — `uri` is a file already saved
   * by `pickRecipeImage` (src/utils/recipePhoto.ts); this call just records
   * it. Deletes the previous file, if any, once the new value is committed —
   * an orphaned image is bytes nothing else will ever point at again.
   */
  setImage: (id: string, uri: string | null) => void;
  setMealType: (id: string, mealType: RecipeMealType | null) => void;
  /**
   * Set from the edit page's Vote row, or from the "How was it?" prompt
   * markRecipeCooked's caller shows the first time a recipe is cooked (see
   * MealPlanScreen.setCooked) — the same field either way.
   */
  setVote: (id: string, vote: RecipeVote | null) => void;
  /**
   * Adds or removes a recipe from the Up Next shelf. Stamps `upNextOrder` to
   * one past the shelf's current max on the false→true transition only — the
   * same "appends to the bottom, never reshuffles on an unrelated save" rule
   * Task.pinnedOrder follows — and leaves it untouched on the way out, since
   * a recipe removed and re-added later has no reason to remember its old slot.
   */
  /** `order` puts a bookmark back where it was (an undo) rather than at the end. */
  setUpNext: (id: string, upNext: boolean, order?: number) => void;
  /**
   * Hand-order the Up Next shelf. `orderedIds` is the shelf exactly as the
   * user just dragged it — renumbers from 1 so no row is left on the 0 that
   * means "never ranked". See useTaskStore.reorderPinnedTasks, same shape.
   */
  reorderUpNextRecipes: (orderedIds: string[]) => void;
  /**
   * Replaces a recipe's whole tag list — the editor holds a draft and commits
   * on Done, same as it does for meal type, so there's no per-tag add/remove
   * action to keep in step with it. Cleaned and de-duplicated here rather than
   * trusted (see normalizeRecipeTags): this is the only door into the column,
   * and a tag's spelling is its identity.
   */
  setTags: (id: string, tags: readonly string[]) => void;
  /**
   * Deliberately doesn't rewrite the recipes that used this one as a component
   * — see RecipeComponent.recipeId. Unfiling the links would silently edit
   * recipes the user didn't ask to touch, and re-adding a restored backup
   * couldn't put them back; a link that stops resolving renders as a row saying
   * so, which they can remove or replace. The editor's confirm names those
   * parents first (see RecipeEditor.handleDelete).
   *
   * Planned meals keep their pointer the same way (MealPlanEntry.recipeId),
   * but their tasks on Today are reconciled so they stop asking to make a
   * recipe that's gone (see useMealPlanStore.reconcileRecipeSlots).
   */
  deleteRecipe: (id: string) => void;
  /** Deletes every named recipe. No undo — same as deleteRecipe's own confirm-only flow. */
  bulkDeleteRecipes: (ids: string[]) => void;
  /** Sets vote on every named recipe at once — the bulk form of setVote. */
  bulkSetVote: (ids: string[], vote: RecipeVote | null) => void;
  /** Sets meal type on every named recipe at once — the bulk form of setMealType. */
  bulkSetMealType: (ids: string[], mealType: RecipeMealType | null) => void;

  /**
   * Bumps cookCount and stamps lastCookedAt. Called once per "Mark cooked" on
   * a planned meal entry — see useMealPlanStore.markCooked, which stamps the
   * entry itself. The two are separate writes because the counter lives on
   * the recipe and is never recomputed from entries (see Recipe.cookCount).
   *
   * Returns what the two fields were beforehand, so the caller can hand them
   * back if the whole action is undone (null when the recipe doesn't resolve).
   * The caller has to carry that snapshot because only it knows the cooking and
   * the bump were one action — see restoreCookStats.
   */
  markCooked: (id: string) => CookStats | null;

  /**
   * Puts cookCount and lastCookedAt back to a snapshot markCooked returned.
   *
   * **This is for undo, and only for undo.** It is not a decrement, and
   * "mark not cooked" must not call it: cookCount is a counter that only goes
   * up everywhere else in this app, and un-ticking a meal is a statement about
   * *that meal* going forward, not a claim that the cooking never happened.
   * Undo is the one action that does claim exactly that, which is why it alone
   * gets to reach in here.
   */
  restoreCookStats: (id: string, stats: CookStats) => void;
  /** The timers as they stand now, for `restoreCookTimers`; null when the recipe doesn't resolve. */
  cookTimerSnapshot: (id: string) => CookTimerSnapshot | null;
  /** Puts the timers back to a snapshot. For undo only, like `restoreCookStats`. */
  restoreCookTimers: (id: string, snapshot: CookTimerSnapshot) => void;

  /** null clears it. Rounded and floored at 1 minute, same clamp as a task's estimate. */
  setEstimatedMinutes: (id: string, minutes: number | null) => void;

  /**
   * The cook timer, mirroring useTaskStore's startTimer/pauseTimer/resetTimer/
   * stopTimer for the plain stopwatch case (see src/utils/recipeTimer.ts).
   * start/pause bank and resume a run segment without touching anything
   * logged; reset abandons the current segment unlogged; stop banks the
   * final segment and logs it via applyMeasuredCookTime, which is the one
   * action that writes lastCookMinutes/cookTimeCount/totalCookMinutes (and
   * backfills estimatedMinutes the first time, same as a task's stopTimer
   * backfills estimatedMinutes/effort).
   */
  startCookTimer: (id: string) => void;
  pauseCookTimer: (id: string) => void;
  resetCookTimer: (id: string) => void;
  stopCookTimer: (id: string) => void;
  /**
   * Logs a cook time typed in directly, for whoever times a cook on their own
   * stove clock rather than this one — same applyMeasuredCookTime write
   * stopCookTimer makes, just skipping the running/paused segment entirely.
   * A no-op run must not still bank a log, so this never touches
   * timerStartedAt/timerElapsedSeconds; abandon the timer first if one is live.
   */
  logManualCookTime: (id: string, minutes: number) => void;

  /** null clears it. Rounded and floored at 1 minute, same clamp as setEstimatedMinutes. */
  setPrepMinutes: (id: string, minutes: number | null) => void;

  /**
   * The prep timer — same shape as startCookTimer/pauseCookTimer/
   * resetCookTimer/stopCookTimer above, targeting prepMinutes/
   * prepTimerStartedAt/prepTimerElapsedSeconds and logging through
   * applyMeasuredPrepTime instead. Independent of the cook timer: starting
   * one never touches the other, so prep can run while a previous batch is
   * still on the cook clock.
   */
  startPrepTimer: (id: string) => void;
  pausePrepTimer: (id: string) => void;
  resetPrepTimer: (id: string) => void;
  stopPrepTimer: (id: string) => void;
  /** The prep-timer counterpart of logManualCookTime, logging through applyMeasuredPrepTime. */
  logManualPrepTime: (id: string, minutes: number) => void;

  /**
   * Appends one typed line. Null when it parses to nothing or is already
   * there. `section` stamps the same heading onto the new row that
   * `RecipeIngredientSheet`'s Section field writes by hand — the editor's add
   * field passes whatever section is currently selected there.
   */
  addIngredient: (recipeId: string, line: string, section?: string | null) => RecipeIngredient | null;
  /** Appends a pasted block. Returns how many were new. `section` as above, applied to every new line. */
  addIngredientsFromText: (recipeId: string, raw: string, section?: string | null) => number;
  /**
   * Merges already-structured ingredients — e.g. from AI recipe extraction —
   * bypassing makeIngredient's text parse, since these already arrived as
   * name/quantity/aisle. Returns how many were new.
   */
  addStructuredIngredients: (recipeId: string, ingredients: RecipeIngredient[]) => number;
  /**
   * The whole ingredient list replaced in one write, deduped the way the add
   * paths dedupe. Rows that keep their id keep everything pointing at them: a
   * used recipe placed above a kept line stays there, and a mixed either/or
   * keeps its label. Clearing the list and adding it back lost both, because
   * the cleanup that runs on a removal saw the list empty for a moment.
   */
  replaceIngredients: (recipeId: string, ingredients: RecipeIngredient[]) => void;
  updateIngredient: (recipeId: string, ingredientId: string, patch: Partial<RecipeIngredient>) => void;
  /**
   * Turns one "cheddar or manchego" line into that many real ingredient rows,
   * filed as alternatives of each other — the accept half of the suggestion
   * splitAlternativeNames makes (see RecipeIngredient.choiceGroup).
   *
   * The new rows take the original's place in the list and inherit its
   * quantity, prep, purpose, section and aisle: they're alternatives for one
   * slot in the recipe, so whatever was true of that slot is true of each way
   * of filling it.
   *
   * Returns how many rows the line became, and 0 without writing when the split
   * wouldn't produce a real choice — an unknown recipe or ingredient, fewer
   * than two names, or names the recipe already carries elsewhere (which would
   * leave a "group" of one).
   */
  splitIngredientAlternatives: (
    recipeId: string,
    ingredientId: string,
    names: readonly string[],
    choiceGroup: string,
  ) => number;
  /**
   * Turns one "salt and pepper" line into that many separate ingredient rows,
   * the accept half of the suggestion `splitIngredientAnd` makes. Unlike
   * splitIngredientAlternatives these are not a choice: each row is bought.
   *
   * The rows take the original's place in order. The first keeps its id, so a
   * meal's stored pick still resolves, along with the aisle and the other
   * facts that were about its name; the rest start clean apart from the
   * things true of the whole line (section, prep, purpose, optional, and the
   * two opt-outs). Each part keeps only the amount it was written with.
   *
   * Returns how many rows the line became, and 0 without writing when the
   * line doesn't split, sits in a choice group, or would recreate an
   * ingredient the recipe already lists.
   */
  splitIngredientAnd: (recipeId: string, ingredientId: string) => number;
  /**
   * The undo for splitIngredientAlternatives — recombines every row in
   * ingredientId's choice group back into that one row, named as the
   * members' names joined with "or", and clears choiceGroup. The other
   * members are removed from the recipe: a merged group is one tap from
   * being split again, the same trade removeIngredient already makes for a
   * typed line.
   *
   * False without writing when ingredientId isn't currently in a group of
   * at least two, or doesn't resolve.
   */
  mergeChoiceGroup: (recipeId: string, ingredientId: string) => boolean;
  /**
   * Renames a choice group across every ingredient currently in it, not just
   * the row a sheet happens to have open — a group's label is shared identity
   * (RecipeIngredient.choiceGroup), so editing it from one member and leaving
   * the others on the old spelling would silently split the group in two.
   *
   * Returns the cleaned label on success, null on a no-op (empty name, no
   * ingredient actually carrying `oldLabel`, or the name unchanged).
   */
  renameChoiceGroup: (recipeId: string, oldLabel: string, newLabel: string) => string | null;
  removeIngredient: (recipeId: string, ingredientId: string) => void;
  /**
   * The new order, and the section every ingredient now belongs to —
   * `sectionById` is already resolved by the caller from an explicit heading
   * position (`RecipeDetailScreen`'s merged ingredient+heading list fed to
   * `SortableList`; see `sectionsFromMergedOrder`), not guessed here. An id
   * missing from the map keeps that ingredient's current section, the same
   * "stale caller can't delete data" rule `ids` itself follows.
   */
  reorderIngredients: (
    recipeId: string,
    ids: string[],
    sectionById: ReadonlyMap<string, string | null>,
    /**
     * The components that sat in the same merged list, written in the same
     * save: `order` is their ids as dropped and `placements` where each now
     * sits (see `ComponentPlacement`). The array follows the dropped order, so
     * a choice group's first option (its default) is whichever the list shows
     * first, the same rule dragging an ingredient already follows.
     */
    components?: { order: string[]; placements: ReadonlyMap<string, ComponentPlacement> },
  ) => void;
  /** Removes several ingredients from one recipe at once — the bulk form of removeIngredient. */
  bulkRemoveIngredients: (recipeId: string, ingredientIds: string[]) => void;
  /** Files several ingredients from one recipe into the same aisle at once. */
  bulkSetIngredientAisle: (recipeId: string, ingredientIds: string[], aisle: string | null) => void;

  /**
   * Declares a heading with nothing filed under it yet, so it's choosable
   * from the Section field and the sticky heading input before any ingredient
   * carries it. False on a blank name or one that's already a heading here,
   * real or declared. `save()` prunes an entry the moment a row actually
   * adopts the same label — see Recipe.emptySections.
   */
  addEmptySection: (recipeId: string, name: string) => boolean;
  /** Un-declares a heading that never got anything under it. */
  removeEmptySection: (recipeId: string, name: string) => void;

  /**
   * References `componentRecipeId` as a part of `recipeId` — the shared
   * "mashed potatoes" inside two different dinners.
   *
   * False, and no write, for anything that isn't a usable link: an unknown
   * recipe on either end, a recipe referencing itself, one already linked, or
   * one that would close a loop. The picker disables those rows for the same
   * reasons (see RecipeComponentPicker), so this is the backstop rather than
   * the user-facing explanation — the same division NestedTemplatePicker and
   * wouldCreateCycle already have.
   */
  addComponent: (recipeId: string, componentRecipeId: string, choiceGroup?: string | null) => boolean;
  /** Unlinks by the component's own id, so a broken link can be cleared too. */
  removeComponent: (recipeId: string, componentId: string) => void;

  /**
   * Files a component under an either/or label, or takes it back out of one
   * with null — see RecipeComponent.choiceGroup. Trimmed and length-capped
   * here, so a label arriving from a text field can't differ from the one the
   * options it's meant to join are stored under.
   */
  setComponentChoiceGroup: (recipeId: string, componentId: string, choiceGroup: string | null) => void;
  /**
   * How much of the used recipe's batch this dish takes (RecipeComponent.amountUsed),
   * trimmed and length-capped; empty or null clears it, which reads as the whole batch.
   */
  setComponentAmountUsed: (recipeId: string, componentId: string, amount: string | null) => void;

  /**
   * Makes a component the one its group falls back to, by moving it ahead of
   * its fellow options — the default *is* first place (see
   * RecipeComponent.choiceGroup), so this is a reorder rather than a flag.
   *
   * It moves the link to where the group's first option currently sits, leaving
   * every ungrouped component and every other group exactly where they are: the
   * list is what the recipe reads like, and promoting the roast potatoes should
   * not shuffle the steak.
   */
  makeComponentDefault: (recipeId: string, componentId: string) => void;

  /**
   * Adds a blank filled from the kitchen at each cooking ("2 cups vegetables,
   * pick any"). Returns it, or null when the fields say nothing. See RecipeBlank.
   */
  addBlank: (recipeId: string, fields: Parameters<typeof makeBlank>[0]) => RecipeBlank | null;
  /** Edits a blank in place, repaired the way a stored one is; a patch leaving it with no label and no kind is refused. */
  updateBlank: (recipeId: string, blankId: string, patch: Partial<Omit<RecipeBlank, 'id'>>) => void;
  /** Takes a blank off. A meal that filled it keeps the fill, which then fills nothing (resolve-or-shrug). */
  removeBlank: (recipeId: string, blankId: string) => void;

  /** Null when the title is empty. Defaults to a day before the meal, no reminder. */
  addPrepTask: (recipeId: string, title: string) => RecipePrepTask | null;
  updatePrepTask: (recipeId: string, prepTaskId: string, patch: Partial<RecipePrepTask>) => void;
  removePrepTask: (recipeId: string, prepTaskId: string) => void;

  /**
   * Null when the text is empty. `section` is optional and follows
   * `addIngredient`'s convention: omitted or null files the step under no
   * heading, an unresolved name goes nowhere special either — see
   * RecipeStep.section.
   */
  addStep: (recipeId: string, text: string, section?: string | null) => RecipeStep | null;
  /** Editing a step down to nothing removes it — same as leaving an add field blank never creates one. */
  updateStep: (recipeId: string, stepId: string, text: string) => void;
  /**
   * Sets (or, with null, clears) the timer length cook mode offers for a step,
   * for the step whose sentence has no number in it or whose number the parse
   * reads wrong. Out of range is treated as a clear — see RecipeStep.timerSeconds.
   */
  setStepTimerSeconds: (recipeId: string, stepId: string, seconds: number | null) => void;
  /**
   * Keeps a note on one step, or clears it with null/empty.
   *
   * The one writer of `RecipeStep.note` — cook mode's "keep this" on an answer
   * it was given, and the recipe screen's own clear. Asking a question writes
   * nothing; only this does.
   */
  setStepNote: (recipeId: string, stepId: string, note: string | null) => void;
  /**
   * Ties one step to the either/or options it applies to (`RecipeStep.onlyWhen`),
   * or clears it with null/empty. Ids that aren't an option on this recipe (no
   * `choiceGroup`, or not its row at all) are dropped on the way in, so what is
   * stored always names something a person could have picked.
   */
  setStepOnlyWhen: (recipeId: string, stepId: string, optionIds: readonly string[] | null) => void;
  removeStep: (recipeId: string, stepId: string) => void;
  /**
   * The new order. An id missing from `ids` keeps its place at the end rather
   * than being dropped — same "stale caller can't delete data" rule
   * reorderIngredients follows.
   *
   * `sectionById` is the same resolved-by-the-caller map `reorderIngredients`
   * takes, from `RecipeDetailScreen`'s merged step+heading list — omitted
   * (rather than required) so every existing caller that only reorders,
   * without touching sections, keeps compiling. A missing entry, or a missing
   * map, keeps that step's current section.
   */
  reorderSteps: (recipeId: string, ids: string[], sectionById?: ReadonlyMap<string, string | null>) => void;

  /**
   * Declares a method heading with nothing filed under it yet — the same
   * shape as addEmptySection, for RecipeStep.section instead of
   * RecipeIngredient.section. See Recipe.emptyStepSections.
   */
  addEmptyStepSection: (recipeId: string, name: string) => boolean;
  /** Un-declares a method heading that never got anything under it. */
  removeEmptyStepSection: (recipeId: string, name: string) => void;

  /**
   * Follows a grocery item's rename across every recipe that referenced its old
   * key. Called by useGroceryStore.renameItem — see the note there.
   */
  remapIngredientKey: (fromKey: string, toKey: string) => void;

  /**
   * Writes back an exact set of recipe rows, unconditionally — the mirror
   * `useGroceryStore.mergeItems`' undo needs `remapIngredientKey` to have.
   * Remapping `toKey` back to `fromKey` isn't safe there: it would also
   * catch recipes that already referenced `toKey` before the merge, not just
   * the ones the merge touched. Restoring the exact snapshot the caller took
   * before calling `remapIngredientKey` sidesteps that.
   */
  restoreRecipes: (recipes: Recipe[]) => void;

  recipeById: (id: string) => Recipe | undefined;
  cookbookById: (id: string | null | undefined) => Cookbook | undefined;
  /** The Up Next shelf, in hand-ordered order. See Recipe.upNext/upNextOrder. */
  upNextRecipes: () => Recipe[];
}

export const useRecipeStore = create<RecipeStore>((set, get) => ({
  recipes: [],
  cookbooks: [],
  initialized: false,
  lastAction: null,
  undoStack: [],
  redoStack: [],
  ...undoHistoryActions(set, get),

  initialize() {
    set(state => keepUnchanged(state, {
      // In memory only: a group of one saved before dropLoneChoiceGroups existed
      // reads as free from the first frame, and the next save writes it back.
      recipes: dbGetAllRecipes().map(dropLoneChoiceGroups),
      cookbooks: dbGetAllCookbooks(),
      initialized: true,
    }));
  },

  addRecipe(name, cookbookId = null) {
    const clean = cleanRecipeName(name);
    if (!clean) return null;
    const key = recipeNameKey(clean);
    const cookbook = cookbookId ? get().cookbooks.find(c => c.id === cookbookId) ?? null : null;
    if (recipeInBook(get().recipes, clean, cookbook?.id ?? null)) return null;

    const maxOrder = get().recipes.reduce((m, r) => Math.max(m, r.sortOrder), 0);
    const recipe: Recipe = {
      id: generateId(),
      name: clean,
      nameKey: key,
      notes: '',
      sourceUrl: null,
      sourceName: null,
      author: null,
      source: null,
      sourceType: null,
      sourcePage: null,
      cookbookId: null,
      servings: null,
      servingsMax: null,
      recipeYield: null,
      cookedWeightG: null,
      leftoverKeepDays: null,
      ovenTemp: null,
      ovenTempUnit: 'F',
      ovenTempStepId: null,
      imagePath: null,
      mealType: null,
      tags: [],
      ingredients: [],
      emptySections: [],
      components: [],
      blanks: [],
      prepTasks: [],
      steps: [],
      emptyStepSections: [],
      sortOrder: maxOrder + 1,
      createdAt: new Date().toISOString(),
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
      prepMinutes: null,
      prepTimerStartedAt: null,
      prepTimerElapsedSeconds: 0,
      lastPrepMinutes: null,
      prepTimeCount: 0,
      totalPrepMinutes: 0,
      // Nobody has dismissed a Backfill screen field on a recipe that didn't
      // exist a moment ago.
      backfillDismissedFields: [],
      ...(cookbook ? mirrorOf(cookbook) : {}),
    };
    dbInsertRecipe(recipe);
    set(s => ({ recipes: [...s.recipes, recipe] }));
    return recipe;
  },

  renameRecipe(id, name) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe) return false;
    const clean = cleanRecipeName(name);
    if (!clean) return false;
    const key = recipeNameKey(clean);
    // A rename that only changes capitalisation keeps the same key, so compare
    // against *other* recipes rather than refusing to touch this one. Only
    // those in its own book: another book's recipe of that name is no clash.
    if (recipeRenameTaken(get().recipes, recipe, clean)) return false;
    save(set, { ...recipe, name: clean, nameKey: key });
    // The plan shows the live name already, but the calendar event and the
    // "Make X" task are built off each entry's captured title.
    mealPlan().retitleRecipeEntries(id, clean);
    return true;
  },

  setNotes(id, notes) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe) return;
    save(set, { ...recipe, notes: notes.trim() });
  },

  setSourceUrl(id, url) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe) return;
    const trimmed = url?.trim() ?? '';
    save(set, { ...recipe, sourceUrl: trimmed || null });
  },

  setSourceName(id, source) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe) return;
    const clean = cleanRecipeSource(source ?? '');
    save(set, { ...recipe, sourceName: clean || null });
  },

  setAuthor(id, author) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe) return;
    const clean = cleanRecipeSource(author ?? '') || null;
    save(set, { ...recipe, author: clean, ...unlinkIfChanged(recipe, clean !== recipe.author) });
  },

  setSource(id, source) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe) return;
    const clean = cleanRecipeSource(source ?? '') || null;
    save(set, { ...recipe, source: clean, ...unlinkIfChanged(recipe, clean !== recipe.source) });
  },

  setSourceType(id, sourceType) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe) return;
    const sourcePage = sourceType === 'cookbook' ? recipe.sourcePage : null;
    save(set, {
      ...recipe,
      sourceType,
      sourcePage,
      ...unlinkIfChanged(recipe, sourceType !== recipe.sourceType),
    });
  },

  linkNewCookbook(recipeId, title, author = null) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return null;
    const cookbook = get().ensureCookbook(title, author);
    if (!cookbook) return null;
    save(set, linkedTo(recipe, cookbook, get().cookbooks));
    return cookbook;
  },

  ensureCookbook(title, author = null) {
    const cleanTitle = cleanRecipeSource(title);
    if (!cleanTitle) return null;
    const cleanAuthor = cleanRecipeSource(author ?? '') || null;

    const key = cookbookKey(cleanTitle, cleanAuthor);
    let cookbook = get().cookbooks.find(c => c.titleKey === key);
    if (!cookbook) {
      cookbook = {
        id: generateId(),
        title: cleanTitle,
        titleKey: key,
        author: cleanAuthor,
        sortOrder: get().cookbooks.reduce((m, c) => Math.max(m, c.sortOrder), 0) + 1,
        createdAt: new Date().toISOString(),
      };
      dbInsertCookbook(cookbook);
      set(s => ({ cookbooks: [...s.cookbooks, cookbook!] }));
    }
    return cookbook;
  },

  linkCookbook(recipeId, cookbookId) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return;
    if (cookbookId === null) {
      // The mirror stays: an unlinked recipe still came from the book it named.
      save(set, { ...recipe, cookbookId: null });
      return;
    }
    const cookbook = get().cookbooks.find(c => c.id === cookbookId);
    if (!cookbook) return;
    save(set, linkedTo(recipe, cookbook, get().cookbooks));
  },

  renameCookbook(id, title, author) {
    const cookbook = get().cookbooks.find(c => c.id === id);
    if (!cookbook) return false;
    const cleanTitle = cleanRecipeSource(title);
    if (!cleanTitle) return false;
    const cleanAuthor = cleanRecipeSource(author ?? '') || null;

    const key = cookbookKey(cleanTitle, cleanAuthor);
    if (cookbookRenameTaken(get().cookbooks, cookbook, cleanTitle, cleanAuthor)) return false;

    const updated: Cookbook = { ...cookbook, title: cleanTitle, titleKey: key, author: cleanAuthor };
    dbUpdateCookbook(updated);
    set(s => ({ cookbooks: s.cookbooks.map(c => (c.id === id ? updated : c)) }));
    // The write-through half — the whole reason a book is a row rather than a
    // string. Every recipe pointed at it takes the new title and author, which
    // is the one edit that used to be one edit per recipe.
    for (const recipe of get().recipes) {
      if (recipe.cookbookId === id) save(set, { ...recipe, ...mirrorOf(updated) });
    }
    return true;
  },

  deleteCookbook(id) {
    dbDeleteCookbook(id);
    set(s => ({
      cookbooks: s.cookbooks.filter(c => c.id !== id),
      recipes: s.recipes.map(r => (r.cookbookId === id ? { ...r, cookbookId: null } : r)),
    }));
  },

  mergeCookbooks(survivorId, loserId) {
    if (survivorId === loserId) return false;
    const survivor = get().cookbooks.find(c => c.id === survivorId);
    const loser = get().cookbooks.find(c => c.id === loserId);
    if (!survivor || !loser) return false;
    // Same write-through loop renameCookbook uses, aimed at the survivor's
    // fields instead of the same row's own new ones.
    for (const recipe of get().recipes) {
      if (recipe.cookbookId === loserId) save(set, { ...recipe, ...mirrorOf(survivor) });
    }
    dbDeleteCookbook(loserId);
    set(s => ({ cookbooks: s.cookbooks.filter(c => c.id !== loserId) }));
    return true;
  },

  setSourcePage(id, sourcePage) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe) return;
    const clean = cleanSourcePage(sourcePage);
    save(set, { ...recipe, sourcePage: clean || null });
  },

  setServings(id, servings, servingsMax) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe) return;
    // Clamped rather than validated at the call site: the stepper can't
    // overshoot, but a restored backup can carry anything.
    const next = servings === null ? null : Math.max(1, Math.min(99, Math.round(servings)));
    const clampedMax = servingsMax == null ? null : Math.max(1, Math.min(99, Math.round(servingsMax)));
    // A max only means anything alongside a min it actually exceeds — no
    // `servings` or a max that doesn't beat it collapses back to a plain count.
    const nextMax = next !== null && clampedMax !== null && clampedMax > next ? clampedMax : null;
    save(set, { ...recipe, servings: next, servingsMax: nextMax });
  },

  setRecipeBackfillDismissedFields(id, fields) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe) return;
    save(set, { ...recipe, backfillDismissedFields: fields });
  },

  setRecipeYield(id, recipeYield) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe) return;
    const clean = cleanRecipeSource(recipeYield ?? '');
    save(set, { ...recipe, recipeYield: clean || null });
  },

  setCookedWeight(id, grams) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe) return;
    save(set, { ...recipe, cookedWeightG: clampCookedWeight(grams) });
  },

  setLeftoverKeepDays(id, days) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe) return;
    save(set, { ...recipe, leftoverKeepDays: days === null ? null : clampKeepDays(days) });
  },

  setOvenTemp(id, degrees, unit, stepId) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe) return;
    const nextUnit = unit ?? recipe.ovenTempUnit;
    const ovenTemp = degrees === null ? null : cleanOvenTemp(degrees, nextUnit);
    const wanted = stepId === undefined ? recipe.ovenTempStepId : stepId;
    const ovenTempStepId = ovenTemp !== null && wanted && recipe.steps.some(s => s.id === wanted) ? wanted : null;
    save(set, { ...recipe, ovenTemp, ovenTempUnit: nextUnit, ovenTempStepId });
  },

  setImage(id, uri) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe) return;
    const previous = recipe.imagePath;
    save(set, { ...recipe, imagePath: uri });
    if (previous && previous !== uri) deleteRecipeImage(previous);
  },

  setMealType(id, mealType) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe) return;
    save(set, { ...recipe, mealType });
  },

  setVote(id, vote) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe) return;
    save(set, { ...recipe, vote });
  },

  setUpNext(id, upNext, order) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe || recipe.upNext === upNext) return;
    const upNextOrder = upNext ? order ?? nextUpNextOrder(get().recipes) : recipe.upNextOrder;
    save(set, { ...recipe, upNext, upNextOrder });
  },

  reorderUpNextRecipes(orderedIds) {
    if (orderedIds.length === 0) return;
    const updates = orderedIds.map((id, index) => ({ id, upNextOrder: index + 1 }));
    dbBatchUpdateRecipeUpNextOrders(updates);
    const byId = new Map(updates.map(u => [u.id, u.upNextOrder]));
    set(s => ({
      recipes: s.recipes.map(r => (byId.has(r.id) ? { ...r, upNextOrder: byId.get(r.id)! } : r)),
    }));
  },

  setTags(id, tags) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe) return;
    const next = normalizeRecipeTags(tags);
    // A no-op edit is the common case here — the editor commits every field on
    // Done, tags included, whether or not they were touched.
    if (next.length === recipe.tags.length && next.every((t, i) => t === recipe.tags[i])) return;
    save(set, { ...recipe, tags: next });
  },

  deleteRecipe(id) {
    const recipe = get().recipes.find(r => r.id === id);
    dbDeleteRecipe(id);
    set(s => ({ recipes: s.recipes.filter(r => r.id !== id) }));
    if (recipe) deleteRecipeImage(recipe.imagePath);
    // After the recipe has left the list, which is what the reconcile reads to
    // turn "Make Chili" on Today back into a typed meal.
    if (recipe) mealPlan().reconcileRecipeSlots([id]);
    stepTimers().removeForRecipe(id);
  },

  bulkDeleteRecipes(ids) {
    const idSet = new Set(ids);
    const toDelete = get().recipes.filter(r => idSet.has(r.id));
    if (toDelete.length === 0) return;
    dbTransaction(() => toDelete.forEach(r => dbDeleteRecipe(r.id)));
    set(s => ({ recipes: s.recipes.filter(r => !idSet.has(r.id)) }));
    // Their photo files too, the same cleanup deleteRecipe does: without it
    // every recipe deleted from the bulk bar left its image on disk for good.
    toDelete.forEach(r => deleteRecipeImage(r.imagePath));
    // And their planned meals' tasks, the same reconcile deleteRecipe runs.
    mealPlan().reconcileRecipeSlots(toDelete.map(r => r.id));
    toDelete.forEach(r => stepTimers().removeForRecipe(r.id));
  },

  bulkSetVote(ids, vote) {
    const idSet = new Set(ids);
    const toUpdate = get().recipes.filter(r => idSet.has(r.id) && r.vote !== vote);
    if (toUpdate.length === 0) return;
    const updated = toUpdate.map(r => ({ ...r, vote }));
    dbTransaction(() => updated.forEach(row => dbUpdateRecipe(row)));
    const byId = new Map(updated.map(r => [r.id, r]));
    set(s => ({ recipes: s.recipes.map(r => byId.get(r.id) ?? r) }));
  },

  bulkSetMealType(ids, mealType) {
    const idSet = new Set(ids);
    const toUpdate = get().recipes.filter(r => idSet.has(r.id) && r.mealType !== mealType);
    if (toUpdate.length === 0) return;
    const updated = toUpdate.map(r => ({ ...r, mealType }));
    dbTransaction(() => updated.forEach(row => dbUpdateRecipe(row)));
    const byId = new Map(updated.map(r => [r.id, r]));
    set(s => ({ recipes: s.recipes.map(r => byId.get(r.id) ?? r) }));
  },

  markCooked(id) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe) return null;
    const before: CookStats = { cookCount: recipe.cookCount, lastCookedAt: recipe.lastCookedAt };
    save(set, { ...recipe, cookCount: recipe.cookCount + 1, lastCookedAt: new Date().toISOString() });
    return before;
  },

  restoreCookStats(id, stats) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe) return;
    save(set, { ...recipe, ...stats });
  },

  cookTimerSnapshot(id) {
    const r = get().recipes.find(x => x.id === id);
    if (!r) return null;
    return {
      timerStartedAt: r.timerStartedAt,
      timerElapsedSeconds: r.timerElapsedSeconds,
      lastCookMinutes: r.lastCookMinutes,
      cookTimeCount: r.cookTimeCount,
      totalCookMinutes: r.totalCookMinutes,
      estimatedMinutes: r.estimatedMinutes,
      prepTimerStartedAt: r.prepTimerStartedAt,
      prepTimerElapsedSeconds: r.prepTimerElapsedSeconds,
      lastPrepMinutes: r.lastPrepMinutes,
      prepTimeCount: r.prepTimeCount,
      totalPrepMinutes: r.totalPrepMinutes,
      prepMinutes: r.prepMinutes,
    };
  },

  restoreCookTimers(id, snapshot) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe) return;
    save(set, { ...recipe, ...snapshot });
  },

  setEstimatedMinutes(id, minutes) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe) return;
    const next = minutes === null ? null : Math.max(1, Math.round(minutes));
    save(set, { ...recipe, estimatedMinutes: next });
  },

  startCookTimer(id) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe || recipe.timerStartedAt !== null) return;
    save(set, { ...recipe, timerStartedAt: new Date().toISOString() });
  },

  pauseCookTimer(id) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe || recipe.timerStartedAt === null) return;
    save(set, { ...recipe, timerStartedAt: null, timerElapsedSeconds: cookTimerElapsed(recipe) });
  },

  resetCookTimer(id) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe) return;
    save(set, { ...recipe, timerStartedAt: null, timerElapsedSeconds: 0 });
  },

  stopCookTimer(id) {
    const recipe = get().recipes.find(r => r.id === id);
    // Nothing to log — no run in flight and nothing banked from an earlier pause.
    if (!recipe || (recipe.timerStartedAt === null && recipe.timerElapsedSeconds <= 0)) return;
    const minutes = cookTimerElapsed(recipe) / 60;
    save(set, {
      ...recipe,
      timerStartedAt: null,
      timerElapsedSeconds: 0,
      ...applyMeasuredCookTime(minutes, recipe),
    });
  },

  logManualCookTime(id, minutes) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe || minutes <= 0) return;
    save(set, { ...recipe, ...applyMeasuredCookTime(minutes, recipe) });
  },

  setPrepMinutes(id, minutes) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe) return;
    const next = minutes === null ? null : Math.max(1, Math.round(minutes));
    save(set, { ...recipe, prepMinutes: next });
  },

  startPrepTimer(id) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe || recipe.prepTimerStartedAt !== null) return;
    save(set, { ...recipe, prepTimerStartedAt: new Date().toISOString() });
  },

  pausePrepTimer(id) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe || recipe.prepTimerStartedAt === null) return;
    save(set, { ...recipe, prepTimerStartedAt: null, prepTimerElapsedSeconds: prepTimerElapsed(recipe) });
  },

  resetPrepTimer(id) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe) return;
    save(set, { ...recipe, prepTimerStartedAt: null, prepTimerElapsedSeconds: 0 });
  },

  stopPrepTimer(id) {
    const recipe = get().recipes.find(r => r.id === id);
    // Nothing to log — no run in flight and nothing banked from an earlier pause.
    if (!recipe || (recipe.prepTimerStartedAt === null && recipe.prepTimerElapsedSeconds <= 0)) return;
    const minutes = prepTimerElapsed(recipe) / 60;
    save(set, {
      ...recipe,
      prepTimerStartedAt: null,
      prepTimerElapsedSeconds: 0,
      ...applyMeasuredPrepTime(minutes, recipe),
    });
  },

  logManualPrepTime(id, minutes) {
    const recipe = get().recipes.find(r => r.id === id);
    if (!recipe || minutes <= 0) return;
    save(set, { ...recipe, ...applyMeasuredPrepTime(minutes, recipe) });
  },

  addIngredient(recipeId, line, section = null) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return null;
    const ingredient = makeIngredient(line, section);
    if (!ingredient) return null;
    const merged = mergeIngredients(recipe.ingredients, [ingredient]);
    if (merged.length === recipe.ingredients.length) return null;
    save(set, { ...recipe, ingredients: merged });
    return ingredient;
  },

  addIngredientsFromText(recipeId, raw, section = null) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return 0;
    const merged = mergeIngredients(recipe.ingredients, ingredientsFromText(raw, section));
    const added = merged.length - recipe.ingredients.length;
    if (added === 0) return 0;
    save(set, { ...recipe, ingredients: merged });
    return added;
  },

  addStructuredIngredients(recipeId, ingredients) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return 0;
    const merged = mergeIngredients(recipe.ingredients, ingredients);
    const added = merged.length - recipe.ingredients.length;
    if (added === 0) return 0;
    save(set, { ...recipe, ingredients: merged });
    return added;
  },

  replaceIngredients(recipeId, ingredients) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return;
    const next = mergeIngredients([], ingredients);
    const keptIds = new Set(next.map(i => i.id));
    const removed = new Set(recipe.ingredients.filter(i => !keptIds.has(i.id)).map(i => i.id));
    const components = reanchorComponents(recipe.components, recipe.ingredients, removed);
    save(set, dropLoneChoiceGroups({ ...recipe, ingredients: next, components }));
  },

  updateIngredient(recipeId, ingredientId, patch) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return;
    const original = recipe.ingredients.find(i => i.id === ingredientId);
    if (!original) return;

    let ingredients = recipe.ingredients.map(i => {
      if (i.id !== ingredientId) return i;
      const next = { ...i, ...patch };
      // The key is derived, never passed in — a patch that changes the name has
      // to move the key with it or the bridge to the catalog goes stale. A patch
      // that leaves the label alone keeps the key it had, which may be one a
      // catalog rename repointed it to (`RecipeIngredient.catalogKey`);
      // recomputing it from the label would undo that on any edit.
      if (next.name === i.name) return { ...next, nameKey: i.nameKey, catalogKey: i.catalogKey };
      const { catalogKey: _retired, ...rest } = next;
      return { ...rest, nameKey: groceryNameKey(next.name) };
    });

    // A choice group's header defaults to "X or Y", joined from its members'
    // own names at split time (see splitIngredientAlternatives). As long as
    // nobody has since given it a custom one (renameChoiceGroup), a member
    // rename should carry that join forward too — otherwise the header keeps
    // quoting a name the recipe no longer has. Once the label stops matching
    // the auto join (a custom rename), it's the user's text and stays put.
    if (patch.name !== undefined && patch.name !== original.name && original.choiceGroup) {
      const group = original.choiceGroup;
      const members = recipe.ingredients.filter(i => i.choiceGroup === group);
      const names = members.map(m => m.name);
      // The plain join is what groups made before the short default carry (and
      // what a short one still is), so both count as "nobody named this".
      const isAuto = group === defaultChoiceGroupLabel(names)
        || group === cleanChoiceGroup(names.join(' or '));
      if (isAuto) {
        const nextLabel = defaultChoiceGroupLabel(
          members.map(m => (m.id === ingredientId ? patch.name! : m.name))
        );
        if (nextLabel) {
          ingredients = ingredients.map(i => (
            i.choiceGroup === group ? { ...i, choiceGroup: nextLabel } : i
          ));
        }
      }
    }

    // Joining writes one row at a time, so only a leave can strand a lone label.
    save(set, patch.choiceGroup === null ? dropLoneChoiceGroups({ ...recipe, ingredients }) : { ...recipe, ingredients });
  },

  splitIngredientAlternatives(recipeId, ingredientId, names, choiceGroup) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return 0;
    const index = recipe.ingredients.findIndex(i => i.id === ingredientId);
    if (index < 0) return 0;
    const original = recipe.ingredients[index];
    const group = cleanChoiceGroup(choiceGroup);
    if (!group) return 0;

    // Every *other* row's key, so a split that would recreate an ingredient the
    // recipe already lists drops that option rather than duplicating it.
    const takenKeys = new Set(
      recipe.ingredients.filter(i => i.id !== ingredientId).map(i => i.nameKey)
    );
    const rows: RecipeIngredient[] = [];
    for (const raw of names) {
      const name = raw.trim().slice(0, GROCERY_NAME_MAX_LENGTH).trim();
      if (!name) continue;
      const nameKey = groceryNameKey(name);
      if (!nameKey || takenKeys.has(nameKey)) continue;
      takenKeys.add(nameKey);
      rows.push({
        ...original,
        // The first row keeps the original's id, so anything already pointing
        // at this line (a meal's stored pick, most of all) still resolves —
        // and it lands first, which makes it the group's default.
        id: rows.length === 0 ? original.id : generateId(),
        name,
        nameKey,
        choiceGroup: group,
      });
    }
    // One survivor is not a choice; leave the line exactly as the user wrote it.
    if (rows.length < 2) return 0;

    save(set, {
      ...recipe,
      ingredients: [
        ...recipe.ingredients.slice(0, index),
        ...rows,
        ...recipe.ingredients.slice(index + 1),
      ],
    });
    return rows.length;
  },

  splitIngredientAnd(recipeId, ingredientId) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return 0;
    const index = recipe.ingredients.findIndex(i => i.id === ingredientId);
    if (index < 0) return 0;
    const original = recipe.ingredients[index];
    if (original.choiceGroup) return 0;
    const parts = splitIngredientAnd(original);
    if (!parts) return 0;

    const takenKeys = new Set(
      recipe.ingredients.filter(i => i.id !== ingredientId).map(i => i.nameKey)
    );
    const rows: RecipeIngredient[] = [];
    for (const [n, part] of parts.entries()) {
      const name = part.name.slice(0, GROCERY_NAME_MAX_LENGTH).trim();
      const nameKey = groceryNameKey(name);
      // A part that is already a line elsewhere would be silently dropped, and
      // its amount with it, so the whole split is refused instead.
      if (!nameKey || takenKeys.has(nameKey)) return 0;
      takenKeys.add(nameKey);
      if (n === 0) {
        // The catalog link and the dismissals were about the whole line's name.
        const { catalogKey: _k, example: _e, dismissedCatalogSuggestion: _c, dismissedSplitSuggestion: _s, ...rest } = original;
        rows.push({ ...rest, name, nameKey, quantity: part.quantity });
        continue;
      }
      const row: RecipeIngredient = {
        id: generateId(),
        name,
        nameKey,
        quantity: part.quantity,
        aisle: null,
        prep: original.prep,
        purpose: original.purpose,
        section: original.section,
        choiceGroup: null,
      };
      if (original.optional) row.optional = true;
      if (original.excludeFromNutrition) row.excludeFromNutrition = true;
      if (original.excludeFromShoppingList) row.excludeFromShoppingList = true;
      rows.push(row);
    }

    save(set, {
      ...recipe,
      ingredients: [
        ...recipe.ingredients.slice(0, index),
        ...rows,
        ...recipe.ingredients.slice(index + 1),
      ],
    });
    return rows.length;
  },

  mergeChoiceGroup(recipeId, ingredientId) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return false;
    const survivor = recipe.ingredients.find(i => i.id === ingredientId);
    const label = survivor?.choiceGroup ? cleanChoiceGroup(survivor.choiceGroup) : null;
    if (!survivor || !label) return false;

    const members = recipe.ingredients.filter(i => i.choiceGroup === label);
    if (members.length < 2) return false;

    const combinedName = members.map(m => m.name).join(' or ').trim()
      .slice(0, GROCERY_NAME_MAX_LENGTH).trim();
    const nameKey = groceryNameKey(combinedName);
    if (!nameKey) return false;

    const memberIds = new Set(members.map(m => m.id));
    const ingredients = recipe.ingredients
      .filter(i => i.id === survivor.id || !memberIds.has(i.id))
      .map(i => (i.id === survivor.id
        ? { ...i, name: combinedName, nameKey, choiceGroup: null }
        : i));
    const removed = new Set([...memberIds].filter(id => id !== survivor.id));

    save(set, { ...recipe, ingredients, components: reanchorComponents(recipe.components, recipe.ingredients, removed) });
    return true;
  },

  renameChoiceGroup(recipeId, oldLabel, newLabel) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return null;
    const clean = cleanChoiceGroup(newLabel);
    if (!clean || clean === oldLabel) return null;
    // A name another group already has would fold the two into one either/or.
    // Labels are shared by ingredients and used recipes, so both lists count,
    // and both are renamed: renaming only the ingredient half split a mixed
    // group in two, and the next load dropped each half as a lone option.
    if (choiceGroupRenameTaken(recipe, oldLabel, clean)) return null;
    let touched = false;
    const ingredients = recipe.ingredients.map(i => {
      if (i.choiceGroup !== oldLabel) return i;
      touched = true;
      return { ...i, choiceGroup: clean };
    });
    const components = recipe.components.map(c => {
      if (c.choiceGroup !== oldLabel) return c;
      touched = true;
      return { ...c, choiceGroup: clean };
    });
    if (!touched) return null;
    save(set, { ...recipe, ingredients, components });
    return clean;
  },

  removeIngredient(recipeId, ingredientId) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return;
    const ingredients = recipe.ingredients.filter(i => i.id !== ingredientId);
    if (ingredients.length === recipe.ingredients.length) return;
    const components = reanchorComponents(recipe.components, recipe.ingredients, new Set([ingredientId]));
    const next = dropLoneChoiceGroups({ ...recipe, ingredients, components });
    save(set, next);
    const removed = recipe.ingredients.find(i => i.id === ingredientId)!;
    offerRemovalUndo(set, get, recipe, next, `Removed “${removed.name}”`, () => get().removeIngredient(recipeId, ingredientId));
  },

  bulkRemoveIngredients(recipeId, ingredientIds) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return;
    const idSet = new Set(ingredientIds);
    const ingredients = recipe.ingredients.filter(i => !idSet.has(i.id));
    if (ingredients.length === recipe.ingredients.length) return;
    const components = reanchorComponents(recipe.components, recipe.ingredients, idSet);
    const next = dropLoneChoiceGroups({ ...recipe, ingredients, components });
    save(set, next);
    const removed = recipe.ingredients.filter(i => idSet.has(i.id));
    offerRemovalUndo(
      set, get, recipe, next,
      removed.length === 1 ? `Removed “${removed[0]!.name}”` : `Removed ${removed.length} ingredients`,
      () => get().bulkRemoveIngredients(recipeId, ingredientIds)
    );
  },

  bulkSetIngredientAisle(recipeId, ingredientIds, aisle) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return;
    const idSet = new Set(ingredientIds);
    let touched = false;
    const ingredients = recipe.ingredients.map(i => {
      if (!idSet.has(i.id)) return i;
      touched = true;
      return { ...i, aisle };
    });
    if (!touched) return;
    save(set, { ...recipe, ingredients });
  },

  addEmptySection(recipeId, name) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return false;
    const cleaned = name.trim().slice(0, RECIPE_SECTION_MAX_LENGTH).trim();
    if (!cleaned) return false;
    if (sectionsOf(recipe.ingredients).includes(cleaned)) return false;
    if (recipe.components.some(c => componentPlacement(c)?.section === cleaned)) return false;
    if (recipe.emptySections.includes(cleaned)) return false;
    save(set, { ...recipe, emptySections: [...recipe.emptySections, cleaned] });
    return true;
  },

  removeEmptySection(recipeId, name) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe || !recipe.emptySections.includes(name)) return;
    save(set, { ...recipe, emptySections: recipe.emptySections.filter(s => s !== name) });
  },

  reorderIngredients(recipeId, ids, sectionById, placed) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return;
    const byId = new Map(recipe.ingredients.map(i => [i.id, i]));
    const ordered = ids.map(id => byId.get(id)).filter((i): i is RecipeIngredient => !!i);
    // Anything the caller didn't name keeps its place at the end rather than
    // being dropped — a stale id list must not delete ingredients.
    const named = new Set(ordered.map(i => i.id));
    const rest = recipe.ingredients.filter(i => !named.has(i.id));
    const next = [...ordered, ...rest];

    // One write, not two: a reorder followed by a separate re-file is a frame
    // of the list with the row in its new place and its old heading. The
    // section is whatever the caller already resolved; a missing entry keeps
    // the row's current section rather than clearing it.
    const ingredients = next.map(i => {
      const section = sectionById.get(i.id);
      return section === undefined || section === i.section ? i : { ...i, section };
    });

    save(set, { ...recipe, ingredients, components: placed ? placeComponents(recipe.components, placed) : recipe.components });
  },

  addComponent(recipeId, componentRecipeId, choiceGroup = null) {
    const recipes = get().recipes;
    const recipe = recipes.find(r => r.id === recipeId);
    const target = recipes.find(r => r.id === componentRecipeId);
    if (!recipe || !target) return false;
    if (recipe.components.some(c => c.recipeId === componentRecipeId)) return false;
    if (wouldCreateRecipeCycle(recipeMap(recipes), recipeId, componentRecipeId)) return false;
    save(set, {
      ...recipe,
      components: [...recipe.components, makeComponent(target, cleanChoiceGroup(choiceGroup))],
    });
    return true;
  },

  removeComponent(recipeId, componentId) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return;
    const components = recipe.components.filter(c => c.id !== componentId);
    if (components.length === recipe.components.length) return;
    const next = dropLoneChoiceGroups({ ...recipe, components });
    save(set, next);
    const removed = recipe.components.find(c => c.id === componentId)!;
    const name = get().recipes.find(r => r.id === removed.recipeId)?.name ?? removed.name;
    offerRemovalUndo(set, get, recipe, next, `Removed “${name}”`, () => get().removeComponent(recipeId, componentId));
  },

  setComponentChoiceGroup(recipeId, componentId, choiceGroup) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return;
    const clean = cleanChoiceGroup(choiceGroup);
    if (!recipe.components.some(c => c.id === componentId)) return;
    const next = {
      ...recipe,
      components: recipe.components.map(c => (c.id === componentId ? { ...c, choiceGroup: clean } : c)),
    };
    // Joining writes one row at a time, so only a leave can strand a lone label.
    save(set, clean ? next : dropLoneChoiceGroups(next));
  },

  setComponentAmountUsed(recipeId, componentId, amount) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return;
    const clean = (amount ?? '').trim().slice(0, GROCERY_QUANTITY_MAX_LENGTH);
    const current = recipe.components.find(c => c.id === componentId);
    if (!current || (current.amountUsed ?? '') === clean) return;
    save(set, {
      ...recipe,
      components: recipe.components.map(c => {
        if (c.id !== componentId) return c;
        const { amountUsed: _dropped, ...rest } = c;
        return clean ? { ...rest, amountUsed: clean } : rest;
      }),
    });
  },

  addBlank(recipeId, fields) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return null;
    const blank = makeBlank(fields);
    if (!blank) return null;
    save(set, { ...recipe, blanks: [...(recipe.blanks ?? []), blank] });
    return blank;
  },

  updateBlank(recipeId, blankId, patch) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    const current = recipe?.blanks?.find(b => b.id === blankId);
    if (!recipe || !current) return;
    const next = normalizeBlank({ ...current, ...patch, id: blankId });
    if (!next || JSON.stringify(next) === JSON.stringify(current)) return;
    save(set, { ...recipe, blanks: recipe.blanks.map(b => (b.id === blankId ? next : b)) });
  },

  removeBlank(recipeId, blankId) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe?.blanks?.some(b => b.id === blankId)) return;
    save(set, { ...recipe, blanks: recipe.blanks.filter(b => b.id !== blankId) });
  },

  makeComponentDefault(recipeId, componentId) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return;
    const target = recipe.components.find(c => c.id === componentId);
    if (!target?.choiceGroup) return;
    const firstIndex = recipe.components.findIndex(c => c.choiceGroup === target.choiceGroup);
    if (firstIndex < 0 || recipe.components[firstIndex].id === componentId) return;
    const rest = recipe.components.filter(c => c.id !== componentId);
    save(set, { ...recipe, components: [...rest.slice(0, firstIndex), target, ...rest.slice(firstIndex)] });
  },

  addPrepTask(recipeId, title) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return null;
    const clean = title.trim().slice(0, TITLE_MAX_LENGTH);
    if (!clean) return null;
    // A day before, no reminder — the least committal default, same reasoning
    // CountStepper's own docs give for not picking a ceiling nobody asked for.
    const prepTask: RecipePrepTask = { id: generateId(), title: clean, offsetDays: -1, reminderOffsetMinutes: null };
    save(set, { ...recipe, prepTasks: [...recipe.prepTasks, prepTask] });
    return prepTask;
  },

  updatePrepTask(recipeId, prepTaskId, patch) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return;
    let touched = false;
    const prepTasks = recipe.prepTasks.map(t => {
      if (t.id !== prepTaskId) return t;
      touched = true;
      return { ...t, ...patch };
    });
    if (!touched) return;
    save(set, { ...recipe, prepTasks });
  },

  removePrepTask(recipeId, prepTaskId) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return;
    const prepTasks = recipe.prepTasks.filter(t => t.id !== prepTaskId);
    if (prepTasks.length === recipe.prepTasks.length) return;
    const next = { ...recipe, prepTasks };
    save(set, next);
    const removed = recipe.prepTasks.find(t => t.id === prepTaskId)!;
    offerRemovalUndo(set, get, recipe, next, `Removed “${removed.title}”`, () => get().removePrepTask(recipeId, prepTaskId));
  },

  addStep(recipeId, text, section = null) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return null;
    const clean = text.trim();
    if (!clean) return null;
    const cleanSection = section?.trim().slice(0, RECIPE_SECTION_MAX_LENGTH) || null;
    const step: RecipeStep = {
      id: generateId(),
      text: clean,
      ...(cleanSection ? { section: cleanSection } : {}),
    };
    save(set, { ...recipe, steps: [...recipe.steps, step] });
    return step;
  },

  updateStep(recipeId, stepId, text) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return;
    const clean = text.trim();
    if (!clean) {
      get().removeStep(recipeId, stepId);
      return;
    }
    let touched = false;
    const steps = recipe.steps.map(s => {
      if (s.id !== stepId) return s;
      touched = true;
      return { ...s, text: clean };
    });
    if (!touched) return;
    save(set, { ...recipe, steps });
  },

  setStepTimerSeconds(recipeId, stepId, seconds) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return;
    const rounded = seconds === null || !Number.isFinite(seconds) ? null : Math.round(seconds);
    const value = rounded !== null && rounded >= MIN_STEP_TIMER_SECONDS && rounded <= MAX_STEP_TIMER_SECONDS
      ? rounded
      : null;
    let touched = false;
    const steps = recipe.steps.map(s => {
      if (s.id !== stepId) return s;
      if ((s.timerSeconds ?? null) === value) return s;
      touched = true;
      // Cleared back to absent rather than stored as null, so a step nobody
      // has set a length on serializes exactly as it did before the field
      // existed.
      const { timerSeconds: _dropped, ...rest } = s;
      return value === null ? rest : { ...rest, timerSeconds: value };
    });
    if (!touched) return;
    save(set, { ...recipe, steps });
  },

  setStepNote(recipeId, stepId, note) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return;
    const value = (note ?? '').trim().slice(0, RECIPE_STEP_NOTE_MAX_LENGTH);
    let touched = false;
    const steps = recipe.steps.map(s => {
      if (s.id !== stepId) return s;
      if ((s.note ?? '') === value) return s;
      touched = true;
      // Cleared back to absent rather than stored as an empty string, same as
      // the duration above — see RecipeStep.note.
      const { note: _dropped, ...rest } = s;
      return value ? { ...rest, note: value } : rest;
    });
    if (!touched) return;
    save(set, { ...recipe, steps });
  },

  setStepOnlyWhen(recipeId, stepId, optionIds) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return;
    const options = new Set<string>();
    for (const row of recipe.ingredients) if (row.choiceGroup) options.add(row.id);
    for (const row of recipe.components) if (row.choiceGroup) options.add(row.id);
    const value = [...new Set(optionIds ?? [])].filter(id => options.has(id)).slice(0, STEP_ONLY_WHEN_MAX);
    let touched = false;
    const steps = recipe.steps.map(s => {
      if (s.id !== stepId) return s;
      const before = s.onlyWhen ?? [];
      if (before.length === value.length && before.every((id, i) => id === value[i])) return s;
      touched = true;
      // Cleared back to absent, same as the note above — see RecipeStep.onlyWhen.
      const { onlyWhen: _dropped, ...rest } = s;
      return value.length > 0 ? { ...rest, onlyWhen: value } : rest;
    });
    if (!touched) return;
    save(set, { ...recipe, steps });
  },

  removeStep(recipeId, stepId) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return;
    const steps = recipe.steps.filter(s => s.id !== stepId);
    if (steps.length === recipe.steps.length) return;
    const next = {
      ...recipe,
      steps,
      ...(recipe.ovenTempStepId === stepId ? { ovenTempStepId: null } : {}),
    };
    save(set, next);
    // By number, since a step is a sentence or two and the bar is one line.
    const number = recipe.steps.findIndex(s => s.id === stepId) + 1;
    offerRemovalUndo(set, get, recipe, next, `Removed step ${number}`, () => get().removeStep(recipeId, stepId));
  },

  reorderSteps(recipeId, ids, sectionById) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return;
    const byId = new Map(recipe.steps.map(s => [s.id, s]));
    const ordered = ids.map(id => byId.get(id)).filter((s): s is RecipeStep => !!s);
    const named = new Set(ordered.map(s => s.id));
    const rest = recipe.steps.filter(s => !named.has(s.id));
    const next = [...ordered, ...rest];

    // Same one-write rule reorderIngredients follows: a caller with a
    // resolved section for a step applies it in the same write as the new
    // order. No map, or no entry for a step, keeps that step's section.
    const steps = sectionById === undefined ? next : next.map(s => {
      const section = sectionById.get(s.id);
      return section === undefined ? s : withStepSection(s, section);
    });

    save(set, { ...recipe, steps });
  },

  addEmptyStepSection(recipeId, name) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe) return false;
    const cleaned = name.trim().slice(0, RECIPE_SECTION_MAX_LENGTH).trim();
    if (!cleaned) return false;
    if (sectionsOf(stepRows(recipe.steps)).includes(cleaned)) return false;
    if (recipe.emptyStepSections.includes(cleaned)) return false;
    save(set, { ...recipe, emptyStepSections: [...recipe.emptyStepSections, cleaned] });
    return true;
  },

  removeEmptyStepSection(recipeId, name) {
    const recipe = get().recipes.find(r => r.id === recipeId);
    if (!recipe || !recipe.emptyStepSections.includes(name)) return;
    save(set, { ...recipe, emptyStepSections: recipe.emptyStepSections.filter(s => s !== name) });
  },

  remapIngredientKey(fromKey, toKey) {
    const changed = remapIngredientKeyIn(get().recipes, fromKey, toKey);
    if (changed.length === 0) return;
    dbTransaction(() => changed.forEach(row => dbUpdateRecipe(row)));
    const byId = new Map(changed.map(r => [r.id, r]));
    set(s => ({ recipes: s.recipes.map(r => byId.get(r.id) ?? r) }));
  },

  restoreRecipes(recipes) {
    if (recipes.length === 0) return;
    dbTransaction(() => recipes.forEach(row => dbUpdateRecipe(row)));
    const byId = new Map(recipes.map(r => [r.id, r]));
    set(s => ({ recipes: s.recipes.map(r => byId.get(r.id) ?? r) }));
  },

  recipeById(id) {
    return get().recipes.find(r => r.id === id);
  },

  upNextRecipes() {
    return get().recipes
      .filter(r => r.upNext)
      .sort((a, b) => a.upNextOrder - b.upNextOrder || a.sortOrder - b.sortOrder);
  },

  // Resolve-or-shrug, the same as every other cross-row pointer here: a link
  // naming a book that no longer exists reads as no link, not as an error.
  cookbookById(id) {
    if (!id) return undefined;
    return get().cookbooks.find(c => c.id === id);
  },
}));

type SetRecipes = (fn: (s: { recipes: Recipe[] }) => { recipes: Recipe[] }) => void;

/**
 * The fields a linked recipe mirrors from its book — see `Cookbook` in types
 * for why the mirror exists at all. The page is untouched: it belongs to the
 * recipe, not the book.
 */
/**
 * `recipe` pointed at `cookbook` by one of the two link actions: the mirror,
 * plus the page number cleared when the link takes the recipe to a different
 * book than the one it named (`pageAfterCookbookLink`, #2921). Not in
 * `mirrorOf` itself, because rename and merge re-mirror a recipe onto what is
 * still its own book, where the page is still right.
 */
function linkedTo(recipe: Recipe, cookbook: Cookbook, cookbooks: readonly Cookbook[]): Recipe {
  const sourcePage = pageAfterCookbookLink(recipe, cookbook, id => cookbooks.find(c => c.id === id));
  return { ...recipe, ...mirrorOf(cookbook), sourcePage };
}

function mirrorOf(cookbook: Cookbook): Pick<Recipe, 'cookbookId' | 'source' | 'author' | 'sourceType'> {
  return {
    cookbookId: cookbook.id,
    source: cookbook.title,
    author: cookbook.author,
    sourceType: 'cookbook',
  };
}

/**
 * Drops a cookbook link, but only when the write actually changed something.
 *
 * `RecipeEditor.save()` fires all five source setters on every save, whether or
 * not the user touched them, so an unconditional "writing an attribution by
 * hand unlinks the book" rule would quietly break the link the moment anyone
 * opened the editor and hit Save. Comparing against what's already stored is
 * what tells a deliberate retype apart from a no-op rewrite.
 */
function unlinkIfChanged(recipe: Recipe, changed: boolean): { cookbookId?: string | null } {
  return changed && recipe.cookbookId ? { cookbookId: null } : {};
}

/**
 * The components after a drop in the merged ingredient list: in the order they
 * were dropped, each carrying the placement the caller resolved for it. Any the
 * caller didn't name keep their relative order after the ones it did, the same
 * stale-list rule `reorderIngredients` follows for ingredients.
 */
function placeComponents(
  components: readonly Recipe['components'][number][],
  placed: { order: string[]; placements: ReadonlyMap<string, ComponentPlacement> },
): Recipe['components'] {
  const rank = new Map(placed.order.map((id, i) => [id, i]));
  const sorted = [...components].sort((a, b) => (rank.get(a.id) ?? placed.order.length) - (rank.get(b.id) ?? placed.order.length));
  return sorted.map(c => {
    const placement = placed.placements.get(c.id);
    return placement ? { ...c, placement } : c;
  });
}

/**
 * Files the undo for a row taken off a recipe. `destructive`, so the UndoBar
 * offers it: the × that removes a row asks nothing first, and sits under the
 * thumb of anyone scrolling the list. See `undoRecipeRemoval` for why it puts
 * the row back rather than the recipe.
 */
function offerRemovalUndo(
  set: SetRecipes,
  get: () => RecipeStore,
  before: Recipe,
  after: Recipe,
  label: string,
  redo: () => void
): void {
  get().setLastAction({
    label,
    destructive: true,
    undo: () => {
      const now = get().recipes.find(r => r.id === before.id);
      if (now) save(set, undoRecipeRemoval(before, after, now));
    },
    redo,
  });
}

/**
 * Write-then-patch. Every mutation above is a whole-row update — the row holds
 * its ingredients as a blob, so there is no such thing as a partial write here
 * — which makes one helper honest rather than a premature abstraction.
 *
 * Also the one place `emptySections` is reconciled against `ingredients`,
 * rather than every mutator that can assign a `section` doing it itself: a
 * declared heading is only ever meant to bridge the gap until a real row
 * carries the label, so the moment one does, the declaration is redundant and
 * dropped. Cheap to check unconditionally — most saves carry no declared
 * sections at all.
 */
function save(set: SetRecipes, recipe: Recipe): void {
  const withoutStale = recipe.emptySections.length === 0 ? recipe : {
    ...recipe,
    emptySections: recipe.emptySections.filter(
      name => !recipe.ingredients.some(i => i.section === name)
        && !recipe.components.some(c => componentPlacement(c)?.section === name)
    ),
  };
  // Same reconciliation, one field over — see Recipe.emptyStepSections.
  const next = withoutStale.emptyStepSections.length === 0 ? withoutStale : {
    ...withoutStale,
    emptyStepSections: withoutStale.emptyStepSections.filter(
      name => !withoutStale.steps.some(s => s.section === name)
    ),
  };
  dbUpdateRecipe(next);
  set(s => ({ recipes: s.recipes.map(r => (r.id === next.id ? next : r)) }));
}

/**
 * The meal plan store, required lazily: it imports this one back (a planned
 * meal resolves its recipe here), and loading it eagerly would pull the task
 * store and the calendar bridge into everything that reads a recipe. Only a
 * rename or a delete reaches it, and those owe the plan a write: its entries
 * point at recipes by id, and what's built off them (a meal's task, its
 * calendar event) doesn't follow a recipe on its own.
 */
function mealPlan() {
  const { useMealPlanStore } = require('./useMealPlanStore') as typeof import('./useMealPlanStore');
  return useMealPlanStore.getState();
}

/**
 * The step timer store, required lazily for the same reason as `mealPlan`. A
 * deleted recipe's running timers have nowhere left on screen to be stopped
 * from, so the delete stops them.
 */
function stepTimers() {
  const { useStepTimerStore } = require('./useStepTimerStore') as typeof import('./useStepTimerStore');
  return useStepTimerStore.getState();
}

/** `RecipeStep.section` read as `sectionsOf`'s generic `string | null` shape. */
function stepRows(steps: readonly RecipeStep[]): { id: string; section: string | null }[] {
  return steps.map(s => ({ id: s.id, section: s.section ?? null }));
}

/**
 * Sets or clears a step's section, absent (not null) when cleared — same
 * round-trip rule `timerSeconds`/`note` follow, so a step with no section
 * serializes exactly as it did before the field existed.
 */
function withStepSection(step: RecipeStep, section: string | null): RecipeStep {
  if (section === (step.section ?? null)) return step;
  if (section === null) {
    const { section: _dropped, ...rest } = step;
    return rest;
  }
  return { ...step, section };
}

// Same shape as useTaskStore's nextPinnedOrder: one past the shelf's current
// max, so a newly-added recipe appends to the bottom rather than the top.
function nextUpNextOrder(recipes: Recipe[]): number {
  let max = 0;
  for (const r of recipes) {
    if (r.upNext && r.upNextOrder > max) max = r.upNextOrder;
  }
  return max + 1;
}
