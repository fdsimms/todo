import { symptomKey } from './moodLog';

/**
 * What the person says about a symptom as a whole, as opposed to one check-in:
 * the day it started and a note on it (where it is, what sets it off, what has
 * been tried). See `docs/arch/mood-log.md`, "A symptom's start date, note and see-a-doctor-by day".
 *
 * A list rather than a field on each symptom, for the reason `pinnedSymptoms`
 * is: the vocabulary is derived from the entries and has no row of its own to
 * hold one. Matched through `symptomKey`, so "foot pain" and "Foot pain" share
 * one record here exactly as they share one page.
 */

export interface SymptomDetail {
  /** The name as typed, kept for display; matched by `symptomKey`. */
  name: string;
  /** The day it began, as a `YYYY-MM-DD` day key. Absent when the person hasn't said. */
  startedOn?: string;
  /** Free text. Absent when empty. */
  note?: string;
  /**
   * The day by which the person means to have had it looked at, as a day key.
   * A date the person set, never one the app works out: nothing here says when
   * a symptom needs a doctor.
   */
  seeDoctorBy?: string;
  /**
   * The day the person says it went away, as a day key. A symptom with one asks
   * for no tasks (`symptomTasks.ts`); its check-ins and history are untouched,
   * and logging it again does not clear this, only the person does.
   */
  resolvedOn?: string;
}

/** The part of a detail a caller can change; null clears a field, undefined leaves it. */
export interface SymptomDetailPatch {
  startedOn?: string | null;
  note?: string | null;
  seeDoctorBy?: string | null;
  resolvedOn?: string | null;
}

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** A day key that names a real calendar day, or null. */
export function cleanStartedOn(value: unknown): string | undefined {
  if (typeof value !== 'string' || !DAY_KEY.test(value)) return undefined;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const real = date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
  return real ? value : undefined;
}

function cleanNote(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

/** A record with nothing to say is not kept. */
function hasContent(detail: SymptomDetail): boolean {
  return detail.startedOn !== undefined || detail.note !== undefined || detail.seeDoctorBy !== undefined
    || detail.resolvedOn !== undefined;
}

/** A list read back from anywhere: one record per symptom, blanks and unreadable rows dropped. */
export function cleanSymptomDetails(raw: readonly unknown[]): SymptomDetail[] {
  const seen = new Set<string>();
  const out: SymptomDetail[] = [];
  for (const row of raw) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    if (typeof r.name !== 'string') continue;
    const name = r.name.trim();
    const key = symptomKey(name);
    if (!key || seen.has(key)) continue;
    const startedOn = cleanStartedOn(r.startedOn);
    const note = cleanNote(r.note);
    const seeDoctorBy = cleanStartedOn(r.seeDoctorBy);
    const resolvedOn = cleanStartedOn(r.resolvedOn);
    const detail: SymptomDetail = { name };
    if (startedOn !== undefined) detail.startedOn = startedOn;
    if (note !== undefined) detail.note = note;
    if (seeDoctorBy !== undefined) detail.seeDoctorBy = seeDoctorBy;
    if (resolvedOn !== undefined) detail.resolvedOn = resolvedOn;
    if (!hasContent(detail)) continue;
    seen.add(key);
    out.push(detail);
  }
  return out;
}

/** A stored value as a list; an unreadable one is an empty list so a bad blob never stops settings loading. */
export function parseSymptomDetails(raw: string | null | undefined): SymptomDetail[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? cleanSymptomDetails(parsed) : [];
  } catch {
    return [];
  }
}

export function symptomDetailFor(details: readonly SymptomDetail[], name: string): SymptomDetail | null {
  const key = symptomKey(name);
  return details.find(d => symptomKey(d.name) === key) ?? null;
}

/**
 * The list with one symptom's record changed. A field the patch leaves out
 * keeps its value, null clears it, and a record left with neither field is
 * removed. The first spelling stays unless the record is new.
 */
export function withSymptomDetail(
  details: readonly SymptomDetail[],
  name: string,
  patch: SymptomDetailPatch,
): SymptomDetail[] {
  const trimmed = name.trim();
  const key = symptomKey(trimmed);
  if (!key) return [...details];
  // A date that isn't a real day is refused rather than read as "clear it", so
  // a typo in a tool call can't quietly erase the start date that was there.
  if (typeof patch.startedOn === 'string' && cleanStartedOn(patch.startedOn) === undefined) {
    throw new Error('A start date has to be a real day written as YYYY-MM-DD.');
  }
  if (typeof patch.seeDoctorBy === 'string' && cleanStartedOn(patch.seeDoctorBy) === undefined) {
    throw new Error('A see-a-doctor-by date has to be a real day written as YYYY-MM-DD.');
  }
  if (typeof patch.resolvedOn === 'string' && cleanStartedOn(patch.resolvedOn) === undefined) {
    throw new Error('A resolved date has to be a real day written as YYYY-MM-DD.');
  }
  const existing = symptomDetailFor(details, trimmed);
  const next: SymptomDetail = { name: existing?.name ?? trimmed };
  const startedOn = patch.startedOn === undefined ? existing?.startedOn : cleanStartedOn(patch.startedOn);
  const note = patch.note === undefined ? existing?.note : cleanNote(patch.note);
  const seeDoctorBy = patch.seeDoctorBy === undefined ? existing?.seeDoctorBy : cleanStartedOn(patch.seeDoctorBy);
  const resolvedOn = patch.resolvedOn === undefined ? existing?.resolvedOn : cleanStartedOn(patch.resolvedOn);
  if (startedOn !== undefined) next.startedOn = startedOn;
  if (note !== undefined) next.note = note;
  if (seeDoctorBy !== undefined) next.seeDoctorBy = seeDoctorBy;
  if (resolvedOn !== undefined) next.resolvedOn = resolvedOn;
  const others = details.filter(d => symptomKey(d.name) !== key);
  return hasContent(next) ? [...others, next] : others;
}

/**
 * How far off the see-a-doctor-by day is, in whole days from today's day key:
 * negative once it has passed. Calendar days, so a DST change can't make it
 * off by one.
 */
export function daysUntilDay(todayKey: string, dayKey: string): number {
  const [ty, tm, td] = todayKey.split('-').map(Number);
  const [dy, dm, dd] = dayKey.split('-').map(Number);
  return Math.round((Date.UTC(dy, dm - 1, dd) - Date.UTC(ty, tm - 1, td)) / 86400000);
}

/** "Today", "Tomorrow", "In 5 days", "Yesterday" or "3 days ago". */
export function seeDoctorByCountdown(todayKey: string, dayKey: string): string {
  const n = daysUntilDay(todayKey, dayKey);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  return n > 0 ? `In ${n} days` : `${-n} days ago`;
}
