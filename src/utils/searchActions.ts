import { format } from 'date-fns/format';
import { isSameDay } from 'date-fns/isSameDay';
import type { GroceryItem, GroceryListEntry, MedicationLog, MoodLevel, SymptomSeverity } from '../types';
import {
  formatDose,
  isCountedUnit,
  medicationKey,
  medicationVocabulary,
  repeatDose,
  type MedicationDose,
} from './medicationLog';
import { defaultUsualDose, limitStatus, prefsFor, type MedicationSettingsMap } from './medicationSettings';
import { readDoseWords } from './quickDose';
import { clockTimeToken } from './clockTime';
import { MOOD_LEVELS, severityForRating, symptomKey } from './moodLog';
import { isPinnedSymptom } from './pinnedSymptoms';
import { matchSymptoms, parseSymptomPhrase } from './symptomQuickLog';
import { describeWater, WATER_STEP_FL_OZ, WATER_STEP_ML, waterToMl, type WaterUnit } from './waterLog';
import { groceryNameKey, parseGroceryInput } from './groceryParse';
import { catalogItemForKey } from './groceryPlural';
import { entryFor } from './groceryLists';

/**
 * Things the search field can *do*, not just find: "take aleve" offers to
 * record a dose, "drank water" a glass of water, "feeling tired" a Tired entry
 * (or the mood log with Tired checked), "buy milk" milk on the grocery list,
 * "out of milk" a pantry answer for milk.
 *
 * An action is only ever an offer. Nothing here writes anything; a row is
 * shown, and a tap on it goes through the same path the feature's own screen
 * uses (`searchActionRun.ts`), so a dose is still checked against its limit
 * and a grocery add still matches the catalog.
 *
 * Present tense is fine here where quick add refuses it (`quickDose.ts`): in
 * quick add "take ibuprofen" is a task to write, and recording a dose instead
 * would be the app guessing. In search nothing is written until the row is
 * tapped, so the verb only has to say which thing is meant.
 *
 * Each kind is offered only while its screen is (the caller passes null for a
 * kind whose screen the side menu has hidden), the rule `useElsewhereSearch`
 * keeps for its results too.
 */

/** The most action rows the card shows. They lead the card and spend its budget. */
export const QUICK_ACTION_LIMIT = 3;

/**
 * A medication name typed with no verb has to be at least this long before a
 * dose is offered, so "ad" doesn't put a dose row over every search that
 * starts with those letters. With a verb the person has already said what
 * they mean.
 */
const BARE_NAME_MIN_LENGTH = 3;

/** The most glasses one row offers to log; past it the number is a typo. */
export const MAX_GLASSES = 10;

/** The most steps a dose row's stepper goes to; past it the number is a typo. */
export const MAX_DOSE_STEPS = 10;

export interface DoseAction {
  kind: 'dose';
  /** Stable across keystrokes for one thing, for keying the row. */
  key: string;
  /** The query opened with a verb, so Return may run it. */
  explicit: boolean;
  /** What a tap records. */
  dose: MedicationDose & { asNeeded: true };
}

export interface WaterAction {
  kind: 'water';
  key: string;
  explicit: boolean;
  glasses: number;
  /** What a tap adds to today's water, in ml. */
  ml: number;
}

export interface MoodAction {
  kind: 'mood';
  key: string;
  explicit: boolean;
  /** A mood the words named, using the scale's own labels. */
  mood: MoodLevel | null;
  /** A symptom the words named, spelled as the log already spells it. */
  symptom: string | null;
}

export interface SymptomAction {
  kind: 'symptom';
  key: string;
  /** The query opened with "log"/"record", so Return may run it. */
  explicit: boolean;
  /** The symptom, spelled as the log already spells it. */
  symptom: string;
  /** The severity the line stated, or null when it didn't: a pill has to be tapped. */
  severity: SymptomSeverity | null;
  /**
   * A 1 to 10 rating the line stated ("log headache 6"), only for a symptom
   * rated on the check-in's slider. `severity` is then the level it falls in.
   */
  rating?: number | null;
  /** When it happened, if the line said; null is now. */
  at: Date | null;
}

