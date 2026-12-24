/**
 * Template questions — what a run of a template is asked before it creates
 * anything, and what its answers decide.
 *
 * A template already collected three things at apply time: two anchor dates, a
 * run name, and a value for every `{blank}` its items happened to mention. What
 * it could not do is *ask* — so "how long is the trip" had to be typed into
 * every title that counted days, and "is this a work trip" could only be
 * expressed by ticking the laptop by hand every time. A question is the
 * declaration those two needed (see TaskTemplate.questions):
 *
 * - its answer fills the blank of the same name, arithmetic included, so one
 *   "7" reaches "Pack {nights} shirts" and "Pack {nights / 2} pairs of jeans"
 *   (the maths lives with the rest of the placeholder engine, in
 *   templateUtils);
 * - and items can be conditioned on it, which decides whether they arrive
 *   ticked.
 *
 * Pure and store-free, like templateUtils beside it. The apply sheet owns the
 * *state* of the answers; everything about what they mean is here.
 */
import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';
import { startOfDay } from 'date-fns/startOfDay';
import type { TaskTemplate, TemplateItem, TemplateItemCondition, TemplateItemVariant, TemplateQuestion, WeatherCondition } from '../types';
import { onCallWarningForDays, type OnCallSpan } from './onCall';
import type { ApplyTreeNode, TemplateAnchors } from './templateUtils';
import { placeholderKey, answerValues, encodeAnswerValues, leafIdsUnder } from './templateUtils';
import { joinOr } from './joinWords';

export { answerValues, encodeAnswerValues };

/**
 * Whether the forecast says each kind of weather's gear starts ticked, as
 * `weatherGearVerdict` decided it. A condition left out counts as ticked, which
 * is what a caller with no forecast to consult (a scheduled run, the MCP) gets.
 */
export type WeatherGearTicks = Partial<Record<WeatherCondition, boolean>>;

/** Whether an item's weather gear rule leaves it ticked: always, unless the forecast says that weather is absent. */
function gearTicks(item: TemplateItem, ticks: WeatherGearTicks): boolean {
  return !item.weatherGear || ticks[item.weatherGear] !== false;
}

/**
 * Every question asked by a run of this tree, in the order it should be shown:
 * the template's own first, then each nested template's the first time that
 * template appears.
 *
 * Nested templates contribute their questions rather than being answered on
 * their author's behalf — a packing list nested inside "Go on a trip" asks how
 * many nights whichever way it's reached, and the alternative is a question
 * that silently stops being asked the moment the template is used inside
 * another one.
 */
export function questionsForTree(
  nodes: ApplyTreeNode[],
  templatesById: Map<string, TaskTemplate>,
): TemplateQuestion[] {
  const seenTemplates = new Set<string>();
  const questions: TemplateQuestion[] = [];
  const visit = (node: ApplyTreeNode) => {
    if (!seenTemplates.has(node.sourceTemplateId)) {
      seenTemplates.add(node.sourceTemplateId);
      questions.push(...(templatesById.get(node.sourceTemplateId)?.questions ?? []));
    }
    node.children.forEach(visit);
  };
  nodes.forEach(visit);
  return questions;
}

/**
 * What a number question reads off the run's own dates — the whole reason
 * "7 days" never has to be typed. Null when it isn't that kind of question, or
 * when the dates can't answer it (either one unset, or an end before its
 * start).
 *
 * A trip entered as the 3rd to the 10th is **7 nights and 8 days**, which is
 * why the source is one or the other rather than a single "length": both are
 * what someone means by "a week away", depending on whether they're counting
 * hotel nights or shirts.
 */
export function answerFromDates(question: TemplateQuestion, anchors: TemplateAnchors): string | null {
  if (question.kind !== 'number' || question.fromDates === 'none') return null;
  if (!anchors.start || !anchors.end) return null;
  const nights = differenceInCalendarDays(startOfDay(anchors.end), startOfDay(anchors.start));
  if (nights < 0) return null;
  return String(question.fromDates === 'nights' ? nights : nights + 1);
}

