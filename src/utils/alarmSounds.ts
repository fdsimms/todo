import type { AlarmSoundFile } from '../types';

/**
 * What an alarm rings with.
 *
 * AlarmKit plays an alert sound by file name only (`AlertSound.named`), and
 * looks for it where every notification sound is looked for: the app bundle
 * or `Library/Sounds`. Expo's assets aren't in the bundle by name, so every
 * sound the app rings with is put into `Library/Sounds` first, built-in tones
 * included, by the native `installAlarmSound`, which also converts it to
 * linear PCM and trims it under the system's 30-second limit (a longer file
 * plays the default sound instead). The three built-in tones are
 * `assets/sounds/alarm-*.wav`, made by `scripts/generate-alarm-tones.js`.
 *
 * An alarm whose sound file has gone (an imported sound deleted, a fresh
 * install) rings with the default rather than not at all: `syncAlarmToDevice`
 * asks for the file and falls back.
 */

/** The tones the app ships, in the order the picker lists them. */
export const BUILT_IN_SOUNDS = [
  { id: 'chime', label: 'Chime' },
  { id: 'beacon', label: 'Beacon' },
  { id: 'rise', label: 'Rise' },
] as const;

export type BuiltInSoundId = typeof BUILT_IN_SOUNDS[number]['id'];

/** How a sound imported from Files is named in `Alarm.sound`. */
export const CUSTOM_SOUND_PREFIX = 'custom:';

/** The longest an alarm sound is kept, in seconds (the system's limit is 30). */
export const ALARM_SOUND_MAX_SECONDS = 29;

/** The device-local setting the imported sounds are listed in. */
export const ALARM_SOUNDS_SETTING = 'alarmSounds';

/** The alert for a file that can't become an alarm sound, picked from Files or opened from another app. */
export const SOUND_IMPORT_FAILED = {
  title: 'Couldn’t import that sound',
  body: 'It may be protected, like a song bought from iTunes, or not a sound file. Try another one.',
} as const;

/** What the picker calls the system's own sound. */
export const DEFAULT_SOUND_LABEL = 'Default';

const NAME_MAX = 40;

export function isBuiltInSound(sound: string): sound is BuiltInSoundId {
  return BUILT_IN_SOUNDS.some(s => s.id === sound);
}

/** The id of an imported sound named by `sound`, or null for anything else. */
export function customSoundId(sound: string | null): string | null {
  if (!sound?.startsWith(CUSTOM_SOUND_PREFIX)) return null;
  const id = sound.slice(CUSTOM_SOUND_PREFIX.length);
  return id === '' ? null : id;
}

export function customSoundRef(id: string): string {
  return `${CUSTOM_SOUND_PREFIX}${id}`;
}

/** A sound column read back: an unknown name reads as the default. */
export function parseAlarmSound(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  if (isBuiltInSound(raw) || customSoundId(raw) !== null) return raw;
  return null;
}

/**
 * The file a sound is installed as in Library/Sounds, or null for the
 * default. Prefixed so nothing else the app (or a library) puts there can
 * collide with it. An imported sound's id comes from `generateId`, which is
 * safe in a file name.
 */
export function soundFileName(sound: string | null): string | null {
  if (sound === null) return null;
  if (isBuiltInSound(sound)) return `dundundun-${sound}.caf`;
  const id = customSoundId(sound);
  return id === null ? null : `dundundun-custom-${id}.caf`;
}

/**
 * "Chime", an imported sound's name, or "Default". A sound that points at an
 * import since deleted reads as the default, since that is what it rings with.
 */
export function describeSound(sound: string | null, imported: readonly AlarmSoundFile[]): string {
  if (sound === null) return DEFAULT_SOUND_LABEL;
  const builtIn = BUILT_IN_SOUNDS.find(s => s.id === sound);
  if (builtIn) return builtIn.label;
  const id = customSoundId(sound);
  return imported.find(s => s.id === id)?.name ?? DEFAULT_SOUND_LABEL;
}

/**
 * The sounds an alarm picks between, read back: known sounds only, each once.
 * Fewer than two is no choice at all, so it reads as empty and the alarm
 * rings with `Alarm.sound` alone.
 */