export interface GroceryAction {
  kind: 'grocery';
  key: string;
  explicit: boolean;
  /** The text handed to `addByName`, quantity and all. */
  raw: string;
  name: string;
  quantity: string | null;
  listId: string | null;
  listName: string;
  /** Nothing in the catalog matches, so a tap adds a new item. */
  isNew: boolean;
  /** Already on that list ('list') or already checked off in it ('cart'). */
  onList: 'list' | 'cart' | null;
}

/** What a pantry row can say about an item: the two the line can name. */
export type PantryAnswer = 'out' | 'low';

export interface PantryAction {
  kind: 'pantry';
  key: string;
  explicit: boolean;
  itemId: string;
  /** The catalog item's own spelling. */
  name: string;
  /** What the line said ("out of" is out, "low on" is low); the pills can change it. */
  answer: PantryAnswer;
}

export type SearchAction = DoseAction | WaterAction | MoodAction | SymptomAction | GroceryAction | PantryAction;

/** What each kind needs to match against, or null while its screen is hidden. */
export interface SearchActionSources {
  medications?: {
    logs: readonly MedicationLog[];
    archived: readonly string[];
    registered?: readonly string[];
    /** Each medication's usual amount, which a first dose starts from (`repeatDose`). */
    settings: MedicationSettingsMap;
  } | null;
  water?: { unit: WaterUnit } | null;
  mood?: { symptoms: readonly string[]; /** Symptoms rated 0 to 10 on the check-in's slider; only these take "headache 6". */ pinned?: readonly string[] } | null;
  groceries?: {
    items: readonly GroceryItem[];
    listEntries: readonly GroceryListEntry[];
    /** The list an add goes to, named explicitly (null is the home list). */
    listId: string | null;
    listName: string;
  } | null;
}

export interface SearchActionsOutcome {
  actions: SearchAction[];
  /**
   * The action Return runs: the only one offered, when the query asked for it
   * in words ("take aleve", "buy milk") and it can be run. Null otherwise, and
   * Return goes where it always did.
   */
  onSubmit: SearchAction | null;
}

const NONE: SearchActionsOutcome = { actions: [], onSubmit: null };

/** Trailing punctuation a query typed as a sentence ends on. */
function clean(query: string): string {
  return query.trim().replace(/[.!?]+$/, '').replace(/\s+/g, ' ');
}

// ==== doses ====

const DOSE_VERB_RE = /^(?:take|took|taking|log|record)\b\s*/i;

/**
 * Dose actions, best match first. The name typed is matched against the start
 * of a medication's name, or the start of one of its words ("take d" finds
 * Vitamin D). An exact name comes first, then a match on the whole name's
 * start, then on a later word; within each, the vocabulary's own
 * most-used-first order. Only medications already in the log are offered: a
 * name the log has never seen is far more likely to be a task title than a
 * new medicine.
 *
 * A stated amount ("take aleve 440mg") is what gets recorded. Without one,
 * the last dose recorded for that medication is repeated, which is what the
 * Medications screen's quick button does too.
 */
// A query changes on every keystroke and the logs almost never do, so what is
// read off them is kept per logs array (the store replaces it on any write).
// Rebuilding the vocabulary and sorting the whole log once per matching
// medication, for each keystroke, is what made dose rows slow to appear.
interface DoseIndex {
  /** The most recent log of each medication, by `medicationKey`. */
  latest: Map<string, MedicationLog>;
  /** Every log of each medication, by `medicationKey`, so a row's limit status reads only its own doses. */
  byKey: Map<string, MedicationLog[]>;
  vocabulary?: { archived: readonly string[]; registered: readonly string[]; names: string[] };
}
const doseIndexes = new WeakMap<readonly MedicationLog[], DoseIndex>();

function doseIndexFor(logs: readonly MedicationLog[]): DoseIndex {
  let index = doseIndexes.get(logs);
  if (!index) {
    const latest = new Map<string, MedicationLog>();
    const byKey = new Map<string, MedicationLog[]>();
    for (const log of logs) {
      const key = medicationKey(log.name);
      const seen = latest.get(key);
      if (!seen || log.takenAt.localeCompare(seen.takenAt) > 0) latest.set(key, log);
      const own = byKey.get(key);
      if (own) own.push(log);
      else byKey.set(key, [log]);
    }
    index = { latest, byKey };
    doseIndexes.set(logs, index);
  }
  return index;
}

