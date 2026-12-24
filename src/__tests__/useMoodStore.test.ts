import { useMoodStore } from '../store/useMoodStore';
import {
  dbGetAllMoodLogs,
  dbInsertMoodLog,
  dbUpdateMoodLog,
  dbDeleteMoodLog,
} from '../db/database';
import { getCurrentDayStart, getDayStart } from '../utils/dateUtils';

jest.mock('../db/database', () => ({
  dbGetAllMoodLogs: jest.fn(() => []),
  dbInsertMoodLog: jest.fn(),
  dbUpdateMoodLog: jest.fn(),
  dbDeleteMoodLog: jest.fn(),
}));

jest.mock('../utils/dateUtils', () => ({
  // Formats whatever it is handed, so a backdated entry's own day is visible
  // in the assertions rather than being flattened to a constant.
  dayKeyOf: jest.fn((d: Date) => {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }),
  getCurrentDayStart: jest.fn(() => new Date(2026, 7, 17)),
  getDayStart: jest.fn((d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())),
}));

beforeEach(() => {
  jest.clearAllMocks();
  useMoodStore.setState({ logs: [], initialized: false, lastAction: null, undoStack: [], redoStack: [] });
});

const state = () => useMoodStore.getState();

describe('initialize', () => {
  it('loads the whole history', () => {
    state().initialize();
    expect(dbGetAllMoodLogs).toHaveBeenCalled();
    expect(state().initialized).toBe(true);
  });
});

describe('addLog', () => {
  it('writes an entry and holds it', () => {
    const log = state().addLog(4, [{ name: 'Headache', severity: 2 }], 'Slept badly');
    expect(log).not.toBeNull();
    expect(dbInsertMoodLog).toHaveBeenCalledWith(
      expect.objectContaining({
        mood: 4,
        symptoms: [{ name: 'Headache', severity: 2 }],
        note: 'Slept badly',
      })
    );
    expect(state().logs).toHaveLength(1);
  });

  it('keeps a symptom’s rating, and drops one that isn’t a whole number 1 to 10', () => {
    state().addLog(3, [
      { name: 'Brain fog', severity: 2, rating: 5 },
      { name: 'Fatigue', severity: 1, rating: 14 },
    ]);
    expect(dbInsertMoodLog).toHaveBeenCalledWith(expect.objectContaining({
      symptoms: [{ name: 'Brain fog', severity: 2, rating: 5 }, { name: 'Fatigue', severity: 1 }],
    }));
  });

  it('stamps the logical day rather than the calendar one', () => {
    // The grace-window rule: an entry made at 1am with a 02:00 reset belongs to
    // yesterday, the day whose list it was still working through.
    state().addLog(3, []);
    expect(getCurrentDayStart).toHaveBeenCalled();
    expect(state().logs[0].dayKey).toBe('2026-08-17');
  });

  it('files a backdated entry on the day it happened, not the day it was typed', () => {
    // The day you forgot to log is the whole reason the sheet has a Day row.
    const at = new Date(2026, 7, 15, 20, 30);
    state().addLog(2, [], null, at);
    expect(state().logs[0].dayKey).toBe('2026-08-15');
    expect(state().logs[0].loggedAt).toBe(at.toISOString());
  });

  it('derives a backdated day through getDayStart, not getCurrentDayStart', () => {
    // Same dayResetTime rule, applied to an instant that isn't now — reading
    // "today" for a backdated entry would file every one of them on today.
    state().addLog(2, [], null, new Date(2026, 7, 15, 20, 30));
    expect(getDayStart).toHaveBeenCalled();
  });

  it('accepts an entry with only a mood, only a symptom, or only a note', () => {
    // Everything on the sheet is optional: a required field on a form somebody
    // fills in daily is how a daily form stops being filled in.
    expect(state().addLog(3, [])).not.toBeNull();
    expect(state().addLog(null, [{ name: 'Headache', severity: 1 }])).not.toBeNull();
    expect(state().addLog(null, [], 'Long day')).not.toBeNull();
    expect(state().logs).toHaveLength(3);
  });

  it('refuses an entry that records nothing at all', () => {
    expect(state().addLog(null, [], '   ')).toBeNull();
    expect(dbInsertMoodLog).not.toHaveBeenCalled();
    expect(state().logs).toHaveLength(0);
  });

  it('keeps the newest first, matching what the next launch reads back', () => {
    state().addLog(1, []);
    state().addLog(5, []);
    expect(state().logs[0].mood).toBe(5);
  });

  it('puts a backdated entry in its place by date, not at the top', () => {
    const today = state().addLog(4, [])!;
    const old = state().addLog(1, [], null, new Date(2020, 0, 5, 9))!;
    const older = state().addLog(2, [], null, new Date(2020, 0, 4, 9))!;
    expect(state().logs.map(l => l.id)).toEqual([today.id, old.id, older.id]);
  });

  it('collapses two spellings of one symptom, keeping the worse', () => {
    state().addLog(3, [
      { name: 'Headache', severity: 1 },
      { name: 'headache', severity: 3 },
    ]);
    expect(state().logs[0].symptoms).toEqual([{ name: 'headache', severity: 3 }]);
  });

  it('drops a blank symptom name', () => {
    state().addLog(3, [{ name: '  ', severity: 1 }]);
    expect(state().logs[0].symptoms).toEqual([]);
  });

  it('writes context tags alongside symptoms', () => {
    state().addLog(4, [], null, undefined, ['Vacation']);
    expect(state().logs[0].contextTags).toEqual(['Vacation']);
    expect(dbInsertMoodLog).toHaveBeenCalledWith(
      expect.objectContaining({ contextTags: ['Vacation'] })
    );
  });

  it('collapses two spellings of one context tag', () => {
    state().addLog(3, [], null, undefined, ['Vacation', 'vacation']);
    expect(state().logs[0].contextTags).toEqual(['Vacation']);
  });

  it('drops a blank context tag', () => {
    state().addLog(3, [], null, undefined, ['  ']);
    expect(state().logs[0].contextTags).toEqual([]);
  });

  it('accepts an entry with only a context tag', () => {
    expect(state().addLog(null, [], null, undefined, ['Vacation'])).not.toBeNull();
  });

});

