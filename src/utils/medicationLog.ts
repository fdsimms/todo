import { format } from 'date-fns/format';
import { subDays } from 'date-fns/subDays';
import type { MedicationLog, Task, TaskMedicationExtra } from '../types';
import { activeChainStep, type ChainCarrier } from './chain';

/**
 * The medication log: the vocabulary, the day reads, and how often you reached
 * for something.
 *
 * The pure half — no store, no SQLite — the same split `moodLog.ts` makes from
 * `moodInsights.ts` beside it, and for the same reason: what a dose *is* and
 * what a month of doses *means* are two different questions, and the second is
 * where the arithmetic that can lie lives.
 *
 * ## Why this exists at all, given a tablet is already a repeating task
 *
 * `docs/arch/mood-log.md` settled the medication question once by answering it
 * without a medication feature: a tablet, a supplement, a stretch or a walk is
 * already a repeating task, `taskMoodContrasts` reads "how do the days I take
 * it compare" straight off that, and a tracker asking you to log the tablets
 * again next to the task reminding you to take them is asking for the same
 * fact twice. **That is still right for anything on a schedule, and this file
 * does not reopen it.** The scheduled case still rides the task;
 * `Task.medicationName` writes the dose from the completion rather than asking
 * for it a second time.
 *
 * Two things that argument doesn't reach, which are the whole of what this is:
 *
 * - **An as-needed dose has no task to complete.** Nobody schedules "take an
 *   ibuprofen if the headache gets bad", so nothing records it — and how often
 *   you reached for it is itself the number worth having. A one-off task
 *   can't stand in: `contrastsFor` needs `MIN_CONTRAST_DAYS` a side, so a task
 *   completed once is excluded by construction.
 * - **A completion carries no amount.** Ticking records that you did it, not
 *   that it was 20mg rather than 10.
 *
 * ## What this file deliberately will not compute
 *
 * There is no medication-against-symptom contrast here, and adding one is not
 * a small extension. For an as-needed medicine the comparison is **structurally
 * backwards**: you take the painkiller *because* your head hurts, so "the
 * symptom was worse on the days you took it" is a restatement of why you took
 * it, not a finding about whether it works. `symptomFoodContrasts` survives
 * that objection because eating bread is not caused by the headache; reaching
 * for the ibuprofen is. A card drawn on that arithmetic would read as evidence
 * against the medicine on exactly the days it was needed most, which is the
 * one wrong answer this must never give.
 *
 * The scheduled case has the same problem from the other end — adherence and
 * how you felt move together for reasons that run both ways — and it already
 * has `taskMoodContrasts`, with all of `moodInsights.ts`'s gates on it.
 *
 * So what is here is tallies and one frequency comparison, and the line
 * between them is the one `docs/arch/mood-log.md` already draws for the
 * symptom page: **counting one thing has no minimum, comparing two does.**
 */

/**
 * The units a dose can be stated in, with the plural where the unit is a thing
 * you can count rather than a measure.
 *
 * `plural: null` means the unit never inflects — "20 mg", not "20 mgs". Kept
 * as data rather than as a rule in `formatDose` because the exceptions are the
 * majority here and a general pluralizer would get every one of them wrong.
 */
export const DOSE_UNITS: readonly { value: string; plural: string | null }[] = [
  { value: 'mg', plural: null },
  { value: 'mcg', plural: null },
  { value: 'g', plural: null },
  { value: 'ml', plural: null },
  { value: 'tablet', plural: 'tablets' },
  { value: 'capsule', plural: 'capsules' },
  { value: 'drop', plural: 'drops' },
  { value: 'puff', plural: 'puffs' },
  { value: 'spray', plural: 'sprays' },
  { value: 'unit', plural: 'units' },
];

/** Spellings of a dose unit, each mapped to the `DOSE_UNITS` value it means. */
export const DOSE_UNIT_WORDS: Record<string, string> = {
  mg: 'mg', milligram: 'mg', milligrams: 'mg',
  mcg: 'mcg', 'µg': 'mcg', ug: 'mcg', microgram: 'mcg', micrograms: 'mcg',
  g: 'g', gram: 'g', grams: 'g',
  ml: 'ml', milliliter: 'ml', milliliters: 'ml',
  tablet: 'tablet', tablets: 'tablet', tab: 'tablet', tabs: 'tablet', pill: 'tablet', pills: 'tablet',
  capsule: 'capsule', capsules: 'capsule', cap: 'capsule', caps: 'capsule',
  drop: 'drop', drops: 'drop',
  puff: 'puff', puffs: 'puff',
  spray: 'spray', sprays: 'spray',
  unit: 'unit', units: 'unit',
};

