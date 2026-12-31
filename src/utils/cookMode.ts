import type { Recipe } from '../types';
import { cookedDishes, stepVisible, type ChoiceResolution } from './recipeComponents';

/**
 * Cook mode — the method a cooking actually reads, one step at a time (#1695).
 *
 * The screen this feeds is the only surface in the app built for the twenty
 * minutes of *doing* the cooking rather than preparing to: everything else
 * here plans, shops or files. So the rules below are all about being readable
 * with wet hands and half your attention, and about never inventing an
 * instruction the recipe didn't give.
 */

/** One instruction, as cook mode reads it. */
export interface CookStep {
  /**
   * Stable for the lifetime of one read: a `RecipeStep.id` for a structured
   * step, and a synthesized `<recipeId>:notes:<n>` for one derived from a
   * notes blob. Nothing persists it — a notes step has no row to key on, and
   * minting one would be writing the fallback back onto the recipe.
   */
  id: string;
  text: string;
  /** The recipe the step is written on — the root, or a component at any depth. */
  recipe: Recipe;
  /** True for the root's own steps: the meal itself rather than one of its parts. */
  whole: boolean;
  /**
   * True when this came from `notes` rather than `Recipe.steps` — a blob the
   * app split up, not a step anyone wrote as one. Cook mode says so, because a
   * split it guessed at must not read as the recipe's own numbering.
   */
  fromNotes: boolean;
  /**
   * The method heading opening on this step — "For the sauce" — null where it
   * carries on from the step above or has none. Same one-pass inference
   * `ingredientHeadings` runs for a flattened ingredient list, and the same
   * rule: a dish boundary resets the walk, since two recipes' headings are
   * separate vocabularies that happen to collide. Always null for a step
   * derived from `notes` — that blob has no `section` to read.
   */
  section: string | null;
  /**
   * The note kept on this step, or null when it has none.
   *
   * Always null for a step derived from `notes`: that step has no row to hold
   * one, for the same reason its `id` is synthesized, and a note kept against a
   * split the app guessed at would be filed under whatever the next split
   * produced. Cook mode offers to keep an answer only where there's a step to
   * keep it on.
   */
  note: string | null;
}

/**
 * Split a `notes` blob into the steps cook mode reads it as.
 *
 * Every recipe that predates `Recipe.steps` has its method in `notes` (see the
 * field's own note), so a cook mode that only read the structured list would be
 * inert for most of the box. This is the fallback, and it is **display only** —
 * nothing here is ever written back to the recipe, so a bad split costs one
 * screen and is fixed by writing real steps.
 *
 * Two rules, both deliberately dumb:
 *
 * - **A blob with a blank line in it splits on blank lines; one without splits
 *   on newlines.** A method typed as paragraphs separated by blank lines wraps
 *   its own lines, so splitting every newline would cut sentences in half;
 *   a method typed one-per-line has no blank lines to find. Checking which
 *   shape the blob is in answers both without a heuristic per line.
 * - **A blob with no line breaks at all is one step.** Splitting on sentences
 *   is the tempting third rule and it is wrong: "Bake at 350. F." is what an
 *   abbreviation, a decimal ("add 1.5 cups") or a "Mr." does to it, and cook
 *   mode showing one long step is merely unhelpful where cook mode showing
 *   half a sentence is misleading. The screen, the keep-awake and the timer
 *   are worth having even for a one-step read.
 */
export function stepsFromNotes(notes: string): string[] {
  const blob = notes.trim();
  if (!blob) return [];
  // `\r` sits in the blank-line class as well as the trims below because a
  // pasted method arrives CRLF often enough, and a blob whose blank lines
  // read as "\n\r\n" would otherwise fall through to the newline split and
  // cut every wrapped line.
  const blankLine = /\n[ \t\r]*\n/;
  const parts = blankLine.test(blob) ? blob.split(blankLine) : blob.split('\n');
  return parts.map(part => stripEnumerator(part.trim())).filter(Boolean);
}

