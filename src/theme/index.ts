import { StyleSheet } from 'react-native';
import type { SectionColor } from '../types';

export type Colors = {
  bg: string;
  bgSecondary: string;
  bgTertiary: string;
  bgQuaternary: string;
  /**
   * A region *behind* a raised surface: a timeline's lane, a chart's track, an
   * inset well. One step off the page, on the other side from `bgSecondary` in
   * the dark themes and a shade past it in Light.
   */
  bgSunken: string;
  /**
   * A screen drawn as section cards (Today): the page behind them, and the cards.
   * `cardColors` and `pageColors` turn these into the ordinary names for whatever
   * is drawn on each, so a row says `bg` wherever it is.
   */
  page: string;
  card: string;
  /** The strip across the top of a section card, by the section's color. */
  sections: SectionPalette;
  /**
   * The outline of an unchecked control that has no fill of its own: a task's
   * completion checkbox and the `SelectionDot` ring. 3:1 on the page, a card and
   * a pressed row (`bg`, `bgSecondary`, `bgTertiary`), the WCAG floor for a
   * control's boundary. It used to be `bgQuaternary`, which is a *surface* and measured
   * 1.5:1 as an outline, so an empty checkbox was close to invisible.
   */
  controlBorder: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  /**
   * The header field every screen opens with (`ScreenHeader`, `HubPills`), full
   * width and up behind the status bar: the same gray as `page` in Light, so over
   * section cards it isn't a block of its own, and a lifted plum in the dark
   * themes. The gold is a line under the chosen tab (`HeaderTabs`), and the
   * title's own color in the dark themes. A whole field of gold, and then a darker
   * gray one, was the loudest thing on every screen.
   *
   * Everything drawn on it takes one of the four below. A component that reads
   * its colours itself gets them for free: `HeaderColors` hands anything under
   * it a palette with the ordinary names mapped onto these.
   */
  header: string;
  /** Icons, tab labels and any control on the header field. */
  onHeader: string;
  /** The header's second line (the date, a count): 4.5:1 on the field. */
  onHeaderSecondary: string;
  /** The title: ink on gray, marigold on plum. */
  headerTitle: string;
  /** The line under the chosen tab (`HeaderTabs`): gold in every theme. Too pale in Light to say it alone, so the label is also bolder. */
  headerMark: string;
  /** The outline of a beat still to come on the field (`Beats`). */
  headerBeat: string;
  /**
   * The interactive colour: ink in Light, marigold in Dark and Black. It is the
   * selected state of every chip, pill and segment, the filled "Add"/"Save"
   * buttons and every glyph, border and bar that marks a control.
   */
  accent: string;
  accentSubtle: string;
  /**
   * Accent as *text*, for the three places bare accent text is sanctioned:
   * a sheet header button, a disclosure value, and an `InlineAction`'s accent
   * label. The same value as `accent` in every theme today. It stays a separate
   * token so the text role keeps its own contrast floor in
   * `themeContrast.test.ts`. Never use it as a background: a fill stays
   * `accent`/`accentFill`, or the two stop matching each other.
   */
  accentText: string;
  /**
   * Accent as a *fill carrying `onAccent`*: the selected state of every chip,
   * pill and segment plus the "Add"/"Save" filled buttons. The same value as
   * `accent`, kept separate for the same reason as
   * `accentText`. Wherever `onAccent` sits on a filled surface, the surface is
   * this; use `accent` everywhere else a fill is called for.
   */
  accentFill: string;
  /**
   * What a see-through accent tint is mixed from (`colors.accentTint + '1A'`): a
   * selected row, a tinted pill, a busy day on a calendar. Marigold in every
   * theme. Light's `accent` is ink, and thinned ink is only gray.
   */
  accentTint: string;
  /**
   * The outline of a second state on something already filled with `accentFill`:
   * the scheduled day that is also today, the time pill being set. `text` can't
   * be it, because Light's `accentFill` and `text` are both ink.
   */
  accentRing: string;
  /**
   * The four status hues, each in three roles — the `accent` / `accentText` /
   * `accentFill` split above, applied to every colour that is used both as
   * text and as a filled surface:
   *
   * - The plain hue (`red`) is the identity colour: a dot, a bar, a border, a
   *   tint, a chart mark, and (red, green, purple only) an icon.
   * - `…Text` is the hue as **text**, and as an **icon** for orange, whose
   *   plain value can't carry a glyph on a light surface. 4.5:1 on `bg`,
   *   `bgSecondary` and `bgTertiary`, and on its own translucent pill.
   * - `…Fill` is the hue as a **surface carrying `onAccent`** white text or
   *   icons (a destructive button, a swipe panel, a badge). 4.5:1 under white.
   *
   * No single value can do both jobs: in dark a red that reads as text on a
   * card is too light to hold white text, and in light an orange that reads as
   * text is brown. `themeContrast.test.ts` holds each role to its floor.
   */
  green: string;
  greenText: string;
  greenFill: string;
  orange: string;
  orangeText: string;
  /** Medium priority, between the green of low and the orange of high. */
  amberText: string;
  orangeFill: string;
  red: string;
  redText: string;
  redFill: string;
  purple: string;
  purpleText: string;
  purpleFill: string;
  separator: string;
  /**
   * Text/icon colour on an `accent` or `accentFill` surface. It follows the
   * accent, so it is white in Light and ink in Dark and Black, where the
   * accent fill is marigold. A status fill (`redFill`, a swipe panel, a
   * badge), a tag or category colour, a photo or the camera carries `onFill`
   * instead, which is white in every theme.
   */
  onAccent: string;
  /**
   * Text/icon colour on a coloured fill that isn't the accent: the four status
   * `…Fill`s, a tag, category or priority colour, a photo or the camera. Always
   * white.
   */
  onFill: string;
  /**
   * The colour of finishing, as a *fill*: a checked completion checkbox (task,
   * subtask, chain step, a met daily target, a checked grocery row) and a beat
   * that is done. The icon's marigold in every theme. Its glyph is `onDone`, and
   * its border is always `doneEdge`: marigold is 1.8:1 on a white page, so in
   * Light the ink edge is what holds the 3:1 a control's boundary needs.
   */
  done: string;
  /** The border of a `done` fill: ink in Light, `done` itself in the dark themes. */
  doneEdge: string;
  /**
   * Finishing as a *mark* with no edge of its own: a coin, a streak flame, a
   * bare check, a progress bar toward a goal. Marigold in the dark themes and a
   * deeper one in Light, which holds 3:1 on the page and a card.
   */
  doneMark: string;
  /** The check drawn on a `done` fill: ink in every theme. */
  onDone: string;
  /**
   * A checked box that stays on screen beside open ones (a subtask, a chain
   * step, a rotation member, the editor's subtask list): `done` at 35% over
   * the card, flattened so it is opaque. The full `done` fill is for the
   * moment of finishing; left in a list it pulls the eye off the boxes still to
   * do. Its check is drawn in `doneMark`.
   */
  doneQuiet: string;
  /**
   * The mark's own gold, Marigold 500 in every theme, so the mark drawn in the
   * app (Today's All clear) matches the app icon. The same value as `done`, kept
   * apart because this one is never a state. The mark on it is `onBrand`.
   */
  brand: string;
  onBrand: string;
  /**
   * Orange used for "new item" banners and alerts. It was yellow until gold
   * became the colour of finishing, and moved so the two don't read as one.
   */
  warning: string;
  /**
   * `warning` as text or an icon on an ordinary surface. The same orange in
   * the dark themes, and a brown in light, where `warning` itself is too pale
   * on the page. A filled warning surface carries `onWarning`, so there is no
   * fill.
   */
  warningText: string;
  /** Subtle tinted background behind warning banners. */
  warningBg: string;
  /** Text/icon color on filled warning surfaces (always dark, for contrast against orange). */
  onWarning: string;
  backdrop: string;
  blurFallback: string;
  /**
   * The ring round a button that floats over content (the add button on a pushed
   * page, scroll-to-top): the page's own colour, so the button reads as cut out
   * of whatever is behind it, a picked pill of the same colour included.
   */
  floatingEdge: string;
  /** The plus on the add button: marigold on its ink face in Light, ink on marigold in the dark themes. */
  fabGlyph: string;
  timeMorning: string;
  timeAfternoon: string;
  timeEvening: string;
  timeNight: string;
  tagPalette: string[];
};