/**
 * The user's on-call shifts as the apply sheet holds them (`useOnCallStore`), or
 * null when they can't be known: nothing marks an event as on call, the read
 * hasn't landed, or this is demo mode. A caller with no calendar (the MCP) passes
 * null, and a question that asks for it then starts where any choice does.
 */
export interface OnCallReading {
  spans: readonly OnCallSpan[];
  dayResetTime: string;
}

/**
 * The sentence for the days a run covers when any of them is on call, or null
 * when none is (or there is no start date). **One function for the check and the
 * words**, since `onCallWarningForDays` is what the trip warning already says and
 * a second reading of the same spans could disagree with it. The end date is
 * optional and a run with only a start is that one day.
 */
export function onCallLineFor(anchors: TemplateAnchors, reading: OnCallReading): string | null {
  if (!anchors.start) return null;
  const last = anchors.end && anchors.end >= anchors.start ? anchors.end : anchors.start;
  return onCallWarningForDays(reading.spans, anchors.start, last, reading.dayResetTime);
}

/** The "Yes" and "No" options of a question, matched without regard to case, or null when it has no such pair. */
function yesNoOptions(options: readonly string[]): { yes: string; no: string } | null {
  const yes = options.find(o => o.trim().toLowerCase() === 'yes');
  const no = options.find(o => o.trim().toLowerCase() === 'no');
  return yes !== undefined && no !== undefined ? { yes, no } : null;
}

/** Whether a question can take its answer off the on-call shifts: a single-answer choice with a Yes and a No. */
export function canAnswerFromOnCall(question: Pick<TemplateQuestion, 'kind' | 'multiple' | 'options'>): boolean {
  return question.kind === 'choice' && !question.multiple && yesNoOptions(question.options) !== null;
}

/**
 * What an "On call during this trip?" question reads off the run's dates: Yes
 * when any day is on call, No when none is, null when it can't tell (not that
 * kind of question, no dates yet, or the shifts aren't known), so the question
 * starts on its first option as any choice does.
 */
export function answerFromOnCall(
  question: TemplateQuestion,
  anchors: TemplateAnchors,
  onCall: OnCallReading | null,
): string | null {
  if (!question.fromOnCall || !canAnswerFromOnCall(question) || !onCall || !anchors.start) return null;
  const pair = yesNoOptions(question.options)!;
  return onCallLineFor(anchors, onCall) !== null ? pair.yes : pair.no;
}

/**
 * The line the apply sheet shows under a question that reads the on-call shifts,
 * saying what it found or why it found nothing, so the starting answer is never
 * unexplained. Null for any other question.
 */
export function onCallNote(
  question: TemplateQuestion,
  anchors: TemplateAnchors,
  onCall: OnCallReading | null,
): string | null {
  if (!question.fromOnCall || !canAnswerFromOnCall(question)) return null;
  if (!onCall) return 'Your on-call shifts can\u2019t be read, so pick the answer yourself.';
  if (!anchors.start) return 'Pick the trip dates to check your on-call shifts.';
  return onCallLineFor(anchors, onCall) ?? 'You\u2019re not on call on these dates.';
}

/**
 * What a question's field starts at, before anyone touches it: the dates when
 * it reads them, then the on-call shifts, then the author's own default, then —
 * for a choice — its first option.
 *
 * **A choice defaults to its first option**, deliberately rather than to
 * unanswered: an item conditioned on "Work" has to be either ticked or not the
 * moment the sheet opens, and "no answer yet" is a third state that every
 * condition would then have to have an opinion about. It's also the rule the
 * app already uses for the alternatives on a recipe (see
 * RecipeComponent.choiceGroup), so ordering the options *is* saying which is
 * usual.
 */
