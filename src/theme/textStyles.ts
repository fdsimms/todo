import type { TextStyle, ViewStyle } from 'react-native';
import { font, fontWeight, lineHeight, radius, spacing, type Colors } from './index';
import { BRAND_HEAVY_FAMILY } from './fonts';

/**
 * The right-aligned "here's what this is currently set to" text: `EditorRow`'s
 * value, `CollapsibleField`'s collapsed summary, a Settings row's value. Bold,
 * so the answer reads before the row's name does; an unset value is regular and
 * `textSecondary`. An *action* gets a shape instead, see `InlineAction`.
 *
 * It lives here because the same style had been written out under four different
 * names in three sizes and two weights. Spread it into a `StyleSheet.create`
 * entry and add layout on top: `value: { ...disclosureValue(colors), flexShrink: 1 }`.
 */
export const disclosureValue = (colors: Colors): TextStyle => ({
  color: colors.text,
  fontSize: font.md,
  fontWeight: fontWeight.bold,
});

/**
 * The box a text field sits in when the field is on a card: a `bgTertiary`
 * well, one step up from the card's `bgSecondary`, with no outline. Without
 * it a field on a card is bare text, and nothing says it can be typed into.
 * Put the `TextField` inside a `View` with this style (so a unit or an icon
 * can live in the box too), give the input `flex: 1` and no padding, and
 * never a `lineHeight` (see the TextInput note in CLAUDE.md).
 *
 * A field already on `bgTertiary` or on the page itself needs a different
 * step, so check what it sits on before reusing this.
 */
export const fieldWell = (colors: Colors): ViewStyle => ({
  flexDirection: 'row',
  alignItems: 'center',
  gap: spacing.xs,
  backgroundColor: colors.bgTertiary,
  borderRadius: radius.md,
  paddingHorizontal: spacing.md,
  minHeight: 44,
});

/**
 * The heading over a group of rows, in the display face: `sectionHead` on a
 * screen and in an editor, `sheetHead` in a sheet, which is narrower and holds
 * more of them. Sentence case, never capitals. A section of a list, which also
 * needs a count, a fold or controls, is `SectionHeading` instead.
 *
 * Naming the family here rather than going through `useBrandFace` is what lets
 * a stylesheet use it; the patched `Text` puts a picked typeface in its place.
 */
export const sectionHead = (colors: Colors): TextStyle => ({
  color: colors.text,
  fontSize: font.heading,
  lineHeight: lineHeight.heading,
  letterSpacing: font.heading * -0.025,
  fontFamily: BRAND_HEAVY_FAMILY,
});

export const sheetHead = (colors: Colors): TextStyle => ({
  color: colors.text,
  fontSize: font.xl,
  lineHeight: lineHeight.lg,
  letterSpacing: font.xl * -0.02,
  fontFamily: BRAND_HEAVY_FAMILY,
});

/**
 * The name being edited, at the top of an editor: a field that reads as the
 * page's own title. No lineHeight, since it goes on a `TextInput`.
 */
export const editorTitle = (colors: Colors): TextStyle => ({
  color: colors.text,
  fontSize: EDITOR_TITLE_SIZE,
  letterSpacing: EDITOR_TITLE_SIZE * -0.03,
  fontFamily: BRAND_HEAVY_FAMILY,
});
export const EDITOR_TITLE_SIZE = 32;

/** The title of a sheet that fills the screen, or the one name it is about. */
export const pageTitle = (colors: Colors): TextStyle => ({
  color: colors.text,
  fontSize: font.xxl,
  lineHeight: lineHeight.xxl,
  letterSpacing: font.xxl * -0.03,
  fontFamily: BRAND_HEAVY_FAMILY,
});

/** The name of one field or figure: over a text box, or beside a value on a card. */
export const fieldLabel = (colors: Colors): TextStyle => ({
  color: colors.textSecondary,
  fontSize: font.smd,
  lineHeight: lineHeight.smd,
  fontWeight: fontWeight.medium,
});

/**
 * A run of rows in an editor, a settings page or a detail page. It has no card:
 * the rows sit on the page, parted by hairlines, and the heading over them says
 * where the run starts. The rows bring their own side padding, so inside a
 * container that is padded too, pass that padding as `inset` and the run takes
 * it back. Keep a raised card for a figure or a chart, not for rows.
 */
export const rowRun = (inset = 0): ViewStyle => ({ marginHorizontal: -inset });

/** The name on a list row, the size a task's is. */
export const rowTitle = (colors: Colors): TextStyle => ({
  color: colors.text,
  fontSize: font.lg,
  lineHeight: lineHeight.lg,
  fontWeight: fontWeight.medium,
});

/** The detail under it: a date, a count, what is next. */
export const rowMeta = (colors: Colors): TextStyle => ({
  color: colors.textSecondary,
  fontSize: font.smd,
  lineHeight: lineHeight.smd,
});
