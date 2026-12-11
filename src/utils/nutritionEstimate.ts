import type { NutrientKey, FoodNutrition, FoodBreakdownLine } from '../types';
import { EXTERNAL_NUTRIENT_KEYS } from '../types';
import { stripZeroAlcohol } from './alcohol';

/**
 * A model's estimate of what a described meal contains, and the rules about
 * what may be claimed for it.
 *
 * **Restaurant food is the case no database answers**, so this is the one
 * nutrition source in the app with no source behind it: a model's world
 * knowledge about menus and portions. Everything here exists to keep that
 * honest rather than to make it look authoritative.
 *
 * **The model proposes and a person confirms.** Nothing here writes anything.
 * `docs/arch/health-data.md` licenses nutrient figures on one specific
 * argument, that a dietary figure "exists at all only because a person entered
 * it" — an estimate the app invented and stored unconfirmed breaks exactly
 * that, and eventually writes a fabricated number into a medical record. So
 * this module turns a reply into a proposal and stops. Same call
 * `sharedRecipeLinks` makes about a page waiting for a tap rather than
 * importing itself.
 *
 * **`source: 'estimated'` is permanent**, which is what `FoodNutrition.source`
 * exists for. It rides the entry for its whole life, shows on the row through
 * `describeFoodLogEntry`, and is counted apart from a label and a database
 * read by `sourceMix` on the Stats screen. A day half built from guesses says
 * so wherever it is read.
 *
 * **The claim is stated, never levelled up.** "Five Guys cheeseburger" is a
 * chain publishing real figures and "a burger at the pub" is a guess with a
 * wide range, and rendering those identically would be the overclaim this
 * whole tree is arranged against. `basis` and `confidence` come back from the
 * model and `describeEstimate` says them plainly.
 *
 * **No diagnosis, no advice, ever.** The model returns numbers. It does not
 * say the meal was heavy, propose a lighter dinner, or hold any opinion about
 * it. `describeEstimate` is a pure function precisely so that rule is
 * checkable, the same reason `describeHealthInsight` is one and
 * `moodTasks.test.ts` asserts directly that the nudge never names a feeling.
 *
 * **A whole-meal total is one number to either trust or not; a breakdown is
 * several smaller ones a person actually has a prior for.** `breakdown` exists
 * so "51 cal for baguette and butter" can be checked as "40 for the bread, 11
 * for the butter" instead — the same total, made of pieces somebody can
 * eyeball. It carries no `basis`/`confidence` of its own: the claim being
 * graded is still the meal's, and a per-line confidence would let the
 * breakdown read as independently verified when it is the same estimate
 * split apart.
 *
 * **The breakdown has to add up to the total** (`breakdownMismatch`), or it is not kept.
 *
 * **The breakdown is kept on the logged entry** (`FoodNutrition.breakdown`), so
 * the split somebody checked before logging is still there when they open the
 * row. Keeping it adds no claim: it is the same estimate, and it rides the
 * panel for the same reason `source: 'estimated'` does.
 */

/** What somebody can type as a description of what they ate. */
export const ESTIMATE_DESCRIPTION_MAX_LENGTH = 200;
/**
 * Longest label, quantity or answer this will carry out of a reply; past it,
 * `readNutritionEstimate` and `readBreakdown` keep the start and drop the rest.
 * Exported so the MCP can refuse a longer one rather than save it cut short.
 */
export const ESTIMATE_FIELD_MAX_LENGTH = 80;
const FIELD_MAX_LENGTH = ESTIMATE_FIELD_MAX_LENGTH;
/** Longest amount a person can type to say how much they had. */
export const ESTIMATE_AMOUNT_MAX_LENGTH = FIELD_MAX_LENGTH;
/** The label `refineDescription` puts in front of a typed amount. */
const AMOUNT_LINE_PREFIX = 'Amount eaten: ';
/** One or two questions, never an interrogation. */
export const MAX_ESTIMATE_QUESTIONS = 2;
const MAX_QUESTION_OPTIONS = 4;
/**
 * The longest text a request carries: a description plus one answered line
 * per question (`refineDescription`). The description cap alone is not it:
 * applied to the refined text, it cut the answers off the end of any
 * description near its limit, so tapping an answer re-asked the same meal.
 */
