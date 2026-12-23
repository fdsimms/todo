import { format } from 'date-fns/format';
import type { DeliverableKind, Task } from '../types';
import { activeChainStep, nextChainStep, type ChainCarrier } from './chain';

/**
 * "Ask on completion" — tasks that finish by recording a decision.
 *
 * "Pick a date for the trip" isn't done when you tick it, it's done when you
 * know the date; the tick is where that answer wants capturing, and until now
 * it went into the notes by hand or nowhere at all. See `Task.deliverableKind`
 * for why the answer is its own field rather than appended text, and
 * `taskKinds.ts` for why this is an additive field rather than a fifth kind.
 *
 * Everything here is pure and shared: the row, the prompt sheet, the Logbook
 * and the editor all read the same formatter, so none of them can invent a
 * second spelling of the same answer.
 *
 * **Three places the value goes, all in `completeTask`, and none is a general
 * write-anywhere mechanism.**
 *
 * 1. A date step inside a chain can send its answer to the next step's due date
 *    (`ChainItem.deliverableDatesNextStep`) — "Book haircut" answers with the
 *    appointment and "Get haircut" lands on it. Opt-in per step, and it reuses
 *    the date the chain was already going to give that successor. See #1253.
 * 2. A generated `'supplyReorder'` task's number answer tops the supply on the
 *    task it was written for back up ("How many did you get?" → six filters).
 *    See `src/utils/supply.ts`.
 * 3. A date answer on a task that opted in (`Task.deliverableSetsAway`) fills
 *    its project's empty Leaving date: "Pick dates for Lisbon" answered with
 *    the 14th. It never moves a Leaving date already set. See
 *    `departureFromAnswer` in `src/utils/awayDates.ts`. A `'dateRange'` answer
 *    on the same opt-in fills Coming back as well, so the trip's two ends are
 *    one question rather than a second prompt.
 *
 * The second and third were added on the terms the first set, and they're worth stating
 * because they're what stops this becoming a scripting field: one kind, one
 * destination field, written in this same function, reusing an answer the task
 * was recording anyway. The reorder task is *generated*, so the kind that makes
 * it write is set by the generator rather than by a user who could point it at
 * anything. A third reader wanting looser terms than these is a different
 * feature and should say so.
 *
 * Everywhere else the value is stored typed and read back by the Logbook,
 * Search and a project's decisions.
 */

/** Longest answer a 'text' deliverable will keep — "The Anchor, 7pm", not an essay. */
export const DELIVERABLE_TEXT_MAX_LENGTH = 200;

/**
 * What was recorded alongside an answer: why it was given, and what would
 * reopen it (`Task.deliverableWhy`, `Task.deliverableRevisitIf`).
 */
export interface DeliverableReasoning {
  why: string | null;
  revisitIf: string | null;
}

/** Room for a sentence or two of reasoning, not an essay; an essay is notes. */
export const DELIVERABLE_REASONING_MAX_LENGTH = 500;

/** Trimmed and capped, with a blank field stored as null rather than "". */
export function cleanDeliverableReasoning(r: DeliverableReasoning): DeliverableReasoning {
  const clean = (v: string | null) => {
    const t = (v ?? '').trim().slice(0, DELIVERABLE_REASONING_MAX_LENGTH);
    return t ? t : null;
  };
  return { why: clean(r.why), revisitIf: clean(r.revisitIf) };
}

/** The reasoning a row holds, with an older row's missing fields read as none. */
export function reasoningOf(task: { deliverableWhy?: string | null; deliverableRevisitIf?: string | null }): DeliverableReasoning {
  return { why: task.deliverableWhy ?? null, revisitIf: task.deliverableRevisitIf ?? null };
}

/**
 * Label and glyph for each kind of answer, in picker order. No per-kind hint:
 * the label already says what is asked, and the field's own hint says what
 * asking does.
 */
