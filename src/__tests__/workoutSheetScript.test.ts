import * as fs from 'fs';
import * as path from 'path';
import type { WorkoutSession, WorkoutSet } from '../types';
import { workoutSheetPayload } from '../utils/workoutSheet';

/**
 * `docs/workout-sheet/Code.gs` is the half of this feature that runs on the
 * sheet, and nothing else would fail if it and `workoutSheetPayload` drifted
 * apart. This runs the real script against a fake spreadsheet, fed what the
 * app actually builds.
 */

const SOURCE = fs.readFileSync(path.join(__dirname, '../../docs/workout-sheet/Code.gs'), 'utf8');

type Cell = unknown;

function fakeBook() {
  const tabs = new Map<string, { rows: Cell[][]; hidden: number[] }>();
  const sheetFor = (name: string) => {
    const tab = tabs.get(name)!;
    const sheet: Record<string, unknown> = {
      getLastRow: () => tab.rows.length,
      getRange(r: number | string, c?: number, nr = 1, nc = 1) {
        if (typeof r === 'string') return { setNumberFormat: () => undefined };
        const range: Record<string, unknown> = {
          getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (tab.rows[r - 1 + i] ?? [])[(c as number) - 1 + j] ?? '')),
          setValues(values: Cell[][]) {
            values.forEach((row, i) => {
              const target = (tab.rows[r - 1 + i] ??= []);
              row.forEach((v, j) => { target[(c as number) - 1 + j] = v; });
            });
            return range;
          },
          setFontWeight: () => range,
        };
        return range;
      },
      deleteRow: (n: number) => { tab.rows.splice(n - 1, 1); },
      setFrozenRows: () => undefined,
      hideColumns: (col: number) => { tab.hidden.push(col); },
    };
    return sheet;
  };
  return {
    tabs,
    book: {
      getSheetByName: (name: string) => (tabs.has(name) ? sheetFor(name) : null),
      insertSheet: (name: string) => { tabs.set(name, { rows: [], hidden: [] }); return sheetFor(name); },
    },
  };
}

const PLACEHOLDER = 'PASTE_A_LONG_RANDOM_TOKEN_HERE';

/** The script as the person pastes it, with `TOKEN` set as they would set it (or left as shipped, for null). */
function loadScript(fake: ReturnType<typeof fakeBook>, token: string | null = 'secret') {
  const source = token === null ? SOURCE : SOURCE.replace(`const TOKEN = '${PLACEHOLDER}';`, `const TOKEN = '${token}';`);
  const globals = {
    SpreadsheetApp: { getActiveSpreadsheet: () => fake.book },
    LockService: { getScriptLock: () => ({ waitLock: () => undefined, releaseLock: () => undefined }) },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (text: string) => ({ text, setMimeType() { return this; } }),
    },
  };
  const run = new Function(...Object.keys(globals), `${source}\nreturn { doPost, doGet };`);
  const { doPost, doGet } = run(...Object.values(globals)) as { doPost: (e: unknown) => { text: string }; doGet: () => { text: string } };
  const post = (body: unknown) => JSON.parse(doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } }).text);
  return { post, get: () => JSON.parse(doGet().text) };
}

const session: WorkoutSession = {
  id: 's1', routineId: null, programId: null, taskId: null, title: 'Pull / Push / Legs',
  startedAt: new Date(2026, 11, 2, 16, 39, 0).toISOString(), endedAt: new Date(2026, 11, 2, 17, 30, 0).toISOString(),
  notes: '', effort: null, healthWorkoutId: null, healthWritePending: false, measuredOnWatch: false, timesEdited: false,
};
let n = 0;
const set = (over: Partial<WorkoutSet>): WorkoutSet => ({
  id: `x${n++}`, sessionId: 's1', exerciseId: 'lib:goblet-squat', position: 0, setIndex: 0, kind: 'working',
  weightKg: 43.091, reps: 10, durationSeconds: null, distanceM: null, rpe: null,
  completedAt: '2026-12-02T21:00:00.000Z', supersetKey: null, note: null, ...over,
});
const payload = (sets: WorkoutSet[], s = session) => ({ token: 'secret', ...workoutSheetPayload(s, sets, [], 'lb', 'm')! });

describe('Code.gs', () => {
  it('creates the tab with a header and hides the key column', () => {
    const fake = fakeBook();
    expect(loadScript(fake).post(payload([set({})]))).toEqual({ ok: true });
    const tab = fake.tabs.get('dundundun')!;
    expect(tab.rows[0]).toEqual(['Date', 'Workout', 'Exercise', 'Sets', 'Notes', 'Key']);
    expect(tab.hidden).toEqual([6]);
  });

  it('writes one row per exercise as the app builds them', () => {
    const fake = fakeBook();
    const sets = [set({}), set({ setIndex: 1, reps: 9 }), set({ position: 1, exerciseId: 'lib:pull-up', weightKg: null, reps: 5 })];
    loadScript(fake).post(payload(sets));
    const [, goblet, pullUp] = fake.tabs.get('dundundun')!.rows;
    expect(goblet.slice(1)).toEqual(['Pull / Push / Legs', 'Goblet squat', '95 × 10, 9', '', 's1:lib:goblet-squat']);
    expect(goblet[0]).toEqual(new Date(2026, 11, 2));
    expect(pullUp.slice(2, 4)).toEqual(['Pull-up', 'BW × 5']);
  });

  it('replaces a workout\'s rows when it is sent again, and drops an exercise taken out of it', () => {
    const fake = fakeBook();
    const script = loadScript(fake);
    script.post(payload([set({}), set({ position: 1, exerciseId: 'lib:pull-up', weightKg: null, reps: 5 })]));
    script.post(payload([set({ reps: 12 })]));
    const rows = fake.tabs.get('dundundun')!.rows;
    expect(rows).toHaveLength(2);
    expect(rows[1][3]).toBe('95 × 12');
  });

  it('keeps other workouts\' rows when one is sent again', () => {
    const fake = fakeBook();
    const script = loadScript(fake);
    script.post(payload([set({})]));
    script.post(payload([set({ sessionId: 's2' })], { ...session, id: 's2' }));
    script.post(payload([set({ reps: 11 })]));
    const rows = fake.tabs.get('dundundun')!.rows;
    expect(rows.map(r => r[5])).toEqual(['Key', 's1:lib:goblet-squat', 's2:lib:goblet-squat']);
    expect(rows[1][3]).toBe('95 × 11');
  });

  it('refuses a wrong token, and a script left on the placeholder', () => {
    const fake = fakeBook();
    expect(loadScript(fake).post({ ...payload([set({})]), token: 'nope' })).toEqual({ ok: false, error: 'unauthorized' });
    expect(fake.tabs.size).toBe(0);
    expect(loadScript(fakeBook(), null).post({ ...payload([set({})]), token: PLACEHOLDER })).toEqual({ ok: false, error: 'unauthorized' });
  });

  it('refuses a body it cannot read, or a version it does not know, saying why', () => {
    const script = loadScript(fakeBook());
    expect(script.post('not json')).toMatchObject({ ok: false, error: 'bad request' });
    expect(script.post({ ...payload([set({})]), version: 2 })).toMatchObject({ ok: false, error: 'bad request' });
  });

  it('answers a browser visit', () => {
    expect(loadScript(fakeBook()).get().ok).toBe(true);
  });
});