export function defaultAnswer(
  question: TemplateQuestion,
  anchors: TemplateAnchors,
  onCall: OnCallReading | null,
): string {
  const fromDates = answerFromDates(question, anchors);
  if (fromDates !== null) return fromDates;
  const fromOnCall = answerFromOnCall(question, anchors, onCall);
  if (fromOnCall !== null) return fromOnCall;
  if (question.kind === 'choice') {
    const first = question.options[0] ?? '';
    return question.multiple && first ? encodeAnswerValues([first]) : first;
  }
  // Deliberately not the choice rule above, and this is the one place that
  // matters most: a 'people' question always starts at nobody, never at a
  // guessed answer. checkScheduledTemplates() calls resolveAnswers with
  // nothing typed, so this is what an unattended run's "who" resolves to —
  // see personIdsForAnswers, and docs/arch/people.md on why a generated task
  // carries no personIds. normalizeTemplateQuestion keeps defaultValue empty
  // for this kind, so there is nothing here that could answer otherwise.
  return question.defaultValue;
}

/**
 * The answers a run is actually working with: what's been typed or picked,
 * falling back to each question's default.
 *
 * `typed` is keyed by question id and holds only what the user has touched, so
 * an untouched number question keeps tracking the dates as they change while a
 * typed one stays where it was put. An entry that's been emptied out counts as
 * untouched, which is how a field is handed back to the dates.
 */
export function resolveAnswers(
  questions: readonly TemplateQuestion[],
  typed: Record<string, string>,
  anchors: TemplateAnchors,
  onCall: OnCallReading | null,
): Record<string, string> {
  const resolved: Record<string, string> = {};
  for (const question of questions) {
    const entered = (typed[question.id] ?? '').trim();
    resolved[question.id] = entered || defaultAnswer(question, anchors, onCall);
  }
  return resolved;
}

/**
 * Answers keyed by the blank each one fills, ready to merge with the values
 * collected for undeclared `{blanks}`.
 *
 * A question with no name fills nothing — that's the one that exists only to
 * condition items ("What kind of trip?"), and it has no business writing a word
 * into a title. Two questions sharing a name is a mistake with no good answer,
 * so the first wins: it's the outer template's, the one the person applying is
 * looking at.
 */
export function placeholderValuesFor(
  questions: readonly TemplateQuestion[],
  answers: Record<string, string>,
): Record<string, string> {
  const values: Record<string, string> = {};
  for (const question of questions) {
    if (!question.name) continue;
    // Keyed the way a token is read, so "Nights" fills `{nights}` and the
    // apply sheet doesn't also ask for it as an undeclared blank.
    const key = placeholderKey(question.name);
    if (key in values) continue;
    // A multi-answer choice stays in its stored form: the placeholder engine
    // reads it as the picks joined in a title ("Outdoors, Camping") and as a
    // set for a `{x = Camping ? …}` switch (see readBlank in templateUtils).
    values[key] = answers[question.id] ?? '';
  }
  return values;
}

/**
 * The answer string after tapping one option of a choice question.
 *
 * A single-answer choice takes the option. A multi-answer one toggles it in the
 * picked set, kept in the question's own option order so the stored answer
 * doesn't depend on the order of the taps. **The last pick can't be switched
 * off**: an empty answer reads as untouched and falls back to the first option
 * (`resolveAnswers`), so letting it go would make the tap look like it did
 * nothing, or quietly select something else.
 */
export function toggleAnswer(question: TemplateQuestion, current: string, option: string): string {
  if (!question.multiple) return option;
  const picked = answerValues(current);
  const next = picked.includes(option) ? picked.filter(v => v !== option) : [...picked, option];
  if (next.length === 0) return current;
  return encodeAnswerValues(question.options.filter(o => next.includes(o)));
}

/**
 * The options of a choice in the order the apply sheet shows them. Only a
 * Yes/No pair is reordered: it always reads Yes then No, however its author
 * typed it. The first option is the default (`defaultAnswer`), and an author
 * who wanted "International trip?" to start on No put No first, which left that
 * one pair flipped against every other Yes/No in the same sheet. The default
 * is untouched; only where the pills sit changes.
 */
export function displayOptions(question: TemplateQuestion): string[] {
  const { options } = question;
  if (options.length !== 2) return options;
  const key = (o: string) => o.trim().toLowerCase();
  const yes = options.find(o => key(o) === 'yes');
  const no = options.find(o => key(o) === 'no');
  return yes !== undefined && no !== undefined ? [yes, no] : options;
}