export function parseSoundPool(raw: unknown): string[] {
  let list: unknown = raw;
  if (typeof raw === 'string') {
    try { list = JSON.parse(raw); } catch { return []; }
  }
  if (!Array.isArray(list)) return [];
  const pool: string[] = [];
  for (const s of list) {
    const sound = parseAlarmSound(s);
    if (sound !== null && !pool.includes(sound)) pool.push(sound);
  }
  return pool.length >= 2 ? pool : [];
}

/**
 * Which sound an alarm rings with next, out of its pool. Never the one it
 * has now when there is another, so two rings in a row don't sound the same.
 * `random` is a parameter for the tests.
 */
export function pickFromPool(pool: readonly string[], current: string | null, random: () => number = Math.random): string | null {
  if (pool.length === 0) return current;
  const others = pool.filter(s => s !== current);
  const from = others.length > 0 ? others : pool;
  return from[Math.min(from.length - 1, Math.floor(random() * from.length))];
}

/**
 * A repeatable stand-in for `Math.random` from a string, so a reminder
 * rescheduled on every launch keeps the sound it was given rather than
 * changing it each time (FNV-1a, folded to 0..1).
 */
export function seededRandom(seed: string): () => number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return () => h / 0x100000000;
}

/**
 * What the ringtone picker's selection means for an alarm: nothing picked is
 * the default, one is that sound, two or more is a pool the alarm picks from
 * each time it is set (see `pickFromPool`).
 */
export function soundChoiceFrom(sounds: readonly string[]): { sound: string | null; soundPool: string[] } {
  const pool = parseSoundPool(sounds);
  if (pool.length > 0) return { sound: pool[0], soundPool: pool };
  return { sound: parseAlarmSound(sounds[0] ?? null), soundPool: [] };
}

/** The ringtone row's value: "Chime", or "Random, 3 sounds" for a pool. */
export function describeSoundChoice(sound: string | null, pool: readonly string[], imported: readonly AlarmSoundFile[]): string {
  if (pool.length >= 2) return `Random, ${pool.length} sounds`;
  return describeSound(sound, imported);
}

/** A sound's name for the picker, from the file picked: "Rooster.mp3" is "Rooster". */
export function soundNameFromFile(fileName: string | null | undefined): string {
  const base = (fileName ?? '').split('/').pop() ?? '';
  const dot = base.lastIndexOf('.');
  const name = (dot > 0 ? base.slice(0, dot) : base).replace(/[_]+/g, ' ').trim();
  if (name === '') return 'Imported sound';
  return name.length > NAME_MAX ? `${name.slice(0, NAME_MAX - 1).trimEnd()}…` : name;
}

/**
 * A file another app handed dundundun to open: an audio file shared from its
 * share sheet (a song from Tinpan, a voice memo). The app declares audio and
 * calendar events as the kinds of document it opens (`CFBundleDocumentTypes` in
 * app.json), so a `file://` link that isn't a calendar file (`.ics`, which
 * `openInAppUrl` sends to `sharedCalendarFiles.ts`) is audio, whatever its
 * extension; a file that turns out not to be readable audio fails at the
 * install and says so.
 */
export function isOpenedFileUrl(url: string | null | undefined): url is string {
  return typeof url === 'string' && /^file:\/\//i.test(url.trim()) && !/\.ics(?:[?#].*)?$/i.test(url.trim());
}

/** The file name in an opened file's link: "file:///…/Inbox/My%20Song.m4a" is "My Song.m4a". */
export function openedFileName(url: string): string {
  const last = url.trim().replace(/[?#].*$/, '').split('/').pop() ?? '';
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/** The imported sounds setting read back, dropping anything malformed. */
export function parseAlarmSoundFiles(json: string | null): AlarmSoundFile[] {
  if (!json) return [];
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((s): s is AlarmSoundFile =>
      typeof s === 'object' && s !== null
      && typeof (s as AlarmSoundFile).id === 'string' && (s as AlarmSoundFile).id !== ''
      && typeof (s as AlarmSoundFile).name === 'string'
      && typeof (s as AlarmSoundFile).addedAt === 'string');
  } catch {
    return [];
  }
}