export const ESTIMATE_REQUEST_MAX_LENGTH =
  ESTIMATE_DESCRIPTION_MAX_LENGTH
  + MAX_ESTIMATE_QUESTIONS * (FIELD_MAX_LENGTH * 2 + 2)
  + AMOUNT_LINE_PREFIX.length + FIELD_MAX_LENGTH + 1;
/** More than this and it stops being a meal, it's a shopping list. */
const MAX_BREAKDOWN_ITEMS = 12;

/**
 * Where the figures come from.
 *
 * `published` means a chain states these numbers; `typical` means the model is
 * reasoning about a dish in general; `own` means they lean on records the user
 * already has. They are three different claims and the copy keeps them apart.
 *
 * **`own` is a claim about provenance, not about accuracy, and it is still an
 * estimate.** `estimateToPanel` marks every result `estimated` whatever the
 * basis, which is right even here: the app hands the model a saved dish's
 * figures and the model composes something out of them ("half my chili with
 * rice"), and a composition the app did not compute is a guess however good its
 * inputs. `combineFoodNutrition` already makes exactly this call, forcing
 * `estimated` for any entry built from more than one food. What `own` buys is
 * that the sentence beside the figures can say where they came from, rather
 * than a meal worked out from the user's own log reading identically to one
 * guessed from nothing.
 *
 * It is also why the food that merely *is* one of those records never comes
 * through here at all: `foodRecall.ts` offers it first and hands its stored
 * panel back whole, source intact. This basis is for the cases recall cannot
 * answer, which is the composition above and nothing else.
 */
export type EstimateBasis = 'published' | 'typical' | 'own';

/**
 * One food the app already has figures for, offered to the model as reference.
 *
 * Deliberately the same three fields a row carries and nothing more: what it is
 * called, how much of it these figures are for, and the figures. No source, no
 * id, no confidence — the model is being told what a thing contains so it can
 * reason about a portion of it, and everything else would either travel back
 * misattributed or invite it to grade the user's own records.
 */
export interface EstimateContextFood {
  label: string;
  quantity: string;
  amounts: Partial<Record<NutrientKey, number>>;
}

/** Enough to name what a description refers to, without becoming the prompt. */
export const MAX_CONTEXT_FOODS = 6;

/** How sure the model is, which is its own to state rather than ours to infer. */
export type EstimateConfidence = 'high' | 'medium' | 'low';

/**
 * One thing worth asking before believing the number.
 *
 * Only where the answer moves the figures a lot: the size, whether the fries
 * were a side or a large, whether the dressing was on it. Always skippable,
 * for the reason `docs/arch/template-questions.md` gives about asking before
 * creating: a question nobody can decline is a form, and a form is what people
 * stop filling in.
 */
export interface EstimateQuestion {
  /** The question in the model's own words. */
  prompt: string;
  /** Answers, one tap each. Never the only way forward. */
  options: string[];
}

/**
 * What one line of the description contributed, so the total can be checked
 * against something smaller than itself rather than taken whole.
 *
 * Not a second estimate: there is no `basis`/`confidence` per ingredient,
 * because the claim being made is still the meal's, not this line's alone,
 * and letting each row grade itself would let a breakdown read as more
 * separately-verified than it is.
 */
export type EstimateIngredient = FoodBreakdownLine;

/** A proposal, not an entry. Nothing is stored until somebody confirms it. */
export interface NutritionEstimate {
  /** What the entry would be called. */
  label: string;
  /** The amount these figures are for, in words, since there is no weight. */
  quantity: string;
  amounts: Partial<Record<NutrientKey, number>>;
  basis: EstimateBasis;
  confidence: EstimateConfidence;
  /** Who publishes them, when the model named a chain. Null otherwise. */
  attribution: string | null;
  questions: EstimateQuestion[];
  /**
   * The total split across what was named, so a total that's hard to eyeball
   * can be checked one line at a time instead. Empty when the description
   * named one thing already, or the model didn't split it — the total stands
   * on its own either way, this is a way to double-check it, not a
   * requirement to render one.
   */
  breakdown: EstimateIngredient[];
}