export const DELIVERABLE_META: {
  key: DeliverableKind;
  label: string;
  icon: string;
}[] = [
  { key: 'text', label: 'Text', icon: 'text-outline' },
  { key: 'date', label: 'Date', icon: 'calendar-outline' },
  { key: 'dateRange', label: 'Date range', icon: 'calendar-number-outline' },
  { key: 'people', label: 'People', icon: 'people-outline' },
  { key: 'number', label: 'Number', icon: 'calculator-outline' },
  { key: 'yesno', label: 'Yes/No', icon: 'checkmark-done-outline' },
  { key: 'choice', label: 'Pick one', icon: 'list-circle-outline' },
];

/** The two answers a 'yesno' question offers, in the order they're shown. */
export const YES_NO_OPTIONS = ['Yes', 'No'] as const;

/** Most options a 'choice' question keeps. Past this it wants to be a text answer. */
export const DELIVERABLE_OPTIONS_MAX = 8;

/**
 * Whether a pick-one answer is a "not yet" rather than an answer: Maybe, Not
 * sure. Recorded on the task without completing it (completeTask), so a guest
 * who said Maybe stays on the list to be asked again and counts as Maybe in
 * the tally meanwhile. By the words, since an option is only ever text.
 */
export function isTentativeAnswer(value: string | null | undefined): boolean {
  return !!value && /^(maybe|not sure|unsure|undecided|tentative|perhaps|tbd)$/i.test(value.trim());
}

/** The options RSVP tracking asks each guest. */
export const RSVP_OPTIONS = ['Yes', 'No', 'Maybe'];

/**
 * A typed options list ("Yes, No, Maybe") as the stored list: split on commas
 * or new lines, trimmed, blanks and repeats (ignoring case) dropped, capped.
 */
export function parseDeliverableOptions(raw: string): string[] {
  return cleanDeliverableOptions(raw.split(/[,\n]/));
}

/**
 * A stored options list, tidied without splitting: trimmed, blanks and
 * repeats (ignoring case) dropped, capped. What the reads use, since an option
 * is allowed a comma ("Yes, definitely") once it's stored; only typing splits.
 */
export function cleanDeliverableOptions(options: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of options) {
    const option = part.trim().slice(0, DELIVERABLE_TEXT_MAX_LENGTH);
    if (!option || seen.has(option.toLowerCase())) continue;
    seen.add(option.toLowerCase());
    out.push(option);
    if (out.length >= DELIVERABLE_OPTIONS_MAX) break;
  }
  return out;
}

/**
 * The options a task's question offers right now, or an empty list when it
 * isn't a pick-from-a-set question. A 'choice' with fewer than two options
 * has nothing to choose between, and the prompt falls back to a text field.
 */
export function deliverableOptionsFor(task: DeliverableSource & Pick<Task, 'deliverableOptions'>): string[] {
  const kind = deliverableKindFor(task);
  if (kind === 'yesno') return [...YES_NO_OPTIONS];
  if (kind !== 'choice') return [];
  const options = cleanDeliverableOptions(task.deliverableOptions ?? []);
  return options.length >= 2 ? options : [];
}

export function deliverableMeta(kind: DeliverableKind) {
  return DELIVERABLE_META.find(m => m.key === kind)!;
}

/**
 * A decision's title as the project's Decisions block labels it. The block is
 * already headed "Decisions", so "Decide dates" reads as "Dates" there and
 * "Decide on the venue" as "The venue". Only a leading "Decide" followed by a
 * plain noun phrase is dropped: a question ("Decide whether to rent") or a
 * bare "Decide" keeps its words, and the task's own title is never changed.
 */
