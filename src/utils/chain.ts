import type { ChainItem, DeliverableKind } from '../types';

/**
 * Chain-step lookup, shared by everything that needs to know which step a
 * chained task is currently on — its title (displayTitleFor) and its estimate
 * (estimatedMinutesFor) both resolve through here, so the "which step is
 * active" rule lives in one place rather than being restated per reader.
 */

/**
 * The fields a chain-carrying row exposes. All optional so the workload
 * helpers keep taking the loose `{ estimatedMinutes, effort }` shape they
 * always did — a caller with no chain fields simply has no active step.
 */
export interface ChainCarrier {
  chainEnabled?: boolean;
  chainIndex?: number;
  chainItems?: ChainItem[];
}

/** Adds the one extra field `isChainFinish` needs beyond `ChainCarrier`. */
export interface ChainCompletionCarrier extends ChainCarrier {
  recurrenceType?: string;
}

/**
 * The step a task is currently on, or null when it isn't stepping through a
 * chain. A single-item chain reads no differently from a plain task anywhere
 * in the UI (no badge, same behavior), so it deliberately doesn't count.
 *
 * The modulo matters: chainIndex wraps to 0 on a repeating chain, but a row
 * whose chainItems were edited down can outlive its own index.
 */
export function activeChainStep(task: ChainCarrier): ChainItem | null {
  const items = task.chainItems;
  if (!task.chainEnabled || !items || items.length <= 1) return null;
  return items[(task.chainIndex ?? 0) % items.length] ?? null;
}

/**
 * The step that will follow the active one, or null when there isn't one.
 *
 * Deliberately does NOT wrap round to step 0 the way `chainIndex` does on a
 * repeating chain: a wrap is the recurrence placing the next cycle, and the
 * things that ask this question — "does this step have somewhere to send a
 * date", and the editor's own "will this move anything" — are all about
 * stepping *within* one run. `completeTask` draws the same line with
 * `!atChainEnd`.
 */
export function nextChainStep(task: ChainCarrier): ChainItem | null {
  const items = task.chainItems;
  if (!task.chainEnabled || !items || items.length <= 1) return null;
  const idx = (task.chainIndex ?? 0) % items.length;
  return items[idx + 1] ?? null;
}

/**
 * The title of the step after `stepId`, or null when it's the last one (or
 * isn't in the list at all).
 *
 * The editors' counterpart to `nextChainStep`: they hold a draft array and an
 * id rather than a task with a `chainIndex`, and they ask the same question
 * ("is there a step for this one's answer to date?"). Doesn't wrap, for the
 * same reason that one doesn't.
 */
export function nextChainStepTitle(items: readonly ChainItem[], stepId: string | null): string | null {
  if (!stepId) return null;
  const idx = items.findIndex(c => c.id === stepId);
  if (idx === -1) return null;
  return items[idx + 1]?.title ?? null;
}

/** The kinds a stored step's question may be, for validating JSON off disk. */
// A step may ask a Yes/No, but not a pick-one: a step has no options list of
// its own, and borrowing the task's would ask one step's options at another.
const DELIVERABLE_KINDS: readonly string[] = ['text', 'date', 'number', 'yesno'];

/**
 * Normalize chainItems read back out of stored JSON (the `cycle_items` column,
 * and a template's saved items). Rows written before per-step estimates existed
 * have no `estimatedMinutes` key at all, and an absent key has to become an
 * explicit null rather than undefined — every reader tests it with `!= null`,
 * and the value is re-serialized on the next write.
 *
 * The two deliverable keys are optional on `ChainItem` itself rather than
 * required like `estimatedMinutes`, because a step that asks a question is the
 * rare one and the alternative is every chain-step literal in the app spelling
 * out two fields it doesn't use. Stored rows are still normalized to explicit
 * values here, so a reader off the database never has to tell "absent" from
 * "set to nothing".
 */
export function parseChainItems(raw: unknown): ChainItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((c: Partial<ChainItem>) => {
    // The name is the switch, so the amount and unit are kept only alongside
    // one — the same set-or-nothing rule `medicationFor` resolves by. An
    // orphan amount could never be read back and would reappear the moment a
    // name was typed, attached to a medicine nobody entered it for.
    const medicationName = c?.medicationName?.trim() || null;
    const amount = c?.medicationAmount;
    const unit = c?.medicationUnit?.trim() || null;
    const paired = medicationName !== null
      && typeof amount === 'number' && Number.isFinite(amount)
      && unit !== null;
    return {
      id: c?.id ?? '',
      title: c?.title ?? '',
      estimatedMinutes: typeof c?.estimatedMinutes === 'number' ? c.estimatedMinutes : null,
      deliverableKind:
        typeof c?.deliverableKind === 'string' && DELIVERABLE_KINDS.includes(c.deliverableKind)
          ? (c.deliverableKind as DeliverableKind)
          : null,
      deliverableDatesNextStep: c?.deliverableDatesNextStep === true,
      medicationName,
      medicationAmount: paired ? (amount as number) : null,
      medicationUnit: paired ? unit : null,
      linkUrl: typeof c?.linkUrl === 'string' ? c.linkUrl : null,
      notes: typeof c?.notes === 'string' && c.notes.trim() ? c.notes : null,
    };
  });
}