/**
 * The conditions on this item that can still decide anything — one naming a
 * deleted question, or offering no values, is inert.
 *
 * Resolve-or-shrug, like every other cross-row pointer in this app: deleting a
 * question must not empty a packing list, and an item whose every condition has
 * gone stale is simply back to being unconditional.
 *
 * Takes the conditions rather than a whole item, so the editor can ask it about
 * the draft it's holding in state — the same shape `itemPlaceholders` takes for
 * the same reason.
 */
export function liveConditions(
  conditions: readonly TemplateItemCondition[],
  questions: readonly TemplateQuestion[],
): TemplateItemCondition[] {
  return conditions.filter(c => {
    const question = questions.find(q => q.id === c.questionId);
    if (!question) return false;
    return hasRange(c) || c.values.length > 0;
  });
}

/** True when a condition names at least one bound, which makes it a range over a number answer rather than a set of options. */
function hasRange(c: TemplateItemCondition): boolean {
  return c.min !== undefined || c.max !== undefined;
}

/**
 * Does a number answer fall inside a range condition? Both bounds are
 * inclusive and either may be absent. An answer that isn't a number (blank, or
 * text typed into the field) matches nothing, the same way an unanswered choice
 * does: a range can't say anything about a number nobody gave.
 */
export function numberInRange(answer: string, range: { min?: number; max?: number }): boolean {
  const text = answer.trim();
  if (text === '') return false;
  const n = Number(text);
  if (!Number.isFinite(n)) return false;
  if (range.min !== undefined && n < range.min) return false;
  if (range.max !== undefined && n > range.max) return false;
  return true;
}

/**
 * The item as this run's answers read it: the first variant whose question was
 * answered with its answer replaces the title and/or notes, and everything else
 * about the item is left as it is (see `TemplateItemVariant` for why only text).
 *
 * Takes answers keyed by question id and nothing else. A variant naming a
 * deleted question simply never matches, which is the resolve-or-shrug rule
 * without needing the question list. Returns the same object when nothing
 * matches, so a template with no variants costs nothing.
 */
export function applyItemVariant(item: TemplateItem, answers: Record<string, string>): TemplateItem {
  const match = item.variants.find(v => answerValues(answers[v.questionId] ?? '').includes(v.answer));
  if (!match) return item;
  return {
    ...item,
    title: match.title?.trim() ? match.title : item.title,
    notes: match.notes?.trim() ? match.notes : item.notes,
  };
}

/** The override text a variant holds for one answer, or '' when there is none. */
export function variantText(
  variants: readonly TemplateItemVariant[],
  questionId: string,
  answer: string,
  field: 'title' | 'notes',
): string {
  return variants.find(v => v.questionId === questionId && v.answer === answer)?.[field] ?? '';
}

/**
 * The variants with one answer's title or notes set to `text`. A variant left
 * with neither is removed rather than kept empty, so clearing both fields is
 * how an answer goes back to the item's own text.
 */
export function setVariantText(
  variants: readonly TemplateItemVariant[],
  questionId: string,
  answer: string,
  field: 'title' | 'notes',
  text: string,
): TemplateItemVariant[] {
  const existing = variants.find(v => v.questionId === questionId && v.answer === answer);
  const next: TemplateItemVariant = { ...(existing ?? { questionId, answer }), [field]: text };
  const empty = !next.title?.trim() && !next.notes?.trim();
  const rest = variants.filter(v => v !== existing);
  if (empty) return rest;
  return existing ? variants.map(v => (v === existing ? next : v)) : [...rest, next];
}

/** The item editor's one-line summary of which answers have their own text ("Work, Beach"), or null when none do. */
export function describeVariants(
  variants: readonly TemplateItemVariant[],
  questions: readonly TemplateQuestion[],
): string | null {
  const live = variants.filter(v => (v.title?.trim() || v.notes?.trim()) && questions.some(q => q.id === v.questionId));
  return live.length > 0 ? live.map(v => v.answer).join(', ') : null;
}

