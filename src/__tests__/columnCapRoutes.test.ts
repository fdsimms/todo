/**
 * A dashboard route and its screen's `WideScroll` have to agree.
 *
 * `columnCapFor` lifts the app's column to 1040pt for a route in
 * `DASHBOARD_ROUTES`, and `WideScroll` is what deals that width into two columns
 * of cards. One without the other is a layout nobody drew: a listed route whose
 * screen has no `WideScroll` is one card stretched across 1040pt, and a screen
 * with a `WideScroll` that is not listed deals two columns into the 720pt cap,
 * about 350pt a card.
 *
 * The same goes for a screen painted in `colors.page` and `CARD_PAGE_ROUTES`, which is
 * how `AppFrame` knows to paint the window's sides to match.
 *
 * Source text rather than the module graph, as `noUncappedOverlay.test.ts` does:
 * there are no component tests, so a file is only ever text to this suite.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { CARD_PAGE_ROUTES, DASHBOARD_ROUTES } from '../utils/columnCap';

const SRC = join(__dirname, '..');
const read = (relative: string) => readFileSync(join(SRC, relative), 'utf8');

/** The file a tab route's screen is imported from, read off the navigator's own imports. */
function screenFileFor(route: string): string {
  const navigator = read(join('navigation', 'AppNavigator.tsx'));
  const registered = navigator.match(new RegExp(`^\\s*${route}: freezeWhenBlurred\\((\\w+)\\)`, 'm'));
  if (!registered) throw new Error(`${route} is not a tab screen in AppNavigator`);
  const imported = navigator.match(new RegExp(`import \\{[^}]*\\b${registered[1]}\\b[^}]*\\} from '\\.\\./screens/(\\w+)'`));
  if (!imported) throw new Error(`could not find where ${registered[1]} is imported from`);
  return join('screens', `${imported[1]}.tsx`);
}

/** Every tab route whose screen's source matches. */
function routesWhoseScreen(matches: RegExp): Set<string> {
  const navigator = read(join('navigation', 'AppNavigator.tsx'));
  const registered = [...navigator.matchAll(/^\s*(\w+): freezeWhenBlurred\(\w+\)/gm)].map(m => m[1]);
  return new Set(registered.filter(route => matches.test(read(screenFileFor(route)))));
}

it('the dashboard routes are the screens that render a WideScroll', () => {
  expect(routesWhoseScreen(/<WideScroll\b/)).toEqual(new Set(DASHBOARD_ROUTES));
});

it('the card page routes are the screens painted in the page color', () => {
  expect(routesWhoseScreen(/backgroundColor: colors\.page\b/)).toEqual(new Set(CARD_PAGE_ROUTES));
});
