// Jest runs in `node` with no React Native present, and `src/theme` reaches
// for `StyleSheet.hairlineWidth` to size a border. The palettes themselves are
// plain data, so stubbing that one field is enough to get at them.
jest.mock('react-native', () => ({ StyleSheet: { hairlineWidth: 1 } }));

import {
  darkColors, nightColors, lightColors, cardColors, pageColors, type Colors, priorityInk,
  finishColors, pushupSky, seaColors, skyColors,
} from '../theme';
import { colorAt, daylight } from '../utils/pushupScene';
import { PUSHUP_MAX_COUNT } from '../utils/pushupCounter';

/**
 * The palettes' own contrast guarantees, so a future colour edit can't quietly
 * undo the pass that established them.
 *
 * Text greys are a ladder, each with a floor on the page and on a card:
 * `text` (a control's label), `textSecondary` at 7:1 (information about a row,
 * every section header) and `textTertiary` at 4.5:1 (a placeholder, an empty
 * value). The gap between the last two is what keeps three greys telling
 * apart: put `textTertiary` at the AA line and `textSecondary` has to sit well
 * clear of it, or the two read as one colour.
 *
 * Every colour used as both text and a filled surface comes in three roles
 * (see the note on `green` in `Colors`): the hue, `…Text` and `…Fill`. Each
 * role gets its floor below, so a call site that picks by role can't miss it.
 */

const AA = 4.5;
/** WCAG AAA, which `textSecondary` meets so `textTertiary` can sit at AA below it. */
const AAA = 7;
/** WCAG 1.4.11: a control's boundary, an icon, a chart mark. */
const NON_TEXT = 3;

const channel = (c: number) => {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

const parse = (color: string): [number, number, number, number] => {
  const rgba = color.match(/rgba?\(([^)]+)\)/);
  if (rgba) {
    const [r, g, b, a = '1'] = rgba[1].split(',').map(part => part.trim());
    return [Number(r), Number(g), Number(b), Number(a)];
  }
  const hex = color.replace('#', '');
  return [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)).concat(1) as
    [number, number, number, number];
};

/** What a translucent colour actually becomes once it's painted on a surface. */
const over = (color: string, surface: string): string => {
  const [r, g, b, a] = parse(color);
  const [sr, sg, sb] = parse(surface);
  const mix = (f: number, s: number) => Math.round(f * a + s * (1 - a));
  return `rgb(${mix(r, sr)}, ${mix(g, sg)}, ${mix(b, sb)})`;
};

const luminance = (color: string) => {
  const [r, g, b] = parse(color);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};

