import {
  MOOD_EXPORT_COLUMNS,
  csvCell,
  moodExportCsv as exportWithDetails,
  moodExportFileName,
  moodExportSummary,
} from '../utils/moodExport';
import type { MoodLog } from '../types';
import type { SymptomDetail } from '../utils/symptomDetails';

// Most of this file is about the entries, so it exports without any symptom details.
const moodExportCsv = (logs: readonly MoodLog[]) => exportWithDetails(logs, []);

/** A local wall-clock time as the ISO instant the app stores, so the suite reads the same in any zone. */
const localIso = (local: string) => new Date(local).toISOString();

let n = 0;
function log(over: Partial<MoodLog> = {}): MoodLog {
  n++;
  return {
    id: over.id ?? `l${n}`,
    loggedAt: over.loggedAt ?? localIso('2026-08-17T09:00'),
    dayKey: over.dayKey ?? '2026-08-17',
    mood: over.mood === undefined ? 3 : over.mood,
    symptoms: over.symptoms ?? [],
    contextTags: over.contextTags ?? [],
    note: over.note ?? null,
    change: over.change ?? null,
  };
}

const rows = (csv: string) => csv.trimEnd().split('\n');

describe('csvCell', () => {
  it('leaves an ordinary value alone', () => {
    expect(csvCell('Headache')).toBe('Headache');
  });

  it('quotes a value holding a comma', () => {
    expect(csvCell('Long day, skipped lunch')).toBe('"Long day, skipped lunch"');
  });

  it('doubles quotes inside a quoted value', () => {
    expect(csvCell('said "fine"')).toBe('"said ""fine"""');
  });

  it('quotes a value holding a newline', () => {
    expect(csvCell('one\ntwo')).toBe('"one\ntwo"');
  });
});

describe('the file', () => {
  it('leads with the header row', () => {
    expect(rows(moodExportCsv([]))[0]).toBe(MOOD_EXPORT_COLUMNS.join(','));
  });

  it('writes the answer to "since your last entry" as its word, and blank when none', () => {
    const header = rows(moodExportCsv([]))[0].split(',');
    const col = header.indexOf('Since last entry');
    expect(col).toBeGreaterThan(-1);
    expect(rows(moodExportCsv([log({ change: 'better' })]))[1].split(',')[col]).toBe('Better');
    expect(rows(moodExportCsv([log()]))[1].split(',')[col]).toBe('');
  });

  it('ends with a newline, so a last row cannot go missing on import', () => {
    expect(moodExportCsv([log()]).endsWith('\n')).toBe(true);
  });

  it('is oldest first — a record is read forwards', () => {
    const csv = moodExportCsv([
      log({ loggedAt: localIso('2026-08-18T09:00'), dayKey: '2026-08-18' }),
      log({ loggedAt: localIso('2026-08-17T09:00'), dayKey: '2026-08-17' }),
    ]);
    expect(rows(csv)[1].startsWith('2026-08-17')).toBe(true);
  });

  it('writes one row per entry and never collapses a day', () => {
    const csv = moodExportCsv([
      log({ loggedAt: localIso('2026-08-17T08:00'), mood: 5 }),
      log({ loggedAt: localIso('2026-08-17T20:00'), mood: 1 }),
    ]);
    // Two rows, and neither of them is the 3 an average would have invented.
    expect(rows(csv)).toHaveLength(3);
    expect(csv).toContain('5,Very good');
    expect(csv).toContain('1,Very low');
  });

  it('spells the scale out beside the number', () => {
    expect(moodExportCsv([log({ mood: 2 })])).toContain('2,Low');
  });

  it('writes severity as its word', () => {
    const csv = moodExportCsv([log({
      symptoms: [{ name: 'Headache', severity: 3 }, { name: 'Poor sleep', severity: 1 }],
    })]);
    expect(csv).toContain('Headache (severe); Poor sleep (mild)');
  });

  it('adds the rating after the level for a symptom rated on the slider', () => {
    const csv = moodExportCsv([log({
      symptoms: [{ name: 'Brain fog', severity: 2, rating: 5 }, { name: 'Headache', severity: 3 }],
    })]);
    expect(csv).toContain('Brain fog (moderate, 5 of 10); Headache (severe)');
  });

  it('leaves the mood columns empty for a symptoms-only entry', () => {
    const csv = moodExportCsv([log({ mood: null, symptoms: [{ name: 'Nausea', severity: 1 }] })]);
    expect(rows(csv)[1]).toContain(',,,Nausea (mild)');
  });

  it('carries both the logical day and the instant, which can differ', () => {
    // A 1am entry under an 02:00 reset belongs to the previous logical day.
    const csv = moodExportCsv([log({ dayKey: '2026-08-16', loggedAt: localIso('2026-08-17T01:00') })]);
    expect(rows(csv)[1].startsWith(`2026-08-16,${localIso('2026-08-17T01:00')}`)).toBe(true);
  });

  it('quotes a note holding a comma rather than splitting it across columns', () => {
    const csv = moodExportCsv([log({ note: 'Long day, skipped lunch' })]);
    expect(rows(csv)[1].endsWith('"Long day, skipped lunch"')).toBe(true);
  });
});

describe('the file name', () => {
  it('is dated', () => {
    expect(moodExportFileName(new Date(localIso('2026-09-09T12:00')))).toBe('mood-log-2026-09-09.csv');
  });
});

describe('the summary', () => {
  it('says what is actually in the range rather than what was asked for', () => {
    const summary = moodExportSummary([
      log({ dayKey: '2026-08-17' }), log({ dayKey: '2026-09-01' }),
    ]);
    expect(summary).toBe('2 entries from Aug 17, 2026 to Sep 1, 2026.');
  });

  it('collapses a single day', () => {
    expect(moodExportSummary([log({ dayKey: '2026-08-17' })]))
      .toBe('1 entry from Aug 17, 2026.');
  });

  it('says so when there is nothing', () => {
    expect(moodExportSummary([])).toBe('No entries in this range.');
  });
});

describe('the symptom details table', () => {
  const detail: SymptomDetail = { name: 'Foot pain', startedOn: '2026-12-01', seeDoctorBy: '2026-12-14', note: 'Left foot, outer side' };

  it('adds nothing when no symptom has details', () => {
    expect(exportWithDetails([log()], [])).toBe(moodExportCsv([log()]));
  });

  it('follows the entries after one blank line, with its own columns', () => {
    const csv = exportWithDetails([log()], [detail]);
    const lines = csv.split('\n');
    const blank = lines.indexOf('');
    expect(lines[blank - 1]).not.toBe('');
    expect(lines[blank + 1]).toBe('Symptom,Started,See a doctor by,Went away,Note');
    expect(lines[blank + 2]).toBe('Foot pain,2026-12-01,2026-12-14,,"Left foot, outer side"');
    expect(csv.endsWith('\n')).toBe(true);
  });

  it('lists the symptoms by name and carries the went-away day', () => {
    const csv = exportWithDetails([], [{ name: 'Headache', resolvedOn: '2026-12-05' }, detail]);
    const table = csv.split('\n').slice(-4, -1);
    expect(table[1]).toBe('Foot pain,2026-12-01,2026-12-14,,"Left foot, outer side"');
    expect(table[2]).toBe('Headache,,,2026-12-05,');
  });
});