export function decisionLabel(title: string): string {
  const match = /^decide\s+(?:on\s+|about\s+)?(?!whether\b|if\b|how\b|what\b|which\b|when\b|where\b|who\b|to\b)(\S.*)$/i.exec(title.trim());
  if (!match) return title;
  const rest = match[1];
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/** What the deliverable reads need: the task's own question, plus its chain position. */
export type DeliverableSource = ChainCarrier & Pick<Task, 'deliverableKind'>;

/**
 * What a task asks for on completion, or null when it asks for nothing — the
 * single read for the question, the way `displayTitleFor` is the single read
 * for a name and `estimatedMinutesFor` for a duration.
 *
 * Mid-chain it's the active step's own question when that step has one. The
 * task-level kind covers the whole chain and rides `...effective` onto every
 * successor, so with only that to read, a two-step chain that asks a question
 * at step one asks it again at step two — "Book haircut" wants the date and
 * "Get haircut" doesn't want anything.
 *
 * Falls back to the task's kind exactly as `estimatedMinutesFor` falls back to
 * the task's estimate, and for the same reason: a chain that predates per-step
 * questions behaves precisely as it did. The way to make one step silent is to
 * leave the task's own "Ask on completion" at Nothing, which is what every
 * task starts as.
 */
export function deliverableKindFor(task: DeliverableSource): DeliverableKind | null {
  const step = activeChainStep(task);
  return step?.deliverableKind ?? task.deliverableKind ?? null;
}

/** Whether completing this task should stop and ask for an answer. */
export function asksOnCompletion(task: DeliverableSource): boolean {
  return deliverableKindFor(task) !== null;
}

/** How many of the active step and those after it ask a question when completed. */
export function chainQuestionsLeft(task: DeliverableSource): number {
  const total = task.chainItems?.length ?? 0;
  let count = 0;
  for (let i = (task.chainIndex ?? 0) % Math.max(total, 1); i < total; i++) {
    if (asksOnCompletion({ ...task, chainIndex: i })) count++;
  }
  return count;
}

/**
 * The chain step this task's answer is about to date, or null when the answer
 * is just being recorded.
 *
 * Both halves have to hold: the question in force at this step must be a date
 * *and* the step opted into moving the next one, and there has to be a next
 * step to move (the last step of a chain has nowhere to send it, and a
 * repeating chain's wrap is dated by the recurrence — see nextChainStep).
 *
 * The kind comes through `deliverableKindFor` rather than off the step, so a
 * date question declared once at the task level and passed on by one step
 * works like any other; the flag itself is only ever the step's, since only a
 * step has a next step.
 */
export function chainStepDatedByAnswer(task: DeliverableSource) {
  const step = activeChainStep(task);
  if (!step?.deliverableDatesNextStep || deliverableKindFor(task) !== 'date') return null;
  return nextChainStep(task);
}

/**
 * A stored date answer as a Date, or null if there isn't a usable one.
 *
 * The prompt sheet commits noon on the chosen day (see `noonOf` there), which
 * is the same instant `completeTask` gives a mid-chain successor — so an answer
 * flows into a due date with no re-anchoring. This still re-parses rather than
 * trusting the string: `normalizeDeliverableValue` runs in the sheet, and the
 * store is reachable without it.
 */
export function deliverableDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Most people one answer keeps. Past this it wants to be a text answer. */
export const DELIVERABLE_PEOPLE_MAX = 20;

export interface AnsweredPerson {
  id: string;
  name: string;
}

/**
 * The people in a stored 'people' answer, or an empty list when it isn't one.
 * Each keeps the name it had when the answer was given: a decision records
 * what was decided, and a person since renamed or deleted still reads as they
 * did then. The id is for the sheet, which re-ticks whoever is still around.
 */
export function deliverablePeople(value: string | null | undefined): AnsweredPerson[] {
  if (!value) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const seen = new Set<string>();
  const out: AnsweredPerson[] = [];
  for (const entry of parsed) {
    const id = typeof entry?.id === 'string' ? entry.id : '';
    const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name });
    if (out.length >= DELIVERABLE_PEOPLE_MAX) break;
  }
  return out;
}

/** The stored form of a pick of people, or null for nobody. */
export function peopleValue(people: readonly AnsweredPerson[]): string | null {
  const clean = deliverablePeople(JSON.stringify(people));
  return clean.length > 0 ? JSON.stringify(clean) : null;
}

/** What joins a range's two ISO instants. Neither half contains one. */
const DATE_RANGE_SEPARATOR = '/';

/** The two ends of a stored 'dateRange' answer, or null if it isn't one. */
export function deliverableDateRange(value: string | null | undefined): { start: Date; end: Date } | null {
  if (!value) return null;
  const [a, b, ...rest] = value.split(DATE_RANGE_SEPARATOR);
  if (!a || !b || rest.length > 0) return null;
  const start = new Date(a);
  const end = new Date(b);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  return { start, end };
}