/**
 * The stored theme setting. The strings predate the current names and are
 * kept because the setting syncs between devices: `'dark'` is Black (true
 * black, for OLED), `'darkPurple'` is Dark (the plum-tinted `nightColors`, and
 * what `'system'` uses after dark), and `'light'` is Light.
 */
export type ThemeMode = 'dark' | 'light' | 'system' | 'darkPurple';

// Ink and paper: the text colours, and what sits on an accent or `done` fill.
const INK = '#17131C';
const PAPER = '#F7F3EE';
// The icon's ground. The line under the chosen tab and finishing everywhere, and
// the accent in the dark themes.
const MARIGOLD = '#FFB020';

/** A section card's strip and the text on it. */
interface SectionTones { tint: string; ink: string }
/** Gray is for a heading with no color of its own: a day, "No category". */
type SectionPalette = Record<SectionColor | 'gray', SectionTones>;

const LIGHT_SECTIONS: SectionPalette = {
  gold: { tint: '#FFEBC4', ink: '#6A4300' },
  teal: { tint: '#CDEFEA', ink: '#07504B' },
  blue: { tint: '#DBE5FF', ink: '#1B3C90' },
  coral: { tint: '#FFE0D5', ink: '#85290F' },
  green: { tint: '#DCF2D1', ink: '#1F5216' },
  rose: { tint: '#FFDCE9', ink: '#861B4B' },
  purple: { tint: '#E9E0FF', ink: '#4A2A8C' },
  gray: { tint: '#E1DCE6', ink: INK },
};

