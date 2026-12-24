import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createConfirmTokens, describeEffects, pinNow, previewAgain, withBatchId, CONFIRM_TTL_MS, EXPIRED_KEPT_MS } from '../confirmWrites';

describe('confirm tokens', () => {
  it('hand back the previewed request, once', () => {
    const tokens = createConfirmTokens();
    const token = tokens.issue('update_task', { id: 't1', title: 'A' }, ['Change "A"']);
    expect(tokens.take(token)).toEqual({ ok: true, tool: 'update_task', args: { id: 't1', title: 'A' }, summary: ['Change "A"'] });
    expect(tokens.take(token)).toMatchObject({ ok: false, reason: expect.stringMatching(/already used/) });
  });

  it('are all forgotten when cleared', () => {
    const tokens = createConfirmTokens();
    const token = tokens.issue('log_mood', { note: 'slept badly' }, ['Log a mood']);
    tokens.clear();
    expect(tokens.take(token)).toMatchObject({ ok: false, reason: expect.stringMatching(/No preview has that/) });
    expect(tokens.take(tokens.issue('log_mood', {}, []))).toMatchObject({ ok: true });
  });

  it('tell an expired preview from one that never existed', () => {
    let now = 0;
    const tokens = createConfirmTokens(() => now);
    const a = tokens.issue('complete_task', { id: 't1' }, []);
    expect(tokens.take('made-up')).toMatchObject({ ok: false, reason: expect.stringMatching(/do not make one up/) });
    now = CONFIRM_TTL_MS + 1;
    expect(tokens.take(a)).toMatchObject({ ok: false, reason: expect.stringMatching(/15 minutes/) });
  });

  it('hand back an expired preview\'s request without spending it, until it is a day past expiry', () => {
    let now = 0;
    const tokens = createConfirmTokens(() => now);
    const a = tokens.issue('log_food', { label: 'Doubles', at: '2026-12-03T19:22:00.000Z' }, ['Log "Doubles"']);
    now = CONFIRM_TTL_MS + 1;
    const expired = { tool: 'log_food', args: { label: 'Doubles', at: '2026-12-03T19:22:00.000Z' }, summary: ['Log "Doubles"'] };
    expect(tokens.take(a, ['Log "Doubles"'])).toMatchObject({ ok: false, expired });
    expect(tokens.take(a)).toMatchObject({ ok: false, expired });
    now = CONFIRM_TTL_MS + EXPIRED_KEPT_MS + 1;
    tokens.issue('log_food', {}, []);
    expect(tokens.take(a)).toMatchObject({ ok: false, reason: expect.stringMatching(/do not make one up/) });
  });

  it('survive a restart: a token issued by one instance is taken by another on the same file', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'confirm-')), 'confirm.db');
    const token = createConfirmTokens(Date.now, path).issue('complete_task', { id: 't1' }, ['Complete "A"']);
    expect(createConfirmTokens(Date.now, path).take(token, ['Complete "A"'])).toMatchObject({ ok: true, tool: 'complete_task' });
  });

  it('refuse a confirm that does not repeat the previewed lines, without spending the token', () => {
    const tokens = createConfirmTokens();
    const token = tokens.issue('complete_task', { id: 't1' }, ['Complete the task "A"']);
    expect(tokens.take(token, [])).toMatchObject({ ok: false, reason: expect.stringContaining('Complete the task \\"A\\"') });
    expect(tokens.take(token, ['Complete the task "A"'])).toMatchObject({ ok: true, summary: ['Complete the task "A"'] });
  });
});

describe('pinNow', () => {
  it('fills only the time fields the caller left out', () => {
    const now = '2026-12-04T00:22:00.000Z';
    expect(pinNow({ label: 'Doubles' }, ['at'], now)).toEqual({ label: 'Doubles', at: now });
    expect(pinNow({ label: 'Doubles', at: '2026-12-02' }, ['at'], now)).toEqual({ label: 'Doubles', at: '2026-12-02' });
    const untouched = { label: 'Doubles' };
    expect(pinNow(untouched, [], now)).toBe(untouched);
  });
});

describe('previewAgain', () => {
  const fresh = (willDo: string[]) => JSON.stringify({ preview: true, willDo, confirmToken: 'new' });

  it('says the yes still stands when the lines are unchanged', () => {
    expect(previewAgain(fresh(['Log "Doubles"']), ['Log "Doubles"'])).toMatchObject({
      expired: true, sameAsBefore: true, confirmToken: 'new', next: expect.stringMatching(/yes still covers it/),
    });
  });

  it('asks again when the lines moved', () => {
    expect(previewAgain(fresh(['Change "A": title from "B" to "C"']), ['Change "A": title from "A" to "C"'])).toMatchObject({
      expired: true, sameAsBefore: false, next: expect.stringMatching(/wait for a yes/),
    });
  });

  it('reports a dry run that is now refused, and text it cannot read, as errors', () => {
    expect(previewAgain(JSON.stringify({ error: 'No task with id t1.' }), [])).toEqual({
      error: 'That preview was more than 15 minutes old, and making it again was refused: No task with id t1. Nothing was changed.',
    });
    expect(previewAgain('not json', [])).toHaveProperty('error');
  });
});