/**
 * A stored or typed unit as the `DOSE_UNITS` value it means ("sprays" and
 * "Spray" are "spray"), so the unit menu can show it as selected. A unit the
 * list doesn't know (an "IU" written through the MCP) comes back trimmed and
 * otherwise untouched, never dropped.
 */
export function normalizeDoseUnit(unit: string | null | undefined): string | null {
  const trimmed = unit?.trim();
  if (!trimmed) return null;
  return DOSE_UNIT_WORDS[trimmed.toLowerCase()] ?? trimmed;
}

/**
 * Both windows of a frequency comparison have to carry this many doses between
 * them before one is offered.
 *
 * A tally of one dose is a fact and gets shown; "one dose last fortnight
 * against two this one" is a doubling, and reporting it as one would be the
 * `MIN_PAIRED_DAYS` mistake in a different coat — a comparison that lands on
 * something eye-catching because the numbers behind it are too small to say
 * anything.
 */
export const MIN_TREND_DOSES = 4;

/** What a completion records: a medication and, where one was stated, its dose. */
export interface MedicationDose {
  name: string;
  amount: number | null;
  unit: string | null;
}

/** The fields `medicationFor` reads off a task, beside its chain. */
export type MedicationSource = ChainCarrier &
  Pick<Task, 'medicationName' | 'medicationAmount' | 'medicationUnit'>;

/**
 * What completing this task records, or null when it records nothing.
 *
 * The active chain step wins over the task, the third field on the pattern
 * `estimatedMinutesFor` and `deliverableKindFor` already follow and for the
 * identical reason: the task-level fields ride `...effective` onto every
 * successor, so without this a "morning pills / evening pills" chain logged
 * the morning dose again in the evening.
 *
 * **The triple is resolved as a set, never field by field**, which is the one
 * thing here worth not re-deriving. A step naming a medication supplies the
 * whole answer, including a null amount. Per-field fallback would let a step
 * that names only "Sertraline" inherit the task's "25 mcg" and record a dose
 * of one medicine at another's strength — a number nobody entered, attached to
 * a name somebody did, in the log that exists to be accurate.
 */
export function medicationFor(task: MedicationSource): MedicationDose | null {
  const step = activeChainStep(task);
  const stepName = step?.medicationName?.trim();
  if (stepName) {
    return {
      name: stepName,
      amount: step?.medicationAmount ?? null,
      unit: normalizeDoseUnit(step?.medicationUnit),
    };
  }
  const name = task.medicationName?.trim();
  if (!name) return null;
  return {
    name,
    amount: task.medicationAmount ?? null,
    unit: normalizeDoseUnit(task.medicationUnit),
  };
}

/** How many further medicines one task may record beside its main one. */
export const MAX_MEDICATION_EXTRAS = 4;

/** A stored extras list read back: well-formed entries only, each as a set. */
export function parseMedicationExtras(raw: unknown): TaskMedicationExtra[] {
  let list: unknown = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  const out: TaskMedicationExtra[] = [];
  for (const item of list) {
    if (out.length >= MAX_MEDICATION_EXTRAS) break;
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const name = typeof r.name === 'string' ? r.name.trim() : '';
    if (!name) continue;
    // A dose is an amount and a unit together or neither, the same set-or-
    // nothing rule `medicationFor` resolves by.
    const amount = typeof r.amount === 'number' && Number.isFinite(r.amount) && r.amount > 0 ? r.amount : null;
    const unit = typeof r.unit === 'string' ? normalizeDoseUnit(r.unit) : null;
    const paired = amount !== null && unit !== null;
    out.push({ name, amount: paired ? amount : null, unit: paired ? unit : null });
  }
  return out;
}

/**
 * Every dose completing this task records: the main one (`medicationFor`) and
 * the extras beside it.
 *
 * **Extras are task-level and never come from a chain step**, so a step that
 * names its own medicine still records only that one. And a task with no main
 * medicine records none, whatever its extras say: the name is the switch.
 * Two entries naming one medicine are one dose, not two, so a task can't write
 * the same medicine twice from a slip in the editor.
 */