const DARK_SECTIONS: SectionPalette = {
  gold: { tint: '#3A2A08', ink: '#FFD07A' },
  teal: { tint: '#0B332F', ink: '#8FE3DA' },
  blue: { tint: '#1A2A5C', ink: '#B6CAFF' },
  coral: { tint: '#4A2012', ink: '#FFC1AA' },
  green: { tint: '#1B3A12', ink: '#B2E59C' },
  rose: { tint: '#42142A', ink: '#FFB4D0' },
  purple: { tint: '#2E2058', ink: '#CDB8FF' },
  gray: { tint: '#322C3A', ink: PAPER },
};

/**
 * Black: true black for OLED, and where anyone who picked the old Dark theme
 * (stored as `'dark'`) lands, so their page stays black. Dark's own palette over
 * a black page, with its surfaces a shade deeper to match.
 */
export const darkColors: Colors = {
  bg: '#000000',
  bgSecondary: '#1A171D',
  bgTertiary: '#29252D',
  bgQuaternary: '#3A353F',
  bgSunken: '#0E0C10',
  page: '#000000',
  card: '#17141B',
  sections: DARK_SECTIONS,
  controlBorder: '#7E7587',
  text: '#FFFFFF',
  textSecondary: '#B0AAB6',
  textTertiary: '#97909F',
  header: '#1F1A25',
  onHeader: PAPER,
  onHeaderSecondary: '#C3BBC9',
  headerTitle: MARIGOLD,
  headerMark: MARIGOLD,
  headerBeat: '#8F8399',
  accent: MARIGOLD,
  accentSubtle: 'rgba(255, 176, 32, 0.18)',
  accentText: MARIGOLD,
  accentFill: MARIGOLD,
  accentTint: MARIGOLD,
  accentRing: '#FFFFFF',
  green: '#4FA67F',
  greenText: '#5DB68D',
  greenFill: '#418365',
  orange: '#FF8A47',
  orangeText: '#FF9559',
  amberText: '#E6C34A',
  orangeFill: '#C24E00',
  red: '#FF5A4D',
  redText: '#FF7A6E',
  redFill: '#D9230F',
  purple: '#BF5AF2',
  purpleText: '#CB78F6',
  purpleFill: '#B137EF',
  separator: '#363139',
  onAccent: INK,
  onFill: '#FFFFFF',
  done: MARIGOLD,
  doneEdge: MARIGOLD,
  doneMark: MARIGOLD,
  onDone: INK,
  doneQuiet: '#6A4C1E',
  brand: MARIGOLD,
  onBrand: INK,
  warning: '#FF8A47',
  warningText: '#FF9559',
  warningBg: 'rgba(255, 138, 71, 0.16)',
  onWarning: '#000000',
  backdrop: 'rgba(0, 0, 0, 0.45)',
  blurFallback: 'rgba(26, 23, 29, 0.85)',
  floatingEdge: '#000000',
  fabGlyph: INK,
  timeMorning: '#FF8A47',
  timeAfternoon: '#0A84FF',
  timeEvening: '#BF5AF2',
  timeNight: '#5E5CE6',
  tagPalette: [
    '#0A84FF', '#30D158', '#FF9F0A', '#FF453A', '#BF5AF2',
    '#5E5CE6', '#FF375F', '#64D2FF', '#FFD60A', '#AC8E68',
  ],
};

/**
 * Dark: the brand's dark theme, and what `'system'` uses after dark. Near-black
 * surfaces with a plum bias (stored as `'darkPurple'`, the theme it replaced),
 * so a grey reads as chosen rather than inherited, and marigold for whatever
 * can be tapped.
 */