describe('describeEffects', () => {
  // The replica's dayKeyOf: the local calendar day of an instant.
  const dayOf = (iso: string) => {
    const d = new Date(iso);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  it('says plainly that a deleted template is not an archive', () => {
    expect(describeEffects([
      { action: 'cleared', subject: 'template', title: 'Trip', taskId: null },
      { action: 'moved', subject: 'template', title: '3 templates', taskId: null },
    ], dayOf)).toEqual([
      'Delete the template "Trip". It cannot be restored from here.',
      'Reorder "3 templates"',
    ]);
  });

  it('says each effect in plain words, field by field for an edit', () => {
    expect(describeEffects([
      { action: 'created', subject: 'task', title: 'Pay rent', taskId: 't' },
      { action: 'edited', subject: 'task', title: 'Call the bank', taskId: 't',
        revert: { before: { title: 'Call bank', seenAt: null }, after: { title: 'Call the bank', seenAt: 'x' } } },
      { action: 'moved', subject: 'task', title: 'Taxes', taskId: 't',
        revert: { before: { dueDate: '2026-10-04T00:00:00' }, after: { dueDate: '2026-10-07T00:00:00' } } },
      { action: 'created', subject: 'project', title: 'Move', taskId: null, count: 4 },
      { action: 'created', subject: 'grocery', title: 'Oat milk', taskId: null },
      { action: 'created', subject: 'mood', title: 'Mood check-in', taskId: null },
    ], dayOf)).toEqual([
      'Create the task "Pay rent"',
      'Change "Call the bank": title from "Call bank" to "Call the bank"',
      'Move "Taxes": date from 2026-10-04 to 2026-10-07',
      'Create the project "Move" with 3 tasks',
      'Put "Oat milk" on the grocery list',
      'Record a mood check-in',
    ]);
  });
});

describe('describeEffects, field changes', () => {
  // The replica's dayKeyOf, as above: a local day, never a cut of the UTC
  // string, or the day and the clock time disagree away from Greenwich.
  const dayOf = (iso: string) => {
    const d = new Date(iso);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const entry = (before: Record<string, unknown>, after: Record<string, unknown>) => ({
    action: 'edited' as const, subject: 'task' as const, title: 'Pay rent', taskId: 't1', revert: { before, after },
  });

  it('names the project and blocker instead of printing their ids', () => {
    const names = { project: (id: string) => (id === 'p1' ? 'Home' : undefined), task: (id: string) => (id === 't9' ? 'Find lease' : undefined), stack: () => undefined };
    const lines = describeEffects([entry({ projectId: null, blockedByIds: [] }, { projectId: 'p1', blockedByIds: ['t9'] })], dayOf, names);
    expect(lines).toEqual(['Change "Pay rent": project from nothing to "Home"; waits on from none to "Find lease"']);
  });

  it('reads the two blocker fields as one list, so an unchanged first blocker still shows', () => {
    const title: Record<string, string> = { a: 'Deploy', b: 'Turn on Pages', c: 'Allow your email' };
    const names = { project: () => undefined, task: (id: string) => title[id], stack: () => undefined };
    const added = describeEffects([entry({ blockedById: 'a', blockedByIds: ['b'] }, { blockedById: 'a', blockedByIds: ['b', 'c'] })], dayOf, names);
    expect(added).toEqual(['Change "Pay rent": waits on from "Deploy", "Turn on Pages" to "Deploy", "Turn on Pages", "Allow your email"']);
    // Both fields changing is still one line, not two half-lists.
    const swapped = describeEffects([entry({ blockedById: 'a', blockedByIds: [] }, { blockedById: 'b', blockedByIds: ['c'] })], dayOf, names);
    expect(swapped).toEqual(['Change "Pay rent": waits on from "Deploy" to "Turn on Pages", "Allow your email"']);
  });

  it('names fields it used to drop, and labels weekdays, priority and a reminder time', () => {
    const lines = describeEffects([entry(
      { weatherWait: null, recurrenceDays: [1], priority: 1, reminderTime: null },
      { weatherWait: 'sunny', recurrenceDays: [1, 5], priority: 3, reminderTime: new Date(2026, 9, 9, 9, 30).toISOString() },
    )], dayOf);
    expect(lines[0]).toContain('waits for weather from nothing to "sunny"');
    expect(lines[0]).toContain('repeat days from Monday to Monday, Friday');
    expect(lines[0]).toContain('priority from 1 of 4 to 3 of 4');
    expect(lines[0]).toMatch(/reminder from nothing to 2026-10-09 at \d{1,2}:30 [AP]M/);
  });

  it('appends a suffix, and counts identical lines once', () => {
    expect(describeEffects([{ ...entry({ title: 'A' }, { title: 'B' }), suffix: ' (also applies to 2 later dates)' }], dayOf))
      .toEqual(['Change "Pay rent": title from "A" to "B" (also applies to 2 later dates)']);
    const same = { action: 'cleared' as const, subject: 'task' as const, title: 'Take meds', taskId: null, note: 'Delete the 2026-09-14 entry of "Take meds"' };
    expect(describeEffects([same, same, same], dayOf)).toEqual(['Delete the 2026-09-14 entry of "Take meds" (3 times)']);
  });
});

describe('withBatchId', () => {
  it('adds the batch a confirmed write made, so the app can undo that request', () => {
    expect(JSON.parse(withBatchId(JSON.stringify({ task: { id: 't1' } }), ['b1']))).toEqual({ task: { id: 't1' }, batchId: 'b1' });
  });

  it('reports the last batch when a write made several', () => {
    expect(JSON.parse(withBatchId('{}', ['b1', 'b2']))).toEqual({ batchId: 'b2' });
  });

  it('leaves a failure, a write that made no batch, and text that is not an object alone', () => {
    const failed = JSON.stringify({ error: 'No task has that id.' });
    expect(withBatchId(failed, ['b1'])).toBe(failed);
    expect(withBatchId('{"ok":true}', [])).toBe('{"ok":true}');
    expect(withBatchId('Done', ['b1'])).toBe('Done');
    expect(withBatchId('[1,2]', ['b1'])).toBe('[1,2]');
  });
});
