/**
 * Nothing in the app may render `SafeAreaView`. A screen pads itself from
 * `useSafeAreaInsets` (`paddingTop: insets.top`) instead.
 *
 * On iOS the component is laid out with no inset first, and the real one comes
 * back through the JS thread, which is busy building the screen that was just
 * opened. So the first frame draws the whole screen under the status bar, and
 * it drops into place after. `useSafeAreaInsets` already has the figure when
 * the screen first renders. Nothing at the call site says the component's inset
 * is late, so the drop is easily put down to scrolling or to loading instead.
 *
 * Reads the source rather than the module graph, the same as
 * `noRawModal.test.ts`: there are no component tests, so a JSX tag is only
 * ever text as far as the suite is concerned.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { sourceFiles } from '../testSupport/sourceFiles';

const SRC = join(__dirname, '..');
const APP = join(SRC, '..', 'App.tsx');

/** `<SafeAreaView` as a tag, never `<SafeAreaProvider`. */
const TAG = /<SafeAreaView[\s/>]/;

/** `SafeAreaView` in an import block, under its own name or another, from either package that has one. */
function importsSafeAreaView(source: string): boolean {
  const blocks = source.matchAll(/import\s*\{([^}]*)\}\s*from\s*'(?:react-native|react-native-safe-area-context)';/g);
  for (const block of blocks) {
    if (block[1].split(',').some(s => /^(?:type\s+)?SafeAreaView(?:\s+as\s+\w+)?$/.test(s.trim()))) return true;
  }
  return false;
}

const files = [...sourceFiles(SRC).filter(f => !f.includes('__tests__')), APP]
  .map(f => ({ rel: f === APP ? 'App.tsx' : f.slice(SRC.length + 1), src: readFileSync(f, 'utf8') }));

describe('SafeAreaView usage', () => {
  it('scans a realistic number of files', () => {
    // Guards the walk itself: a broken path would make every assertion below
    // pass against nothing at all.
    expect(files.length).toBeGreaterThan(200);
  });

  it('matches the patterns it is meant to', () => {
    // Guards the patterns, so a rename can't leave the check quietly vacuous.
    expect(TAG.test("<SafeAreaView style={styles.root} edges={['top']}>")).toBe(true);
    expect(TAG.test('<SafeAreaProvider>')).toBe(false);
    expect(importsSafeAreaView("import { SafeAreaView } from 'react-native-safe-area-context';")).toBe(true);
    expect(importsSafeAreaView("import { SafeAreaView as Safe, View } from 'react-native';")).toBe(true);
    expect(importsSafeAreaView("import {\n  SafeAreaProvider,\n  SafeAreaView,\n} from 'react-native-safe-area-context';")).toBe(true);
    expect(importsSafeAreaView("import { useSafeAreaInsets } from 'react-native-safe-area-context';")).toBe(false);
  });

  it('renders no <SafeAreaView>', () => {
    const offenders = files.filter(f => TAG.test(f.src)).map(f => f.rel);
    expect(offenders).toEqual([]);
  });

  it('imports SafeAreaView nowhere', () => {
    const offenders = files.filter(f => importsSafeAreaView(f.src)).map(f => f.rel);
    expect(offenders).toEqual([]);
  });
});