export const nightColors: Colors = {
  bg: '#141018',
  bgSecondary: '#221C29',
  bgTertiary: '#2E2737',
  bgQuaternary: '#403849',
  bgSunken: '#0F0C13',
  page: '#141018',
  card: '#1F1A25',
  sections: DARK_SECTIONS,
  controlBorder: '#85798F',
  text: PAPER,
  textSecondary: '#B8B0BF',
  textTertiary: '#998FA6',
  header: '#241E2B',
  onHeader: PAPER,
  onHeaderSecondary: '#C3BBC9',
  headerTitle: MARIGOLD,
  headerMark: MARIGOLD,
  headerBeat: '#8F8399',
  accent: MARIGOLD,
  accentSubtle: 'rgba(255, 176, 32, 0.18)',
  accentText: MARIGOLD,
  accentFill: MARIGOLD,
  accentTint: MARIGOLD,
  accentRing: PAPER,
  green: '#4FA67F',
  greenText: '#5DB68D',
  greenFill: '#418365',
  orange: '#FF8A47',
  orangeText: '#FF9559',
  amberText: '#E6C34A',
  orangeFill: '#C24E00',
  red: '#FF5A4D',
  redText: '#FF7A6E',
  redFill: '#D9230F',
  purple: '#BF5AF2',
  purpleText: '#CB78F6',
  purpleFill: '#B137EF',
  separator: '#3A3243',
  onAccent: INK,
  onFill: '#FFFFFF',
  done: MARIGOLD,
  doneEdge: MARIGOLD,
  doneMark: MARIGOLD,
  onDone: INK,
  doneQuiet: '#6F5026',
  brand: MARIGOLD,
  onBrand: INK,
  warning: '#FF8A47',
  warningText: '#FF9559',
  warningBg: 'rgba(255, 138, 71, 0.16)',
  onWarning: '#000000',
  backdrop: 'rgba(10, 6, 16, 0.5)',
  blurFallback: 'rgba(34, 28, 41, 0.85)',
  floatingEdge: '#141018',
  fabGlyph: INK,
  timeMorning: '#FF8A47',
  timeAfternoon: '#0A84FF',
  timeEvening: '#BF5AF2',
  timeNight: '#5E5CE6',
  tagPalette: [
    '#0A84FF', '#30D158', '#FF9F0A', '#FF453A', '#BF5AF2',
    '#5E5CE6', '#FF375F', '#64D2FF', '#FFD60A', '#AC8E68',
  ],
};

/** Light: ink on white, under a header in the pale gray that is behind section cards, with ink for whatever can be tapped. */
export const lightColors: Colors = {
  bg: '#FFFFFF',
  bgSecondary: '#F6F4F7',
  bgTertiary: '#ECE9EF',
  bgQuaternary: '#D6D2DB',
  bgSunken: '#F0EDF2',
  page: '#EFECF1',
  card: '#FFFFFF',
  sections: LIGHT_SECTIONS,
  controlBorder: '#857E91',
  text: INK,
  textSecondary: '#564F5F',
  textTertiary: '#6B6474',
  header: '#EFECF1',
  onHeader: INK,
  onHeaderSecondary: '#4A4353',
  headerTitle: INK,
  headerMark: MARIGOLD,
  headerBeat: INK,
  accent: INK,
  accentSubtle: 'rgba(255, 176, 32, 0.28)',
  accentText: INK,
  accentFill: INK,
  accentTint: MARIGOLD,
  accentRing: MARIGOLD,
  green: '#3D8563',
  greenText: '#2C6D50',
  greenFill: '#3C8362',
  orange: '#F2701D',
  orangeText: '#A64400',
  amberText: '#7D6200',
  orangeFill: '#C24E00',
  red: '#E8260F',
  redText: '#BC0900',
  redFill: '#D9230F',
  purple: '#AF52DE',
  purpleText: '#8F2AC4',
  purpleFill: '#AA47DC',
  separator: '#DEDAE2',
  onAccent: '#FFFFFF',
  onFill: '#FFFFFF',
  done: MARIGOLD,
  doneEdge: INK,
  doneMark: '#B87600',
  onDone: INK,
  doneQuiet: '#F9DCA8',
  brand: MARIGOLD,
  onBrand: INK,
  warning: '#FF8A47',
  warningText: '#A64400',
  warningBg: 'rgba(255, 138, 71, 0.16)',
  onWarning: '#000000',
  backdrop: 'rgba(23, 19, 28, 0.35)',
  blurFallback: 'rgba(255, 255, 255, 0.85)',
  floatingEdge: '#FFFFFF',
  fabGlyph: MARIGOLD,
  timeMorning: '#F2701D',
  timeAfternoon: '#007AFF',
  timeEvening: '#AF52DE',
  timeNight: '#5856D6',
  tagPalette: [
    '#007AFF', '#34C759', '#FF9500', '#FF3B30', '#AF52DE',
    '#5856D6', '#FF2D55', '#32ADE6', '#FFCC00', '#A2845E',
  ],
};

/**
 * The text/icon colour for a fill chosen at runtime, which may be the accent
 * or a status colour (`freshnessFill`, a chip in its own colour). `onAccent`
 * follows the accent and is ink in the dark themes, so it can't sit on a
 * status fill; everything that isn't the accent carries `onFill`.
 */
export function textOnFill(fill: string, colors: Colors): string {
  return fill === colors.accentFill || fill === colors.accent ? colors.onAccent : colors.onFill;
}

// Keep for backward compat — static references that don't need theming
export const colors = darkColors;

/**
 * Flattens a translucent overlay color — `rgba(r, g, b, a)`, or a hex color
 * with a trailing alpha byte such as `colors.accentTint + '1A'` — against an
 * opaque hex background, returning a solid hex that looks identical to the
 * two simply stacked. Reach for this wherever a translucent token
 * (`accentSubtle`, a tag's `+ '33'` tint, …) would otherwise sit on a surface
 * it doesn't fully occlude — a `SwipeableRow` panel or a `ReorderableList`
 * drag overlay behind it, say — since a translucent background there lets
 * *that* surface's color bleed through instead of the row's own, which reads
 * as a transparency glitch rather than the intended tint. See the note on
 * `SwipeableRow` for the full failure mode this exists to avoid; if you're
 * about to reach for a translucent background on anything that can sit atop
 * a swipe panel or a drag overlay, flatten it here instead.
 */
