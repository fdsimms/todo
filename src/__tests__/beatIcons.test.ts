/**
 * The app's icons are drawn once, in scripts/beat-icons/drawings.json, and built
 * into a font for the app and Swift outlines for the widgets. The outputs are
 * checked in, and the build isn't part of CI, so this fails when one is older than
 * the drawings, or when the widgets name an icon their file doesn't hold (which
 * otherwise shows up as a failed Xcode build).
 *
 * To fix it: `uv run scripts/beat-icons/build.py`.
 */
import { createHash } from 'crypto';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { BEAT_GLYPHS } from '../theme/beatGlyphs';

const root = join(__dirname, '..', '..');
const widgets = join(root, 'targets', 'todo-widget');
const text = (...path: string[]) => readFileSync(join(root, ...path), 'utf8');
const hash = (...path: string[]) => createHash('sha256').update(readFileSync(join(root, ...path))).digest('hex');
const stamp = (source: string, name: string) => source.match(new RegExp(`^// ${name} (\\w{64})$`, 'm'))?.[1];

const glyphs = text('src', 'theme', 'beatGlyphs.ts');
const swift = text('targets', 'todo-widget', 'BeatIcons.swift');

describe('built icons', () => {
  it('are up to date with the drawings', () => {
    const drawings = hash('scripts', 'beat-icons', 'drawings.json');
    expect(stamp(glyphs, 'drawings')).toBe(drawings);
    expect(stamp(swift, 'drawings')).toBe(drawings);
    expect(stamp(glyphs, 'font')).toBe(hash('assets', 'fonts', 'BeatIcons.ttf'));
  });

  it('cover every drawing', () => {
    expect(Object.keys(BEAT_GLYPHS)).toEqual(Object.keys(JSON.parse(text('scripts', 'beat-icons', 'drawings.json'))).sort());
  });

  it('give the widgets each icon their Swift names, and no others', () => {
    const named = new Set(readdirSync(widgets)
      .filter(file => file.endsWith('.swift') && file !== 'BeatIcons.swift')
      .flatMap(file => [...readFileSync(join(widgets, file), 'utf8').matchAll(/\bBeatIcon\.([a-z]\w*)/g)].map(m => m[1])));
    const cases = [...swift.matchAll(/^ {4}case (\w+)$/gm)].map(m => m[1]);
    expect(cases).toEqual([...named].sort());
    for (const name of cases) expect(swift.match(new RegExp(`^ {4}\\.${name}: "M `, 'gm'))).toHaveLength(2);
  });

  it('are compiled into the widget', () => {
    expect(text('plugins', 'withWidgetExtension.js')).toContain("'BeatIcons.swift'");
  });
});