/**
 * The recipe's notes as cook mode's Notes panel shows them, or null when the
 * panel has nothing to say.
 *
 * Only a recipe with structured steps gets one. Without them the notes *are*
 * the method (`stepsFromNotes` reads them as steps), and a panel repeating the
 * step on screen would say the same thing twice. Only the root's own notes: a
 * component's are about that dish's own page, and cook mode already heads its
 * steps with the component's name. `preview` is the first non-blank line, what
 * the collapsed header shows so the cook knows the notes are there.
 */
export function cookNotesPanel(recipe: Recipe): { text: string; preview: string } | null {
  if (recipe.steps.length === 0) return null;
  const text = recipe.notes.trim();
  if (!text) return null;
  const preview = text.split(/\r?\n/).map(line => line.trim()).find(Boolean) ?? text;
  return { text, preview };
}

/**
 * Take a leading "1.", "2)", "(3)", "Step 4:", "Step 5 -", "-" or "•" off a step.
 *
 * Cook mode numbers the steps itself, so a blob that already numbers them
 * would otherwise read "1. 1. Preheat the oven". Only ever a *leading*
 * enumerator followed by whitespace, which is why "350 degrees" and "2 cups
 * flour, sifted" pass through untouched — neither carries a separator — and
 * why a match that would leave nothing behind is refused rather than applied.
 */
function stripEnumerator(text: string): string {
  const stripped = text.replace(
    /^(?:\(?\d{1,3}[.):]|(?:step|Step|STEP)\s*\d{1,3}\s*[.):\-–—]?|[-–—•*])\s+/,
    ''
  );
  return stripped.trim() || text;
}

/**
 * The whole method for one cooking of `recipe`: its own steps, then each
 * component's, depth-first, in component order.
 *
 * **Same walk and same order the flatteners take** (this reads `cookedDishes`,
 * which is that walk stopped at the nodes) — a component's steps come along
 * for the same reason its ingredients and prep tasks do: the mash is part of
 * what you're cooking, so its method is part of what you're reading. It is
 * deliberately *not* a fourth flatten of its own: the walk, the once-per-recipe
 * rule and the choice resolution are one implementation or they drift.
 *
 * The order is the walk's, root first — the app has no way to know that the
 * mash wants boiling before the steak is seared, and inventing an interleave
 * would be asserting a schedule nobody wrote. What it does instead is *say
 * whose step it is*: `whole` is false for every step that belongs to a
 * component, and cook mode heads those with the component's name so the
 * boundary is legible rather than silent.
 *
 * Per node, structured steps if it has any, its notes split up if it hasn't —
 * so a plain recipe whose method has always lived in `notes` gets a cook mode,
 * and a component that only has notes still contributes its half.
 */
export function cookSteps(
  recipe: Recipe,
  recipesById: ReadonlyMap<string, Recipe>,
  resolution?: ChoiceResolution,
): CookStep[] {
  const out: CookStep[] = [];
  // Reset at every dish boundary, same rule ingredientHeadings follows — a
  // component opening with the same heading its predecessor closed on is a
  // new heading, not a continuation of somebody else's.
  let prevRecipeId: string | null = null;
  let prevSection: string | null = null;
  for (const dish of cookedDishes(recipe, recipesById, resolution)) {
    if (dish.recipe.id !== prevRecipeId) prevSection = null;
    if (dish.recipe.steps.length > 0) {
      for (const step of dish.recipe.steps) {
        // A step tied to an option that isn't the pick (RecipeStep.onlyWhen).
        // Skipped before the section bookkeeping so a hidden step that opens a
        // section hands its heading to the next step that is shown.
        if (!stepVisible(step, dish.recipe, resolution)) continue;
        const label = step.section ?? null;
        out.push({
          id: step.id,
          text: step.text,
          recipe: dish.recipe,
          whole: dish.whole,
          fromNotes: false,
          section: label && label !== prevSection ? label : null,
          note: step.note ?? null,
        });
        prevSection = label;
      }
      prevRecipeId = dish.recipe.id;
      continue;
    }
    stepsFromNotes(dish.recipe.notes).forEach((text, index) => {
      out.push({
        id: `${dish.recipe.id}:notes:${index}`,
        text,
        recipe: dish.recipe,
        whole: dish.whole,
        fromNotes: true,
        section: null,
        note: null,
      });
    });
    prevRecipeId = dish.recipe.id;
  }
  return out;
}

