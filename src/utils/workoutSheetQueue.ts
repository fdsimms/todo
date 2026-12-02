/**
 * The pure half of sending workouts to a sheet: which workouts are waiting,
 * and whether an address is one the app will send to. The network, the
 * keychain and the settings are `src/services/workoutSheet.ts`'s.
 */

/** The device-local setting holding the ids of workouts not yet sent, as a JSON array, oldest first. */
export const WORKOUT_SHEET_PENDING_SETTING = 'workoutSheetPending';

/** A stored list, tolerant of an empty, missing or damaged value (all read as nothing waiting). */
export function parsePending(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    const ids = list.filter((x): x is string => typeof x === 'string' && x !== '');
    return [...new Set(ids)];
  } catch {
    return [];
  }
}

/** Adds a workout to the end of the list, once: sending it again later is the same entry, not a second. */
export function withPending(pending: readonly string[], id: string): string[] {
  return pending.includes(id) ? [...pending] : [...pending, id];
}

export function withoutPending(pending: readonly string[], id: string): string[] {
  return pending.filter(x => x !== id);
}

/**
 * Why an address can't be the one Google gives a deployed script, in words
 * Settings can show, or null when it can. Only Google's own host is accepted:
 * the token goes along with every send, so a mistyped or pasted-in address
 * must not be able to carry it to a stranger's server.
 */
export function workoutSheetUrlProblem(raw: string): string | null {
  const text = raw.trim();
  if (!text) return 'Paste the web app address from Apps Script.';
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return 'That doesn’t look like an address. Copy the whole web app URL from Apps Script.';
  }
  if (url.protocol !== 'https:' || url.hostname !== 'script.google.com') {
    return 'This has to be a web app address from Apps Script, starting with https://script.google.com/.';
  }
  if (!url.pathname.endsWith('/exec')) {
    return 'The address should end in /exec. Copy the one under Deploy, Manage deployments, Web app.';
  }
  return null;
}
