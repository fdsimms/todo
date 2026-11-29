import type { Task } from '../types';
import { offersMealLogOnCompletion } from './completionTap';
import { activeChainStep } from './chain';
import { savedMealServings } from './savedMealScale';
import { DOSE_UNITS, formatDose, medicationsFor } from './medicationLog';

/**
 * The chips a task row shows to say that ticking it records something: a dose
 * in the medication log, or a meal in the food log. Without them a row that
 * logs a dose looks exactly like one that doesn't, and the tick is the only
 * way to find out.
 *
 * Each answer comes from the function the completion itself reads, never a
 * lookalike: `medicationsFor` (which already prefers the active chain step's
 * medicine over the task's) for doses, and `offersMealLogOnCompletion` for the
 * sheet that asks what you ate. A saved meal (`logSavedMealId`) is written by
 * the tick with no sheet. One whose saved meal has since been deleted falls
 * back to the sheet at completion time; a list row can't know that, so it
 * still says "Logs to food log".
 */
export interface CompletionLogChip {
  kind: 'dose' | 'food';
  text: string;
  /**
   * A dose that is the task's own single medicine, so its amount can be changed
   * from the row. A chain step's dose or several doses are edited in the editor.
   */
  editable?: boolean;
  /**
   * Set when the row can step the amount in place (`DoseStepper`) instead of
   * showing the chip: an `editable` dose with a positive amount. A counted unit
   * (tablets, sprays) steps by 1 and stays whole; a measured one steps by
   * `doseStep`. A dose with no amount keeps the chip and its sheet.
   */
  stepper?: { amount: number; unit: string; step: number };
  /**
   * Set on a saved meal's chip: how many servings ticking the task logs, which
   * the row steps in place (`ServingsStepper`) instead of showing the chip.
   */
  servings?: number;
}

/**
 * How far one press moves a measured dose, by unit and size. A gram or a
 * millilitre moves by 1 (a scoop of fiber is 6 g, not 6 mg), and a milligram or
 * microgram dose by a step that grows with it, since 5 is the natural step for
 * 20 mg and a useless one for 500 mg. Counted units are always 1.
 */
export function doseStep(unit: string, amount: number): number {
  if (unit === 'mg' || unit === 'mcg') return amount < 50 ? 5 : amount < 500 ? 25 : 50;
  return 1;
}

export function completionLogChips(task: Task, mealLogPromptEnabled: boolean): CompletionLogChip[] {
  if (task.completed) return [];
  const chips: CompletionLogChip[] = [];

  const doses = medicationsFor(task);
  if (doses.length === 1) {
    const phrase = formatDose({ amount: doses[0].amount, unit: doses[0].unit, strength: null });
    const own = !activeChainStep(task)?.medicationName?.trim() && !!task.medicationName?.trim();
    const unit = doses[0].unit;
    const counted = !!unit && DOSE_UNITS.some(u => u.value === unit && u.plural !== null);
    const amount = doses[0].amount;
    const measured = !!unit && !counted && DOSE_UNITS.some(u => u.value === unit);
    const stepper = own && amount !== null && unit
      ? counted && Number.isInteger(amount) && amount >= 1
        ? { stepper: { amount, unit, step: 1 } }
        : measured && amount > 0
          ? { stepper: { amount, unit, step: doseStep(unit, amount) } }
          : {}
      : {};
    chips.push({ kind: 'dose', text: phrase ? `Logs ${phrase}` : 'Logs dose', ...(own ? { editable: true } : {}), ...stepper });
  } else if (doses.length > 1) {
    chips.push({ kind: 'dose', text: `Logs ${doses.length} doses` });
  }

  if (task.logSavedMealId) {
    chips.push({ kind: 'food', text: 'Logs to food log', servings: savedMealServings(task) });
  } else if (offersMealLogOnCompletion(task, mealLogPromptEnabled)) {
    chips.push({ kind: 'food', text: 'Asks what you ate' });
  }
  return chips;
}