export function flattenOverlay(overlay: string, baseHex: string): string {
  const base = baseHex.replace('#', '');
  const baseR = parseInt(base.substring(0, 2), 16);
  const baseG = parseInt(base.substring(2, 4), 16);
  const baseB = parseInt(base.substring(4, 6), 16);
  const mix = (fg: number, bg: number, alpha: number) => Math.round(fg * alpha + bg * (1 - alpha));
  const toHex = (n: number) => n.toString(16).padStart(2, '0');

  const rgbaMatch = overlay.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)/);
  if (rgbaMatch) {
    const [, rStr, gStr, bStr, aStr] = rgbaMatch;
    const alpha = aStr !== undefined ? parseFloat(aStr) : 1;
    return `#${toHex(mix(parseInt(rStr, 10), baseR, alpha))}${toHex(mix(parseInt(gStr, 10), baseG, alpha))}${toHex(mix(parseInt(bStr, 10), baseB, alpha))}`;
  }

  const hexMatch = overlay.match(/^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})$/);
  if (hexMatch) {
    const [, rgbHex, alphaHex] = hexMatch;
    const alpha = parseInt(alphaHex, 16) / 255;
    const r = parseInt(rgbHex.substring(0, 2), 16);
    const g = parseInt(rgbHex.substring(2, 4), 16);
    const b = parseInt(rgbHex.substring(4, 6), 16);
    return `#${toHex(mix(r, baseR, alpha))}${toHex(mix(g, baseG, alpha))}${toHex(mix(b, baseB, alpha))}`;
  }

  return overlay;
}

/**
 * The palette for anything drawn on the header field: the ordinary names, mapped
 * onto the field's own colors. A component under `HeaderColors` reads these from
 * `useColors()` without knowing where it is, so a chip, a pager or a coin looks
 * right in a header with no props of its own.
 */
export function headerColors(colors: Colors): Colors {
  // Gray in Light, where everything on it is ink; plum in the dark themes, where
  // marigold is still the color of whatever can be tapped.
  const inkOnly = colors.headerTitle === colors.onHeader;
  const mark = colors.headerTitle;
  const raised = flattenOverlay(inkOnly ? 'rgba(23, 19, 28, 0.10)' : 'rgba(255, 255, 255, 0.08)', colors.header);
  const raisedMore = flattenOverlay(inkOnly ? 'rgba(23, 19, 28, 0.18)' : 'rgba(255, 255, 255, 0.14)', colors.header);
  return {
    ...colors,
    bg: colors.header,
    bgSecondary: raised,
    bgTertiary: raised,
    bgQuaternary: raisedMore,
    bgSunken: raised,
    controlBorder: colors.headerBeat,
    text: colors.onHeader,
    textSecondary: colors.onHeaderSecondary,
    textTertiary: colors.onHeaderSecondary,
    separator: raisedMore,
    accent: mark,
    accentText: mark,
    accentFill: mark,
    accentSubtle: raised,
    onAccent: inkOnly ? colors.header : colors.onAccent,
    done: mark,
    doneEdge: mark,
    doneMark: mark,
    onDone: inkOnly ? colors.header : colors.onDone,
    redText: inkOnly ? colors.onHeader : colors.redText,
    orangeText: inkOnly ? colors.onHeader : colors.orangeText,
    warningText: inkOnly ? colors.onHeader : colors.warningText,
    greenText: inkOnly ? colors.onHeader : colors.greenText,
  };
}

/**
 * The palette for a section card: `bg` is the card, so a row drawn on it is painted
 * in it, and in the dark themes every raised surface moves up a step, since the card
 * is already where the first one was. Light's card is white, as its `bg` is, so
 * nothing on it moves.
 */
export function cardColors(colors: Colors): Colors {
  if (colors.card === colors.bg) return colors;
  return { ...colors, bg: colors.card, bgSecondary: colors.bgTertiary, bgTertiary: colors.bgQuaternary };
}

/**
 * The palette for the opened task's row, which is drawn as a card lifted off the one
 * it sits on. In the dark themes every surface moves up one more step from `colors`
 * (the row's own, so usually `cardColors`). Light's lifted card stays white, and its
 * shadow is what lifts it.
 */
export function liftedColors(colors: Colors, isDark: boolean): Colors {
  if (!isDark) return colors;
  return { ...colors, bg: colors.bgSecondary, bgSecondary: colors.bgTertiary, bgTertiary: colors.bgQuaternary };
}

