import { ghostAlign, splitTextStyle } from '../utils/ghostText';

describe('splitTextStyle', () => {
  it('puts what places the text on the box and the rest on the letters', () => {
    const { box, text } = splitTextStyle({ fontSize: 15, lineHeight: 22, color: '#000', marginTop: 2, flex: 1 });
    expect(box).toEqual({ marginTop: 2, flex: 1 });
    expect(text).toEqual({ fontSize: 15, lineHeight: 22, color: '#000' });
  });

  it('never leaves a key on both halves, so no margin counts twice', () => {
    const { box, text } = splitTextStyle({ marginHorizontal: 8, paddingBottom: 4, width: 40, fontWeight: '600' });
    expect(Object.keys(box).filter(k => k in text)).toEqual([]);
  });

  it('reads no style as nothing to place', () => {
    expect(splitTextStyle(undefined)).toEqual({ box: {}, text: {} });
  });
});

describe('ghostAlign', () => {
  it('sets the bar against the side its words will be', () => {
    expect(ghostAlign('center')).toBe('center');
    expect(ghostAlign('right')).toBe('flex-end');
    expect(ghostAlign('left')).toBe('flex-start');
    expect(ghostAlign(undefined)).toBe('flex-start');
  });
});
