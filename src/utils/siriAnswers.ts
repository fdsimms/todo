import { format } from 'date-fns/format';
import { isSameDay } from 'date-fns/isSameDay';
import { subDays } from 'date-fns/subDays';
import { NUTRIENT_KEYS, type JournalKind, type MealPlanEntry, type MealSlot, type NutrientKey } from '../types';
import { clockTimeToken } from './clockTime';
import { NUTRIENT_LABEL } from './foodNutrition';
import { joinAnd } from './joinWords';
import type { DisposalOutcome } from './itemDisposal';
import type { KitchenEntry } from './kitchenInventory';
import type { LimitStatus } from './medicationSettings';
import {
  LIMIT_ROW_NAME,
  activeLimits,
  describeAgainstTarget,
  describeLimit,
  displayFigure,
  type NutritionTargets,
} from './nutritionTargets';
import { describeSchedule, parseTaskInput, type ParsedSchedule } from './parseTaskInput';
import { matchNames, optionsFor, type NameMatch, type NamedRow } from './siriNames';
import { SIRI_MAX_OPTIONS, type SiriDay, type SiriReply, type SiriRequest } from './siriRequests';
import type { WidgetNeedsAppReason } from './widgetQuietTaps';

/**
 * What Siri says, one function an answer, all of them pure: `siriRun.ts` reads
 * the stores and writes to them, and hands what it found to these.
 *
 * Written to be heard rather than read. A sentence says the whole answer
 * without the screen, never "2/4" or "Tacos · 6 PM", and a change that didn't
 * happen says so before it says why.
 */

/** A name in the middle of a sentence, in the app's own quotes. */
export function quoted(name: string): string {
  return `“${name.trim()}”`;
}

/** "Yesterday at 3:10 PM", for a moment that has been. */
function whenItWas(at: Date, now: Date, use24Hour: boolean): string {
  const clock = format(at, clockTimeToken(use24Hour));
  if (isSameDay(at, now)) return `today at ${clock}`;
  if (isSameDay(at, subDays(now, 1))) return `yesterday at ${clock}`;
  return `on ${format(at, at.getFullYear() === now.getFullYear() ? 'MMMM d' : 'MMMM d, yyyy')} at ${clock}`;
}

// ==== which row was meant ====

/**
 * A spoken name settled to one row, or the reply that says why it can't be:
 * nothing by that name, or several to choose between. `noun` is what the rows
 * are ("task"), for the sentence.
 */
export function settleName<T extends NamedRow>(
  said: string,
  rows: readonly T[],
  chosen: string | null,
  noun: string,
): { row: T } | { reply: SiriReply } {
  // The answer to an earlier question outranks the name, which matched several.
  const picked = chosen === null ? undefined : rows.find(r => r.id === chosen);
  if (picked) return { row: picked };
  const match: NameMatch<T> = matchNames(said, rows);
  if (match.rows.length === 1) return { row: match.rows[0] };
  if (match.rows.length > SIRI_MAX_OPTIONS) {
    return { reply: { say: `${match.rows.length} ${noun}s match ${quoted(said)}. Say more of the name.` } };
  }
  if (match.rows.length > 1) {
    return { reply: { say: `Which ${noun}?`, options: optionsFor(match.rows) } };
  }
  const closest = match.loose.length === 1 ? ` The closest is ${quoted(match.loose[0].name)}.` : '';
  return { reply: { say: `Couldn’t find a ${noun} called ${quoted(said)}, so nothing changed.${closest}` } };
}

// ==== when ====

/**
 * A day or a schedule as it was said ("tomorrow at 3 PM", "every Monday"),
 * read by quick add's own parser. Null when any of it couldn't be read: part of
 * a phrase dropped unsaid is a task on the wrong day.
 *
 * The parser reads a schedule off the end of a title, so it is given a title
 * to find it behind. `now` is the logical now and `clockNow` the real instant.
 */
export function readSpokenWhen(when: string, now: Date, clockNow: Date, dayResetTime: string): ParsedSchedule | null {
  const phrase = when.trim();
  // A written date ("2027-01-05") reads as one only after "on".
  for (const text of [phrase, `on ${phrase}`]) {
    const parsed = parseTaskInput(`x ${text}`, now, clockNow, dayResetTime);
    if (parsed?.cleanTitle === 'x') return parsed.schedule;
  }
  return null;
}

