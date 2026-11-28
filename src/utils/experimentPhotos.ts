/**
 * Photos on experiments (`Experiment.photos`, `Experiment.photoAngles`): a
 * hair-loss treatment or a lifting block tracked by pictures as well as by
 * ratings. See `docs/arch/mood-log.md`, "Experiment photos".
 *
 * The files live in the `experiment-photos` folder and the experiment keeps
 * their names. They never leave this device except in a backup, the journal's
 * rule: the sync server carries no files, and iCloud must not get a health
 * photo whose row it never receives. So `photos` is a device-local column
 * (`SYNC_DEVICE_LOCAL_COLUMNS`); the angles are ordinary synced settings.
 *
 * **A file is never deleted with its photo or its experiment.** Either can be
 * undone or edited back, and a row restored without its file is a loss nothing
 * repairs, so the only delete is the launch sweep, which takes a file once no
 * experiment names it.
 */
import type { Experiment, ExperimentPhoto } from '../types';
import { experimentSpan, experimentStatus } from './experiments';
import { listStoredFiles, deleteStoredFile, storedFileOnDevice, storedFileUri } from './recipePhoto';
import { isDemoModeActive } from './demoState';

export const EXPERIMENT_PHOTO_FOLDER = 'experiment-photos' as const;

/** The most photos one experiment carries. */
export const MAX_EXPERIMENT_PHOTOS = 200;
/** The most angles one experiment tracks. */
export const MAX_PHOTO_ANGLES = 6;
export const PHOTO_ANGLE_MAX_LENGTH = 24;

const angleKey = (angle: string) => angle.trim().toLowerCase();

/** Angle names cleaned for storing: trimmed, blanks dropped, one per name ignoring case, capped. */
export function cleanPhotoAngles(angles: readonly string[] | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of angles ?? []) {
    const angle = raw.trim().slice(0, PHOTO_ANGLE_MAX_LENGTH);
    const key = angleKey(angle);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(angle);
    if (out.length === MAX_PHOTO_ANGLES) break;
  }
  return out;
}

/**
 * The angles to show: the ones the experiment lists, then any a photo is filed
 * under that the list no longer has. A synced edit (another device, Claude)
 * can drop an angle whose photos are on this phone, and those photos must not
 * vanish from the page with it.
 */
export function trackedAngles(experiment: Pick<Experiment, 'photoAngles' | 'photos'>): string[] {
  return cleanPhotoAngles([...(experiment.photoAngles ?? []), ...(experiment.photos ?? []).map(p => p.angle)]);
}

/** Whether the experiment takes photos: it has an angle, or photos filed under one. */
export function tracksPhotos(experiment: Pick<Experiment, 'photoAngles' | 'photos'>): boolean {
  return trackedAngles(experiment).length > 0;
}

/**
 * Photos read off a stored column: only whole entries with a plain file name
 * survive, so a malformed cell reads as none rather than throwing.
 */
export function parseExperimentPhotos(raw: unknown): ExperimentPhoto[] {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try { value = JSON.parse(raw); } catch { return []; }
  }
  if (!Array.isArray(value)) return [];
  const out: ExperimentPhoto[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const { name, angle, takenAt, dayKey } = item as Record<string, unknown>;
    if (typeof name !== 'string' || !/^[A-Za-z0-9._-]+$/.test(name)) continue;
    if (typeof angle !== 'string' || typeof takenAt !== 'string' || typeof dayKey !== 'string') continue;
    out.push({ name, angle, takenAt, dayKey });
  }
  return out;
}

/** What goes in the column: null when there are none. */
export function serializeExperimentPhotos(photos: readonly ExperimentPhoto[] | undefined): string | null {
  return photos && photos.length > 0 ? JSON.stringify(photos) : null;
}

/** The photos for one angle, oldest first. */
export function photosForAngle(photos: readonly ExperimentPhoto[] | undefined, angle: string): ExperimentPhoto[] {
  const key = angleKey(angle);
  return (photos ?? [])
    .filter(p => angleKey(p.angle) === key)
    .sort((a, b) => a.takenAt.localeCompare(b.takenAt));
}

/**
 * Why a photo can't be added, or null. The sheet checks the same thing the
 * store does, so the two can't disagree.
 */
