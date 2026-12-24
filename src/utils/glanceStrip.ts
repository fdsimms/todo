/**
 * The glance strip at the top of Today: one row of chips standing in for the
 * blocks that used to stack there (On call, Biostats, the meal strip and the
 * workload line). Each chip says its one live figure; a tap opens the card it
 * stands for in place, one at a time. This file is what needs no React: which
 * chips exist, what each says, and which one is open.
 *
 * Each chip is built from the same data its card is drawn from (`onCallStripLines`,
 * `biostatsCollapsed`, `mealStripCells`), so a chip can't claim something the
 * card under it doesn't.
 */

import type { BiostatsCollapsed, BiostatsMark } from './biostatsWidget';
import { BUTTON_LABEL } from '../copy/shared';
import { isMealStripDone, type MealStripCell } from './mealStrip';

export type GlanceId = 'onCall' | 'biostats' | 'meals' | 'day';

/** Every chip, in the order they sit on the strip. */
export const GLANCE_IDS: readonly GlanceId[] = ['onCall', 'biostats', 'meals', 'day'];

/**
 * How one of them shows on Today: as a chip that opens its card (the default), as
 * its card always open with no chip, or not at all. Hidden is for a card whose
 * own switch is not the place to turn it off (the workload line has none).
 */
export type GlanceMode = 'chip' | 'open' | 'hidden';

export type GlanceModes = Record<GlanceId, GlanceMode>;

export const DEFAULT_GLANCE_MODES: GlanceModes = { onCall: 'chip', biostats: 'chip', meals: 'chip', day: 'chip' };

const GLANCE_MODE_VALUES: readonly GlanceMode[] = ['chip', 'open', 'hidden'];

/**
 * The stored modes, read back. A chip missing from the stored value, or holding
 * something that isn't a mode, is a chip: a stored value from an older build, or
 * one edited by hand, never hides a card by accident.
 */
export function parseGlanceModes(raw: string | null | undefined): GlanceModes {
  const modes = { ...DEFAULT_GLANCE_MODES };
  if (!raw) return modes;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return modes; }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return modes;
  for (const id of GLANCE_IDS) {
    const value = (parsed as Record<string, unknown>)[id];
    if (GLANCE_MODE_VALUES.includes(value as GlanceMode)) modes[id] = value as GlanceMode;
  }
  return modes;
}

/**
 * Splits the chips the data produced by how each is set to show: the ones that
 * stay chips, and the ids of the cards drawn open. A hidden one is in neither.
 */
export function applyGlanceModes(
  chips: readonly GlanceChip[],
  modes: GlanceModes,
): { chips: GlanceChip[]; openIds: GlanceId[] } {
  return {
    chips: chips.filter(c => modes[c.id] === 'chip'),
    openIds: chips.filter(c => modes[c.id] === 'open').map(c => c.id),
  };
}

/** How one counted thing is drawn: `done` a filled dot, `skipped` a ring, `open` a gray dot. */
export type GlancePip = 'done' | 'skipped' | 'open';

export interface GlanceChip {
  id: GlanceId;
  /** The chip's name: "On call", "Steps", "Meals". */
  label: string;
  /** The live figure beside it, when it has one: "33", "1/3", "3.6h". */
  value: string | null;
  /** Needs a look: a meal still to choose, a limit that is close or over. Tints the chip. */
  hot: boolean;
  /** What a screen reader says, since the chip's text is clipped to fit a row. */
  spoken: string;
  /** How full the chip's figure is toward its limit (0 empty, 1 at it, past 1 over). Drawn as the chip's fill; absent when the chip measures nothing. */
  fraction?: number;
  /** How close that limit is, so the fill can change color. Absent while it is comfortably under. */
  tone?: BiostatsMark['tone'];
  /** The number behind `value` (a percent, a count), so a change rolls up or down. Absent when the value isn't a number. */
  figure?: number;
  /** For a chip that counts things done: how many are, of how many. The chip rolls and celebrates from these. */
  settled?: number;
  total?: number;
  /** One entry per thing counted, in order. The Meals chip draws a pip per meal from these: a filled dot for one eaten, a ring for one skipped on purpose, a gray dot for one still open. Position follows the meal, so a skipped breakfast is the first pip, not the last. */
  pips?: GlancePip[];
}

/** The longest on-call line a chip repeats; a longer one is left to the card. */
const ON_CALL_VALUE_MAX = 16;