export const WHEN_EXAMPLES = 'Say it like “tomorrow at 3 PM” or “every Monday”.';

export function unreadableWhen(when: string): SiriReply {
  return { say: `Couldn’t read ${quoted(when)} as a day, so nothing changed. ${WHEN_EXAMPLES}` };
}

/** "tomorrow", "Friday", "every Monday": a schedule inside a sentence. */
function scheduleInWords(schedule: ParsedSchedule, now: Date): string {
  const label = describeSchedule(schedule, now);
  return /^(Today|Tomorrow|This|Every|Daily|Weekly|Monthly|Quarterly|Yearly)\b/.test(label)
    ? label[0].toLowerCase() + label.slice(1)
    : label;
}

export function addedTask(
  title: string,
  opts: { project: string | null; schedule: ParsedSchedule | null; reminderAt: Date | null; now: Date; use24Hour: boolean },
): SiriReply {
  const { project, schedule, reminderAt, now, use24Hour } = opts;
  const parts = [`Added ${quoted(title)}${project ? ` to ${project}` : ''}`];
  if (schedule) {
    const words = scheduleInWords(schedule, now);
    parts[0] += schedule.recurrenceType === 'none' ? ` for ${words}` : `, repeating ${words}`;
  }
  if (reminderAt) parts.push(`You’ll be reminded at ${format(reminderAt, clockTimeToken(use24Hour))}`);
  return { say: `${parts.join('. ')}.` };
}

// ==== tasks ====

export function nextTaskAnswer(titles: readonly string[]): SiriReply {
  if (titles.length === 0) return { say: 'Nothing is left on Today.' };
  const rest = titles.length - 1;
  const after = rest === 0 ? 'It’s the only one left today.' : `There ${rest === 1 ? 'is 1 more' : `are ${rest} more`} after it.`;
  return { say: `Next is ${quoted(titles[0])}. ${after}` };
}

/** Why a task can't be checked off by voice, in the Apple Watch's words for the same reasons (WatchScreens.swift). */
export function needsAppAnswer(title: string, reason: WidgetNeedsAppReason, dueOn: string | null): SiriReply {
  const name = quoted(title);
  switch (reason) {
    case 'ask': return { say: `${name} asks a question when you check it off. Answer it in dundundun.` };
    case 'timer': return { say: `${name} offers to set a reminder when you check it off. Check it off in dundundun.` };
    case 'meal-log': return { say: `${name} asks what you ate when you check it off. Check it off in dundundun.` };
    case 'pick': return { say: `${name} takes turns between several things. Pick the one you did in dundundun.` };
    case 'pick-meal': return { say: `Choose the meal for ${name} in dundundun.` };
    case 'review-project': return { say: `${name} opens a review of its project. Do the review in dundundun.` };
    case 'start-block': return { say: `${name} starts an app block before it pays out. Start it in dundundun.` };
    case 'open-log': return { say: `${name} is checked off by saving an entry. Save it in dundundun.` };
    case 'mission': return { say: `${name} has a mission to do first. Open it in dundundun.` };
    case 'slip': return { say: `${name} is a habit you’re avoiding, so there’s nothing to check off.` };
    case 'uncomplete': return { say: `${name} is already checked off.` };
    case 'locked':
      return { say: `${name} isn’t due yet${dueOn ? `. Its next day is ${dueOn}` : ''}. It can be checked off then.` };
  }
}

export function checkedOff(title: string): SiriReply {
  return { say: `Checked off ${quoted(title)}.` };
}

/** `target` null for a target counted past its goal, where "of 8" would be wrong. */
export function loggedUnits(title: string, added: number, count: number, target: number | null): SiriReply {
  const so = target === null ? `That’s ${count} so far.` : `That’s ${count} of ${target}.`;
  return { say: `Logged ${added === 1 ? 'one' : added} for ${quoted(title)}. ${so}` };
}

/** `clock` when a time was said: a move places the day and its part of the day, so the rest is answered rather than dropped. */
export function movedTask(title: string, schedule: ParsedSchedule, clock: string | null, now: Date): SiriReply {
  const time = clock ? ` No reminder was set for ${clock}. Add one in dundundun.` : '';
  return { say: `Moved ${quoted(title)} to ${scheduleInWords(schedule, now)}.${time}` };
}

