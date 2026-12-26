/**
 * How large a screen's title is drawn (`ScreenHeader`): the largest step that
 * fits on one line beside the header's buttons. The titles are the brand's
 * heavy display face, set tight. The largest is twice a task's size: it was 54
 * while the lists were plain, and over section cards with headings of their own
 * that made the screen's name the only thing you saw.
 *
 * Steps rather than an exact fit, so the screens of one hub land on the same
 * one or two sizes instead of each having its own.
 */
export const TITLE_SIZES = [34, 30, 26, 22] as const;

/** The title's line height, as a share of its size. */
export const TITLE_LINE = 1.18;

/** Tracking, as a share of the size. The bigger the type, the tighter it is set. */
export const TITLE_TRACKING = -0.045;

const NARROW = new Set("iljtfrI.,'’:;!|()- ".split(''));
const WIDE = new Set('mwMW&@%'.split(''));

/** A title's width in ems, tracking included. A little generous, so a guess that is off doesn't cut a letter. */
export function titleWidthEm(title: string): number {
  let em = 0;
  for (const ch of title) {
    const glyph = NARROW.has(ch) ? 0.36
      : WIDE.has(ch) ? 0.88
      : ch !== ch.toLowerCase() ? 0.68
      : 0.58;
    em += glyph + TITLE_TRACKING;
  }
  return em;
}

/** The size for `title` in `available` points. The smallest step when none fits: the title then ends in an ellipsis. */
export function titleSize(title: string, available: number): number {
  const em = titleWidthEm(title);
  return TITLE_SIZES.find(size => em * size <= available) ?? TITLE_SIZES[TITLE_SIZES.length - 1];
}

/**
 * A pushed page's title (`DetailHeader`): a name somebody gave a project or a
 * recipe, so it may wrap. The largest step it fits on one line at, then the
 * wrapping step, and one smaller for a name that would run past two lines. Never
 * larger than the title of the screen it was opened from.
 */
export const PAGE_TITLE_SIZES = [TITLE_SIZES[0], 30, 28] as const;
export const PAGE_TITLE_LONG = 24;
/** How much of two lines a name can really fill, since it breaks at a space. */
const TWO_LINES = 1.75;

export function pageTitleSize(title: string, available: number): number {
  const em = titleWidthEm(title);
  const wrapping = PAGE_TITLE_SIZES[PAGE_TITLE_SIZES.length - 1];
  return PAGE_TITLE_SIZES.find(size => em * size <= available)
    ?? (em * wrapping <= available * TWO_LINES ? wrapping : PAGE_TITLE_LONG);
}