describe('change since the last entry', () => {
  it('stores the answer beside the mood, not inside it', () => {
    state().addLog(3, [], null, undefined, [], 'better');
    expect(dbInsertMoodLog).toHaveBeenCalledWith(expect.objectContaining({ mood: 3, change: 'better' }));
  });

  it('defaults to no answer', () => {
    const log = state().addLog(3, []);
    expect(log?.change).toBeNull();
  });

  it('is enough on its own to make an entry', () => {
    expect(state().addLog(null, [], null, undefined, [], 'worse')).not.toBeNull();
  });

  it('can be corrected and cleared on an existing entry', () => {
    const log = state().addLog(3, [], null, undefined, [], 'same')!;
    state().updateLog(log.id, { change: 'worse' });
    expect(state().logs[0].change).toBe('worse');
    state().updateLog(log.id, { change: null });
    expect(state().logs[0].change).toBeNull();
  });
});

describe('updateLog', () => {
  it('rewrites what was said', () => {
    const log = state().addLog(2, [])!;
    state().updateLog(log.id, { mood: 5, note: '  better now  ' });
    expect(state().logs[0]).toMatchObject({ mood: 5, note: 'better now' });
    expect(dbUpdateMoodLog).toHaveBeenCalled();
  });

  it('never moves which day an entry counts toward', () => {
    // Editing what you said about a moment must not rewrite history under
    // every correlation on the Mood screen.
    const log = state().addLog(2, [])!;
    state().updateLog(log.id, { mood: 5 } as never);
    expect(state().logs[0].dayKey).toBe(log.dayKey);
    expect(state().logs[0].loggedAt).toBe(log.loggedAt);
  });

  it('shrugs at an id that isn\'t there', () => {
    state().updateLog('nope', { mood: 1 });
    expect(dbUpdateMoodLog).not.toHaveBeenCalled();
  });

  it('rewrites the context tags, collapsing two spellings of one', () => {
    const log = state().addLog(2, [])!;
    state().updateLog(log.id, { contextTags: ['Vacation', 'vacation'] });
    expect(state().logs[0].contextTags).toEqual(['Vacation']);
  });
});

