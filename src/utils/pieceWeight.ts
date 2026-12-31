import type { FoodNutrition, FoodPortion } from '../types';
import { addCustomPortion } from './foodNutrition';
import { scalePanelToAmount } from './foodLog';

/**
 * What one piece of a food weighs, saved as a portion row named "piece", so
 * "7 pieces" of it measures. One word for every food (the owner's choice, 31
 * December 2026, over naming each food's unit); a food whose panel already has a
 * named unit ("egg") keeps it too.
 */

const PIECE_RE = /^pieces?$/i;

export const PIECE_LABEL = 'piece';

/** The panel's own piece row, or null. */
export function piecePortion(panel: FoodNutrition): FoodPortion | null {
  return panel.portions.find(p => PIECE_RE.test(p.label)) ?? null;
}

/**
 * The panel with `count` pieces weighing `grams`, replacing any piece row it
 * had (two would make the unit ambiguous). Null when the numbers aren't
 * positive, or when this panel can't measure a piece even knowing its weight
 * (per serving with no serving weight).
 */
export function withPieceWeight(panel: FoodNutrition, count: number, grams: number): FoodNutrition | null {
  const rest = { ...panel, portions: panel.portions.filter(p => !PIECE_RE.test(p.label)) };
  const next = addCustomPortion(rest, PIECE_LABEL, count, grams);
  return next && scalePanelToAmount(next, `1 ${PIECE_LABEL}`, null) ? next : null;
}

/** Whether this panel could measure a piece at all, so the sheet offers to save one. */
export function takesPieceWeight(panel: FoodNutrition): boolean {
  return withPieceWeight(panel, 1, 10) !== null;
}
