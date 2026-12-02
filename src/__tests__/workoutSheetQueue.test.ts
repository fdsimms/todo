import { parsePending, withPending, withoutPending, workoutSheetUrlProblem } from '../utils/workoutSheetQueue';

describe('the waiting list', () => {
  it('reads nothing from an empty, missing or damaged value', () => {
    expect(parsePending(null)).toEqual([]);
    expect(parsePending('')).toEqual([]);
    expect(parsePending('{oops')).toEqual([]);
    expect(parsePending('{"a":1}')).toEqual([]);
  });

  it('keeps only ids, once each, in order', () => {
    expect(parsePending('["a","b",3,"","a"]')).toEqual(['a', 'b']);
  });

  it('adds a workout once, at the end, and takes one off', () => {
    expect(withPending(['a'], 'b')).toEqual(['a', 'b']);
    expect(withPending(['a', 'b'], 'a')).toEqual(['a', 'b']);
    expect(withoutPending(['a', 'b'], 'a')).toEqual(['b']);
  });
});

describe('workoutSheetUrlProblem', () => {
  it('accepts the address Apps Script gives a deployment', () => {
    expect(workoutSheetUrlProblem('https://script.google.com/macros/s/AKfycbx123/exec')).toBeNull();
    expect(workoutSheetUrlProblem('  https://script.google.com/a/macros/example.com/s/AKfycbx123/exec  ')).toBeNull();
  });

  it('asks for an address when there is none', () => {
    expect(workoutSheetUrlProblem('')).toMatch(/Paste/);
  });

  it('refuses anything that is not Google\'s own host, since the token goes with every send', () => {
    expect(workoutSheetUrlProblem('https://example.com/macros/s/x/exec')).toMatch(/script\.google\.com/);
    expect(workoutSheetUrlProblem('https://script.google.com.evil.example/macros/s/x/exec')).toMatch(/script\.google\.com/);
    expect(workoutSheetUrlProblem('http://script.google.com/macros/s/x/exec')).toMatch(/https/);
  });

  it('refuses the editor address, which does not end in /exec', () => {
    expect(workoutSheetUrlProblem('https://script.google.com/macros/s/x/dev')).toMatch(/\/exec/);
    expect(workoutSheetUrlProblem('not an address')).toMatch(/address/);
  });
});