describe('renameContextTag', () => {
  it('rewrites the tag on every entry that carries it', () => {
    const a = state().addLog(3, [], null, undefined, ['Trvael'])!;
    const b = state().addLog(4, [], null, undefined, ['Trvael', 'Sick'])!;
    state().renameContextTag('Trvael', 'Travel');
    expect(state().logs.find(l => l.id === a.id)!.contextTags).toEqual(['Travel']);
    expect(state().logs.find(l => l.id === b.id)!.contextTags).toEqual(['Sick', 'Travel']);
    expect(dbUpdateMoodLog).toHaveBeenCalledTimes(2);
  });

  it('leaves entries alone that never carried the old name', () => {
    const log = state().addLog(3, [], null, undefined, ['Sick'])!;
    state().renameContextTag('Vacation', 'Travel');
    expect(state().logs[0].contextTags).toEqual(['Sick']);
    expect(dbUpdateMoodLog).not.toHaveBeenCalled();
  });

  it('merges into a tag the entry already has rather than duplicating it', () => {
    const log = state().addLog(3, [], null, undefined, ['Trvael', 'Travel'])!;
    state().renameContextTag('Trvael', 'Travel');
    expect(state().logs[0].contextTags).toEqual(['Travel']);
  });

  it('does nothing for a blank or unchanged name', () => {
    const log = state().addLog(3, [], null, undefined, ['Vacation'])!;
    state().renameContextTag('Vacation', '   ');
    state().renameContextTag('Vacation', 'Vacation');
    expect(state().logs[0].contextTags).toEqual(['Vacation']);
    expect(dbUpdateMoodLog).not.toHaveBeenCalled();
  });
});

describe('removeLog', () => {
  it('deletes the row and drops it', () => {
    const log = state().addLog(3, [])!;
    state().removeLog(log.id);
    expect(dbDeleteMoodLog).toHaveBeenCalledWith(log.id);
    expect(state().logs).toHaveLength(0);
  });
});

describe('registerLogUndo', () => {
  it('addLog alone files nothing, so unattended writers never arm a shake', () => {
    state().addLog(4, []);
    expect(state().undoStack).toHaveLength(0);
  });

  it('files an undo that removes the entry and a redo that puts it back', () => {
    const log = state().addLog(null, [{ name: 'Headache', severity: 2 }])!;
    state().registerLogUndo(log);
    expect(state().undoStack).toHaveLength(1);
    expect(state().lastAction?.label).toBe('Logged “Headache”');

    state().undoLastAction();
    expect(state().logs).toHaveLength(0);
    // Replaying the undo must not file an entry describing itself.
    expect(state().undoStack).toHaveLength(0);
    expect(state().redoStack).toHaveLength(1);

    state().redoLastUndone();
    expect(state().logs.map(l => l.id)).toEqual([log.id]);
    expect(dbInsertMoodLog).toHaveBeenLastCalledWith(log);
    expect(state().undoStack).toHaveLength(1);
  });

  it('restoreLog leaves an entry that is already there alone', () => {
    const log = state().addLog(3, [])!;
    jest.clearAllMocks();
    state().restoreLog(log);
    expect(dbInsertMoodLog).not.toHaveBeenCalled();
    expect(state().logs).toHaveLength(1);
  });
});

describe('editing and deleting a mood entry', () => {
  it('an edit files an undo that puts the old fields back, and a redo that reapplies them', () => {
    const log = state().addLog(3, [{ name: 'Headache', severity: 1 }], 'before')!;
    state().updateLog(log.id, { mood: 4, note: 'after' });
    expect(state().undoStack).toHaveLength(1);

    state().undoLastAction();
    expect(state().logs[0]).toMatchObject({ mood: 3, note: 'before' });
    expect(state().undoStack).toHaveLength(0);

    state().redoLastUndone();
    expect(state().logs[0]).toMatchObject({ mood: 4, note: 'after' });
  });

  it('an edit that changes nothing files nothing', () => {
    const log = state().addLog(3, [])!;
    state().updateLog(log.id, { mood: 3 });
    expect(state().undoStack).toHaveLength(0);
  });

  it('deleteLog files an undo that restores the entry, and removeLog alone files nothing', () => {
    const log = state().addLog(3, [])!;
    state().removeLog(log.id);
    expect(state().undoStack).toHaveLength(0);
    state().restoreLog(log);

    state().deleteLog(log.id);
    expect(state().logs).toHaveLength(0);
    state().undoLastAction();
    expect(state().logs.map(l => l.id)).toEqual([log.id]);
    state().redoLastUndone();
    expect(state().logs).toHaveLength(0);
  });
});