/**
 * True if the run's answers include this item: every live condition matched, or
 * just one when the item says `conditionsMatch: 'any'`. Within one condition any
 * one of its values (or a number inside its range) is enough either way.
 */
export function itemMatchesAnswers(
  item: TemplateItem,
  questions: readonly TemplateQuestion[],
  answers: Record<string, string>,
): boolean {
  const matches = (c: TemplateItemCondition) => {
    const answer = answers[c.questionId] ?? '';
    if (hasRange(c)) return numberInRange(answer, c);
    const picked = answerValues(answer);
    return c.values.some(v => picked.includes(v));
  };
  const live = liveConditions(item.conditions, questions);
  return item.conditionsMatch === 'any' ? live.some(matches) : live.every(matches);
}

/**
 * Which leaf items start ticked in the apply sheet.
 *
 * Conditions decide the items that carry them and `optional` decides the rest —
 * see TemplateItem.conditions for why the two don't stack. An optional
 * nested-template block still suppresses everything under it: its items answer
 * to their own template's questions, and "this whole block is off unless I say
 * so" is the more specific statement about them.
 *
 * **A weather gear item (`TemplateItem.weatherGear`) is decided by `ticks`**
 * (`weatherGearVerdict`), replacing `optional` the way conditions do: unticked
 * only when the forecast says that weather is absent, ticked otherwise. Its
 * conditions, if it has any, still have to match. With no `ticks` it is ticked,
 * which is what a caller with no forecast to consult (a scheduled run, the MCP)
 * gets: forgetting a coat costs more than carrying one.
 */
export function initialLeafSelection(
  nodes: ApplyTreeNode[],
  questions: readonly TemplateQuestion[],
  answers: Record<string, string>,
  ticks: WeatherGearTicks = {},
): Set<string> {
  const selected = new Set<string>();
  const visit = (node: ApplyTreeNode, ancestorOptional: boolean) => {
    if (node.broken) return;
    if (node.item.refTemplateId !== null) {
      node.children.forEach(child => visit(child, ancestorOptional || node.item.optional));
      return;
    }
    const conditioned = liveConditions(node.item.conditions, questions).length > 0;
    const base = conditioned
      ? itemMatchesAnswers(node.item, questions, answers)
      : !!node.item.weatherGear || !node.item.optional;
    const included = base && !ancestorOptional && gearTicks(node.item, ticks);
    if (included) selected.add(node.item.id);
  };
  nodes.forEach(node => visit(node, false));
  return selected;
}

/**
 * The apply tree with every pre-checked item above the unchecked ones, so the
 * sheet opens on what will be added and the optional extras sit below.
 *
 * Stable at every level: siblings keep their template order within each half.
 * A nested-template block counts as checked when any leaf under it is, and
 * only siblings swap places, so a block's items never leave it. `checkedIds`
 * is the selection when the sheet loaded (or the answers last moved), not the
 * live one, or a row would jump out from under the finger on every tap.
 */
export function sortCheckedFirst(nodes: ApplyTreeNode[], checkedIds: ReadonlySet<string>): ApplyTreeNode[] {
  const isChecked = (node: ApplyTreeNode): boolean =>
    !node.broken && (node.item.refTemplateId !== null
      ? leafIdsUnder(node).some(id => checkedIds.has(id))
      : checkedIds.has(node.item.id));
  const sorted = nodes.map(node => (node.children.length > 0
    ? { ...node, children: sortCheckedFirst(node.children, checkedIds) }
    : node));
  return [...sorted.filter(isChecked), ...sorted.filter(n => !isChecked(n))];
}

/**
 * The selection after an answer changes: conditioned items are re-decided,
 * everything else keeps whatever the user has ticked.
 *
 * Re-deciding a conditioned item can undo a tick the user made by hand, and
 * that's the intended reading — answering "work trip" is a statement about
 * exactly the items that question governs, and the alternative is a sheet whose
 * answers stop working as soon as you touch anything. Items with no conditions
 * are never touched, so ticking one extra thing on is safe whatever gets
 * answered afterwards.
 *
 * Weather gear items are re-decided the same way, by `ticks`, so a forecast
 * that arrives or changes (new dates, a new destination) settles them like an
 * answer does.
 */
