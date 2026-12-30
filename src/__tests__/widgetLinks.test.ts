import { readFileSync } from 'fs';
import { join } from 'path';
import { menuDestinations } from '../utils/navHubs';
import { resolveScreen } from '../utils/screenLinks';

// The Links widget names each screen by its route (`LinksWidgetScreen` in
// targets/todo-widget/WidgetConfigIntents.swift) and opens it with
// `dundundun://open?screen=<route>`, apart from the two that open a recording
// sheet. Swift can't be compiled here, so this reads
// the enum's source: a route renamed or removed in the app fails here, not as a
// tile that does nothing on someone's Home Screen.
const source = readFileSync(join(__dirname, '..', '..', 'targets', 'todo-widget', 'WidgetConfigIntents.swift'), 'utf8');
const enumBody = source.slice(source.indexOf('enum LinksWidgetScreen'), source.indexOf('struct LinksWidgetIntent'));
const cases = [...enumBody.matchAll(/^\s*case (\w+) = "(\w+)"$/gm)].map(m => ({ name: m[1], route: m[2] }));

describe('Links widget screens', () => {
  const destinations = menuDestinations({
    kitchenEnabled: true,
    simpleMode: false,
    counts: { stacks: 1, templates: 1, people: 1, mood: 1, medications: 1, foodLog: 1, journal: 1, dreams: 1, notes: 1, workouts: 1 },
    screenTimeSupported: true,
    workoutsEnabled: true,
    writingEnabled: true,
  });

  it('reads the Swift enum', () => {
    expect(cases.length).toBeGreaterThan(30);
  });

  it.each(cases.map(c => [c.name, c.route]))('%s opens a screen the app resolves (%s)', (_name, route) => {
    expect(resolveScreen(route, destinations)).toBe(route);
  });

  // What the app does with these two links is deepLinks.test.ts's to check.
  it.each([
    ['weight', 'dundundun://weight?log=1&stay=1'],
    ['bloodPressure', 'dundundun://bloodpressure?log=1&stay=1'],
  ])('%s opens its recording sheet and stays on its screen', (name, url) => {
    expect(enumBody).toContain(`case .${name}: return URL(string: "${url}")!`);
  });

  it('gives every case a label', () => {
    for (const { name } of cases) {
      expect(enumBody.match(new RegExp(`case \\.${name}: return "[^"]+"`, 'g'))?.length).toBe(1);
    }
    expect(enumBody).toMatch(/\.today: "Today"/);
  });

  it('draws each tile with the icon its menu row has', () => {
    const drawn = Object.fromEntries([...enumBody.matchAll(/case \.(\w+): return BeatIcon\.(\w+)$/gm)].map(m => [m[1], `beat-${m[2]}`]));
    const menu = Object.fromEntries(cases.map(c => [c.name, destinations.find(d => d.route === c.route)?.icon]));
    expect(drawn).toEqual(menu);
  });

  it('gives every case one area color', () => {
    const area = enumBody.slice(enumBody.indexOf('var area: WidgetSectionColor'));
    const named = [...area.matchAll(/^\s*case ((?:\.\w+(?:, )?)+): return \.\w+$/gm)].flatMap(m => m[1].split(', ').map(n => n.slice(1)));
    expect(named.sort()).toEqual(cases.map(c => c.name).sort());
  });

  it('lists each route once', () => {
    expect(new Set(cases.map(c => c.route)).size).toBe(cases.length);
  });
});