function cachedMedicationVocabulary(
  logs: readonly MedicationLog[],
  archived: readonly string[],
  registered: readonly string[],
): string[] {
  const index = doseIndexFor(logs);
  const held = index.vocabulary;
  if (held && held.archived === archived && held.registered === registered) return held.names;
  const names = medicationVocabulary(logs, archived, registered);
  index.vocabulary = { archived, registered, names };
  return names;
}

function doseActions(
  query: string,
  logs: readonly MedicationLog[],
  archived: readonly string[],
  registered: readonly string[],
  settings: MedicationSettingsMap,
): DoseAction[] {
  const explicit = DOSE_VERB_RE.test(query);
  const { typed, amount, unit } = readDoseWords(query.replace(DOSE_VERB_RE, ''));
  const key = medicationKey(typed);
  if (!key) return [];
  if (!explicit && key.length < BARE_NAME_MIN_LENGTH) return [];

  const tiers: string[][] = [[], [], []];
  for (const name of cachedMedicationVocabulary(logs, archived, registered)) {
    const nameKey = medicationKey(name);
    if (nameKey === key) tiers[0].push(name);
    else if (nameKey.startsWith(key)) tiers[1].push(name);
    else if (nameKey.split(/\s+/).some(word => word.startsWith(key))) tiers[2].push(name);
  }

  return tiers.flat().map((name): DoseAction => {
    // `repeatDose`'s answer, read from the index once there is a dose. Before the first one the
    // usual amount stands in, the same as the Medications screen's round button.
    const latest = doseIndexFor(logs).latest.get(medicationKey(name));
    const last = latest
      ? { name: latest.name.trim(), amount: latest.amount, unit: latest.unit, asNeeded: true as const }
      : repeatDose(logs, name, defaultUsualDose(prefsFor(settings, name)));
    return {
      kind: 'dose',
      key: `dose:${medicationKey(name)}`,
      explicit,
      dose: amount !== null ? { name: last.name, amount, unit, asNeeded: true } : last,
    };
  });
}

/**
 * What a dose row's stepper moves by, and where the row starts on it, or null
 * when the dose states no amount (there is nothing to step from).
 *
 * A counted unit (tablets, drops) steps by one, or by a half when the amount
 * itself is fractional. A measured one (mg, ml) has no natural step, so it
 * steps by the amount the row would record: 200 mg goes to 400, 600. The row
 * starts at the amount it would have recorded.
 */
export function doseStepper(action: DoseAction): { step: number; count: number } | null {
  const { amount, unit } = action.dose;
  if (amount === null || !unit || !(amount > 0)) return null;
  const step = isCountedUnit(unit) ? (Number.isInteger(amount) ? 1 : 0.5) : amount;
  return { step, count: Math.max(1, Math.round(amount / step)) };
}

/** The same row for `count` steps of its stepper. Clamped, and rounded past float noise. */
export function withDoseCount(action: DoseAction, count: number): DoseAction {
  const stepper = doseStepper(action);
  if (!stepper) return action;
  const n = Math.min(Math.max(MAX_DOSE_STEPS, stepper.count), Math.max(1, Math.round(count)));
  return { ...action, dose: { ...action.dose, amount: Math.round(stepper.step * n * 100) / 100 } };
}

// ==== water ====

const WATER_RE = /^(?:(drank|drink|had|log|add)\s+)?(?:(a|an|one|\d+)\s+(?:glass|glasses|cup|cups)\s+(?:of\s+)?)?water$/i;

/** One glass: one step of the food log's own water stepper, in the unit you count in. */
export function glassMl(unit: WaterUnit): number {
  return unit === 'flOz' ? waterToMl(WATER_STEP_FL_OZ, 'flOz') : WATER_STEP_ML;
}

/**
 * The same row for a different number of glasses, which is what the row's
 * stepper asks for. Clamped to what a typed query could have offered, and the
 * ml is rebuilt from the glass size already on the action rather than a unit.
 */
export function withGlasses(action: WaterAction, glasses: number): WaterAction {
  const n = Math.min(MAX_GLASSES, Math.max(1, Math.round(glasses)));
  return { ...action, glasses: n, ml: (action.ml / action.glasses) * n };
}