/**
 * The palette for what sits on `page` beside the section cards (a chip, a banner):
 * raised things take the card's color, and a pill or a track is a gray that shows on
 * both. An accent tint is mixed over the card's color, since over Light's gray it
 * comes out muddy. The dark themes' page is their `bg`, so nothing else on it moves.
 */
export function pageColors(colors: Colors): Colors {
  const accentSubtle = flattenOverlay(colors.accentSubtle, colors.card);
  if (colors.page === colors.bg) return { ...colors, accentSubtle };
  return { ...colors, accentSubtle, bg: colors.page, bgSecondary: colors.card, bgSunken: colors.card, bgTertiary: colors.sections.gray.tint };
}

/**
 * The pushup counter's sky (`PushupSky`), from night to morning as the reps are
 * counted. It is a picture rather than a surface, so it is the same in every
 * theme: it starts at night in Light too, which is where the alarm it usually
 * belongs to starts. `stops` is how far through the set each color is reached.
 */
export const pushupSky = {
  stops: [0, 0.3, 0.55, 0.8, 1],
  top: ['#141018', '#2E2058', '#6A3A84', '#E79A8C', '#C6D8FF'],
  bottom: ['#2C1F45', '#8A2A55', '#E8663F', '#FFD0A0', '#FFEBC4'],
  sea: ['#0B0810', '#1D1240', '#4A1A3C', '#5A2436', '#1B3C90'],
  star: '#FFFFFF',
  /** The horizon where the fuse has burned away. */
  horizon: 'rgba(255, 255, 255, 0.22)',
  /** The part of the horizon still lit: the time before the alarm sounds again. */
  fuse: '#FFD07A',
  fuseLate: '#FF7A6E',
  /** The bursts a counted rep sets off: the sun's own stars, then three fireworks. */
  bursts: [
    ['#FFFFFF', '#FFD07A', MARIGOLD],
    ['#FF7A9E', '#FFFFFF', '#FF7A9E'],
    ['#8FE3DA', '#FFFFFF', '#8FE3DA'],
    ['#FFD07A', '#B6CAFF', '#FFD07A'],
  ],
  flash: '#FFD07A',
  /** Where the header turns from white to ink. `daylight` keeps the sky itself clear of it. */
  inkFrom: 0.63,
} as const;

/** The palette for what is written on the pushup counter's sky: paper at night, ink by day. */
export function skyColors(day: number): Colors {
  const ink = day >= pushupSky.inkFrom;
  return { ...(ink ? lightColors : nightColors), separator: 'transparent' };
}

/**
 * The palette for what is written on its water, which stays dark all the way
 * through. A raised surface is the water a step lighter, and a miss is a pale
 * coral, since the dark themes' orange doesn't hold up on the morning's blue.
 */
export const seaColors: Colors = {
  ...nightColors,
  bgSecondary: 'rgba(255, 255, 255, 0.12)',
  textSecondary: '#E4DDEA',
  redText: PAPER,
  orangeText: '#FFC1AA',
};

/** The palette for the screen it ends on, which is the app icon: ink on marigold. */
export const finishColors: Colors = {
  ...lightColors,
  bg: MARIGOLD,
  textSecondary: '#4A3300',
  separator: 'transparent',
  done: INK,
  onDone: PAPER,
};

/**
 * The spacing scale. `xs` through `xl` double at each step, which is the
 * backbone; `xxs`, `xsm` and `smd` fill the three gaps that step over the
 * values real layouts kept needing.
 *
 * Those three were added after a sweep found ~980 raw numbers across 183
 * files, four fifths of everything written, clustered almost entirely on 2,
 * 6 and 12 — the gaps between 4 and 8, and between 8 and 16. A scale nobody
 * can hit is a scale nobody uses, so the fix was to widen it rather than to
 * keep converting call sites to the nearest wrong value.
 *
 * The values *between* these steps (1, 3, 5, 7, 10, 14) are deliberately not
 * tokens and deliberately not rounded onto one: they're optical nudges
 * (a chevron aligned against a cap height, a border's width taken back out
 * of a padding) where the exact number is the point, and snapping them to a
 * token would move pixels for the sake of tidiness.
 */
export const spacing = {
  xxs: 2,
  xs: 4,
  xsm: 6,
  sm: 8,
  smd: 12,
  md: 16,
  lg: 24,
  xl: 32,
};

/**
 * The gap a floating bottom sheet's card stack keeps above the screen's bottom
 * edge, clearing the home indicator. A sheet that floats as cards (rather than
 * docking to the edge) sets it as `sheetOuter`'s `paddingBottom`.
 */
export const sheetBottomInset = 34;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  /** Calendar events: timeline blocks and all-day/untimed chips. Squarer than `sm` on purpose. */
  event: 6,
  full: 9999,
};

/**
 * Corner radius for a completion checkbox — the Things-3-style rounded square
 * that replaced the circle. Derived from the box's size rather than picked off
 * `radius`, because these come in three sizes (24pt row, 22pt search result,
 * 18pt subtask) and a fixed radius makes the smallest one a circle while the
 * largest still reads as a square. Pair it with `borderCurve: 'continuous'` so
 * iOS draws the superellipse instead of a plain quarter-circle corner.
 */