/** The reply shape, before any of it is believed. */
export interface RawNutritionEstimate {
  label?: unknown;
  quantity?: unknown;
  amounts?: unknown;
  basis?: unknown;
  confidence?: unknown;
  attribution?: unknown;
  questions?: unknown;
  breakdown?: unknown;
}

function text(value: unknown, max = FIELD_MAX_LENGTH): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().slice(0, max);
  return trimmed || null;
}

/**
 * A stated figure, or absent.
 *
 * **Absent stays absent and never becomes zero**, the rule `FoodNutrition.amounts`
 * states and every reader in this tree keeps. A model that says nothing about
 * fibre has said nothing about fibre, and a zero would be a claim it did not
 * make. A real zero survives, since a food genuinely containing none is a
 * thing to state.
 *
 * Negatives and non-finite values are dropped rather than clamped to zero, for
 * the same reason: a figure that cannot be true is not evidence of a low one.
 */
function amount(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined;
  return Math.round(value * 10) / 10;
}

function readQuestions(value: unknown): EstimateQuestion[] {
  if (!Array.isArray(value)) return [];
  const out: EstimateQuestion[] = [];
  for (const raw of value) {
    if (out.length >= MAX_ESTIMATE_QUESTIONS) break;
    const row = raw as { prompt?: unknown; options?: unknown };
    const prompt = text(row?.prompt, FIELD_MAX_LENGTH);
    if (!prompt) continue;
    const options = Array.isArray(row?.options)
      ? row.options
        .map(o => text(o))
        .filter((o): o is string => o !== null)
        .slice(0, MAX_QUESTION_OPTIONS)
      : [];
    // A question with nothing to tap is not a question, it is a prompt to type
    // free text — which is what the description field already is.
    if (options.length < 2) continue;
    out.push({ prompt, options });
  }
  return out;
}

/**
 * Reads the per-ingredient split, or drops it entirely rather than showing a
 * partial one.
 *
 * A row with a label but no figures is dropped (nothing to check against),
 * same as a row with figures the model attached to nothing nameable. Amounts
 * are read through the same `amount()` an absent-stays-absent, no-negative
 * rule the total obeys, so a line can't claim a figure the total itself
 * would have refused.
 */
export function readBreakdown(value: unknown): EstimateIngredient[] {
  if (!Array.isArray(value)) return [];
  const out: EstimateIngredient[] = [];
  for (const raw of value) {
    if (out.length >= MAX_BREAKDOWN_ITEMS) break;
    const row = raw as { label?: unknown; amounts?: unknown };
    const label = text(row?.label);
    if (!label) continue;
    const source = row?.amounts;
    if (typeof source !== 'object' || source === null || Array.isArray(source)) continue;
    const amounts: Partial<Record<NutrientKey, number>> = {};
    for (const key of EXTERNAL_NUTRIENT_KEYS) {
      const value = amount((source as Record<string, unknown>)[key]);
      if (value !== undefined) amounts[key] = value;
    }
    stripZeroAlcohol(amounts);
    if (Object.keys(amounts).length === 0) continue;
    out.push({ label, amounts });
  }
  return out;
}

/**
 * How far a nutrient's lines may sit from its total and still be said to add
 * up: a unit, or 2% for a large figure. It is for the rounding every figure
 * here goes through (tenths, per line, up to twelve lines), not for a model's
 * arithmetic, so a split that is off by a real amount does not pass.
 */
function breakdownTolerance(total: number): number {
  return Math.max(1, total * 0.02);
}

