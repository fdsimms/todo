import { factLines } from '../utils/factLines';

describe('factLines', () => {
  it('gives each fact a line, capitalized, and drops the empty ones', () => {
    expect(factLines(['opened Aug 12', null, '', undefined, false, 'Use by tomorrow']))
      .toEqual(['Opened Aug 12', 'Use by tomorrow']);
    expect(factLines([])).toEqual([]);
  });
});
