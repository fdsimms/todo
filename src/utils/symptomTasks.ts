import { addDays } from 'date-fns/addDays';
import { format } from 'date-fns/format';
import type { Task } from '../types';
import { dayKeyOf, dayKeyToDate } from './dateUtils';
import { generatedSourceOf, liveGeneratedTasksOfKind } from './generatedTasks';
import { symptomKey } from './moodLog';
import { cleanSymptomDetails, type SymptomDetail } from './symptomDetails';

/**
 * The tasks a symptom's details ask for — `symptomWatch`, see
 * `docs/arch/mood-log.md`, "A symptom's start date, note and see-a-doctor-by day", and
 * `docs/arch/generated-tasks.md`, "`symptomWatch`".
 *
 * Three parts, one generator, because they are one subject and one switch:
 *
 * - `doctor`: on the day the person set as "See a doctor by".
 * - `eve`: the day before it, to book the visit and gather what to say.
 * - `check`: every `SYMPTOM_CHECK_IN_EVERY_DAYS` days until that day, a task to
 *   log how it is.
 *
 * **Every date here is one the person gave.** Nothing in this file decides that
 * a symptom needs a doctor, or how long is too long to wait. That is why the
 * generator reads only the `symptomDetails` setting and never the mood log.
 *
 * **The details stay on the phone they were entered on, and the tasks don't.**
 * `symptomDetails` travels with the health record (`HEALTH_SYNC_SETTING_KEYS`),
 * so iCloud never carries it, while the rows written from it sync like any
 * task. A second phone therefore sees rows for symptoms it knows nothing about,
 * or knows an older version of. `settleSymptomDetails` says which symptoms this
 * phone has something to say on, and a row for any other is left alone.
 *
 * **The ids are derived from the details, never random**, since two devices
 * run the same pass before they sync (`spawnSeed`, `docs/arch/generated-tasks.md`):
 * `<symptomKey>#doctor`, `<symptomKey>#eve` and `<symptomKey>#check:<period>`,
 * where a period is a block of `SYMPTOM_CHECK_IN_EVERY_DAYS` calendar days
 * counted from a fixed day, so every device agrees which block today is in.
 *
 * Pure, and takes `today` rather than reading the clock, like `birthdayTasks.ts`.
 */

/** How many days apart the check-ins fall. */
export const SYMPTOM_CHECK_IN_EVERY_DAYS = 3;

/**
 * How long check-ins run after a start date when there is no doctor date to
 * end them on. Four weeks: past that a symptom someone is still logging is one
 * for them to decide about, not for a task to keep asking.
 */
export const SYMPTOM_CHECK_IN_NO_DOCTOR_DAYS = 28;

/** The link every part carries: the symptom's own page (`dundundun://symptom?key=…`). */
export function symptomLinkUrl(key: string): string {
  return `dundundun://symptom?key=${encodeURIComponent(key)}`;
}

export type SymptomTaskPart = 'doctor' | 'eve' | 'check';

export interface SymptomWant {
  sourceId: string;
  /** The symptom's `symptomKey`, which `SymptomSettling.changed` names it by. */
  key: string;
  part: SymptomTaskPart;
  /** The symptom's name as the person typed it. */
  name: string;
  title: string;
  dueDate: Date;
  notes: string | null;
  linkUrl: string | null;
  /**
   * Whether a row may be written now. A row already written stays wanted
   * either way; a part whose day has gone is simply not started late.
   */
  create: boolean;
}

/** The name in the middle of a sentence: "Foot pain" reads as "foot pain", "GERD" stays. */
export function nameInSentence(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return trimmed;
  const rest = trimmed.slice(1);
  return rest === rest.toLowerCase() ? trimmed.charAt(0).toLowerCase() + rest : trimmed;
}

/** Whole days from a fixed day to this day key; the same on every device. */
function epochDay(dayKey: string): number {
  const [y, m, d] = dayKey.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}

/** The block of check-in days this day key is in. */
export function checkInPeriod(dayKey: string): number {
  return Math.floor(epochDay(dayKey) / SYMPTOM_CHECK_IN_EVERY_DAYS);
}