/**
 * Why a breakdown does not add up to its total, or null when it does.
 *
 * **A breakdown is the total split apart, so lines that disagree with it are a
 * false claim about the meal**, not a rougher one: somebody reads "250 for the
 * beer" and trusts the 790 above it for exactly that reason. Checked per
 * nutrient the lines state: the lines that state it must sum to the total
 * (within `breakdownTolerance`), and a total that states a nutrient no line
 * does is left alone, since a line that says nothing about fibre has said
 * nothing about it (absent is not zero). A line stating a nutrient the total
 * does not is a mismatch.
 *
 * Returns the first failing nutrient in words, so a caller that can say why
 * (the MCP tool) does, and one that cannot (the in-app reader) drops the split.
 */
export function breakdownMismatch(
  amounts: Partial<Record<NutrientKey, number>>,
  lines: readonly EstimateIngredient[],
): string | null {
  if (lines.length === 0) return null;
  const keys = new Set<NutrientKey>();
  for (const line of lines) for (const key of Object.keys(line.amounts) as NutrientKey[]) keys.add(key);
  for (const key of keys) {
    const sum = lines.reduce((acc, line) => acc + (line.amounts[key] ?? 0), 0);
    const total = amounts[key];
    if (total === undefined) {
      if (sum > 0) return `${key}: the parts state ${Math.round(sum * 10) / 10} but the total states none`;
      continue;
    }
    if (Math.abs(sum - total) > breakdownTolerance(total)) {
      return `${key}: the parts add up to ${Math.round(sum * 10) / 10} but the total is ${total}`;
    }
  }
  return null;
}

/**
 * What a reply actually carries, or null when it carries nothing usable.
 *
 * Refuses rather than repairs. An estimate with no figures at all is not a
 * smaller estimate, and one with no name is a row nobody could identify later.
 * The caller shows a failure, which is the honest outcome for a description
 * the model could not read.
 *
 * `basis` and `confidence` fall back to the weaker reading of each, so a reply
 * that omits them or invents a value is treated as the vaguer claim rather
 * than the stronger one. Getting that backwards is the only way this default
 * could do harm.
 *
 * **`own` is refused unless records were actually offered**, which is what
 * `gaveContext` is for. It is the one basis whose truth this side knows for
 * certain: a model given nothing to lean on cannot have leaned on anything, so
 * a reply claiming it either misread the request or is dressing a guess up as
 * the user's own data. Demoted to `typical` rather than dropped, since the
 * figures may be perfectly good; it is only the claim about where they came
 * from that cannot stand.
 */
export function readNutritionEstimate(
  raw: RawNutritionEstimate | null | undefined,
  gaveContext = false,
): NutritionEstimate | null {
  if (!raw || typeof raw !== 'object') return null;
  const label = text(raw.label);
  if (!label) return null;

  const source = (raw.amounts ?? {}) as Record<string, unknown>;
  if (typeof source !== 'object' || source === null || Array.isArray(source)) return null;
  const amounts: Partial<Record<NutrientKey, number>> = {};
  for (const key of EXTERNAL_NUTRIENT_KEYS) {
    const value = amount(source[key]);
    if (value !== undefined) amounts[key] = value;
  }
  stripZeroAlcohol(amounts);
  if (Object.keys(amounts).length === 0) return null;

  return {
    label,
    quantity: text(raw.quantity) ?? '1 serving',
    amounts,
    basis: raw.basis === 'published'
      ? 'published'
      : raw.basis === 'own' && gaveContext
        ? 'own'
        : 'typical',
    confidence: raw.confidence === 'high' || raw.confidence === 'medium' ? raw.confidence : 'low',
    // Only meaningful for a published claim: naming a chain beside figures the
    // model admits are generic would attribute a guess to somebody.
    attribution: raw.basis === 'published' ? text(raw.attribution) : null,
    questions: readQuestions(raw.questions),
    // A split that does not add up to the total is dropped whole rather than
    // shown: the total stands on its own (see `breakdown` on the type).
    breakdown: ((lines) => (breakdownMismatch(amounts, lines) === null ? lines : []))(readBreakdown(raw.breakdown)),
  };
}