export function medicationsFor(task: MedicationSource & { medicationExtras?: TaskMedicationExtra[] }): MedicationDose[] {
  const main = medicationFor(task);
  if (!main) return [];
  const out: MedicationDose[] = [main];
  const seen = new Set([medicationKey(main.name)]);
  // A chain step that has its own medicine is recording that, not the task's
  // pair, so the task's extras don't belong beside it.
  const stepOwn = activeChainStep(task)?.medicationName?.trim();
  if (stepOwn) return out;
  for (const extra of task.medicationExtras ?? []) {
    const key = medicationKey(extra.name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ name: extra.name.trim(), amount: extra.amount ?? null, unit: extra.unit ?? null });
  }
  return out;
}

/**
 * Whether a task can be handed a medication to record on completion: an open,
 * top-level, repeating task that doesn't already record one. Repeating because a
 * scheduled dose recurs, and "doesn't already record one" because attaching
 * would silently replace the medication it has (set that from the task's own
 * editor instead).
 */
export function canCarryMedication(
  task: Pick<Task, 'completed' | 'archived' | 'parentId' | 'recurrenceType' | 'medicationName'>,
): boolean {
  return !task.completed
    && !task.archived
    && !task.parentId
    && task.recurrenceType !== 'none'
    && !task.medicationName?.trim();
}

/**
 * The key two spellings of one medication agree on.
 *
 * Case and surrounding space only — the same refusal `symptomKey` makes, for a
 * harder version of the same reason. Folding two spellings of a symptom
 * together blurs a chart; folding "Ibuprofen 200" into "Ibuprofen 400"
 * misstates a dose, in a record somebody may be reading back to a doctor. The
 * app has no business deciding two medicines are the same medicine.
 */
export function medicationKey(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Every medication you have logged or added by name, most-used first, then
 * alphabetical.
 *
 * A medication is named in either of two ways: by having been taken (a dose
 * carries the name), or by being added to the list before any dose
 * (`registered`, stored as `REGISTERED_MEDICATIONS_SETTING_KEY`). Taking the
 * union is what lets a medication exist with no doses, and what keeps it
 * listed after its last dose is deleted. A medication that was only ever taken
 * still needs no registration, so nothing had to be migrated.
 */
export function medicationVocabulary(
  logs: readonly MedicationLog[],
  archived: readonly string[] = [],
  registered: readonly string[] = [],
): string[] {
  const counts = new Map<string, { name: string; count: number }>();
  for (const log of logs) {
    const key = medicationKey(log.name);
    // An archived medication is one you said you no longer take, so it stops
    // being offered as a pill. Its doses stay in the log and the export.
    if (!key || archived.includes(key)) continue;
    const seen = counts.get(key);
    if (seen) seen.count++;
    else counts.set(key, { name: log.name.trim(), count: 1 });
  }
  for (const name of registered) {
    const key = medicationKey(name);
    if (!key || archived.includes(key) || counts.has(key)) continue;
    counts.set(key, { name: name.trim(), count: 0 });
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .map(e => e.name);
}

/** The settings key the archived list is stored under (synced, see `SYNCED_SETTING_KEYS`). */
export const ARCHIVED_MEDICATIONS_SETTING_KEY = 'medication_archived';

/**
 * Read the stored archived list back, tolerating anything that isn't one.
 *
 * Stored as medication keys rather than a flag on a dose: a medication has no
 * row of its own (see `medicationVocabulary`), so the only thing that can be
 * archived is the name. Archiving hides it from the "what you take" tally and
 * the suggestions and deletes nothing; a new dose of it brings it back
 * (`useMedicationStore.addLog`), so a scheduled task still ticking away can't
 * leave a medicine archived while it is being recorded.
 */
export function parseArchivedMedications(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((k): k is string => typeof k === 'string' && k !== ''))];
  } catch {
    return [];
  }
}

/** The settings key the added-by-name list is stored under (synced, see `SYNCED_SETTING_KEYS`). */
export const REGISTERED_MEDICATIONS_SETTING_KEY = 'medication_registered';

/**
 * Read the stored added-by-name list back, tolerating anything that isn't one.
 *
 * Names rather than keys, unlike the archived list, because a medication with no
 * doses has no logged spelling to show: the name typed when it was added is the
 * only one there is. One entry per `medicationKey`, first spelling kept.
 */
export function parseRegisteredMedications(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const entry of parsed) {
      if (typeof entry !== 'string') continue;
      const name = entry.trim();
      const key = medicationKey(name);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(name);
    }
    return out;
  } catch {
    return [];
  }
}

