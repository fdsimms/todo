import { DOSE_UNITS, DOSE_UNIT_WORDS, isCountedUnit, medicationKey, type MedicationDose } from './medicationLog';

/**
 * "took ibuprofen 400mg" typed into quick add: a dose to record, not a task.
 *
 * Past tense only. "Take ibuprofen" is something to do later, which is a task,
 * and the line between the two is exactly the tense. Quick add is where
 * everything gets typed, so the parse is strict about the rest too: the line
 * has to name a medication you have recorded before, or state an amount in a
 * dose unit. "Took the car in" names neither and stays a task; "took 2 tablets
 * of melatonin" states one and is recorded even the first time.
 *
 * The name is matched back to the spelling already in the log
 * (`medicationKey`, the same exact-but-case-blind match the log uses), so a
 * dose typed in lowercase joins the existing medication rather than starting
 * a second one beside it.
 */

const UNIT_WORDS = DOSE_UNIT_WORDS;

const AMOUNT_RE = new RegExp(
  `(\\d+(?:\\.\\d+)?)\\s*(${Object.keys(UNIT_WORDS).sort((a, b) => b.length - a.length).join('|')})\\b`,
  'i',
);

const LEAD_RE = /^\s*took\s+/i;
const FILLER = new Set(['a', 'an', 'my', 'some', 'of', 'the']);

/**
 * The words of a dose phrase once its verb is gone: the amount in a dose unit
 * if one is stated, and what is left of the name with the filler words
 * trimmed off either end. Shared with the search card's dose action
 * (`searchActions.ts`), so "aleve 440mg" reads the same in both places.
 */
export function readDoseWords(text: string): { typed: string; amount: number | null; unit: string | null } {
  let rest = text;
  let amount: number | null = null;
  let unit: string | null = null;
  const match = rest.match(AMOUNT_RE);
  if (match) {
    amount = Number(match[1]);
    unit = UNIT_WORDS[match[2].toLowerCase()] ?? null;
    rest = `${rest.slice(0, match.index)} ${rest.slice((match.index ?? 0) + match[0].length)}`;
  }
  if (unit && !DOSE_UNITS.some(u => u.value === unit)) { amount = null; unit = null; }

  const words = rest
    .replace(/[.,!;:]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  while (words.length > 0 && FILLER.has(words[0].toLowerCase())) words.shift();
  while (words.length > 0 && FILLER.has(words[words.length - 1].toLowerCase())) words.pop();
  return { typed: words.join(' ').trim(), amount, unit };
}

/**
 * A parsed dose with the medication's usual amount filled in when the text gave
 * none ("took sumatriptan"), so it records the same dose the search row and the
 * Medications screen's round button would. An amount that was typed ("took
 * ibuprofen 400mg") is never replaced, and a medication with no usual amount
 * stays a dose with no amount.
 */
export function withUsualAmount(
  dose: MedicationDose,
  usual: { amount: number; unit: string } | null,
): MedicationDose {
  if (dose.amount != null || !usual) return dose;
  return { ...dose, amount: usual.amount, unit: usual.unit };
}

/** The most steps a dose's stepper goes to; past it the number is a typo. */
export const MAX_DOSE_STEPS = 10;

/**
 * What a dose stepper moves by, and where it starts, or null when the dose
 * states no amount (there is nothing to step from). Shared by the search row
 * and Quick Add's dose row, so the two step the same way.
 *
 * A counted unit (tablets, drops) steps by one, or by a half when the amount
 * itself is fractional. A measured one (mg, ml) has no natural step, so it
 * steps by half the amount it started at: 30 ml goes to 15, 30, 45, so a
 * half dose is one press away.
 */
export function doseSteps(dose: MedicationDose): { step: number; count: number } | null {
  const { amount, unit } = dose;
  if (amount === null || !unit || !(amount > 0)) return null;
  const step = isCountedUnit(unit) ? (Number.isInteger(amount) ? 1 : 0.5) : Math.round((amount / 2) * 100) / 100;
  return { step, count: Math.max(1, Math.round(amount / step)) };
}

/** The same dose for `count` steps of its stepper. Clamped, and rounded past float noise. */
export function steppedDose<T extends MedicationDose>(dose: T, count: number): T {
  const stepper = doseSteps(dose);
  if (!stepper) return dose;
  const n = Math.min(Math.max(MAX_DOSE_STEPS, stepper.count), Math.max(1, Math.round(count)));
  return { ...dose, amount: Math.round(stepper.step * n * 100) / 100 };
}

/** The dose a quick-add line records, or null when the line is a task. */
export function parseQuickDose(text: string, vocabulary: readonly string[]): MedicationDose | null {
  if (!LEAD_RE.test(text)) return null;
  const { typed, amount, unit } = readDoseWords(text.replace(LEAD_RE, ''));
  if (!typed) return null;

  const known = vocabulary.find(v => medicationKey(v) === medicationKey(typed));
  if (!known && amount === null) return null;
  return { name: known ?? typed, amount, unit };
}
