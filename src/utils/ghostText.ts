import type { TextStyle, ViewStyle } from 'react-native';

/** The parts of a text's style that place it, rather than say how its letters look. */
const BOX_KEYS = [
  'margin', 'marginTop', 'marginBottom', 'marginLeft', 'marginRight', 'marginHorizontal', 'marginVertical',
  'marginStart', 'marginEnd',
  'padding', 'paddingTop', 'paddingBottom', 'paddingLeft', 'paddingRight', 'paddingHorizontal', 'paddingVertical',
  'flex', 'flexGrow', 'flexShrink', 'flexBasis', 'alignSelf',
  'width', 'minWidth', 'maxWidth', 'height', 'minHeight', 'maxHeight',
  'position', 'top', 'bottom', 'left', 'right',
] as const;

/**
 * A text style cut in two for its loading shape: `box` goes on the view that
 * takes the text's place, `text` on the letters the gray bar is measured from.
 *
 * Cut rather than copied, because a margin left on both would be counted twice
 * and move everything under it once the real words arrive.
 */
export function splitTextStyle(style: TextStyle | undefined): { box: ViewStyle; text: TextStyle } {
  const box: Record<string, unknown> = {};
  const text: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(style ?? {})) {
    if ((BOX_KEYS as readonly string[]).includes(key)) box[key] = value;
    else text[key] = value;
  }
  return { box: box as ViewStyle, text: text as TextStyle };
}

/** Where a bar sits across its box: the side its words will be set against. */
export function ghostAlign(textAlign: TextStyle['textAlign']): ViewStyle['justifyContent'] {
  if (textAlign === 'center') return 'center';
  return textAlign === 'right' ? 'flex-end' : 'flex-start';
}
