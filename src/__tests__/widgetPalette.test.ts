/**
 * The widgets, Live Activities, watch app and share card can't reach the JS
 * theme, so their colours are a second copy written in Swift. Nothing else
 * notices when the two part: the redesign changed every colour in the app and
 * left these in the old violet. Each value is checked against the theme token of
 * the same name.
 */
jest.mock('react-native', () => ({ StyleSheet: { hairlineWidth: 1 } }));

import { readFileSync } from 'fs';
import { join } from 'path';
import { lightColors, nightColors, type Colors } from '../theme';

const read = (path: string) => readFileSync(join(__dirname, '../../targets', path), 'utf8');

/** `#rrggbb` or `rgba()` from the theme, as the `RRGGBB` or `RRGGBB@alpha` the Swift is read into below. */
const normal = (color: string) => {
  const rgba = color.match(/^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/);
  if (!rgba) return color.replace('#', '').toUpperCase();
  const hex = rgba.slice(1, 4).map(part => Number(part).toString(16).padStart(2, '0')).join('').toUpperCase();
  return `${hex}@${Number(rgba[4])}`;
};

const fromTheme = (names: string[], colors: Colors) =>
  Object.fromEntries(names.map(name => [name, normal(String(colors[name as keyof Colors]))]));

describe('WidgetPalette', () => {
  const swift = read('todo-widget/TodoWidgetData.swift');
  const declared = [...swift.slice(swift.indexOf('struct WidgetPalette {'), swift.indexOf('static let dark = WidgetPalette('))
    .matchAll(/^ {4}let (\w+): Color$/gm)].map(match => match[1]);
  const palette = (name: 'dark' | 'light') => {
    const start = swift.indexOf(`static let ${name} = WidgetPalette(`);
    const body = swift.slice(start, swift.indexOf('\n    )', start));
    return Object.fromEntries(
      [...body.matchAll(/^ {8}(\w+): Color\(hex: "(\w{6})"\)(?:\.opacity\(([\d.]+)\))?,?$/gm)]
        .map(([, token, hex, alpha]) => [token, alpha ? `${hex}@${Number(alpha)}` : hex]),
    );
  };

  it.each([['dark', nightColors], ['light', lightColors]] as const)('matches the theme in %s', (name, colors) => {
    expect(declared.length).toBeGreaterThan(10);
    expect(palette(name)).toEqual(fromTheme(declared, colors));
  });
});

describe('WidgetSectionColor', () => {
  const swift = read('todo-widget/WidgetShared.swift');
  const tones = (name: 'dark' | 'light') => {
    const start = swift.indexOf(`private var ${name}: WidgetSectionTones`);
    const body = swift.slice(start, swift.indexOf('\n    }\n', start));
    return Object.fromEntries(
      [...body.matchAll(/case \.(\w+): return WidgetSectionTones\(tint: Color\(hex: "(\w{6})"\), ink: Color\(hex: "(\w{6})"\)\)/g)]
        .map(([, section, tint, ink]) => [section, { tint: `#${tint}`, ink: `#${ink}` }]),
    );
  };

  it.each([['dark', nightColors], ['light', lightColors]] as const)("matches the theme's section colors in %s", (name, colors) => {
    expect(tones(name)).toEqual(colors.sections);
  });
});

describe("the share extension's card", () => {
  const swift = read('todo-share/ShareViewController.swift');
  const pairs = [...swift.matchAll(/private static let (\w+) = themed\(light: 0x(\w{6}), dark: 0x(\w{6})\)/g)];

  it('matches the theme', () => {
    const names = pairs.map(([, name]) => name);
    expect(names).toEqual(['bgSecondary', 'text', 'textSecondary']);
    expect(Object.fromEntries(pairs.map(([, name, light]) => [name, light]))).toEqual(fromTheme(names, lightColors));
    expect(Object.fromEntries(pairs.map(([, name, , dark]) => [name, dark]))).toEqual(fromTheme(names, nightColors));
  });
});