export function photoRefusal(experiment: Pick<Experiment, 'photoAngles' | 'photos'>, angle: string): string | null {
  if (!trackedAngles(experiment).some(a => angleKey(a) === angleKey(angle))) {
    return 'That angle isn’t one of this experiment’s. Add it in the experiment’s settings first.';
  }
  if ((experiment.photos?.length ?? 0) >= MAX_EXPERIMENT_PHOTOS) {
    return `An experiment keeps up to ${MAX_EXPERIMENT_PHOTOS} photos. Remove some to add more.`;
  }
  return null;
}

/** Every photo name any experiment still holds. */
export function experimentPhotoNamesInUse(experiments: readonly Pick<Experiment, 'photos'>[]): Set<string> {
  const names = new Set<string>();
  for (const e of experiments) for (const p of e.photos ?? []) names.add(p.name);
  return names;
}

/** The files to sweep: everything in the folder no experiment names. */
export function unreferencedExperimentPhotos(files: readonly string[], inUse: ReadonlySet<string>): string[] {
  return files.filter(name => !inUse.has(name));
}

/** The photos whose file is on this device, with the URI to draw. A restore or a lost file can leave a name behind. */
export function experimentPhotosOnDevice(photos: readonly ExperimentPhoto[]): (ExperimentPhoto & { uri: string })[] {
  return photos
    .filter(p => storedFileOnDevice(EXPERIMENT_PHOTO_FOLDER, p.name))
    .map(p => ({ ...p, uri: storedFileUri(EXPERIMENT_PHOTO_FOLDER, p.name) }));
}

/**
 * Deletes the photo files no experiment names. Launch-time only, and never in
 * demo mode: the folder is shared with the real database, and the demo's
 * experiments name none of the real photos.
 */
export function sweepExperimentPhotos(experiments: readonly Pick<Experiment, 'photos'>[]): number {
  if (isDemoModeActive()) return 0;
  const stale = unreferencedExperimentPhotos(listStoredFiles(EXPERIMENT_PHOTO_FOLDER), experimentPhotoNamesInUse(experiments));
  for (const name of stale) deleteStoredFile(EXPERIMENT_PHOTO_FOLDER, name);
  return stale.length;
}

/** The two photos the page puts side by side for one angle. */
export interface PhotoComparison {
  before: ExperimentPhoto;
  after: ExperimentPhoto;
  /** Where `before` came from: the last photo in the baseline stretch, or the first one taken during the experiment. */
  beforeIs: 'baseline' | 'first';
}

/**
 * Before and after for one angle. Before is the last photo from the baseline
 * stretch (the same number of days ending the day before the start, as every
 * other read of an experiment); when none was taken then, the first photo
 * taken during it, so a series that began on the first day still compares.
 * After is the latest photo taken during it. Null until there are two
 * different photos to compare, and for a planned or upcoming experiment.
 * `photos` are the ones to choose from, already filtered to what is on this device.
 */
export function comparePhotos(
  experiment: Pick<Experiment, 'startDate' | 'endDate'>,
  photos: readonly ExperimentPhoto[],
  angle: string,
  todayKey: string,
): PhotoComparison | null {
  const span = experimentSpan(experiment, todayKey);
  if (!span || experimentStatus(experiment, todayKey) === 'upcoming') return null;
  const series = photosForAngle(photos, angle);
  const during = series.filter(p => p.dayKey >= span.startKey && p.dayKey <= span.endKey);
  const after = during[during.length - 1];
  if (!after) return null;
  const baseline = series.filter(p => p.dayKey >= span.baselineFromKey && p.dayKey <= span.baselineToKey);
  const lastBaseline = baseline[baseline.length - 1];
  if (lastBaseline) return { before: lastBaseline, after, beforeIs: 'baseline' };
  const first = during[0];
  if (first && first.name !== after.name) return { before: first, after, beforeIs: 'first' };
  return null;
}

/** One place a check-in photo can go: an angle of an experiment that is not over. */
export interface PhotoTarget {
  experimentId: string;
  experimentLabel: string;
  angle: string;
}

/**
 * Where a photo taken with a check-in can be filed: every angle of every
 * experiment that tracks photos and has not finished. A planned or upcoming one
 * counts, since a baseline is taken before it starts.
 */
export function photoTargets(experiments: readonly Experiment[], todayKey: string): PhotoTarget[] {
  const out: PhotoTarget[] = [];
  for (const e of experiments) {
    if (experimentStatus(e, todayKey) === 'finished') continue;
    for (const angle of trackedAngles(e)) out.push({ experimentId: e.id, experimentLabel: e.label, angle });
  }
  return out;
}