/**
 * On call, present only on a day that is. The chip repeats the first line when it
 * is short ("Until 5:00 PM", "All day") and otherwise leaves it to the card,
 * since "6:00 PM today to 6:00 PM Fri, Dec 4" is the part that doesn't fit.
 */
export function onCallChip(lines: readonly string[]): GlanceChip | null {
  if (lines.length === 0) return null;
  const first = lines[0];
  return {
    id: 'onCall',
    label: 'On call',
    value: first.length <= ON_CALL_VALUE_MAX ? first : null,
    hot: false,
    spoken: `On call. ${lines.join('. ')}`,
  };
}

/**
 * Biostats, named for the first mark the folded card draws (its calories, or
 * the limit most worth a glance, or steps), so it says "Steps 33" or
 * "Sodium 86%" rather than a name that tells nothing. Tinted when that mark is
 * close to its limit or over it.
 */
export function biostatsChip(collapsed: BiostatsCollapsed): GlanceChip {
  const mark = collapsed.bars[0];
  if (!mark) {
    return { id: 'biostats', label: 'Biostats', value: null, hot: false, spoken: `Biostats. ${collapsed.text}` };
  }
  return {
    id: 'biostats',
    label: mark.label,
    value: mark.value,
    hot: mark.tone === 'near' || mark.tone === 'over',
    spoken: `${mark.label}, ${mark.value}`,
    fraction: mark.fraction,
    ...(mark.tone ? { tone: mark.tone } : {}),
    // "Over" has no number to roll to, so it crossfades.
    ...(mark.value.endsWith('%') ? { figure: Math.round(mark.fraction * 100) } : {}),
  };
}

/** How many of a day's meals are settled: eaten or logged, or skipped on purpose. */
export function mealsSettled(cells: readonly MealStripCell[]): number {
  return cells.filter(isMealSettled).length;
}

function isMealSettled(c: MealStripCell): boolean {
  return isMealStripDone(c) || c.state === 'skipped';
}

function mealPip(c: MealStripCell): GlancePip {
  return isMealStripDone(c) ? 'done' : c.state === 'skipped' ? 'skipped' : 'open';
}

/**
 * Meals, always present while the meal strip is on, so the figure is there to
 * read at 3/3 as well as at 0/3. It is tinted only while a meal is still open.
 */
export function mealsChip(cells: readonly MealStripCell[]): GlanceChip | null {
  if (cells.length === 0) return null;
  const settled = mealsSettled(cells);
  return {
    id: 'meals',
    label: 'Meals',
    value: `${settled}/${cells.length}`,
    hot: settled < cells.length,
    spoken: `Meals, ${settled} of ${cells.length} done`,
    figure: settled,
    settled,
    total: cells.length,
    pips: cells.map(mealPip),
  };
}

/** The three figures the workload line is built from, each already formatted ("3.6h"). */
export interface WorkloadParts {
  done?: string;
  planned?: string;
  eventsLeft?: string;
}

/**
 * The day's workload, led by what is planned, then what is done, then the events
 * left. The full line ("40m done", "2h planned", "19h of events left") is the card.
 */
export function dayChip(parts: WorkloadParts, fullLine: string | undefined): GlanceChip | null {
  if (!fullLine) return null;
  const [value, label] = parts.planned ? [parts.planned, 'Planned']
    : parts.done ? [parts.done, BUTTON_LABEL.done]
    : parts.eventsLeft ? [parts.eventsLeft, 'Events left']
    : [null, ''];
  if (value === null) return null;
  return { id: 'day', label, value, hot: false, spoken: fullLine };
}

/** The chips in their fixed order, leaving out whichever is null. */
export function glanceChips(chips: readonly (GlanceChip | null)[]): GlanceChip[] {
  return chips.filter((c): c is GlanceChip => c !== null);
}

/**
 * The chip that is open, once the chips are known: the one tapped, unless it has
 * gone since (a shift that ended, a switch turned off), in which case none, so
 * the strip doesn't keep a card open for a chip that is no longer there.
 */
export function openGlance(open: GlanceId | null, chips: readonly GlanceChip[]): GlanceId | null {
  return open !== null && chips.some(c => c.id === open) ? open : null;
}

/** A tap on a chip: opens it, closing any other, or closes it if it was the open one. */
export function toggleGlance(open: GlanceId | null, tapped: GlanceId): GlanceId | null {
  return open === tapped ? null : tapped;
}