export function reselectForAnswers(
  nodes: ApplyTreeNode[],
  questions: readonly TemplateQuestion[],
  answers: Record<string, string>,
  previous: ReadonlySet<string>,
  ticks: WeatherGearTicks = {},
): Set<string> {
  const selected = new Set(previous);
  const visit = (node: ApplyTreeNode, ancestorOptional: boolean) => {
    if (node.broken) return;
    if (node.item.refTemplateId !== null) {
      node.children.forEach(child => visit(child, ancestorOptional || node.item.optional));
      return;
    }
    const conditioned = liveConditions(node.item.conditions, questions).length > 0;
    if (!conditioned && !node.item.weatherGear) return;
    const matches = !conditioned || itemMatchesAnswers(node.item, questions, answers);
    const included = matches && !ancestorOptional && gearTicks(node.item, ticks);
    if (included) selected.add(node.item.id);
    else selected.delete(node.item.id);
  };
  nodes.forEach(node => visit(node, false));
  return selected;
}

/**
 * The person ids a 'people' answer names, or `[]` for one nobody has answered.
 *
 * Stored the same way `Task.personIds` itself is on its own SQLite column — a
 * JSON array of ids — because a person picker's answer is a set and the
 * answer model everywhere else in this module is one string per question
 * (`Record<string, string>`, see `resolveAnswers`). Never throws: a
 * corrupted or hand-edited answer reads as "nobody", the same resolve-or-shrug
 * every other cross-row pointer in the people layer already follows.
 */
export function personIdsFromAnswer(raw: string): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

/** The reverse of `personIdsFromAnswer` — what a pick actually writes into the answer string. */
export function personIdsToAnswer(ids: readonly string[]): string {
  return ids.length > 0 ? JSON.stringify(ids) : '';
}

/**
 * Everybody named by any 'people' question's answer, across the whole set —
 * what every task the run creates gets written onto its own `personIds`.
 *
 * **This is what makes an unattended run safe, and the safety lives in
 * `defaultAnswer`, not here.** `docs/arch/people.md`: a generated task
 * carries no `personIds`, because nobody present chose to name them. A
 * scheduled run calls `resolveAnswers(questions, {}, anchors)` — nothing
 * typed — so every 'people' question resolves through `defaultAnswer`, which
 * never gives this kind anything but `''`. This function stays generic
 * exactly because that's already guaranteed: it doesn't need to know whether
 * a person present is answering or an unattended run is, the same way
 * `placeholderValuesFor` beside it doesn't.
 *
 * Several 'people' questions union rather than pick one: a template can ask
 * "who's on the flight" and "who's at the hotel" separately, and a task
 * naming either of them is a task naming somebody, the same as `personIds`
 * means everywhere else in the app.
 */
export function personIdsForAnswers(
  questions: readonly TemplateQuestion[],
  answers: Record<string, string>,
): string[] {
  const ids = new Set<string>();
  for (const question of questions) {
    if (question.kind !== 'people') continue;
    for (const id of personIdsFromAnswer(answers[question.id] ?? '')) ids.add(id);
  }
  return [...ids];
}

/** What a question is called where it's listed — its prompt, or the blank it fills when it hasn't got one. */
export function questionLabel(question: TemplateQuestion): string {
  return question.prompt.trim() || (question.name ? `{${question.name}}` : 'Question');
}

/**
 * What a question takes, for the row that lists it in the template editor —
 * "Work or Vacation", or "A number, from the dates (nights)" and "{nights}".
 *
 * The answers themselves rather than "3 options", for the same reason
 * describeConditions names them: the list is where an author checks that the
 * template asks what they think it asks, and a count says nothing about that.
 */
