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
 * how `AppFrame` knows to paint the window's sides to match. A screen painted in it in
 * only some of its views says so with `useCardPage` as they change.
 *
 * Source text rather than the module graph, as `noUncappedOverlay.test.ts` does:
 * there are no component tests, so a file is only ever text to this suite.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { CARD_PAGE_ROUTES, DASHBOARD_ROUTES } from '../utils/columnCap';

const SRC = join(__dirname, '..');
const read = (relative: string) => readFileSync(join(SRC, relative), 'utf8');

const NAVIGATOR = read(join('navigation', 'AppNavigator.tsx'));

/** Every route and the component it shows: the tabs, and the screens pushed over them. */
function registeredScreens(): [route: string, component: string][] {
  const tabs = [...NAVIGATOR.matchAll(/^\s*(\w+): freezeWhenBlurred\((\w+)\)/gm)];
  const pushed = [...NAVIGATOR.matchAll(/^\s*name="(\w+)"\n\s*component=\{(\w+Screen)\}/gm)];
  return [...tabs, ...pushed].map(m => [m[1], m[2]]);
}

/** The file a screen is imported from, read off the navigator's own imports. */
function screenFileFor(component: string): string {
  const imported = NAVIGATOR.match(new RegExp(`import \\{[^}]*\\b${component}\\b[^}]*\\} from '\\.\\./screens/([\\w/]+)'`));
  if (!imported) throw new Error(`could not find where ${component} is imported from`);
  return join('screens', `${imported[1]}.tsx`);
}

/** Every route whose screen's source matches. */
function routesWhoseScreen(matches: RegExp): Set<string> {
  return new Set(registeredScreens().filter(([, component]) => matches.test(read(screenFileFor(component)))).map(([route]) => route));
}

it('finds both the tabs and the screens pushed over them', () => {
  const routes = registeredScreens().map(([route]) => route);
  expect(routes).toEqual(expect.arrayContaining(['Today', 'Workouts', 'MoodHistory', 'ProjectDetail']));
});

it('the dashboard routes are the screens that render a WideScroll', () => {
  expect(routesWhoseScreen(/<WideScroll\b/)).toEqual(new Set(DASHBOARD_ROUTES));
});

it('the card page routes are the screens painted in the page color', () => {
  const sometimes = routesWhoseScreen(/\buseCardPage\(/);
  expect([...sometimes].filter(route => CARD_PAGE_ROUTES.has(route))).toEqual([]);
  expect(routesWhoseScreen(/backgroundColor: colors\.page\b/)).toEqual(new Set([...CARD_PAGE_ROUTES, ...sometimes]));
});