/**
 * What the estimate claims, in one or two flat sentences.
 *
 * Three rules, all inherited from `describeHealthInsight` and none of them
 * decoration:
 *
 * - **A description, never advice.** It says where the figures came from and
 *   how sure the model is. It does not say the meal was heavy, suggest
 *   anything, or comment on the food in any way.
 * - **No number.** The figures are on screen beside this; repeating one here
 *   would read as the sentence making a claim of its own.
 * - **The weaker claim is said out loud.** "A rough guess" is a real answer and
 *   gets stated, because hiding it would leave every estimate reading as
 *   confidently as the ones that happen to be published.
 */
export function describeEstimate(estimate: NutritionEstimate, opts: { fromPhoto?: boolean } = {}): string {
  const where = estimate.basis === 'published'
    ? estimate.attribution
      ? `Published figures for ${estimate.attribution}.`
      : 'Published figures for this dish.'
    : estimate.basis === 'own'
      ? 'Worked out from figures already in your own records.'
      : 'Typical figures for this dish.';
  const sure = estimate.confidence === 'high'
    ? ''
    : estimate.confidence === 'medium'
      ? ' Close, not exact.'
      : ' A rough guess.';
  // A portion judged by eye from a photo is the weakest part of the claim, so
  // it is said, like a rough guess is.
  const portion = opts.fromPhoto ? ' The portion is judged from your photo.' : '';
  return `${where}${sure}${portion}`;
}

/**
 * The estimate as a panel an entry can carry.
 *
 * `servingGrams` is deliberately null. A weight for "a cheeseburger and fries"
 * would be one more invented number with nothing to check it against, and the
 * quantity in words is what the person actually confirmed. `scalePanelToAmount`
 * makes the same call about an amount it cannot measure.
 *
 * Returns null for an estimate with nothing in it, which `addEntry` would
 * refuse anyway; failing here means the sheet can say so before the tap.
 */
export function estimateToPanel(estimate: NutritionEstimate, now: Date = new Date()): FoodNutrition | null {
  if (Object.keys(estimate.amounts).length === 0) return null;
  return {
    basis: 'perServing',
    servingGrams: null,
    servingText: estimate.quantity,
    amounts: { ...estimate.amounts },
    // Permanent, and the whole reason this is safe to offer at all.
    source: 'estimated',
    sourceId: null,
    portions: [],
    recordedAt: now.toISOString(),
    // Only when the model split the meal, so a single-item estimate stores
    // exactly what it did before.
    ...(estimate.breakdown.length > 0
      ? { breakdown: estimate.breakdown.map(line => ({ label: line.label, amounts: { ...line.amounts } })) }
      : {}),
  };
}

/**
 * The description to re-ask with, once questions have been answered.
 *
 * Re-asking rather than adjusting the figures locally: the model knows what a
 * large changes about a portion and this module does not, and scaling a
 * published figure by a guessed multiplier would turn a real number into an
 * invented one. Unanswered questions are simply left out, which is what makes
 * skipping free.
 *
 * `amount` is what the person typed to say how much they had ("200 g", "half a
 * block"). It rides as its own line for the same reason an answer does: the
 * model re-estimates from it, and this module never multiplies a figure by a
 * guessed ratio. Blank reads as not given.
 */
export function refineDescription(
  description: string,
  answers: readonly { prompt: string; answer: string }[],
  amount: string = '',
): string {
  const base = description.trim().slice(0, ESTIMATE_DESCRIPTION_MAX_LENGTH);
  const typed = amount.trim().slice(0, ESTIMATE_AMOUNT_MAX_LENGTH);
  const stated = [
    ...(typed ? [`${AMOUNT_LINE_PREFIX}${typed}`] : []),
    ...answers
      .map(a => ({ prompt: a.prompt.trim(), answer: a.answer.trim() }))
      .filter(a => a.prompt && a.answer)
      .map(a => `${a.prompt} ${a.answer}`),
  ];
  return stated.length === 0 ? base : `${base}\n${stated.join('\n')}`;
}