/** Every dose on one logical day, oldest first — the order a day reads in. */
export function logsOnDay(logs: readonly MedicationLog[], dayKey: string): MedicationLog[] {
  return logs
    .filter(l => l.dayKey === dayKey)
    .sort((a, b) => a.takenAt.localeCompare(b.takenAt));
}

/** How many doses of one medication were taken on a day. */
export function dosesOnDay(
  logs: readonly MedicationLog[],
  dayKey: string,
  key: string,
): number {
  return logs.filter(l => l.dayKey === dayKey && medicationKey(l.name) === key).length;
}

/** Whether a medication was taken at all on a day. */
export function hasDoseOnDay(
  logs: readonly MedicationLog[],
  dayKey: string,
  key: string,
): boolean {
  return logs.some(l => l.dayKey === dayKey && medicationKey(l.name) === key);
}

/** A unit as it reads beside an amount: "tablet" for 1, "tablets" for 2, "mg" always. */
export function doseUnitLabel(amount: number, unit: string): string {
  const spec = DOSE_UNITS.find(u => u.value === unit);
  return amount !== 1 && spec?.plural ? spec.plural : unit;
}

/**
 * The dose as a phrase — "20 mg", "2 tablets" — or null when none was stated.
 *
 * Null rather than an empty string so a caller has to decide what a dose with
 * no amount looks like in its own row, instead of concatenating a blank into
 * the middle of a sentence.
 */
export function formatDose(log: Pick<MedicationLog, 'amount' | 'unit' | 'strength'>): string | null {
  if (log.amount === null || !log.unit) return null;
  const unit = doseUnitLabel(log.amount, log.unit);
  const total = doseTotal(log);
  return total ? `${log.amount} ${unit} (${total.amount} ${total.unit})` : `${log.amount} ${unit}`;
}

/** The units a dose is counted in rather than measured: the ones with a plural, other than 'unit'. */
export function isCountedUnit(unit: string | null | undefined): boolean {
  if (!unit || unit === 'unit') return false;
  return DOSE_UNITS.some(u => u.value === unit && u.plural !== null);
}

/** The units a strength can be stated in: the measured ones. */
export const STRENGTH_UNITS: readonly string[] = DOSE_UNITS
  .filter(u => u.plural === null)
  .map(u => u.value);

/** Two decimals is finer than any strength a label prints and hides float noise. */
export function roundTotal(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * How much a dose came to in the strength's own unit ("1 capsule" of a 125 mcg
 * capsule is 125 mcg), or null when the dose has no stamped strength or isn't
 * counted. Never guessed: a dose with no stamped strength has none to multiply.
 */
export function doseTotal(
  log: Pick<MedicationLog, 'amount' | 'unit' | 'strength'>,
): { amount: number; unit: string } | null {
  if (log.amount === null || !isCountedUnit(log.unit) || !log.strength) return null;
  if (!(log.strength.amount > 0) || !(log.amount > 0)) return null;
  return { amount: roundTotal(log.amount * log.strength.amount), unit: log.strength.unit };
}

/**
 * What a dose contributes to a total in `unit`: its own amount when it was
 * recorded in that unit, its `doseTotal` when the stamped strength is in that
 * unit, and null otherwise (unmeasured, never converted by any other route).
 */
export function amountInUnit(
  log: Pick<MedicationLog, 'amount' | 'unit' | 'strength'>,
  unit: string,
): number | null {
  if (log.unit === unit) return log.amount !== null && log.amount > 0 ? log.amount : null;
  const total = doseTotal(log);
  return total && total.unit === unit ? total.amount : null;
}

/**
 * "400 mg as needed", "400 mg", "as needed", or null for a scheduled dose with
 * no amount. An as-needed dose says so, since that is the difference between a
 * dose that was due and a dose somebody decided to take.
 */
export function describeDose(
  log: Pick<MedicationLog, 'amount' | 'unit' | 'strength' | 'asNeeded'>,
): string | null {
  return [formatDose(log), log.asNeeded ? 'as needed' : null].filter(Boolean).join(' ') || null;
}

/** A dose in one line: its medication, then `describeDose`. */
export function medicationLogSummary(log: MedicationLog): string {
  return [log.name.trim(), describeDose(log)].filter(Boolean).join(' ');
}

