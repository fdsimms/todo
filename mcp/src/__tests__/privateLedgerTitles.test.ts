/**
 * An Activity entry about a health or journal record is titled by kind.
 *
 * The Activity log syncs through iCloud, and the tables these entries are about
 * are withheld from it (`HEALTH_SYNC_TABLES`). A title is stored, so a medicine's,
 * a symptom's or a food's name used as one went to iCloud beside the log that didn't.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const PRIVATE = ['medication', 'mood', 'food', 'milestone', 'experiment', 'journal', 'workout'];
/** What a title may be: fixed text, a choice between fixed texts, or the day. */
const BY_KIND = /^(?:'[^']*'|entry\.dayKey|entry\.kind === '\w+' \? '[^']*' : entry\.kind === '\w+' \? '[^']*' : '[^']*')$/;

export function namedPrivateTitles(source: string): string[] {
  const entry = new RegExp(`subject: '(${PRIVATE.join('|')})', title: (.*?), (?:taskId|recordId|note|count)\\b`, 'g');
  return [...source.matchAll(entry)].filter(m => !BY_KIND.test(m[2])).map(m => `${m[1]}: ${m[2]}`);
}

describe('private ledger titles', () => {
  const source = readFileSync(join(__dirname, '..', 'agentLedger.ts'), 'utf8');

  it('finds a title that names the record', () => {
    expect(namedPrivateTitles("log({ action: 'edited', subject: 'medication', title: entry.name, taskId: null })")).toEqual(['medication: entry.name']);
  });

  it('reads every entry about a private record', () => {
    const written = source.match(new RegExp(`subject: '(${PRIVATE.join('|')})'`, 'g')) ?? [];
    const read = source.match(new RegExp(`subject: '(${PRIVATE.join('|')})', title: .*?, (?:taskId|recordId|note|count)\\b`, 'g')) ?? [];
    expect(written.length).toBeGreaterThan(20);
    expect(read.length).toBe(written.length);
  });

  it('titles each one by kind', () => {
    expect(namedPrivateTitles(source)).toEqual([]);
  });
});