/** Whether a phrase is one day, which is all a move can take: not a repeat, several days or a deadline. */
export function isOneDay(schedule: ParsedSchedule): boolean {
  return schedule.recurrenceType === 'none'
    && !schedule.extraDates?.length
    && !schedule.deadline
    && !schedule.windowStart
    && !schedule.windowEnd;
}

export function moveTakesOneDay(when: string): SiriReply {
  return { say: `A task can only be moved to one day, and ${quoted(when)} isn’t one, so nothing changed. Say it like “tomorrow” or “Friday”.` };
}

export function notCounted(title: string): SiriReply {
  return { say: `${quoted(title)} doesn’t count toward a target, so nothing was logged. Say “check off” to finish it.` };
}

/** The app declined a write it was asked for: a row changed underneath, or a rule nothing here knows. */
export function couldNotDo(title: string): SiriReply {
  return { say: `Couldn’t change ${quoted(title)}. Open it in dundundun.` };
}

export function addedGiftIdea(person: string, idea: string): SiriReply {
  return { say: `Added ${quoted(idea)} to gift ideas for ${person}.` };
}

// ==== what can’t be answered ====

/** The app's own words for a generator whose area is off (GeneratedTasksSection). */
export function areaIsOff(area: string): SiriReply {
  return { say: `This needs ${quoted(area)}, which is off in Settings.` };
}

/** `saved` for a capture: it stays in its queue, and the drains run once demo mode ends. */
export function inDemoMode(saved: boolean): SiriReply {
  return {
    say: saved
      ? 'dundundun is in demo mode. This was saved, and is added when you exit demo mode.'
      : 'dundundun is in demo mode, so nothing changed. Exit demo mode, then ask again.',
  };
}

export const NOT_UNDERSTOOD: SiriReply = { say: 'dundundun couldn’t read that, so nothing changed.' };

export const WENT_WRONG: SiriReply = { say: 'Something went wrong in dundundun. Open it to see what changed.' };

/** For a request the stores couldn't be opened for. A capture is still in its queue, so Siri's own words for saved are the true ones. */
export function unopenedReply(request: Pick<SiriRequest, 'kind'>): SiriReply {
  return { say: request.kind === 'capture' ? '' : 'dundundun couldn’t open its data, so nothing changed. Open the app, then ask again.' };
}

// ==== medication ====

export function lastDoseAnswer(
  name: string,
  status: Pick<LimitStatus, 'lastTakenAt' | 'nextOkAt'>,
  dose: string | null,
  now: Date,
  use24Hour: boolean,
): SiriReply {
  if (!status.lastTakenAt) return { say: `No dose of ${name} is logged.` };
  const taken = `You last logged ${name} ${whenItWas(new Date(status.lastTakenAt), now, use24Hour)}${dose ? `, ${dose}` : ''}.`;
  if (!status.nextOkAt) return { say: taken };
  // The person's own limit, in the words the Medications screen uses for it:
  // never "you can take more", which is advice the app has no standing to give.
  const clock = clockTimeToken(use24Hour);
  const at = isSameDay(status.nextOkAt, now) ? format(status.nextOkAt, clock) : `${format(status.nextOkAt, clock)} on ${format(status.nextOkAt, 'EEEE')}`;
  return { say: `${taken} The next dose is within your limit at ${at}.` };
}

// ==== food ====

const SLOT_WORD: Record<MealSlot, string> = { breakfast: 'breakfast', lunch: 'lunch', dinner: 'dinner', snack: 'a snack' };

/** `meals` is the day's plan in reading order, each with the name it is shown by. */
export function mealAnswer(
  meals: readonly (Pick<MealPlanEntry, 'slot' | 'cookedAt'> & { title: string })[],
  slot: MealSlot | null,
  day: SiriDay,
): SiriReply {
  const asked = slot ? meals.filter(m => m.slot === slot) : meals;
  if (asked.length === 0) {
    return { say: slot ? `Nothing is planned for ${SLOT_WORD[slot]} ${day}.` : `No meals are planned for ${day}.` };
  }
  const slots = [...new Set(asked.map(m => m.slot))];
  const lines = slots.map(s => {
    const dishes = asked.filter(m => m.slot === s);
    const cooked = dishes.every(m => m.cookedAt) ? `, already cooked` : '';
    const word = SLOT_WORD[s] ?? 'a meal';
    return `${word[0].toUpperCase()}${word.slice(1)} ${day} is ${joinAnd(dishes.map(m => m.title))}${cooked}.`;
  });
  return { say: lines.join(' ') };
}

