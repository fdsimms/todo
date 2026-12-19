import {
  isRecordmendationsTaskReady,
  recordmendationsListenSourceId,
  recordmendationsListenTitle,
  recordmendationsPickSourceId,
  recordmendationsPickTitle,
  recordmendationsRowPills,
  recordmendationsSetupNeeded,
  recordmendationsStatusUrl,
  recordmendationsTaskDayKey,
  recordmendationsTaskGroupId,
  recordmendationsTaskKind,
  type RecordmendationsSnapshot,
} from '../utils/recordmendationsTasks';

const task = (sourceId: string) => ({ generatedKind: 'recordmendations' as const, generatedSourceId: sourceId });

const snapshot = (groups: RecordmendationsSnapshot['groups']): RecordmendationsSnapshot => ({
  fetchedAt: new Date(2026, 11, 8, 9).toISOString(),
  dayKey: '2026-12-08',
  groups,
});

describe('recordmendationsStatusUrl', () => {
  it('adds https and the route to a bare host, and accepts the route itself', () => {
    expect(recordmendationsStatusUrl('api.recordmendations.com')).toBe('https://api.recordmendations.com/status');
    expect(recordmendationsStatusUrl(' https://api.recordmendations.com/ ')).toBe('https://api.recordmendations.com/status');
    expect(recordmendationsStatusUrl('http://192.168.1.4:8787/status')).toBe('http://192.168.1.4:8787/status');
  });

  it('is null with nothing typed', () => {
    expect(recordmendationsStatusUrl('')).toBeNull();
    expect(recordmendationsStatusUrl('   ')).toBeNull();
    expect(recordmendationsStatusUrl(null)).toBeNull();
  });
});

describe('source ids', () => {
  it('name the day and the group, and read back', () => {
    const listen = task(recordmendationsListenSourceId('2026-12-08', 'g:1'));
    expect(recordmendationsTaskKind(listen)).toBe('listen');
    expect(recordmendationsTaskDayKey(listen)).toBe('2026-12-08');
    expect(recordmendationsTaskGroupId(listen)).toBe('g:1');
    const pick = task(recordmendationsPickSourceId('2026-12-08', 'g2'));
    expect(recordmendationsTaskKind(pick)).toBe('pick');
    expect(recordmendationsTaskGroupId(pick)).toBe('g2');
  });

  it('read as nothing for another kind or a malformed id', () => {
    expect(recordmendationsTaskKind({ generatedKind: 'franki', generatedSourceId: 'listen:2026-12-08:g1' })).toBeNull();
    expect(recordmendationsTaskKind(task('listen:2026-12-08'))).toBeNull();
    expect(recordmendationsTaskKind(task('other:2026-12-08:g1'))).toBeNull();
  });
});

describe('titles', () => {
  it('names the album and artist', () => {
    expect(recordmendationsListenTitle({ title: 'In Rainbows', artist: 'Radiohead' })).toBe('Recordmendations: In Rainbows by Radiohead');
  });

  it('names who the pick is for, or the club whose turn it is', () => {
    expect(recordmendationsPickTitle({ name: 'Us' }, { forName: 'Brittany', club: false })).toBe('Line up an album for Brittany');
    expect(recordmendationsPickTitle({ name: 'Team Tunes' }, { forName: null, club: true })).toBe('Your turn to pick in Team Tunes');
  });
});

describe('isRecordmendationsTaskReady', () => {
  const group = (today: { done: boolean } | null, pick: object | null) => ({
    id: 'g1', name: 'Friends', today: today && { kind: 'album', title: 'x', artist: 'y', from: 'z', url: '', ...today }, pick: pick as never,
  });

  it('is ready once the album is answered, and not before', () => {
    const t = task(recordmendationsListenSourceId('2026-12-08', 'g1'));
    expect(isRecordmendationsTaskReady(t, snapshot([group({ done: false }, null)]))).toBe(false);
    expect(isRecordmendationsTaskReady(t, snapshot([group({ done: true }, null)]))).toBe(true);
  });

  it('is ready once a pick is lined up', () => {
    const t = task(recordmendationsPickSourceId('2026-12-08', 'g1'));
    expect(isRecordmendationsTaskReady(t, snapshot([group(null, { forName: 'Ben', club: false })]))).toBe(false);
    expect(isRecordmendationsTaskReady(t, snapshot([group(null, null)]))).toBe(true);
  });

  it('is never ready without a read, for another day, or for a group the read does not list', () => {
    const t = task(recordmendationsListenSourceId('2026-12-08', 'g1'));
    expect(isRecordmendationsTaskReady(t, null)).toBe(false);
    expect(isRecordmendationsTaskReady(task(recordmendationsListenSourceId('2026-12-07', 'g1')), snapshot([group({ done: true }, null)]))).toBe(false);
    expect(isRecordmendationsTaskReady(task(recordmendationsListenSourceId('2026-12-08', 'gone')), snapshot([group({ done: true }, null)]))).toBe(false);
  });
});

describe('recordmendationsSetupNeeded', () => {
  it('needs both an address and a key', () => {
    expect(recordmendationsSetupNeeded('', true)).toBe(true);
    expect(recordmendationsSetupNeeded('api.recordmendations.com', false)).toBe(true);
    expect(recordmendationsSetupNeeded('api.recordmendations.com', true)).toBe(false);
  });
});

describe('recordmendationsRowPills', () => {
  const today = { kind: 'album', title: 'In Rainbows', artist: 'Radiohead', from: 'Brittany', done: false, url: '' };
  const us = { id: 'us', name: 'Us', today, pick: null };
  const club = { id: 'club', name: 'Friday Club', today: { ...today, from: 'Sam' }, pick: null };

  it('names the sender and no group when it is the only one', () => {
    expect(recordmendationsRowPills(task('listen:2026-12-08:us'), snapshot([us]))).toEqual({ from: 'Brittany', group: null });
  });

  it('adds the group once there is more than one', () => {
    expect(recordmendationsRowPills(task('listen:2026-12-08:club'), snapshot([us, club]))).toEqual({ from: 'Sam', group: 'Friday Club' });
  });

  it('leaves a pick row bare, since its title names the person or club', () => {
    const picking = { ...club, pick: { forName: null, club: true } };
    expect(recordmendationsRowPills(task('pick:2026-12-08:club'), snapshot([us, picking]))).toEqual({ from: null, group: null });
  });

  it('shows nothing without a read, for another day, or when the album has not arrived', () => {
    expect(recordmendationsRowPills(task('listen:2026-12-08:us'), null)).toEqual({ from: null, group: null });
    expect(recordmendationsRowPills(task('listen:2026-12-07:us'), snapshot([us]))).toEqual({ from: null, group: null });
    expect(recordmendationsRowPills(task('listen:2026-12-08:us'), snapshot([{ ...us, today: null }]))).toEqual({ from: null, group: null });
  });

  it('skips a sender the server left blank', () => {
    expect(recordmendationsRowPills(task('listen:2026-12-08:us'), snapshot([{ ...us, today: { ...today, from: '' } }]))).toEqual({ from: null, group: null });
  });
});