/** The current-step and (if any) next-step titles for a chain preview row. */
export interface ChainPreview {
  currentIdx: number;
  total: number;
  currentTitle: string;
  nextTitle: string | null;
}

/**
 * What the expanded row's chain summary should show: the CURRENT step leads
 * (it's the only actionable one), followed by the next step if there is one.
 * A finished earlier step is never included — with the row truncated to one
 * line, spending width on something already done pushed the upcoming step
 * past the truncation point.
 *
 * Same `chainEnabled` + `length > 1` gate as `activeChainStep`/`nextChainStep`
 * above, for the same reason: a single-item or disabled chain isn't a chain
 * anywhere else in the UI, so a caller relying on this as the single source
 * of truth for "is there a chain to preview" shouldn't get one either.
 */
export function chainPreview(task: ChainCarrier): ChainPreview | null {
  const items = task.chainItems;
  if (!task.chainEnabled || !items || items.length <= 1) return null;
  const total = items.length;
  const currentIdx = (task.chainIndex ?? 0) % total;
  const nextItem = currentIdx + 1 < total ? items[currentIdx + 1] : null;
  return {
    currentIdx,
    total,
    currentTitle: items[currentIdx].title,
    nextTitle: nextItem ? nextItem.title : null,
  };
}

/**
 * True when completing this task right now spawns the next chain step
 * immediately, in the same commit — no recurrence to wait out and no
 * per-step schedule holding it back. Mirrors completeTask's own
 * `chainAdvances && !atChainEnd && !stepsBySchedule` (useTaskStore.ts /
 * taskCompletion.ts): the case where the successor is real and visible
 * before the tap has even finished its own animation.
 *
 * This is what lets the row animate the transition itself — see
 * `runCompletion` in TaskItem.tsx — rather than collapsing and waiting for a
 * separate row to slide in below it. A step gated behind its own schedule
 * (chainStepOnSchedule, only meaningful on a recurring chain) doesn't spawn
 * anything today, so there's nothing for the row to preview.
 */
export function chainStepAdvancesInPlace(task: ChainCompletionCarrier & { chainStepOnSchedule?: boolean }): boolean {
  const items = task.chainItems;
  if (!task.chainEnabled || !items || items.length === 0) return false;
  const idx = task.chainIndex ?? 0;
  if (idx >= items.length - 1) return false; // atChainEnd — ends or waits for the recurrence, never immediate
  const recurs = (task.recurrenceType ?? 'none') !== 'none';
  const stepsBySchedule = recurs && task.chainStepOnSchedule === true;
  return !stepsBySchedule;
}

/**
 * How many steps follow the active one in this run, when the whole chain can be
 * completed from here: 0 on the last step, and for a chain that hands out one
 * step per repeat (chainStepOnSchedule), whose later steps belong to later days.
 */
export function chainStepsLeft(task: ChainCompletionCarrier & { chainStepOnSchedule?: boolean }): number {
  if (!activeChainStep(task)) return 0;
  if ((task.recurrenceType ?? 'none') !== 'none' && task.chainStepOnSchedule === true) return 0;
  const total = task.chainItems!.length;
  return total - 1 - ((task.chainIndex ?? 0) % total);
}

/**
 * True when completing this task right now would finish a chain for good —
 * the last step, with no Repeat to loop it back to the first. Mirrors
 * completeTask's `atChainEnd && !recurs` (useTaskStore.ts): the one case
 * `spawnsNext` comes out false and the task just ends like an ordinary
 * one-off, with nothing else marking the moment as "a whole routine done"
 * rather than "one task done". Never true mid-chain or on a repeating chain,
 * both of which spawn straight into the next step/cycle.
 */
export function isChainFinish(task: ChainCompletionCarrier): boolean {
  const items = task.chainItems;
  if (!task.chainEnabled || !items || items.length === 0) return false;
  if ((task.recurrenceType ?? 'none') !== 'none') return false;
  return (task.chainIndex ?? 0) >= items.length - 1;
}

/**
 * What a "Skip" that doesn't offer one step or the whole chain passes: the whole
 * chain, unless each step has its own date and so is an occurrence of its own.
 */
export function skipsWholeChain(task: { chainStepOnSchedule?: boolean }): boolean {
  return !task.chainStepOnSchedule;
}