function notesFor(detail: SymptomDetail): string | null {
  const lines: string[] = [];
  if (detail.startedOn) lines.push(`Started ${format(dayKeyToDate(detail.startedOn), 'MMM d, yyyy')}`);
  if (detail.note) lines.push(detail.note);
  return lines.length ? lines.join('\n') : null;
}

/**
 * Every task the details give a reason for today. `create` says which of them
 * may be written now; the rest are kept if they already exist.
 */
export function symptomWants(details: readonly SymptomDetail[], today: Date): SymptomWant[] {
  const todayKey = dayKeyOf(today);
  const out: SymptomWant[] = [];
  for (const detail of details) {
    const key = symptomKey(detail.name);
    if (!key) continue;
    // Gone away: nothing is asked, and rows already written are stale.
    if (detail.resolvedOn) continue;
    const about = nameInSentence(detail.name);
    const notes = notesFor(detail);

    if (detail.seeDoctorBy) {
      const doctorKey = detail.seeDoctorBy;
      out.push({
        sourceId: `${key}#doctor`,
        key,
        part: 'doctor',
        name: detail.name,
        title: `See a doctor about ${about}`,
        dueDate: dayKeyToDate(doctorKey),
        notes,
        linkUrl: symptomLinkUrl(key),
        create: doctorKey >= todayKey,
      });
      const eveKey = dayKeyOf(addDays(dayKeyToDate(doctorKey), -1));
      out.push({
        sourceId: `${key}#eve`,
        key,
        part: 'eve',
        name: detail.name,
        title: `Get ready to see a doctor about ${about}`,
        dueDate: dayKeyToDate(eveKey),
        notes: notes ? `${notes}\nBook the visit if it isn’t booked yet.` : 'Book the visit if it isn’t booked yet.',
        linkUrl: symptomLinkUrl(key),
        create: eveKey >= todayKey,
      });
    }

    // Check-ins run up to the doctor day (not on it, the doctor task is that
    // day's ask) or, with none set, for a fixed stretch after the start date.
    // A detail with only a note asks for none.
    const from = detail.startedOn ?? null;
    const until = detail.seeDoctorBy
      ? dayKeyOf(addDays(dayKeyToDate(detail.seeDoctorBy), -1))
      : from
        ? dayKeyOf(addDays(dayKeyToDate(from), SYMPTOM_CHECK_IN_NO_DOCTOR_DAYS))
        : null;
    if (until && todayKey <= until && (!from || todayKey >= from)) {
      out.push({
        sourceId: `${key}#check:${checkInPeriod(todayKey)}`,
        key,
        part: 'check',
        name: detail.name,
        title: `How is your ${about}?`,
        dueDate: dayKeyToDate(todayKey),
        notes: null,
        linkUrl: symptomLinkUrl(key),
        create: true,
      });
    }
  }
  return out;
}

/**
 * A symptom's details as the pass last acted on them. `older` marks a copy that
 * came over iCloud, which stopped carrying them: the phone that sent it can have
 * moved on since, so nothing is written or taken back on its word.
 */
export interface SettledSymptom {
  detail: SymptomDetail;
  older?: true;
}

/** What this phone may do about each symptom's tasks, worked out once per pass. */
export interface SymptomSettling {
  /** What to remember for the next pass (`serializeSettledSymptoms`). */
  settled: SettledSymptom[];
  /** The details tasks may be written from: all of them but an older copy. */
  current: SymptomDetail[];
  /**
   * The keys whose details changed since the last pass, a removed record
   * included. Only these have their doctor and eve rows taken back or re-dated:
   * a phone whose details stood still has no news about rows another phone may
   * have moved.
   */
  changed: ReadonlySet<string>;
}

/** The device-local settings key the settled details are kept under. */
export const SETTLED_SYMPTOMS_KEY = 'symptomTasksSettled';

function sameDetail(a: SymptomDetail, b: SymptomDetail): boolean {
  return a.startedOn === b.startedOn && a.note === b.note
    && a.seeDoctorBy === b.seeDoctorBy && a.resolvedOn === b.resolvedOn;
}