/**
 * Whether a medication is one taken as needed.
 *
 * True when *any* dose of it said so, which deliberately errs toward as-needed
 * for a medication logged both ways. That is the safe direction: the reads
 * this gates are the ones that would be drawn backwards for a medicine taken
 * in response to a symptom (see this file's header), so a medication the app
 * is unsure about should be treated as the one where it keeps quiet.
 */
export function isAsNeededMedication(
  logs: readonly MedicationLog[],
  key: string,
): boolean {
  return logs.some(l => medicationKey(l.name) === key && l.asNeeded);
}

/**
 * The part of a medication's settings the tallies read. Structural so this
 * module need not import `medicationSettings.ts`, which imports it.
 */
export type MedicationTallyPrefs = Record<string, {
  asNeeded?: boolean | null;
  usualDoses?: { amount: number; unit: string }[];
}>;

/** What one medication's history adds up to. Counting only — no comparisons. */
export interface MedicationStat {
  key: string;
  /** The most recent spelling, since entries arrive newest first. */
  name: string;
  doses: number;
  /** Distinct days carrying at least one dose — not the same as `doses`. */
  days: number;
  /** Null for a medication that was added by name and has no doses yet. */
  lastTakenAt: string | null;
  asNeeded: boolean;
  /** The dose phrase seen most often, or null when none was ever stated. */
  typicalDose: string | null;
}

function usualDoseText(prefs: MedicationTallyPrefs[string] | undefined): string | null {
  const first = prefs?.usualDoses?.[0];
  return first ? formatDose(first) : null;
}

/**
 * Every medication you have logged, with what it adds up to, most recent first.
 *
 * **No threshold**, the same call `symptomStats` makes and for the reason
 * `docs/arch/mood-log.md` gives: `MIN_PAIRED_DAYS` and its neighbours govern
 * comparisons between two variables, and counting one variable is not a
 * comparison. Somebody who has taken something twice is entitled to see both
 * of those days.
 */