/** The stored form of a range. Given backwards, the earlier day is the start. */
export function dateRangeValue(a: Date, b: Date): string {
  const [start, end] = a.getTime() <= b.getTime() ? [a, b] : [b, a];
  return `${start.toISOString()}${DATE_RANGE_SEPARATOR}${end.toISOString()}`;
}

/**
 * The stored form of a typed answer, or null if there isn't one.
 *
 * Null is a real answer everywhere in this feature — a completion may never be
 * blocked on giving one — so an empty or unparseable input clears the value
 * rather than failing.
 */
export function normalizeDeliverableValue(kind: DeliverableKind, raw: string | null): string | null {
  if (raw === null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  switch (kind) {
    case 'text':
      return trimmed.slice(0, DELIVERABLE_TEXT_MAX_LENGTH);
    case 'number': {
      // Separators the user typed are theirs to type; the stored value is the
      // bare number so anything reading it later can parse it without knowing
      // which locale wrote it.
      const bare = trimmed.replace(/[\s,]/g, '');
      return /^-?\d+(\.\d+)?$/.test(bare) ? bare : null;
    }
    case 'date': {
      const d = new Date(trimmed);
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
    case 'dateRange': {
      const range = deliverableDateRange(trimmed);
      return range ? dateRangeValue(range.start, range.end) : null;
    }
    case 'people':
      return peopleValue(deliverablePeople(trimmed));
    // The option's own text, so a count can group on it. Which options exist
    // is the prompt's business; the store is reachable without it.
    case 'yesno':
    case 'choice':
      return trimmed.slice(0, DELIVERABLE_TEXT_MAX_LENGTH);
  }
}

/**
 * The answer as it's shown — on the Logbook row, in the prompt, in the editor.
 *
 * A date reads absolutely ("Sat Sep 12"), never through `formatScheduledDate`:
 * that one says "Today", which is a recorded decision's *worst* rendering,
 * true only on the day it was written and quietly wrong every day after.
 */
export function formatDeliverableValue(kind: DeliverableKind, value: string | null): string | null {
  if (value === null) return null;
  switch (kind) {
    case 'text':
    case 'yesno':
    case 'choice':
      return value;
    case 'number':
      return groupDigits(value);
    case 'date': {
      const d = new Date(value);
      if (Number.isNaN(d.getTime())) return null;
      return format(d, d.getFullYear() === new Date().getFullYear() ? 'EEE, MMM d' : 'EEE, MMM d, yyyy');
    }
    case 'people': {
      const people = deliverablePeople(value);
      return people.length > 0 ? people.map(p => p.name).join(', ') : null;
    }
    case 'dateRange': {
      const range = deliverableDateRange(value);
      if (!range) return null;
      // Absolute for the same reason a single date is. Years appear on both
      // ends once either is outside this year, so "Dec 28, 2026 to Jan 4, 2027"
      // never reads as one year.
      const thisYear = new Date().getFullYear();
      const plain = range.start.getFullYear() === thisYear && range.end.getFullYear() === thisYear;
      const pattern = plain ? 'MMM d' : 'MMM d, yyyy';
      return `${format(range.start, pattern)} to ${format(range.end, pattern)}`;
    }
  }
}

/** A task's answer, ready to render, or null if it has no deliverable or wasn't answered. */
export function formatTaskDeliverable(
  task: DeliverableSource & Pick<Task, 'deliverableValue'>,
): string | null {
  const kind = deliverableKindFor(task);
  if (kind === null) return null;
  return formatDeliverableValue(kind, task.deliverableValue);
}

/** Thousands separators for display only — the stored value stays bare. */
function groupDigits(value: string): string {
  const [whole, fraction] = value.split('.');
  const sign = whole.startsWith('-') ? '-' : '';
  const digits = sign ? whole.slice(1) : whole;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}${grouped}${fraction ? `.${fraction}` : ''}`;
}