export const checkboxRadius = (size: number) => Math.round(size / 3);

/**
 * The outline of an unchecked box by priority: none, low, medium, high, urgent.
 * The outline is the only thing that says a row's priority, so each is a color
 * that reads on the page (3:1, `themeContrast.test.ts`), which the bright
 * `PRIORITY_COLORS` dots aren't in Light.
 */
export function priorityInk(priority: number, colors: Colors): string {
  switch (priority) {
    case 1: return colors.greenText;
    case 2: return colors.amberText;
    case 3: return colors.orangeText;
    case 4: return colors.redText;
    default: return colors.controlBorder;
  }
}

/**
 * `xxs` is the caption floor — the badge count in a 16pt circle, the weekday
 * letter under a chart bar, the hint trailing a pill, the chip labels on a task
 * row. It was added the same way `spacing`'s three in-between steps were, and
 * for the same reason: a sweep found this one job written as 9, 10 *and* 11
 * across ~26 sites, none of them reaching for a token because the smallest one
 * (`xs`, 12) was too big for a badge. Three sizes for one job is drift, and 9pt
 * is below what a caption should ever be, so the fix was to widen the scale
 * rather than keep rounding call sites onto the nearest wrong literal.
 *
 * Nothing goes below it. A container too small to hold 11pt is the container
 * that's wrong — a badge box grows with `minWidth` + `paddingHorizontal`
 * instead (see `ScreenHeader`'s badge, and the three siblings it now matches).
 */
export const font = {
  xxs: 11,
  xs: 12,
  sm: 13,
  /** The second line of a list row, and the facts under a screen's title. */
  smd: 14,
  md: 15,
  lg: 17,
  xl: 20,
  /** A section's heading in a list, in the display face (`SectionHeading`). */
  heading: 24,
  xxl: 28,
};

/**
 * How far text may grow with the system text size (Dynamic Type), as a
 * multiple of the `font` size it was written at.
 *
 * React Native scales every `Text` and `TextInput` by the system setting unless
 * told otherwise; `AppFont.tsx` applies `max` to all of them, so a call site
 * never has to. 1.65 is iOS's first accessibility size: every standard size
 * (up to 1.35) is honoured in full, and the accessibility sizes past it, which
 * reach 3.1, stop there. Uncapped, at 2.35 a single task row fills a third of
 * the screen and Today's pill row runs off the edge. Icons don't take part:
 * the icon sets turn scaling off themselves.
 *
 * `badge` is for a count drawn in a small pill (a tab or header badge, the
 * Later count). Those still grow, so a number doesn't read as tiny beside
 * enlarged text, but less, since the badge sits on top of something else. A
 * badge box that takes it uses `minHeight` rather than `height`, or the larger
 * number is clipped. Text in a fixed shape with room to spare (a calendar day
 * circle, a weekday letter, an emoji tile) takes it too.
 *
 * `fixed` is for text whose box is grid geometry with no room to grow at all:
 * a calendar trip band, or a numbered dot in a column whose other dots are
 * icons. It stays at the size it was drawn at.
 */
export const textScale = {
  max: 1.65,
  badge: 1.35,
  fixed: 1,
};

export const fontWeight = {
  regular: '400' as const,
  medium: '500' as const,
  semibold: '600' as const,
  bold: '700' as const,
};

/**
 * A row in a list that sits straight on the page: a task, a stack, a calendar
 * event. The checkbox (or the icon in its place) starts at the page margin and
 * every title starts at `text`, so a list reads as two columns with no card
 * around either. `line` is the height of a row's first line, which the checkbox
 * fills and everything beside the title centers on.
 */
export const listRow = {
  checkbox: 26,
  gap: 14,
  line: 26,
  padY: 10,
  text: spacing.md + 26 + 14,
} as const;

/**
 * A section of a list drawn as one card on `Colors.page`: a colored heading
 * (`SectionHeading`'s `tone`) and its rows under it (`SectionCardRow`).
 */
export const sectionCard = {
  /** From the screen's edge to the card's. */
  inset: 10,
  /** From the screen's edge to the text on a card. The header (`headerInsetFor`) and any loose line between cards start here too. */
  textInset: 10 + spacing.md,
  /** Between one card and the next. */
  gap: 12,
  /** The height of the heading's line. A control at its end is centered in this, so it can't make the strip taller. */
  headLine: 24,
  radius: 18,
  /** Below the last row. */
  foot: 4,
} as const;

export const lineHeight = {
  xs: 16,
  sm: 18,
  smd: 19,
  md: 22,
  lg: 24,
  xl: 28,
  heading: 28,
  xxl: 34,
};

