/**
 * `const store = useX.getState(); store.initialize();` leaves `store` holding
 * the lists from before the reload, so reading them finds rows that are gone
 * and misses rows that are there. `reloaded(useX)` (replica.ts) takes the state
 * after.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(__dirname, '..');

it('takes no store state from before its reload', () => {
  const offenders = readdirSync(SRC)
    .filter(file => file.endsWith('.ts'))
    .filter(file => /(\w+) = \w+\.getState\(\);\s*\1\.initialize\(\)/.test(readFileSync(join(SRC, file), 'utf8')));
  expect(offenders).toEqual([]);
});