/** An opaque hex at a given alpha, in the `rgba()` form `parse` reads. */
const hexWithAlpha = (hex: string, alpha: number) => {
  const [r, g, b] = parse(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

/** Both colours must already be opaque — composite a tint with `over` first. */
const contrast = (fg: string, bg: string) => {
  const [lighter, darker] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
};

const PALETTES: [string, Colors][] = [
  ['black', darkColors],
  ['night', nightColors],
  ['light', lightColors],
];

describe.each(PALETTES)('%s palette', (_name, colors) => {
  const SURFACES = ['bg', 'bgSecondary', 'bgTertiary', 'bgQuaternary'] as const;

  it.each(SURFACES)('reads a control label (`text`) on %s', surface => {
    expect(contrast(colors.text, colors[surface])).toBeGreaterThanOrEqual(AA);
  });

  it.each(['bg', 'bgSecondary'] as const)('reads row metadata (`textSecondary`) on %s', surface => {
    expect(contrast(colors.textSecondary, colors[surface])).toBeGreaterThanOrEqual(AAA);
  });

  // A control's label is `text`, but a hint or count still lands on a raised
  // control now and then (a stepper's unit, a segment's caption).
  it('reads `textSecondary` on bgTertiary', () => {
    expect(contrast(colors.textSecondary, colors.bgTertiary)).toBeGreaterThanOrEqual(AA);
  });

  it.each(['bg', 'bgSecondary', 'bgTertiary'] as const)('reads a placeholder (`textTertiary`) on %s', surface => {
    expect(contrast(colors.textTertiary, colors[surface])).toBeGreaterThanOrEqual(AA);
  });

  it('keeps `textSecondary` a clear step above `textTertiary`', () => {
    expect(contrast(colors.textSecondary, colors.bgSecondary))
      .toBeGreaterThan(contrast(colors.textTertiary, colors.bgSecondary) * 1.25);
  });

  // An unchecked checkbox sits on the page, on a card, and on the pressed row's bgTertiary.
  it.each(['bg', 'bgSecondary', 'bgTertiary'] as const)('outlines an empty control (`controlBorder`) on %s', surface => {
    expect(contrast(colors.controlBorder, colors[surface])).toBeGreaterThanOrEqual(NON_TEXT);
  });

  it('reads a disclosure value / sheet header button on a card', () => {
    expect(contrast(colors.accentText, colors.bgSecondary)).toBeGreaterThanOrEqual(AA);
  });

  // An accent `InlineAction` puts that same text on an accentSubtle pill, which
  // is translucent — the tint has to be composited before it's measured, or the
  // check passes against a surface nobody sees.
  it('reads an accent InlineAction on its own pill', () => {
    const pill = over(colors.accentSubtle, colors.bgSecondary);
    expect(contrast(colors.accentText, pill)).toBeGreaterThanOrEqual(AA);
  });

  // `accentText` is a text colour only — a fill stays `accent`. If the two ever
  // drift far apart, a filled button and the label beside it stop matching.
  it('keeps accentText within reach of accent', () => {
    expect(contrast(colors.accentText, colors.accent)).toBeLessThan(2);
  });

  // `accentFill` exists because plain `accent` fails AA under `onAccent` white
  // text/icons (3.65:1 dark, 4.02:1 light) — see its doc comment in
  // `src/theme/index.ts`. This is the guarantee that fix rests on.
  it('reads onAccent on an accentFill button', () => {
    expect(contrast(colors.onAccent, colors.accentFill)).toBeGreaterThanOrEqual(AA);
  });

  // The status hues, each by role. The tint is the pill an `InlineAction` or a
  // negative chip draws its label on: the label's own colour at the alpha
  // `InlineAction` uses, composited onto a card before it's measured.
  const tintAlpha = colors.bg === lightColors.bg ? 0.12 : 0.15;
  const tinted = (hex: string) => over(hexWithAlpha(hex, tintAlpha), colors.bgSecondary);

  describe.each(['red', 'orange', 'green', 'purple'] as const)('%s', hue => {
    const text = colors[`${hue}Text`];
    const fill = colors[`${hue}Fill`];

    it.each(['bg', 'bgSecondary', 'bgTertiary'] as const)('reads as text on %s', surface => {
      expect(contrast(text, colors[surface])).toBeGreaterThanOrEqual(AA);
    });

    it('reads as text on its own tinted pill', () => {
      expect(contrast(text, tinted(text))).toBeGreaterThanOrEqual(AA);
      expect(contrast(text, tinted(colors[hue]))).toBeGreaterThanOrEqual(AA);
    });

    it('carries onFill on its fill', () => {
      expect(contrast(colors.onFill, fill)).toBeGreaterThanOrEqual(AA);
    });
  });

  // The plain hue is allowed as an icon for these three; orange isn't, which
  // is why an orange glyph is `orangeText`.
  describe.each(['red', 'green', 'purple', 'accent'] as const)('%s as an icon', hue => {
    it.each(['bg', 'bgSecondary', 'bgTertiary'] as const)('reads on %s', surface => {
      expect(contrast(colors[hue], colors[surface])).toBeGreaterThanOrEqual(NON_TEXT);
    });
  });

  it.each(['bg', 'bgSecondary', 'bgTertiary'] as const)('reads `warningText` on %s', surface => {
    expect(contrast(colors.warningText, colors[surface])).toBeGreaterThanOrEqual(AA);
  });

  // A checked box is a control in the checked state: its edge holds 3:1 on the
  // page or card it sits on (the marigold fill alone doesn't, in Light), and the
  // check drawn on it reads as text would.
  it.each(['bg', 'bgSecondary', 'bgTertiary'] as const)('outlines a checked control (`doneEdge`) on %s', surface => {
    expect(contrast(colors.doneEdge, colors[surface])).toBeGreaterThanOrEqual(NON_TEXT);
  });

  // A second state on an accent fill (today and scheduled, a time pill being
  // set) shows as a ring, which has to stand off the fill or off the card round it.
  it.each(['bg', 'bgSecondary', 'bgTertiary'] as const)('shows `accentRing` round an accent fill on %s', surface => {
    expect(colors.accentRing).not.toBe(colors.accentFill);
    expect(Math.max(contrast(colors.accentRing, colors.accentFill), contrast(colors.accentRing, colors[surface])))
      .toBeGreaterThanOrEqual(NON_TEXT);
  });

  // A coin, a streak, a bare check: gold with no edge to lean on.
  it.each(['bg', 'bgSecondary', 'bgTertiary'] as const)('reads a bare mark of finishing (`doneMark`) on %s', surface => {
    expect(contrast(colors.doneMark, colors[surface])).toBeGreaterThanOrEqual(NON_TEXT);
  });

  // An unchecked box's outline is all that says a row's priority.
  it.each([0, 1, 2, 3, 4])('outlines an unchecked box at priority %s', priority => {
    expect(contrast(priorityInk(priority, colors), colors.bg)).toBeGreaterThanOrEqual(NON_TEXT);
  });

  // The header field, whose colors aren't the page's.
  it.each(['onHeader', 'onHeaderSecondary', 'headerTitle'] as const)('reads `%s` on the header field', role => {
    expect(contrast(colors[role], colors.header)).toBeGreaterThanOrEqual(AA);
  });

  it('reads the title over the line under it', () => {
    if (colors.headerMark) expect(contrast(colors.headerTitle, colors.headerMark)).toBeGreaterThanOrEqual(AA);
  });

  it('outlines a beat still to come on the header field', () => {
    expect(contrast(colors.headerBeat, colors.header)).toBeGreaterThanOrEqual(NON_TEXT);
  });

  it('reads the plus on the add button', () => {
    expect(contrast(colors.fabGlyph, colors.accentFill)).toBeGreaterThanOrEqual(NON_TEXT);
  });

  it('reads onDone on a done fill', () => {
    expect(contrast(colors.onDone, colors.done)).toBeGreaterThanOrEqual(AA);
  });

  it('reads onWarning on a warning fill', () => {
    expect(contrast(colors.onWarning, colors.warning)).toBeGreaterThanOrEqual(AA);
  });
});

// Today's section cards: every row is drawn in `cardColors`, what sits beside them
// in `pageColors`, and a section's heading on its own strip.
describe.each(PALETTES)('%s section cards', (_name, colors) => {
  describe.each([['a card', cardColors(colors)], ['the page', pageColors(colors)]] as const)('on %s', (_where, on) => {
    it('reads the text greys, there and on what is raised off it', () => {
      expect(contrast(on.text, on.bg)).toBeGreaterThanOrEqual(AA);
      expect(contrast(on.textSecondary, on.bg)).toBeGreaterThanOrEqual(AA);
      expect(contrast(on.textTertiary, on.bg)).toBeGreaterThanOrEqual(AA);
      expect(contrast(on.textSecondary, on.bgSecondary)).toBeGreaterThanOrEqual(AA);
      expect(contrast(on.textSecondary, on.bgTertiary)).toBeGreaterThanOrEqual(AA);
    });

    it('outlines an empty checkbox', () => {
      expect(contrast(on.controlBorder, on.bg)).toBeGreaterThanOrEqual(NON_TEXT);
    });

    it.each(['red', 'orange', 'green', 'purple'] as const)('reads %s text', hue => {
      expect(contrast(on[`${hue}Text`], on.bg)).toBeGreaterThanOrEqual(AA);
    });
  });

  it('reads text on an accent tint over the page', () => {
    const on = pageColors(colors);
    expect(contrast(on.accentText, on.accentSubtle)).toBeGreaterThanOrEqual(AA);
    expect(contrast(on.textSecondary, on.accentSubtle)).toBeGreaterThanOrEqual(AA);
  });

  // `useBannerInset` tells a page with cards by its palette, so it can't be the theme's own.
  it('hands the page a palette of its own', () => {
    expect(pageColors(colors)).not.toBe(colors);
  });

  it.each(Object.keys(colors.sections) as (keyof Colors['sections'])[])('reads a %s heading on its strip', tone => {
    const { ink, tint } = colors.sections[tone];
    expect(contrast(ink, tint)).toBeGreaterThanOrEqual(AAA);
  });
});

// The pushup counter paints its own sky, so its words are checked against that
// and not against a theme, at every rep of every set there can be.
describe('the pushup counter', () => {
  const days = new Set<number>();
  for (let target = 1; target <= PUSHUP_MAX_COUNT; target++) {
    for (let reps = 0; reps <= target; reps++) days.add(daylight(reps, target));
  }
  const worst = (measure: (day: number) => number) => Math.min(...[...days].map(measure));

  it('reads the header on every sky', () => {
    // The header sits in the top third or so of the gradient.
    for (const down of [0, 0.2, 0.35]) {
      const sky = (day: number) => colorAt(
        [0, 1],
        [colorAt(pushupSky.stops, pushupSky.top, day), colorAt(pushupSky.stops, pushupSky.bottom, day)],
        down,
      );
      expect(worst(day => contrast(skyColors(day).text, sky(day)))).toBeGreaterThanOrEqual(AA);
    }
  });

  it.each(['text', 'textSecondary', 'orangeText'] as const)('reads `%s` on the water', role => {
    const sea = (day: number) => colorAt(pushupSky.stops, pushupSky.sea, day);
    expect(worst(day => contrast(seaColors[role], sea(day)))).toBeGreaterThanOrEqual(AA);
  });

  it('reads a button on the water', () => {
    const raised = (day: number) => over(seaColors.bgSecondary, colorAt(pushupSky.stops, pushupSky.sea, day));
    expect(worst(day => contrast(seaColors.text, raised(day)))).toBeGreaterThanOrEqual(AA);
  });

  it('reads the ending on its gold', () => {
    expect(contrast(finishColors.text, finishColors.bg)).toBeGreaterThanOrEqual(AAA);
    expect(contrast(finishColors.textSecondary, finishColors.bg)).toBeGreaterThanOrEqual(AA);
    expect(contrast(finishColors.onDone, finishColors.done)).toBeGreaterThanOrEqual(AA);
  });
});
