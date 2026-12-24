import {
  confirmRemoval, readHeldLogs, readLogCheck, readLogRemoval, removalFailedTitle, removeLogsLabel, stillSharedMessage,
} from '../utils/serverLogs';

describe('the confirmation', () => {
  it('says what goes, what stays, and where a copy may linger', () => {
    expect(confirmRemoval('healthLogs', 0)).toEqual({
      title: 'Remove health logs from the sync server?',
      body: 'Your mood, medication and food logs, symptom details, workouts, milestones and experiments are deleted from the server, so Claude can’t read them. They stay on this device. A device that hasn’t downloaded them yet won’t get them. The server’s backups may hold them for a few more days.',
    });
    expect(confirmRemoval('journal', 0).body).toMatch(/^Your journal entries, dreams and notes are deleted/);
  });

  it('says when some of it is nowhere else', () => {
    expect(confirmRemoval('journal', 1).body).toContain('except 1 that is only on the server. That one can’t be brought back.');
    expect(confirmRemoval('journal', 4).body).toContain('except 4 that are only on the server. Those can’t be brought back.');
  });
});

it('names the group as its switch does', () => {
  expect(removeLogsLabel('healthLogs')).toBe('Remove health logs from the server');
  expect(removeLogsLabel('journal')).toBe('Remove journal, dreams and notes from the server');
  expect(removalFailedTitle('healthLogs')).toBe('Couldn’t remove the health logs');
});

it('gives a way past a device that still sends, and one past a device that is gone', () => {
  // The server's window is 14 days to the minute, so the day after is the first that is always clear of it.
  expect(stillSharedMessage('healthLogs', new Date(2026, 11, 20, 23, 30).toISOString())).toBe(
    'Another device still sends its health logs to the server. It last synced on December 20. Turn off Include health logs on that device, then try again. If you don’t use it anymore, try again on January 4.'
  );
});

describe('reading the server\'s answers', () => {
  it('takes the shapes it knows', () => {
    expect(readHeldLogs({ healthLogs: true, journal: false, more: 1 })).toEqual({ healthLogs: true, journal: false });
    expect(readLogCheck({ status: 'none' })).toEqual({ status: 'none' });
    expect(readLogCheck({ status: 'shared', lastSyncedAt: 'x' })).toEqual({ status: 'shared', lastSyncedAt: 'x' });
    expect(readLogRemoval({ status: 'changed' })).toEqual({ status: 'changed' });
  });

  it('never takes an answer it can\'t read for a yes', () => {
    expect(() => readHeldLogs(null)).toThrow(/can’t read/);
    expect(() => readLogCheck({ status: 'held' })).toThrow(/can’t read/);
    expect(() => readLogRemoval({})).toThrow(/can’t read/);
    expect(() => readLogRemoval({ status: 'shared' })).toThrow(/can’t read/);
  });
});
