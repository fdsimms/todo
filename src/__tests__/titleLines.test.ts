import { MAX_TITLE_LINES, noteTitleLines, titleLineKey, titleLinesOf } from '../utils/titleLines';

describe('titleLines', () => {
  it('is unknown until measured, then the same for every page that asks', () => {
    const key = titleLineKey('week|system|1', 47.4, 'Office hours');
    expect(titleLinesOf(key)).toBeUndefined();
    expect(noteTitleLines(key, 2)).toBe(true);
    expect(titleLinesOf(titleLineKey('week|system|1', 47.1, 'Office hours'))).toBe(2);
  });

  it('says when a count is not news', () => {
    const key = titleLineKey('week|system|1', 50, 'Stand up');
    expect(noteTitleLines(key, 1)).toBe(true);
    expect(noteTitleLines(key, 1)).toBe(false);
    expect(noteTitleLines(key, 2)).toBe(true);
  });

  it('keeps widths and typefaces apart', () => {
    noteTitleLines(titleLineKey('week|system|1', 60, 'Planning'), 1);
    expect(titleLinesOf(titleLineKey('week|system|1', 47, 'Planning'))).toBeUndefined();
    expect(titleLinesOf(titleLineKey('week|nunito|1', 60, 'Planning'))).toBeUndefined();
    expect(titleLinesOf(titleLineKey('week|system|1.2', 60, 'Planning'))).toBeUndefined();
  });

  it('starts over instead of growing without end', () => {
    for (let i = 0; i <= MAX_TITLE_LINES; i += 1) noteTitleLines(titleLineKey('f', 10, `t${i}`), 1);
    expect(titleLinesOf(titleLineKey('f', 10, `t${MAX_TITLE_LINES}`))).toBe(1);
    expect(titleLinesOf(titleLineKey('f', 10, 't0'))).toBeUndefined();
  });
});