export const border = {
  hairline: StyleSheet.hairlineWidth,
  thin: 0.5,
  sm: 1,
  md: 1.5,
  /** The outline of a list row's checkbox. */
  lg: 2,
  /** The ring on a floating accent button, see `Colors.floatingEdge`. */
  floating: 2,
};

/** The ring that cuts a floating button out of whatever is behind it, see `Colors.floatingEdge`. */
export function floatingEdge(colors: Colors) {
  return { borderWidth: border.floating, borderColor: colors.floatingEdge };
}

export const iconSize = {
  xs: 12,
  sm: 16,
  md: 20,
  lg: 24,
  xl: 28,
};

// Single source of truth for press behavior across the app. Buttons and
// chips should use PressableScale; rows that keep TouchableOpacity should
// use interaction.activeOpacity rather than ad-hoc values.
export const interaction = {
  activeOpacity: 0.7,
  pressScale: 0.96,
  delayLongPress: 350,
  /**
   * Smallest a control's *touch* area may be — Apple's 44pt minimum.
   *
   * A control may be drawn smaller than this (see `pillHeight`), but then it
   * owes the user a `hitSlop` that brings the touch area back up to it.
   * Isolated controls with room around them — an add button, a stepper's
   * ± — should just be this size outright.
   */
  minTouchTarget: 44,
  /**
   * Visual height of a pill-shaped control in a dense sheet: quick add's
   * attribute chips, the editor's option pills.
   *
   * Deliberately under `minTouchTarget`. A wrapping toolbar of 44pt pills
   * stands three or four rows tall above the keyboard and pushes the field it
   * exists to serve off the screen — the pills stop being a toolbar and
   * become the form. 36 is the compromise: half again the ~25pt these used to
   * be, without the bulk.
   *
   * Set it as a `minHeight` rather than reaching for vertical padding, which
   * sizes a box off whatever's inside it — a row mixing icons, coloured dots
   * and text otherwise lands at three different heights, all of them short.
   */
  pillHeight: 36,
  // Max finger travel (px) for a raw touchEnd to still count as a tap rather
  // than a scroll/drag release.
  tapMoveThreshold: 10,
};

export const animation = {
  duration: {
    fast: 150,
    normal: 250,
    slow: 400,
    /**
     * A centered card dismissing itself — its scale and opacity, run against
     * a backdrop that fades at `fast` so the card leaves fractionally ahead
     * of the dimming behind it. The pair was written out as a literal
     * 120/120/150 triad in all seven sheets that do this (quick add, quick
     * search, the cook recap, …), which is the drift the tokens exist to
     * stop; the backdrop half was already `fast` spelled as a number.
     */
    dismiss: 120,
    /**
     * A bottom sheet's own backdrop dimming, paired with the `spring.smooth`
     * open / `sheetExit` close it runs alongside (see `useSheetMotion`) — the same drift
     * `dismiss` above stops, for a different shape of sheet. Nine of them
     * (CategoryPicker, GroceryListSheet, PatchNotesModal, the sort/filter and
     * picker sheets, SideMenuDrawer, TaskRelationPickerSheet) had this
     * written out as the same 200/180 pair, wired to nothing.
     */
    sheetBackdropIn: 200,
    sheetBackdropOut: 180,
    /**
     * A bottom sheet's card leaving, a timed curve over its own height (see
     * `useSheetMotion`). It used to be a spring over a whole window height,
     * which only reported done once settled and so held every touch behind the
     * sheet for over a second after the card was gone.
     */
    sheetExit: 220,
  },
  spring: {
    snappy: { damping: 22, stiffness: 300, mass: 0.8 },
    smooth: { damping: 26, stiffness: 220, mass: 1.0 },
    bouncy: { damping: 15, stiffness: 350, mass: 0.9 },
  },
};

export const shadow = {
  card: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  fab: {
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 10,
    elevation: 8,
  },
};

export const getShadows = (isDark: boolean) => ({
  card: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: isDark ? 0.35 : 0.10,
    shadowRadius: 3,
    elevation: 3,
  },
  fab: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: isDark ? 0.55 : 0.30,
    shadowRadius: 10,
    elevation: 8,
  },
  /**
   * A centered popover card over a dimmed page — the date/time/birthday
   * pickers. Deeper and softer than `card` because it floats well clear of
   * the page rather than sitting on it. Was written out by hand in four
   * pickers at the dark opacity regardless of theme, which in light left a
   * charcoal halo round a white card.
   */
  popover: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: isDark ? 0.35 : 0.18,
    shadowRadius: 20,
    elevation: 12,
  },
  /** The side menu's trailing edge, cast sideways onto the page it covers. */
  drawer: {
    shadowColor: '#000',
    shadowOffset: { width: 6, height: 0 },
    shadowOpacity: isDark ? 0.35 : 0.15,
    shadowRadius: 16,
    elevation: 20,
  },
  sheet: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: isDark ? 0.45 : 0.12,
    shadowRadius: 12,
    elevation: 10,
  },
});