/** What a nutrient is called out loud, besides its label: "sugar" is Total sugars, not Added. */
const NUTRIENT_ALIASES: Partial<Record<NutrientKey, readonly string[]>> = {
  calorieKcal: ['calorie', 'kcal', 'energy'],
  fatG: ['fat'],
  satFatG: ['sat fat', 'saturated'],
  carbsG: ['carbs', 'carbohydrates'],
  fiberG: ['fiber'],
  sugarG: ['sugar'],
  sodiumMg: ['salt'],
  alcoholG: ['drinks', 'drink'],
};

/** The nutrient a spoken word names, or null. Every label in the app answers, and what people say instead. */
export function spokenNutrient(said: string): NutrientKey | null {
  const rows = NUTRIENT_KEYS.map(key => ({
    id: key,
    name: NUTRIENT_LABEL[key].label,
    aliases: [...(LIMIT_ROW_NAME[key] ? [LIMIT_ROW_NAME[key]!] : []), ...(NUTRIENT_ALIASES[key] ?? [])],
  }));
  const match = matchNames(said, rows);
  return match.rows.length === 1 ? match.rows[0].id : null;
}

export interface NutritionDay {
  totals: Partial<Record<NutrientKey, number>>;
  targets: NutritionTargets;
  limits: readonly NutrientKey[];
}

/** One nutrient today. Water is answered apart (`waterAnswer`), since it has its own unit and log. */
export function nutrientAnswer(key: NutrientKey, day: NutritionDay): SiriReply {
  const noun = NUTRIENT_LABEL[key].label.toLowerCase();
  // "3 drinks" and "1,840 cal" already say what they count.
  const name = key === 'alcoholG' || key === 'calorieKcal' ? '' : ` ${noun}`;
  const total = day.totals[key];
  const of = describeAgainstTarget(key, total, day.targets);
  if (of && day.limits.includes(key)) {
    const left = describeLimit(key, total, day.targets)!;
    return { say: `${left === 'At the limit' ? 'You’re at your limit' : left}. You’ve logged ${of}${name} today.` };
  }
  if (of) return { say: `You’ve logged ${of}${name} today.` };
  if (total === undefined) return { say: `Nothing is logged for ${noun} today.` };
  const { value, suffix } = displayFigure(key, total);
  return { say: `You’ve logged ${value.toLocaleString('en-US')}${suffix}${name} today. There’s no target set for it.` };
}

/** Every limit the person set, for "how am I doing on food today" with no nutrient named. */
export function limitsAnswer(day: NutritionDay): SiriReply {
  const keys = activeLimits(day.targets, day.limits);
  if (keys.length === 0) return nutrientAnswer('calorieKcal', day);
  return {
    say: keys
      .map(key => `${LIMIT_ROW_NAME[key] ?? NUTRIENT_LABEL[key].label}: ${describeLimit(key, day.totals[key], day.targets)}.`)
      .join(' '),
  };
}

export function waterAnswer(today: string, target: string | null): SiriReply {
  return { say: target ? `You’ve logged ${today} of ${target} of water today.` : `You’ve logged ${today} of water today.` };
}

/** The most foods read out before the rest are only counted. */
const MAX_SPOKEN_FOODS = 5;

/** `foods` is most urgent first, already narrowed to what needs using. */
export function useUpAnswer(foods: readonly Pick<KitchenEntry, 'title' | 'daysLeft'>[]): SiriReply {
  if (foods.length === 0) return { say: 'Nothing in the pantry needs using up.' };
  const lines = foods.slice(0, MAX_SPOKEN_FOODS).map(({ title, daysLeft }) => {
    if (daysLeft === null) return `Use up ${title}.`;
    if (daysLeft === 0) return `Use ${title} by today.`;
    if (daysLeft === 1) return `Use ${title} by tomorrow.`;
    if (daysLeft > 1) return `Use ${title} within ${daysLeft} days.`;
    return `${title} is ${-daysLeft} ${daysLeft === -1 ? 'day' : 'days'} past its use-by day.`;
  });
  const rest = foods.length - MAX_SPOKEN_FOODS;
  if (rest > 0) lines.push(`${rest} more ${rest === 1 ? 'is' : 'are'} in the pantry.`);
  return { say: lines.join(' ') };
}

