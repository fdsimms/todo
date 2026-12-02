import { readFileSync } from 'fs';
import { join } from 'path';
import { menuDestinations } from '../utils/navHubs';
import { resolveScreen } from '../utils/screenLinks';

// The Links widget names each screen by its route (`LinksWidgetScreen` in
// targets/todo-widget/WidgetConfigIntents.swift) and opens it with
// `dundundun://open?screen=<route>`. Swift can't be compiled here, so this reads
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

  it('gives every case a label and a symbol', () => {
    for (const { name } of cases) {
      expect(enumBody).toContain(`case .${name}: return "`);
      expect(enumBody.match(new RegExp(`case \\.${name}: return "[^"]+"`, 'g'))?.length).toBe(2);
    }
    expect(enumBody).toMatch(/\.today: "Today"/);
  });

  it('lists each route once', () => {
    expect(new Set(cases.map(c => c.route)).size).toBe(cases.length);
  });
});
