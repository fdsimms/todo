import type { FoodNutrition, NutrientKey } from '../types';
import { NUTRIENT_KEYS } from '../types';
import { basisFactor, buildPanelNutrition, panelFormFrom, readPanelNumber, switchPanelBasis } from './nutritionPanelForm';
import { panelWarnings, unreviewedPanelWarnings, type PanelWarning } from './nutritionSanity';

/**
 * Correcting the doubted figures of a panel where the warning is, without
 * opening the whole nutrition sheet.
 */

/** More doubted figures than this and the note sends the person to the full list. */
export const MAX_FIX_FIELDS = 4;

export interface PanelFix {
  /** The basis the fields are shown and typed in: per serving where that converts, else the panel's own. */
  basis: FoodNutrition['basis'];
  /** The warnings, worded in that basis so they match the fields. */
  warnings: PanelWarning[];
  /** The figures to offer, in label order. Empty when there are too many. */
  keys: NutrientKey[];
  /** What each field opens with. Blank for a figure the panel doesn't state. */
  values: Partial<Record<NutrientKey, string>>;
}

/** Null when there is nothing to warn about. */
export function panelFix(panel: FoodNutrition): PanelFix | null {
  const stored = unreviewedPanelWarnings(panel);
  if (stored.length === 0) return null;
  const form = panelFormFrom(panel);
  const switched = switchPanelBasis(form, 'perServing');
  const shown = switched.converted ? switched.form : form;
  // Judged again on the shown figures so the sentences quote them. Rounding slack
  // is absolute, so a narrow case can pass there; the stored wording then stands.
  const viewed = switched.converted ? buildPanelNutrition(shown, panel) : null;
  const reworded = viewed ? panelWarnings(viewed) : [];
  const warnings = reworded.length > 0 ? reworded : stored;
  const basis = reworded.length > 0 ? shown.basis : panel.basis;
  const fields = basis === shown.basis ? shown : form;
  const involved = new Set(warnings.flatMap(w => w.involves));
  const all = NUTRIENT_KEYS.filter(key => involved.has(key));
  const keys = all.length > MAX_FIX_FIELDS ? [] : all;
  return { basis, warnings, keys, values: Object.fromEntries(keys.map(key => [key, fields.amounts[key]])) };
}

export type PanelFixResult =
  | { ok: true; panel: FoodNutrition }
  /** A field that can't be read. */
  | { ok: false; bad: NutrientKey[] };

/**
 * The panel with the typed figures put back in its own basis. A field left as it
 * opened keeps the stored number exactly; an emptied one clears the figure.
 */
export function applyPanelFix(
  panel: FoodNutrition,
  fix: PanelFix,
  typed: Partial<Record<NutrientKey, string>>,
  now: Date = new Date(),
): PanelFixResult {
  const changed = fix.keys.filter(key => typed[key] !== undefined && typed[key]!.trim() !== fix.values[key]);
  const bad = changed.filter(key => readPanelNumber(typed[key]!) === 'invalid');
  if (bad.length > 0) return { ok: false, bad };

  const form = panelFormFrom(panel);
  const back = basisFactor(form, fix.basis, panel.basis)!;
  const amounts = { ...form.amounts };
  for (const key of changed) {
    const value = readPanelNumber(typed[key]!);
    amounts[key] = typeof value === 'number' ? String(Number((value * back.factor).toFixed(4))) : '';
  }
  // Saving with nothing changed still says the person has looked at them.
  const built = buildPanelNutrition({ ...form, amounts }, panel, now);
  return built ? { ok: true, panel: built } : { ok: false, bad: fix.keys };
}