// ==== cooking ====

/** A step as it is read out, with its place said first so the cook knows they heard the right one. */
export function cookStepAnswer(
  place: { rawIndex: number; finished: boolean },
  steps: readonly { text: string }[],
  recipeName: string,
): SiriReply {
  if (place.finished) return { say: `That was the last step of ${recipeName}.` };
  if (place.rawIndex < 0) return { say: `You’re gathering the ingredients for ${recipeName}. Say “next step” to start cooking.` };
  return { say: `Step ${place.rawIndex + 1} of ${steps.length}. ${steps[place.rawIndex].text}` };
}

/** `lines` is every ingredient line the name matched: flour in the dough and in the sauce are two amounts. */
export function ingredientAnswer(said: string, lines: readonly { name: string; quantity: string }[]): SiriReply {
  if (lines.length === 0) return { say: `Couldn’t find ${quoted(said)} in the ingredients.` };
  return {
    say: lines
      .map(({ name, quantity }) => (quantity ? `${name}: ${quantity}.` : `${name} has no amount in the recipe.`))
      .join(' '),
  };
}

export const NOT_COOKING: SiriReply = { say: 'Nothing is being cooked. Open a recipe in dundundun and start cook mode.' };

// ==== workouts ====

export const NO_WORKOUT: SiriReply = { say: 'No workout is going. Start one in dundundun.' };
export const NO_SETS_LEFT: SiriReply = { say: 'Every set in this workout is done.' };

/** A number the exercise has no place for, refused rather than dropped: a plank has no reps. */
export function setTakesNo(exercise: string, field: 'reps' | 'weight'): SiriReply {
  return { say: `${exercise} isn’t logged with ${field === 'reps' ? 'reps' : 'a weight'}, so nothing was logged.` };
}

export function loggedSet(done: string, line: string | null, next: { exerciseName: string; which: string; line: string | null } | null): SiriReply {
  const said = `${done} is done${line ? `: ${line}` : ''}.`;
  if (!next) return { say: `${said} That was the last set.` };
  const which = next.which[0].toLowerCase() + next.which.slice(1);
  return { say: `${said} Next is ${next.exerciseName}, ${which}${next.line ? `: ${next.line}` : ''}.` };
}

// ==== groceries ====

export function gotGrocery(name: string, othersRemoved: boolean, left: number): SiriReply {
  const others = othersRemoved ? ' The other options came off the list.' : '';
  const rest = left === 0 ? ' That’s everything on the list.' : ` ${left} left on the list.`;
  return { say: `Checked off ${name}.${others}${rest}` };
}

export function alreadyInCart(name: string): SiriReply {
  return { say: `${name} is already checked off.` };
}

// ==== what an intent queued ====

export function savedTask(title: string): string {
  return `Added ${quoted(title)}.`;
}

export function savedDose(name: string, dose: string | null): string {
  return `Logged ${name}${dose ? `, ${dose}` : ''}.`;
}

export function savedJournal(kind: JournalKind): string {
  return kind === 'dream' ? 'Saved your dream.' : 'Saved to your journal.';
}

/** The offline meal queue has no room (`usePendingEstimateStore`). The alert says the same. */
export const FOOD_QUEUE_FULL =
  'The list of meals waiting to be logged is full. Log or remove one on the Food log screen, then say it again.';

export const SAVED_FOOD = 'Saved. Check it on the Food log screen to finish logging it.';

export function savedWater(added: string, today: string, target: string | null): string {
  return `Logged ${added} of water. That’s ${today}${target ? ` of ${target}` : ''} today.`;
}

export const SAVED_MOOD = 'Logged your mood.';

export function savedGrocery(item: string): string {
  return `Added ${item} to your grocery list.`;
}

export function savedDisposal(name: string, outcome: DisposalOutcome): string {
  return `Marked ${name} as ${outcome === 'usedUp' ? 'used up' : 'gone bad'}.`;
}

export function notInPantry(name: string): string {
  return `Couldn’t find ${name} in the pantry, so nothing changed.`;
}
