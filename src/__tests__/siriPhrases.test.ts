import fs from 'fs';
import path from 'path';
import { siriPhraseSections, siriPhrasesSummary } from '../utils/siriPhrases';

const IOS_DIR = path.join(__dirname, '..', '..', 'modules', 'todo-widget-bridge', 'ios');
const ALL_ON = { kitchenEnabled: true, workoutsEnabled: true };
const ALL_OFF = { kitchenEnabled: false, workoutsEnabled: false };

const titles = (on: typeof ALL_ON) => siriPhraseSections(on).map(s => s.title);
const said = (on: typeof ALL_ON) => siriPhraseSections(on).flatMap(s => s.phrases.map(p => p.say));

describe('siriPhraseSections', () => {
  // The list is called "Everything you can say", so an intent with no example makes that untrue.
  it('has an example for every intent Siri can use, and none for one that is gone', () => {
    const source = fs.readdirSync(IOS_DIR)
      .filter(f => f.endsWith('.swift'))
      .map(f => fs.readFileSync(path.join(IOS_DIR, f), 'utf8'))
      .join('\n');
    const tools = [...source.matchAll(/^@AppIntent\(\.tool\)\nstruct (\w+): AppIntent \{/gm)].map(m => m[1]);
    const listed = siriPhraseSections(ALL_ON).flatMap(s => s.phrases.map(p => p.intent));
    expect(tools.length).toBeGreaterThan(20);
    expect([...new Set(listed)].sort()).toEqual([...tools].sort());
  });

  it('lists each example once', () => {
    expect(new Set(said(ALL_ON)).size).toBe(said(ALL_ON).length);
  });

  it('leaves out what belongs to a part of the app that is off', () => {
    expect(said({ ...ALL_ON, kitchenEnabled: false })).not.toContain('What’s for dinner?');
    expect(said({ ...ALL_ON, kitchenEnabled: false })).toContain('8 reps at 135');
    expect(said({ ...ALL_ON, workoutsEnabled: false })).not.toContain('8 reps at 135');
    expect(said({ ...ALL_ON, workoutsEnabled: false })).toContain('Next step');
  });

  it('names only what is on in the section for full hands, and drops it when nothing is', () => {
    expect(titles(ALL_ON)).toEqual(['Ask', 'Tasks', 'Cooking, workouts and shopping', 'Logging']);
    expect(titles({ ...ALL_ON, kitchenEnabled: false })).toEqual(['Ask', 'Tasks', 'Workouts', 'Logging']);
    expect(titles({ ...ALL_ON, workoutsEnabled: false })).toEqual(['Ask', 'Tasks', 'Cooking and shopping', 'Logging']);
    expect(titles(ALL_OFF)).toEqual(['Ask', 'Tasks', 'Logging']);
  });
});

describe('siriPhrasesSummary', () => {
  it('says what the sheet covers', () => {
    expect(siriPhrasesSummary(ALL_ON)).toBe('Questions, tasks, cooking, workouts, shopping and logging');
    expect(siriPhrasesSummary(ALL_OFF)).toBe('Questions, tasks and logging');
  });
});