/**
 * Where in the method to actually render, given where the cook thinks they are.
 *
 * Cook mode reads the live recipe, so the step list can shrink underneath it —
 * a step deleted on the detail screen behind the modal, a component removed,
 * an either/or choice changed. The position is screen state (a cooking is not
 * an edit to the recipe, the same call `scale` makes), so it has nothing to
 * repair itself against; clamping at read time is what keeps a stale index
 * from rendering a blank step instead of the last one.
 *
 * Returns -1 for an empty list, which is the one case with no step to be on.
 */
export function clampStepIndex(index: number, count: number): number {
  if (count <= 0) return -1;
  if (!Number.isFinite(index) || index < 0) return 0;
  return Math.min(Math.floor(index), count - 1);
}

/** Where a cook is: -1 is the mise en place screen, 0.. a step, and `finished` the end screen. */
export interface CookPlace {
  rawIndex: number;
  finished: boolean;
}

/** Whether there is anything to gather before the method starts, so whether there is a mise en place to be on. */
export function hasMiseEnPlace(gather: { ingredients: number; blanks: number; ovenSetups: number }): boolean {
  return gather.ingredients > 0 || gather.blanks > 0 || gather.ovenSetups > 0;
}

/**
 * Where Next and Back lead, for the buttons on the page and for "next step"
 * said to Siri (`siriRun.ts`), which can move a cook whose page isn't open.
 *
 * Next off the last step is the end screen. Back off the end screen is the
 * last step again, so a Done pressed a step early is undone where it was
 * pressed, and Back off step 1 is the mise en place when there was one to
 * leave. A move with nowhere to go returns the place it was given.
 */
export function moveCook(place: CookPlace, move: 'next' | 'back', ctx: { stepCount: number; hasMise: boolean }): CookPlace {
  const { stepCount, hasMise } = ctx;
  if (stepCount <= 0) return place;
  const atMise = place.rawIndex === -1;
  const index = atMise ? -1 : clampStepIndex(place.rawIndex, stepCount);
  if (move === 'next') {
    if (place.finished) return place;
    return index === stepCount - 1 ? { rawIndex: index, finished: true } : { rawIndex: index + 1, finished: false };
  }
  if (place.finished) return { rawIndex: index, finished: false };
  if (index === 0 && hasMise) return { rawIndex: -1, finished: false };
  return { rawIndex: atMise ? -1 : Math.max(0, index - 1), finished: false };
}

/**
 * "Step 3 of 8" — the position line, and the only place cook mode counts.
 *
 * One-based, because the cook is being told where they are rather than
 * indexed into an array.
 */
export function describeStepPosition(index: number, count: number): string {
  const at = clampStepIndex(index, count);
  if (at < 0) return '';
  return `Step ${at + 1} of ${count}`;
}

/** How big the step's sentence is drawn. `large` is what cook mode has always used. */
export type CookTextSize = 'small' | 'medium' | 'large' | 'xlarge';

export const COOK_TEXT_SIZES: CookTextSize[] = ['small', 'medium', 'large', 'xlarge'];

export const DEFAULT_COOK_TEXT_SIZE: CookTextSize = 'large';

const COOK_TEXT_METRICS: Record<CookTextSize, { fontSize: number; lineHeight: number }> = {
  small: { fontSize: 20, lineHeight: 28 },
  medium: { fontSize: 24, lineHeight: 33 },
  large: { fontSize: 28, lineHeight: 38 },
  xlarge: { fontSize: 34, lineHeight: 46 },
};

/** The size and line height for a step's text; anything unrecognized reads as the default. */
export function cookTextMetrics(size: string | null | undefined): { fontSize: number; lineHeight: number } {
  return COOK_TEXT_METRICS[COOK_TEXT_SIZES.find(s => s === size) ?? DEFAULT_COOK_TEXT_SIZE];
}

/** Reads a stored value back, so a missing or stale one falls to the default. */
export function parseCookTextSize(value: string | null | undefined): CookTextSize {
  return COOK_TEXT_SIZES.find(s => s === value) ?? DEFAULT_COOK_TEXT_SIZE;
}