/**
 * "water", "drank water", "2 glasses of water". A glass is one step of the
 * food log's own stepper (250 ml, or 8 fl oz), so the search field and the
 * stepper agree on what a glass is. Only a query that ends on "water", so
 * "water the plants" stays a search.
 */
function waterAction(query: string, unit: WaterUnit): WaterAction | null {
  const match = WATER_RE.exec(query);
  if (!match) return null;
  const [, verb, count] = match;
  const glasses = count === undefined || /^(a|an|one)$/i.test(count) ? 1 : Number(count);
  if (!Number.isInteger(glasses) || glasses < 1 || glasses > MAX_GLASSES) return null;
  return {
    kind: 'water',
    key: 'water',
    explicit: verb !== undefined || count !== undefined,
    glasses,
    ml: glasses * glassMl(unit),
  };
}

// ==== mood ====

const MOOD_LOG_RE = /^(?:(log|record)\s+(?:my\s+|a\s+)?)?mood$/i;
const FEELING_RE = /^(?:i\s+am\s+|i['’]?m\s+|i\s+)?feel(?:ing)?\b\s*(.*)$/i;
const SOFTENERS_RE = /^(?:a\s+bit|a\s+little|kind\s+of|kinda|pretty|really|so|quite)\s+/i;

/** The scale's own labels, plus the one spelling of OK people type more often. */
function moodLevelFor(words: string): MoodLevel | null {
  const key = words.toLowerCase();
  if (key === 'okay') return 3;
  return MOOD_LEVELS.find(l => l.label.toLowerCase() === key)?.value ?? null;
}

/**
 * "mood", "log my mood", "feeling tired", "I'm feeling low". Opens the mood
 * log rather than writing an entry, because an entry is a mood, symptoms and
 * context together and one search line can't say all of that.
 *
 * What the words name is filled in only when it is literally something the
 * log already has: a symptom you've logged before, or one of the scale's own
 * labels ("low", "very good"). Anything else ("feeling like pizza") opens the
 * log empty. Reading "bad" as Low would be the app telling somebody how they
 * feel, which `moodLog.ts` says is the one thing it may not do.
 */
function moodAction(query: string, symptoms: readonly string[]): MoodAction | null {
  const log = MOOD_LOG_RE.exec(query);
  if (log) return { kind: 'mood', key: 'mood', explicit: log[1] !== undefined, mood: null, symptom: null };

  const feeling = FEELING_RE.exec(query);
  if (!feeling) return null;
  const words = feeling[1].replace(SOFTENERS_RE, '').trim();
  const mood = words ? moodLevelFor(words) : null;
  const symptom = words && mood === null ? knownSymptom(words, symptoms) : null;
  return { kind: 'mood', key: 'mood', explicit: true, mood, symptom };
}

function knownSymptom(words: string, symptoms: readonly string[]): string | null {
  return symptoms.find(s => symptomKey(s) === symptomKey(words)) ?? null;
}

/**
 * A known symptom, offered as a write: "lightheaded" (or the start of it),
 * "log headache", "I got lightheaded at 3:40pm", "severe headache 20 min ago".
 * One tap records an entry with that symptom and no mood level, which the log
 * allows ("my knee hurts" is a complete entry). Severity is never assumed:
 * the row isn't runnable until the line states one or a severity pill is
 * tapped, so an entry never records a severity nobody chose. Mood scores
 * skip an entry with no mood rather than reading it as a middling day (`docs/arch/mood-log.md`).
 *
 * Only a symptom the log already has (`symptomKey`): a new name belongs in
 * the sheet, where the vocabulary is built on purpose. Typed with no lead
 * ("light") it takes `BARE_NAME_MIN_LENGTH` letters, like a dose; Return runs
 * only a "log"/"record" line that names the symptom in full.
 */
function symptomActions(query: string, symptoms: readonly string[], pinned: readonly string[] = []): SymptomAction[] {
  const phrase = parseSymptomPhrase(query);
  const led = phrase.verb || phrase.sentence;
  // "headache 6" is a rating only for a symptom that takes one, and never
  // when the number is part of a name the log already has ("Vitamin 3 rash").
  if (phrase.rating !== null && phrase.severity === null && matchSymptoms(phrase.words, symptoms).length === 0) {
    const rated = matchSymptoms(phrase.wordsWithoutRating, symptoms).filter(m => isPinnedSymptom(pinned, m.name));
    if (rated.length > 0 && (led || symptomKey(phrase.wordsWithoutRating).length >= BARE_NAME_MIN_LENGTH)) {
      const rating = phrase.rating;
      return rated.map(({ name, exact }): SymptomAction => ({
        kind: 'symptom',
        key: `symptom:${symptomKey(name)}`,
        explicit: phrase.verb && exact,
        symptom: name,
        severity: severityForRating(rating),
        rating,
        at: phrase.at,
      }));
    }
  }
  if (!led && symptomKey(phrase.words).length < BARE_NAME_MIN_LENGTH) return [];
  return matchSymptoms(phrase.words, symptoms).map(({ name, exact }): SymptomAction => ({
    kind: 'symptom',
    key: `symptom:${symptomKey(name)}`,
    explicit: phrase.verb && exact,
    symptom: name,
    severity: phrase.severity,
    at: phrase.at,
  }));
}

// ==== groceries ====

const GROCERY_VERB_RE = /^(buy|add|put)\s+/i;
const LIST_SUFFIX_RE = /\s+(?:to|on)\s+(?:the\s+|my\s+)?(?:grocery\s+list|shopping\s+list|groceries|list)$/i;

/**
 * "buy milk", "add eggs to the list", "add 2 gal milk". Always needs the
 * verb: a bare "milk" already finds the catalog item as a search result.
 *
 * "buy" always offers, since buying is what the list is for. "add" and "put"
 * mean many things ("add a task", "add Sam to the project"), so they offer
 * only when the name is already in your catalog or the line says "to the
 * list".
 *
 * The name is resolved the way `addByName` will resolve it (`parseGroceryInput`
 * then `catalogItemForKey`), so the row names the item a tap will actually
 * add, and says so when it's already on that list rather than offering an add
 * that would do nothing.
 */
function groceryAction(
  query: string,
  sources: NonNullable<SearchActionSources['groceries']>,
): GroceryAction | null {
  const verb = GROCERY_VERB_RE.exec(query);
  if (!verb) return null;
  let rest = query.slice(verb[0].length);
  const toList = LIST_SUFFIX_RE.test(rest);
  rest = rest.replace(LIST_SUFFIX_RE, '').trim();
  const { name, quantity } = parseGroceryInput(rest);
  const key = groceryNameKey(name) || name.trim().toLowerCase();
  if (!key) return null;
  const match = catalogItemForKey(key, sources.items);
  if (!match && !toList && verb[1].toLowerCase() !== 'buy') return null;
  const entry = match ? entryFor(sources.listEntries, match.id, sources.listId) : null;
  return {
    kind: 'grocery',
    key: `grocery:${match?.id ?? key}`,
    explicit: true,
    raw: rest,
    name: match?.name ?? name.trim(),
    quantity,
    listId: sources.listId,
    listName: sources.listName,
    isNew: !match,
    onList: entry ? (entry.checked ? 'cart' : 'list') : null,
  };
}

// ==== pantry ====

const PANTRY_SUBJECT = String.raw`(?:i['’]?m|i am|we['’]?re|we are|i['’]?ve|we['’]?ve|i|we)`;
const PANTRY_OUT_RE = new RegExp(
  String.raw`^(?:${PANTRY_SUBJECT}\s+)?(?:(?:just|all|totally)\s+)?(?:out\s+of|(?:ran|run|running)\s+out\s+of|no\s+more)\s+(?:the\s+|my\s+|our\s+|any\s+)?(.+)$`,
  'i',
);
const PANTRY_LOW_RE = new RegExp(
  String.raw`^(?:${PANTRY_SUBJECT}\s+)?(?:(?:getting|running|a\s+bit|a\s+little|pretty|really)\s+low\s+(?:on|of)|low\s+(?:on|of)|(?:almost|nearly)\s+out\s+of)\s+(?:the\s+|my\s+|our\s+)?(.+)$`,
  'i',
);

/**
 * "out of milk", "we ran out of eggs", "running low on rice", "almost out of
 * butter". Offers the two pantry answers a line can state, as pills under the
 * row (the symptom row's shape): the pill the words named is marked, and a
 * tap on either one writes it.
 *
 * Only an item already in the catalog: a name the catalog has never seen is
 * far more likely a sentence than a new thing to track, and the pantry only
 * holds what the catalog does. Matched the way `addByName` matches
 * (`catalogItemForKey`), so "out of tomatoes" finds Tomato. Needs the whole
 * name, like "buy milk", since a prefix would put a row over every search that
 * starts "out of".
 */
function pantryAction(
  query: string,
  sources: NonNullable<SearchActionSources['groceries']>,
): PantryAction | null {
  const low = PANTRY_LOW_RE.exec(query);
  const out = low ? null : PANTRY_OUT_RE.exec(query);
  const words = (low ?? out)?.[1];
  if (!words) return null;
  const match = catalogItemForKey(groceryNameKey(words), sources.items);
  if (!match) return null;
  return {
    kind: 'pantry',
    key: `pantry:${match.id}`,
    explicit: true,
    itemId: match.id,
    name: match.name,
    answer: low ? 'low' : 'out',
  };
}

// ==== all of them ====

/** Whether a row can be run at all: one saying milk is already on the list can't. */
export function isRunnable(action: SearchAction): boolean {
  if (action.kind === 'symptom') return action.severity !== null;
  return action.kind !== 'grocery' || action.onList === null;
}

/** The actions a query offers, at most `limit` of them. */
export function searchActions(
  query: string,
  sources: SearchActionSources,
  limit: number = QUICK_ACTION_LIMIT,
): SearchActionsOutcome {
  const text = clean(query);
  if (limit <= 0 || !text) return NONE;

  const found: SearchAction[] = [];
  if (sources.medications) {
    found.push(...doseActions(text, sources.medications.logs, sources.medications.archived, sources.medications.registered ?? [], sources.medications.settings));
  }
  if (sources.water) {
    const water = waterAction(text, sources.water.unit);
    if (water) found.push(water);
  }
  if (sources.mood) {
    // The write comes before the screen that opens, so the one-tap row leads.
    found.push(...symptomActions(text, sources.mood.symptoms, sources.mood.pinned));
    const mood = moodAction(text, sources.mood.symptoms);
    if (mood) found.push(mood);
  }
  if (sources.groceries) {
    const grocery = groceryAction(text, sources.groceries);
    if (grocery) found.push(grocery);
    const pantry = pantryAction(text, sources.groceries);
    if (pantry) found.push(pantry);
  }

  const actions = found.slice(0, limit);
  if (actions.length === 0) return NONE;
  // "feeling tired" offers a write and the log; Return keeps opening the log,
  // as it did before the write was offered, because that writes nothing.
  const pairedMood = actions.length === 2 && actions[0].kind === 'symptom' && actions[1].kind === 'mood'
    ? actions[1]
    : null;
  const only = actions.length === 1 ? actions[0] : pairedMood;
  return { actions, onSubmit: only && only.explicit && isRunnable(only) ? only : null };
}

// ==== what a row says ====

export interface ActionDescription {
  title: string;
  /** The parts of the line under the title, in order. */
  meta: string[];
  /** The last meta part is a caution (a dose the limit you set says is too soon). */
  warn: boolean;
  /** An Ionicons name. */
  icon: string;
}

/** What describing a row needs to read, beyond the action itself. */
export interface DescribeContext {
  medicationLogs: readonly MedicationLog[];
  medicationSettings: MedicationSettingsMap;
  waterUnit: WaterUnit;
  /** Water already logged today, in ml. */
  waterTodayMl: number;
  /** Today's water target in ml, or undefined when none is set. */
  waterTargetMl: number | undefined;
  now: Date;
  /** The person's 12/24-hour choice, for the times a row says. */
  use24HourTime: boolean;
}

function clockOrDate(at: Date, now: Date, use24Hour: boolean): string {
  const clock = clockTimeToken(use24Hour);
  return isSameDay(at, now) ? format(at, clock) : format(at, `MMM d, ${clock}`);
}

/**
 * A dose row: the dose a tap records, then when the limit you set allows the
 * next one if that's not yet, else when it was last taken. The limit is said up
 * front rather than only in the confirm a tap raises, since it is the thing most
 * worth knowing before reaching for the row.
 */
function describeDose(action: DoseAction, ctx: DescribeContext): ActionDescription {
  const { name } = action.dose;
  // `limitStatus` filters, parses and sorts whatever it is given, so it gets
  // this medication's doses rather than the whole log on every keystroke.
  const own = doseIndexFor(ctx.medicationLogs).byKey.get(medicationKey(name)) ?? [];
  const status = limitStatus(own, name, prefsFor(ctx.medicationSettings, name).limit, ctx.now);
  const meta: string[] = [];
  const amount = formatDose(action.dose);
  if (amount) meta.push(amount);
  if (status.nextOkAt) {
    meta.push(`Within your limit at ${clockOrDate(status.nextOkAt, ctx.now, ctx.use24HourTime)}`);
  } else if (status.lastTakenAt) {
    meta.push(`Last taken ${clockOrDate(new Date(status.lastTakenAt), ctx.now, ctx.use24HourTime)}`);
  }
  return { title: `Record a dose of ${name}`, meta, warn: status.nextOkAt !== null, icon: 'medkit-outline' };
}

function describeWaterAction(action: WaterAction, ctx: DescribeContext): ActionDescription {
  const meta = [describeWater(action.ml, ctx.waterUnit)];
  if (ctx.waterTodayMl > 0) {
    const of = ctx.waterTargetMl !== undefined && ctx.waterTargetMl > 0 ? ` of ${describeWater(ctx.waterTargetMl, ctx.waterUnit)}` : '';
    meta.push(`${describeWater(ctx.waterTodayMl, ctx.waterUnit)}${of} today so far`);
  }
  return {
    title: action.glasses === 1 ? 'Log a glass of water' : `Log ${action.glasses} glasses of water`,
    meta,
    warn: false,
    icon: 'water-outline',
  };
}

function describeMood(action: MoodAction): ActionDescription {
  const label = action.mood !== null ? MOOD_LEVELS.find(l => l.value === action.mood)?.label ?? null : null;
  const meta = action.symptom
    ? [`Opens with ${action.symptom} checked`]
    : label
      ? [`Opens with ${label} picked`]
      : ['Opens the mood log'];
  return { title: 'Log your mood', meta, warn: false, icon: 'happy-outline' };
}

function describeSymptom(action: SymptomAction, ctx: DescribeContext): ActionDescription {
  // No line under the title: the severity is the pills under the row. A time
  // the line stated goes in the title, so it isn't dropped without a word.
  const title = action.at ? `Log ${action.symptom} at ${clockOrDate(action.at, ctx.now, ctx.use24HourTime)}` : `Log ${action.symptom}`;
  return {
    title: action.rating ? `${title}, ${action.rating} of 10` : title,
    meta: [],
    warn: false,
    icon: 'pulse-outline',
  };
}

function describePantry(action: PantryAction): ActionDescription {
  // No line under the title: the pills under the row are the choice, with the
  // one the words named marked.
  const title = action.answer === 'low' ? `Mark ${action.name} as running low` : `Mark ${action.name} as out`;
  return { title, meta: [], warn: false, icon: 'basket-outline' };
}

function describeGrocery(action: GroceryAction): ActionDescription {
  const meta: string[] = [];
  if (action.quantity) meta.push(action.quantity);
  if (action.onList === 'cart') {
    return { title: `${action.name} is already in your cart`, meta: [action.listName], warn: false, icon: 'cart-outline' };
  }
  if (action.onList === 'list') {
    return { title: `${action.name} is already on ${action.listName}`, meta, warn: false, icon: 'cart-outline' };
  }
  if (action.isNew) meta.push('New to your catalog');
  return { title: `Add ${action.name} to ${action.listName}`, meta, warn: false, icon: 'cart-outline' };
}

export function describeSearchAction(action: SearchAction, ctx: DescribeContext): ActionDescription {
  switch (action.kind) {
    case 'dose': return describeDose(action, ctx);
    case 'water': return describeWaterAction(action, ctx);
    case 'mood': return describeMood(action);
    case 'symptom': return describeSymptom(action, ctx);
    case 'grocery': return describeGrocery(action);
    case 'pantry': return describePantry(action);
  }
}
