import { beatGlyph, beatIconFromRef, beatIconWords, isBeatIconName } from '../utils/beatIcon';
import { BEAT_GLYPHS } from '../theme/beatGlyphs';

describe('the app\'s own icons by name', () => {
  it('reads a prefixed name, and leaves an Ionicons one alone', () => {
    expect(beatIconFromRef('beat-cart')).toBe('cart');
    expect(beatIconFromRef('cart')).toBeNull();
    expect(beatIconFromRef('beat-nothing')).toBeNull();
  });

  it('knows its own names, and nothing an object is born with', () => {
    expect(isBeatIconName('cart')).toBe(true);
    expect(isBeatIconName('toString')).toBe(false);
    expect(isBeatIconName(null)).toBe(false);
  });

  it('gives each icon two characters of its own', () => {
    const codes = Object.values(BEAT_GLYPHS).flat();
    expect(new Set(codes).size).toBe(codes.length);
    expect(beatGlyph('cart')).not.toBe(beatGlyph('cart', true));
  });

  it('says a name as words', () => {
    expect(beatIconWords('calendarAdd')).toBe('calendar add');
  });
});
