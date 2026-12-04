/**
 * Every write tool field that defaults to now is declared with `happenedAt`
 * (server.ts), so the write guard pins it to the moment of the preview
 * (`pinNow`, confirmWrites.ts). Written as a bare `z.string().optional()`, the
 * confirm takes its own moment instead, and an entry agreed to after the day
 * rolled over lands on the next day under a preview that named the day before.
 *
 * A source scan, the same shape as `settingsCoverage.test.ts`: it reads the
 * field's own description, which says "Default now" or "Defaults to now".
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Fields that default to now on purpose, unpinned, with the reason. */
const NOT_PINNED: Record<string, string> = {
  completedAt: 'complete_task: undecided whether a delayed confirm completes at the preview or the confirm.',
};

describe('happenedAt', () => {
  it('declares every write tool field that defaults to now', () => {
    const source = readFileSync(join(__dirname, '..', 'server.ts'), 'utf8');
    const bare = [...source.matchAll(/(\w+): z\.string\(\)\.optional\(\)\s*\.describe\([^)]*Defaults? (?:to )?now/g)].map(m => m[1]);
    expect(bare.filter(name => !(name in NOT_PINNED))).toEqual([]);
    expect(source.match(/happenedAt\('/g)?.length ?? 0).toBeGreaterThanOrEqual(8);
  });
});
