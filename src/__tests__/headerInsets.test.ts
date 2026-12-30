/**
 * A screen that draws a page header pads itself clear of the status bar.
 *
 * `HeaderField` colors the strip behind the status bar but leaves the padding
 * to the screen, so a screen without `paddingTop: insets.top` puts its title
 * and buttons under the clock. It typechecks and passes every other test.
 *
 * Checked per top-level function, so one component in a file of several can't
 * lean on a neighbour's padding. Reads the source, as `noRawModal.test.ts` does.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { sourceFiles } from '../testSupport/sourceFiles';

const SRC = join(__dirname, '..');
const HEADER = /<(ScreenHeader|DetailHeader|WorkoutModeHeader)\b/;
const PADDED = /paddingTop: insets\.top\b/;
/** The headers themselves, which the screen around them pads. */
const HEADERS = ['ScreenHeader.tsx', 'DetailHeader.tsx', 'WorkoutModeHeader.tsx'].map(f => join('components', f));

const parts = sourceFiles(SRC)
  .filter(path => path.endsWith('.tsx'))
  .map(path => ({ rel: path.slice(SRC.length + 1), src: readFileSync(path, 'utf8') }))
  .filter(f => !HEADERS.includes(f.rel))
  .flatMap(f => f.src.split(/^(?=(?:export )?(?:default )?function )/m).map(src => ({ rel: f.rel, src })))
  .filter(p => HEADER.test(p.src));

describe('page headers', () => {
  it('finds the headers it is checking', () => {
    // A broken walk or pattern would make the check below pass against nothing.
    expect(parts.length).toBeGreaterThan(40);
  });

  it('are drawn only by components that pad for the status bar', () => {
    const offenders = parts
      .filter(p => !PADDED.test(p.src))
      .map(p => `${p.rel}: ${p.src.match(/function (\w+)/)?.[1]}`);
    expect(offenders).toEqual([]);
  });
});