export function medicationStats(
  logs: readonly MedicationLog[],
  registered: readonly string[] = [],
  prefs: MedicationTallyPrefs = {},
): MedicationStat[] {
  const byKey = new Map<string, MedicationLog[]>();
  for (const log of logs) {
    const key = medicationKey(log.name);
    if (!key) continue;
    const bucket = byKey.get(key);
    if (bucket) bucket.push(log);
    else byKey.set(key, [log]);
  }

  const stats: MedicationStat[] = [];
  for (const [key, entries] of byKey) {
    const sorted = [...entries].sort((a, b) => b.takenAt.localeCompare(a.takenAt));
    const doseCounts = new Map<string, number>();
    for (const entry of sorted) {
      const dose = formatDose(entry);
      if (dose) doseCounts.set(dose, (doseCounts.get(dose) ?? 0) + 1);
    }
    const typicalDose = [...doseCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
    stats.push({
      key,
      name: sorted[0].name.trim(),
      doses: sorted.length,
      days: new Set(sorted.map(e => e.dayKey)).size,
      lastTakenAt: sorted[0].takenAt,
      // What you said wins; with no answer it is read off the doses.
      asNeeded: prefs[key]?.asNeeded ?? sorted.some(e => e.asNeeded),
      typicalDose: typicalDose ?? usualDoseText(prefs[key]),
    });
  }
  // A medication added by name with no doses yet is listed after the ones with
  // a history, alphabetically, so it is findable without outranking them.
  for (const name of registered) {
    const key = medicationKey(name);
    if (!key || byKey.has(key)) continue;
    byKey.set(key, []);
    stats.push({
      key, name: name.trim(), doses: 0, days: 0, lastTakenAt: null,
      asNeeded: prefs[key]?.asNeeded ?? false, typicalDose: usualDoseText(prefs[key]),
    });
  }
  return stats.sort((a, b) => {
    if (a.lastTakenAt === null || b.lastTakenAt === null) {
      if (a.lastTakenAt === b.lastTakenAt) return a.name.localeCompare(b.name);
      return a.lastTakenAt === null ? 1 : -1;
    }
    return b.lastTakenAt.localeCompare(a.lastTakenAt);
  });
}

/**
 * A stored `YYYY-MM-DD` key back into a local-midnight Date.
 *
 * The time marker is load-bearing: `new Date('2026-09-11')` parses as UTC
 * midnight and reads as the previous day anywhere behind UTC, which would slide
 * every window by one. Same rule `dayKeyToDate` follows in `dateUtils.ts`,
 * written out here rather than imported because that module reaches the
 * settings store and this one is deliberately pure — the call `moodInsights.ts`
 * makes for the same reason.
 */
function keyToDate(key: string): Date {
  return new Date(`${key}T00:00:00`);
}

/** The `days` day keys ending on `endDayKey`, inclusive, oldest first. */
function windowKeys(endDayKey: string, days: number): string[] {
  const end = keyToDate(endDayKey);
  const keys: string[] = [];
  for (let i = days - 1; i >= 0; i--) keys.push(format(subDays(end, i), 'yyyy-MM-dd'));
  return keys;
}

/** How many doses of one medication fall in the `days` days ending on a day. */
export function doseCountInWindow(
  logs: readonly MedicationLog[],
  key: string,
  endDayKey: string,
  days: number,
): number {
  const keys = new Set(windowKeys(endDayKey, days));
  return logs.filter(l => medicationKey(l.name) === key && keys.has(l.dayKey)).length;
}

/**
 * How often you reached for something lately, against the stretch before it.
 *
 * The one comparison in this file, and the only read here that needs a gate.
 * For an as-needed medicine this is the number that actually gets asked about
 * — "nine inhaler uses this month against three last month" is the shape of
 * the question, and it is a question about the medicine's *use*, not a claim
 * about what the medicine did. That is the whole reason it is safe to draw
 * where a symptom contrast is not (see this file's header).
 */
export interface FrequencyTrend {
  /** Doses in the `days` days ending on the day asked about. */
  recent: number;
  /** Doses in the `days` days immediately before that. */
  previous: number;
  days: number;
}

/**
 * The frequency comparison, or null when it would not mean anything.
 *
 * Two refusals, both versions of "a day you didn't log is not a zero":
 *
 * - **The log has to have been running for both windows.** An app installed
 *   ten days ago has an empty earlier window for a reason that has nothing to
 *   do with the medicine, and the comparison would read as a dramatic increase
 *   every time. The test is the whole log's earliest entry rather than this
 *   medication's, because using the medicine's own first dose would put that
 *   dose inside the earlier window by construction and bias it upward.
 * - **`MIN_TREND_DOSES` between the two windows.** One against two is a
 *   doubling and says nothing.
 *
 * What it still cannot know is whether a quiet fortnight was a fortnight of
 * not needing it or a fortnight of not recording it. Nothing here can fix
 * that; it is why the copy around it says "recorded" rather than "taken".
 */
export function frequencyTrend(
  logs: readonly MedicationLog[],
  key: string,
  endDayKey: string,
  days: number,
): FrequencyTrend | null {
  if (days < 1 || logs.length === 0) return null;

  const previousEnd = format(subDays(keyToDate(endDayKey), days), 'yyyy-MM-dd');
  const earliestCovered = windowKeys(previousEnd, days)[0];
  const logStart = logs.reduce(
    (min, l) => (l.dayKey < min ? l.dayKey : min),
    logs[0].dayKey,
  );
  if (logStart > earliestCovered) return null;

  const recent = doseCountInWindow(logs, key, endDayKey, days);
  const previous = doseCountInWindow(logs, key, previousEnd, days);
  if (recent + previous < MIN_TREND_DOSES) return null;

  return { recent, previous, days };
}

/**
 * The dose a quick record repeats: the most recent one recorded for this
 * medication, marked as needed. Most recent rather than most common, so the
 * button does what the row's "last" says and a changed dose is picked up at
 * once. As needed because the quick button is offered only on as-needed rows:
 * a scheduled dose is recorded by checking off its task.
 */
export function repeatDose(
  logs: readonly MedicationLog[],
  name: string,
  usual: { amount: number; unit: string } | null = null,
): MedicationDose & { asNeeded: true } {
  const key = medicationKey(name);
  const last = logs
    .filter(l => medicationKey(l.name) === key)
    .sort((a, b) => b.takenAt.localeCompare(a.takenAt))[0];
  return {
    name: last?.name.trim() ?? name.trim(),
    // The last dose wins; the usual amount is what stands in before there is one.
    amount: last ? last.amount : usual?.amount ?? null,
    unit: last ? last.unit : usual?.unit ?? null,
    asNeeded: true,
  };
}

/** A medication started recently enough to offer marking the day as a milestone. */
export interface MilestoneOffer {
  key: string;
  name: string;
  /** The day of its first recorded dose. */
  firstDayKey: string;
}

/** How long after a first dose the milestone offer stays up. */
export const MILESTONE_OFFER_DAYS = 14;

/**
 * Medications whose first recorded dose was in the last `MILESTONE_OFFER_DAYS`
 * days, with no milestone naming them and no "not now" yet.
 *
 * The before/after mood read (`milestoneMoodContrast`) is the honest way to
 * look at a medicine's start: it compares two stretches of time rather than
 * days taken against days not, so it is not the backwards comparison this file
 * refuses. All it needs is the day, and the first dose is that day, so the
 * Medications screen offers it rather than leaving somebody to remember the
 * Mood screen has a milestone button. A milestone "names" a medication when
 * its label contains the name, which is all a person writing "Started
 * sertraline" or "sertraline 50mg" would do.
 */
export function milestoneOffers(
  logs: readonly MedicationLog[],
  milestoneLabels: readonly string[],
  dismissed: readonly string[],
  todayKey: string,
): MilestoneOffer[] {
  const first = new Map<string, { name: string; dayKey: string }>();
  for (const log of logs) {
    const key = medicationKey(log.name);
    if (!key) continue;
    const seen = first.get(key);
    if (!seen || log.dayKey < seen.dayKey) first.set(key, { name: log.name.trim(), dayKey: log.dayKey });
  }
  const cutoff = format(subDays(keyToDate(todayKey), MILESTONE_OFFER_DAYS - 1), 'yyyy-MM-dd');
  const labels = milestoneLabels.map(l => l.toLowerCase());
  const offers: MilestoneOffer[] = [];
  for (const [key, { name, dayKey }] of first) {
    if (dayKey < cutoff || dayKey > todayKey) continue;
    if (dismissed.includes(key)) continue;
    if (labels.some(l => l.includes(key))) continue;
    offers.push({ key, name, firstDayKey: dayKey });
  }
  return offers.sort((a, b) => b.firstDayKey.localeCompare(a.firstDayKey));
}

/**
 * How many of today's scheduled doses are in, for the Medications header. A
 * dose counts once per task, since one checkbox can record several medicines
 * (`medicationExtras`), and one with no task behind it isn't counted: it was
 * never due. A task still open is still due, whatever it has logged so far.
 */
export function scheduledDosesToday(
  takenToday: readonly Pick<MedicationLog, 'taskId'>[],
  dueTaskIds: readonly string[],
): { done: number; total: number } {
  const due = new Set(dueTaskIds);
  const done = new Set(takenToday.flatMap(l => (l.taskId !== null && !due.has(l.taskId) ? [l.taskId] : [])));
  return { done: done.size, total: done.size + due.size };
}

/**
 * The live task that counts a medication's supply, when a scheduled medicine
 * has one (`supply.ts`): top-level, open, not archived, carrying a supply, and
 * recording this medication. The most recently created wins when several do.
 *
 * A dose recorded by hand for a scheduled medicine (a catch-up, an extra one)
 * spends one from it, the same one a completion spends, so the count doesn't
 * drift high every time a dose goes in some other way than the checkbox.
 */
export function taskSupplyFor<T extends MedicationSource & Pick<Task,
  'id' | 'completed' | 'archived' | 'parentId' | 'supplyCount' | 'createdAt'>>(
  tasks: readonly T[],
  name: string,
): T | null {
  const key = medicationKey(name);
  if (!key) return null;
  const matches = tasks.filter(t => !t.completed && !t.archived && !t.parentId && t.supplyCount !== null
    && medicationKey(medicationFor(t)?.name ?? '') === key);
  return matches.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

/**
 * Whether a medication already has a repeating task that records it: top-level,
 * open, not archived, and recurring. What decides if the detail page offers to
 * make one, so a medication that is already scheduled isn't offered a second.
 */
export function hasScheduledTask<T extends MedicationSource & Pick<Task,
  'completed' | 'archived' | 'parentId' | 'recurrenceType'>>(
  tasks: readonly T[],
  name: string,
): boolean {
  const key = medicationKey(name);
  if (!key) return false;
  // Any dose the task records counts, extras included: "Iron + Vitamin C" is
  // the scheduled task for both.
  return tasks.some(t => !t.completed && !t.archived && !t.parentId && t.recurrenceType !== 'none'
    && medicationsFor(t).some(d => medicationKey(d.name) === key));
}
