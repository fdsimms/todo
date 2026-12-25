import { BEAT_GLYPHS } from '../theme/beatGlyphs';

/** One of the app's own icons, by its name in scripts/beat-icons/drawings.json. */
export type BeatIconName = keyof typeof BEAT_GLYPHS;

/**
 * One of the app's own icons, where an Ionicons name could be instead. Both sets
 * have a `cart`, a `basket` and a `moon`, so in a slot that takes either (a menu
 * row, a search result) the app's own are written `beat-cart`.
 */
export type BeatIconRef = `beat-${BeatIconName}`;

const PREFIX = 'beat-';

export function isBeatIconName(value: unknown): value is BeatIconName {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(BEAT_GLYPHS, value);
}

/** The icon a `beat-` name means, or null for anything else (an Ionicons name). */
export function beatIconFromRef(ref: string): BeatIconName | null {
  if (!ref.startsWith(PREFIX)) return null;
  const name = ref.slice(PREFIX.length);
  return isBeatIconName(name) ? name : null;
}

/** The character that draws an icon in the Beat font: its outline, or the solid one. */
export function beatGlyph(name: BeatIconName, solid = false): string {
  return String.fromCharCode(BEAT_GLYPHS[name][solid ? 1 : 0]);
}

/** An icon's name as words, for a button with no label of its own: "calendarAdd" is "calendar add". */
export function beatIconWords(name: BeatIconName): string {
  return name.replace(/([A-Z])/g, ' $1').toLowerCase();
}