/**
 * Compare the details with what the last pass saw. `overICloud` says the stored
 * list arrived that way rather than being edited here or sent by the sync
 * server, whose copy is kept up to date by the switch that sent it.
 *
 * Before the first pass there is nothing to compare with, so everything reads
 * as changed and the pass acts on all of it.
 */
export function settleSymptomDetails(
  before: readonly SettledSymptom[],
  details: readonly SymptomDetail[],
  overICloud: boolean
): SymptomSettling {
  const seen = new Map(before.map(s => [symptomKey(s.detail.name), s]));
  const changed = new Set<string>();
  const settled = details.map((detail): SettledSymptom => {
    const key = symptomKey(detail.name);
    const last = seen.get(key);
    seen.delete(key);
    if (last && sameDetail(last.detail, detail)) return last;
    if (overICloud) return { detail, older: true };
    changed.add(key);
    return { detail };
  });
  // Whatever is left was removed: here, or by a phone that takes its own rows back.
  if (!overICloud) for (const key of seen.keys()) changed.add(key);
  return { settled, current: settled.filter(s => !s.older).map(s => s.detail), changed };
}

/** The remembered list; an unreadable one is empty, which reads as "never settled". */
export function parseSettledSymptoms(raw: string | null | undefined): SettledSymptom[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((row: { detail?: unknown; older?: unknown } | null) => {
      const [detail] = cleanSymptomDetails([row?.detail]);
      if (!detail) return [];
      return [row?.older === true ? { detail, older: true as const } : { detail }];
    });
  } catch {
    return [];
  }
}

export function serializeSettledSymptoms(settled: readonly SettledSymptom[]): string {
  return JSON.stringify(settled);
}

/** The symptom a row is about, and the check-in block it is for (null for the other parts). */
function sourceParts(sourceId: string): { key: string; period: number | null } {
  const at = sourceId.lastIndexOf('#');
  const part = sourceId.slice(at + 1);
  return {
    key: sourceId.slice(0, at),
    period: part.startsWith('check:') ? Number(part.slice('check:'.length)) : null,
  };
}

/**
 * Live rows nothing asks for any more: the date was cleared, the symptom's
 * record is gone, or a check-in's block has ended. Only a live row goes, and
 * only when its reason is gone; a part whose day merely passed is not stale.
 *
 * A missing want is only a reason on the phone that knows about the symptom. A
 * doctor or eve row goes when its details changed here, a check-in also when
 * this phone's details say they have ended, and a check-in from an earlier
 * block goes on any phone, since its own id says it is over.
 */
export function staleSymptomTasks<
  T extends Pick<Task, 'generatedKind' | 'generatedSourceId' | 'completed' | 'archived'>
>(
  tasks: readonly T[],
  wants: readonly SymptomWant[],
  settling: Pick<SymptomSettling, 'current' | 'changed'>,
  today: Date
): T[] {
  const kept = new Set(wants.map(w => w.sourceId));
  const known = new Set(settling.current.map(d => symptomKey(d.name)));
  const period = checkInPeriod(dayKeyOf(today));
  return liveGeneratedTasksOfKind(tasks, 'symptomWatch').filter(task => {
    const source = generatedSourceOf(task, 'symptomWatch');
    if (!source) return true;
    if (kept.has(source)) return false;
    const about = sourceParts(source);
    if (settling.changed.has(about.key)) return true;
    return about.period !== null && (about.period < period || known.has(about.key));
  });
}

/**
 * Whether a live doctor or eve row's day needs rewriting: only when the date
 * the person set moved. A check-in is dated by its block and never drifts.
 * Asked only about a symptom whose details changed here (`SymptomSettling.changed`),
 * or two phones holding different dates would each keep rewriting the other's.
 */
export function symptomTaskDrift(
  task: Pick<Task, 'dueDate'>,
  want: SymptomWant
): { dueDate: string } | null {
  if (want.part === 'check') return null;
  const recorded = task.dueDate ? dayKeyOf(new Date(task.dueDate)) : null;
  if (recorded === dayKeyOf(want.dueDate)) return null;
  return { dueDate: want.dueDate.toISOString() };
}
