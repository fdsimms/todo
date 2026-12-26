export {};

const { removedMarks } = require('../../scripts/removed-decisions.cjs') as {
  removedMarks: (diff: string) => { file: string; text: string }[];
};

const diff = (...lines: string[]): string => ['diff --git a/src/a.ts b/src/a.ts', '--- a/src/a.ts', '+++ b/src/a.ts', '@@ -1 +1 @@', ...lines].join('\n');

describe('removedMarks', () => {
  it('finds a removed line that says the owner chose something, and its file', () => {
    expect(removedMarks(diff("-// Due, then new (the owner's choice, 25 December 2026).", '+// New, then due.'))).toEqual([
      { file: 'src/a.ts', text: "Due, then new (the owner's choice, 25 December 2026)." },
    ]);
  });

  it('leaves out one that only moved or was indented', () => {
    expect(removedMarks(diff('-// The owner picked this one.', '+    // The owner picked this one.'))).toEqual([]);
  });

  it('leaves out other removed lines, and one that asks rather than tells', () => {
    expect(removedMarks(diff('-// Sorted by name.', "-// Turning it off instead is the owner's call."))).toEqual([]);
  });
});