export function describeQuestion(question: TemplateQuestion): string[] {
  const parts: string[] = [];
  if (question.kind === 'choice') {
    parts.push(question.options.length > 0 ? joinOr(question.options) : 'No answers yet');
    if (question.multiple) parts.push('Pick any');
    if (question.fromOnCall) parts.push('From your on-call shifts');
  } else if (question.kind === 'number') {
    parts.push(
      question.fromDates === 'none'
        ? 'A number'
        : `A number, from the dates (${question.fromDates})`
    );
  } else if (question.kind === 'people') {
    parts.push('Who');
  } else {
    parts.push('Text');
  }
  if (question.name) parts.push(`{${question.name}}`);
  return parts;
}

/**
 * Tick one answer on or off in an item's condition for a question. A question
 * left with no answers ticked drops its condition entirely rather than being
 * kept as an empty one — "included for none of the answers" is a state
 * nothing could act on, and it's how this says "every run" again.
 *
 * Shared by the item editor's own "Only when" pills and the per-question
 * items sheet — same write, reached from either an item or a question.
 */
export function toggleItemCondition(
  conditions: readonly TemplateItemCondition[],
  questionId: string,
  option: string,
): TemplateItemCondition[] {
  const existing = conditions.find(c => c.questionId === questionId);
  const values = existing
    ? existing.values.includes(option)
      ? existing.values.filter(v => v !== option)
      : [...existing.values, option]
    : [option];
  const rest = conditions.filter(c => c.questionId !== questionId);
  return values.length > 0 ? [...rest, { questionId, values }] : rest;
}

/**
 * The item editor's summary of what an item is conditioned on, a line per
 * condition ("Trip type: Work", "Long trip: Yes"), or one line joined with "or"
 * when any one of them is enough. Null when nothing is.
 *
 * Named in full rather than counted ("2 conditions") because the collapsed row
 * is the only place this is visible while scanning a template, and which
 * answers those are is the entire content.
 */
export function describeConditions(
  conditions: readonly TemplateItemCondition[],
  questions: readonly TemplateQuestion[],
  match: 'all' | 'any' = 'all',
): string | null {
  const parts = liveConditions(conditions, questions).map(c => {
    const question = questions.find(q => q.id === c.questionId)!;
    const label = questionLabel(question);
    // No colon after a prompt that already ends in a question mark — "What kind
    // of trip?: Work" is two punctuation marks doing one job. A question and
    // its answer separated by a space reads as exactly what it is.
    return `${label}${label.endsWith('?') ? '' : ':'} ${describeConditionAnswers(c)}`;
  });
  return parts.length > 0 ? parts.join(match === 'any' ? ' or ' : '\n') : null;
}

/**
 * What a condition asks for, as the words after its question: the ticked
 * options ("Work or City") for a choice, a range ("5 or more", "2 to 4") for a
 * number. Shared by the item editor's summary and the template page's row.
 */
export function describeConditionAnswers(c: TemplateItemCondition): string {
  if (c.min === undefined && c.max === undefined) return c.values.join(' or ');
  if (c.min !== undefined && c.max !== undefined) return c.min === c.max ? `${c.min}` : `${c.min} to ${c.max}`;
  return c.min !== undefined ? `${c.min} or more` : `${c.max} or fewer`;
}

/**
 * An item's condition on a number question with its range set to `min`/`max`.
 * A range with neither bound drops the condition entirely, the way unticking
 * the last option of a choice does (`toggleItemCondition`): "included for no
 * range" is a state nothing could act on, and it's how this says "every run"
 * again. A reversed range (min above max) is lifted to a single value rather
 * than stored, since no answer could ever fall inside it.
 */
export function setItemConditionRange(
  conditions: readonly TemplateItemCondition[],
  questionId: string,
  min: number | null,
  max: number | null,
): TemplateItemCondition[] {
  const rest = conditions.filter(c => c.questionId !== questionId);
  if (min === null && max === null) return rest;
  const hi = min !== null && max !== null && max < min ? min : max;
  return [
    ...rest,
    { questionId, values: [], ...(min !== null ? { min } : {}), ...(hi !== null ? { max: hi } : {}) },
  ];
}
