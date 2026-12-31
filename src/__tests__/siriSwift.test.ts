/**
 * The Swift half of the Siri tools, read as text: nothing in this repo compiles
 * it, and a kind, a queue or a case spelled one way in Swift and another in
 * siriRequests.ts builds on both sides and only fails out loud, as Siri saying
 * it didn't understand.
 */
import fs from 'fs';
import path from 'path';
import { MEAL_SLOTS } from '../types';
import { parseSiriRequests, SIRI_MAX_UNITS } from '../utils/siriRequests';

const IOS_DIR = path.join(__dirname, '..', '..', 'modules', 'todo-widget-bridge', 'ios');
const swift = new Map(
  fs.readdirSync(IOS_DIR).filter(f => f.endsWith('.swift')).map(f => [f, fs.readFileSync(path.join(IOS_DIR, f), 'utf8')]),
);
const source = [...swift.values()].join('\n');

/** The fields one call of `SiriRequest(...)` passes, by name. */
function requestCalls(): { kind: string; fields: string[]; queue: string | null }[] {
  return [...source.matchAll(/\bSiriRequest\((kind: "[^)]*)\)/g)].map(([, args]) => ({
    kind: /kind: "(\w+)"/.exec(args)?.[1] ?? '',
    fields: [...args.matchAll(/(\w+):/g)].map(m => m[1]).filter(f => f !== 'kind'),
    queue: /queue: "(\w+)"/.exec(args)?.[1] ?? null,
  }));
}

/** A value the app would accept for each field. */
const SAMPLE: Record<string, unknown> = {
  title: 'Buy stamps', project: 'Errands', when: 'tomorrow', task: 'Laundry', amount: 2, person: 'Sam', idea: 'A kite',
  medicationId: 'ibuprofen', name: 'Ibuprofen', slot: 'dinner', day: 'tomorrow', nutrient: 'sodium', move: 'back',
  ingredient: 'flour', item: 'Milk', reps: 8, weight: 135, queue: 'task',
};

const read = (raw: Record<string, unknown>) => parseSiriRequests(JSON.stringify([{ id: 'r1', ...raw }]))[0];

/** The raw values of a Swift `enum X: String, AppEnum`. */
function enumValues(name: string): string[] {
  const body = new RegExp(`enum ${name}: String, AppEnum \\{([\\s\\S]*?)static var`).exec(source)?.[1] ?? '';
  return [...body.matchAll(/^\s*case (\w+)(?: = "(\w+)")?$/gm)].map(m => m[2] ?? m[1]);
}

describe('the Siri intents and the app agree', () => {
  const calls = requestCalls();

  it('finds the requests', () => {
    expect(calls.length).toBeGreaterThan(12);
  });

  it.each(calls.filter(c => c.kind !== 'capture').map(c => [c.kind, c.fields] as const))('reads every field of %s', (kind, fields) => {
    const sent = Object.fromEntries(fields.map(f => [f, SAMPLE[f]]));
    expect(read({ kind, ...sent })).toMatchObject({ kind, ...sent });
  });

  it('knows every queue an intent says it wrote to', () => {
    const queues = [
      ...[...source.matchAll(/siriCapture\(\s*"(\w+)"/g)].map(m => m[1]),
      ...calls.flatMap(c => (c.queue ? [c.queue] : [])),
    ];
    expect(new Set(queues)).toEqual(new Set(['task', 'dose', 'journal', 'food', 'disposal', 'shortcut', 'workout']));
    for (const queue of queues) expect(read({ kind: 'capture', queue })).toMatchObject({ kind: 'capture', queue });
  });

  it('spells the choices the same way', () => {
    expect(enumValues('MealSlotAppEnum')).toEqual([...MEAL_SLOTS]);
    expect(enumValues('SiriDayAppEnum')).toEqual(['today', 'tomorrow']);
    expect(enumValues('CookMoveAppEnum')).toEqual(['next', 'back', 'repeat']);
    for (const move of enumValues('CookMoveAppEnum')) expect(read({ kind: 'cookStep', move })).toMatchObject({ move });
    expect(source).toContain(`inclusiveRange: (1, ${SIRI_MAX_UNITS})`);
  });

  // An app with any tool loses its Siri phrases (Apple, "Bringing custom actions
  // and content to Siri"), so an intent left behind is one Siri stops hearing.
  it('makes a tool of every intent somebody could say', () => {
    const intents = [...source.matchAll(/^(@AppIntent\(\.tool\)\n)?struct (\w+): AppIntent \{([\s\S]*?)\n\}/gm)]
      .map(([, tool, name, body]) => ({ name, tool: !!tool, hidden: body.includes('isDiscoverable: Bool = false') }));
    const notTools = intents.filter(i => !i.tool).map(i => i.name).sort();
    // Run by the widget's buttons, by a tag, and by the Lock Screen's activities.
    expect(intents.filter(i => !i.tool && !i.hidden).map(i => i.name)).toEqual(['ToggleKeyLockIntent']);
    expect(notTools).toEqual(expect.arrayContaining(['CompleteTaskIntent', 'LogDoseButtonIntent']));
    const phrases = [...(swift.get('AddTaskIntent.swift') ?? '').matchAll(/^\s*intent: (\w+)\(/gm)].map(m => m[1]);
    expect(phrases).toHaveLength(10);
    for (const name of phrases) expect(intents.find(i => i.name === name)).toMatchObject({ tool: true });
  });

  it('describes every parameter of a tool, since Siri fills it from that', () => {
    const tools = [...source.matchAll(/^@AppIntent\(\.tool\)\nstruct (\w+): AppIntent \{([\s\S]*?)\n\}/gm)];
    const bare = tools.flatMap(([, name, body]) =>
      [...body.matchAll(/@Parameter\(([\s\S]*?)\)\n\s*var (\w+)/g)]
        .filter(([, args]) => !args.includes('description:'))
        .map(([, , field]) => `${name}.${field}`));
    expect(bare).toEqual([]);
  });
});
