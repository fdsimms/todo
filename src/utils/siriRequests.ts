/**
 * What a Siri tool asks the running app, and what it is told back.
 *
 * The intents (`modules/todo-widget-bridge/ios/SiriRequests.swift` and the
 * files beside it) run in the app's own process, so a request is handed over
 * in memory rather than through a file in the App Group: Swift holds it, sends
 * `onSiriRequest`, and waits a few seconds for `replyToSiri`. `siriRun.ts`
 * answers them.
 *
 * Read defensively like every other thing Swift hands over (`shortcutQueue.ts`),
 * with one difference: **a request is never dropped**. Somebody is waiting to
 * hear an answer, so one this build can't read comes back as `unknown` and is
 * told so, rather than leaving Siri to time out.
 */
import { MEAL_SLOTS, type MealSlot } from '../types';

/** Which queue an intent has just written to, so its drain can run now and say what it did. */
export type SiriCapture = 'task' | 'dose' | 'journal' | 'food' | 'disposal' | 'shortcut' | 'workout';

const CAPTURES: readonly SiriCapture[] = ['task', 'dose', 'journal', 'food', 'disposal', 'shortcut', 'workout'];

/** Which day a question is about. Siri picks one; the app reads it on its own logical day. */
export type SiriDay = 'today' | 'tomorrow';

export type CookMove = 'next' | 'back' | 'repeat';

/** `chosen` is the id of the option picked when the first try had several matches. */
export type SiriRequest =
  | { id: string; kind: 'nextTask' }
  | { id: string; kind: 'lastDose'; medicationId: string | null; name: string }
  | { id: string; kind: 'meal'; slot: MealSlot | null; day: SiriDay }
  | { id: string; kind: 'nutrition'; nutrient: string | null }
  | { id: string; kind: 'useUp' }
  | { id: string; kind: 'addTask'; title: string; project: string | null; when: string | null; chosen: string | null }
  | { id: string; kind: 'giftIdea'; person: string; idea: string; chosen: string | null }
  | { id: string; kind: 'completeTask'; task: string; chosen: string | null }
  | { id: string; kind: 'moveTask'; task: string; when: string; chosen: string | null }
  | { id: string; kind: 'logUnit'; task: string; amount: number; chosen: string | null }
  | { id: string; kind: 'cookStep'; move: CookMove }
  | { id: string; kind: 'cookAmount'; ingredient: string }
  | { id: string; kind: 'logSet'; reps: number | null; weight: number | null }
  | { id: string; kind: 'gotGrocery'; item: string; chosen: string | null }
  | { id: string; kind: 'capture'; queue: SiriCapture }
  | { id: string; kind: 'unknown' };

export type SiriRequestKind = SiriRequest['kind'];

export interface SiriReply {
  /** What Siri says, in whole sentences. Empty for a capture that was saved before this could look, which Swift words itself. */
  say: string;
  /** Rows to choose between. Swift asks, then sends the request again with `chosen` set. */
  options?: { id: string; label: string }[];
}

/**
 * The most rows Siri offers to choose from. Read aloud, a longer list is
 * forgotten before it ends, so past this the answer asks for more of the name.
 */
export const SIRI_MAX_OPTIONS = 6;

/** The most units one sentence logs, the clamp the intent's parameter has too. */
export const SIRI_MAX_UNITS = 20;

/** A spoken title or idea is a sentence; this only stops a runaway string. */
const MAX_TEXT = 500;

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, MAX_TEXT) : '';
}

function textOrNull(value: unknown): string | null {
  return text(value) || null;
}

function positive(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function parseOne(raw: Record<string, unknown>, id: string): SiriRequest {
  const chosen = textOrNull(raw.chosen);
  switch (raw.kind) {
    case 'nextTask':
    case 'useUp':
      return { id, kind: raw.kind };
    case 'lastDose':
      return { id, kind: 'lastDose', medicationId: textOrNull(raw.medicationId), name: text(raw.name) };
    case 'meal':
      return {
        id,
        kind: 'meal',
        slot: MEAL_SLOTS.find(s => s === raw.slot) ?? null,
        day: raw.day === 'tomorrow' ? 'tomorrow' : 'today',
      };
    case 'nutrition':
      return { id, kind: 'nutrition', nutrient: textOrNull(raw.nutrient) };
    case 'addTask': {
      const title = text(raw.title);
      if (!title) break;
      return { id, kind: 'addTask', title, project: textOrNull(raw.project), when: textOrNull(raw.when), chosen };
    }
    case 'giftIdea': {
      const [person, idea] = [text(raw.person), text(raw.idea)];
      if (!person || !idea) break;
      return { id, kind: 'giftIdea', person, idea, chosen };
    }
    case 'completeTask': {
      const task = text(raw.task);
      if (!task) break;
      return { id, kind: 'completeTask', task, chosen };
    }
    case 'moveTask': {
      const [task, when] = [text(raw.task), text(raw.when)];
      if (!task || !when) break;
      return { id, kind: 'moveTask', task, when, chosen };
    }
    case 'logUnit': {
      const task = text(raw.task);
      if (!task) break;
      const amount = Math.round(positive(raw.amount) ?? 1);
      return { id, kind: 'logUnit', task, amount: Math.min(Math.max(amount, 1), SIRI_MAX_UNITS), chosen };
    }
    case 'cookStep':
      if (raw.move !== 'next' && raw.move !== 'back' && raw.move !== 'repeat') break;
      return { id, kind: 'cookStep', move: raw.move };
    case 'cookAmount': {
      const ingredient = text(raw.ingredient);
      if (!ingredient) break;
      return { id, kind: 'cookAmount', ingredient };
    }
    case 'logSet':
      return { id, kind: 'logSet', reps: positive(raw.reps), weight: positive(raw.weight) };
    case 'gotGrocery': {
      const item = text(raw.item);
      if (!item) break;
      return { id, kind: 'gotGrocery', item, chosen };
    }
    case 'capture': {
      const queue = CAPTURES.find(q => q === raw.queue);
      if (!queue) break;
      return { id, kind: 'capture', queue };
    }
  }
  return { id, kind: 'unknown' };
}

/** What `takeSiriRequests` handed over. Only a record with no id is left out, since nothing could be answered. */
export function parseSiriRequests(json: string): SiriRequest[] {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const out: SiriRequest[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const id = text((entry as { id?: unknown }).id);
    if (id) out.push(parseOne(entry as Record<string, unknown>, id));
  }
  return out;
}
