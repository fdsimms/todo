import type { Alarm } from '../types';

const mockRows = new Map<string, Alarm>();
const mockSettings: Record<string, string> = {};
jest.mock('../db/database', () => ({
  dbGetSetting: jest.fn((key: string) => mockSettings[key] ?? null),
  dbSetSetting: jest.fn((key: string, value: string) => { mockSettings[key] = value; }),
  dbGetAlarms: jest.fn(() => [...mockRows.values()]),
  dbSaveAlarm: jest.fn((a: Alarm) => { mockRows.set(a.id, a); }),
  dbDeleteAlarm: jest.fn((id: string) => { mockRows.delete(id); }),
}));
const mockSync = jest.fn().mockResolvedValue(true);
const mockRemove = jest.fn().mockResolvedValue(undefined);
let mockPick: { status: string; uri?: string; fileName?: string } = { status: 'canceled' };
const mockInstall = jest.fn().mockResolvedValue(true);
const mockRemoveSound = jest.fn().mockResolvedValue(undefined);
jest.mock('../utils/alarmSoundDevice', () => ({
  pickSoundFile: jest.fn(async () => mockPick),
  installImportedSound: (...args: unknown[]) => mockInstall(...args),
  removeImportedSound: (...args: unknown[]) => mockRemoveSound(...args),
}));
let mockDemo = false;
jest.mock('../utils/demoState', () => ({ isDemoModeActive: () => mockDemo }));
jest.mock('../utils/alarmSchedule', () => ({
  syncAlarmToDevice: (...args: unknown[]) => mockSync(...args),
  removeAlarmFromDevice: (...args: unknown[]) => mockRemove(...args),
}));

import { useAlarmStore } from '../store/useAlarmStore';

// Wed 14 Oct 2026, 10:00 local.
const NOW = new Date(2026, 9, 14, 10, 0);
const pushups = { kind: 'pushups' as const, count: 20 };

beforeEach(() => {
  mockRows.clear();
  for (const key of Object.keys(mockSettings)) delete mockSettings[key];
  mockPick = { status: 'canceled' };
  mockDemo = false;
  mockInstall.mockClear();
  mockRemoveSound.mockClear();
  mockSync.mockClear();
  mockRemove.mockClear();
  useAlarmStore.getState().reload();
});

describe('useAlarmStore', () => {
  it('saves a repeating alarm, switched on, and puts it on the device', () => {
    const alarm = useAlarmStore.getState().saveAlarm(
      { label: ' Wake up ', hour: 7, minute: 0, repeatDays: [5, 1, 2, 3, 4], mission: pushups }, NOW);
    expect(alarm).toMatchObject({ label: 'Wake up', repeatDays: [1, 2, 3, 4, 5], fireAt: null, enabled: true, mission: pushups });
    expect(mockRows.get(alarm.id)).toEqual(alarm);
    expect(mockSync).toHaveBeenCalledWith(alarm);
  });

  it('gives a one-off the next time its clock time comes round', () => {
    const alarm = useAlarmStore.getState().saveAlarm({ label: '', hour: 9, minute: 0, repeatDays: [], mission: null }, NOW);
    expect(alarm.fireAt).toBe(new Date(2026, 9, 15, 9, 0).toISOString());
  });

  it('edits in place, keeping when it was made', () => {
    const first = useAlarmStore.getState().saveAlarm({ label: 'A', hour: 7, minute: 0, repeatDays: [1], mission: null }, NOW);
    const later = new Date(2026, 9, 14, 11, 0);
    const edited = useAlarmStore.getState().saveAlarm({ id: first.id, label: 'B', hour: 8, minute: 0, repeatDays: [1], mission: null }, later);
    expect(useAlarmStore.getState().alarms).toHaveLength(1);
    expect(edited).toMatchObject({ id: first.id, label: 'B', hour: 8, createdAt: first.createdAt, armedAt: later.toISOString() });
  });

  it('sets a quick alarm minutes from now, and remembers how it was set up for the next', () => {
    const setup = { mission: pushups, sound: 'beacon' };
    const nap = useAlarmStore.getState().addQuickAlarm(30, setup, NOW);
    expect(nap).toMatchObject({ quick: true, hour: 10, minute: 30, fireAt: new Date(2026, 9, 14, 10, 30).toISOString(), ...setup });
    expect(useAlarmStore.getState().lastQuickSetup()).toEqual({ ...setup, soundPool: [] });
    useAlarmStore.getState().addQuickAlarm(10, { mission: null, sound: null }, NOW);
    expect(useAlarmStore.getState().lastQuickSetup()).toEqual({ mission: null, sound: null, soundPool: [] });
    useAlarmStore.getState().addQuickAlarm(10, { mission: null, sound: null, soundPool: ['chime', 'rise'] }, NOW);
    expect(useAlarmStore.getState().lastQuickSetup().soundPool).toEqual(['chime', 'rise']);
  });

  it('reads an unknown sound as the default', () => {
    const alarm = useAlarmStore.getState().saveAlarm({ label: '', hour: 7, minute: 0, repeatDays: [], mission: null, sound: 'kazoo' }, NOW);
    expect(alarm.sound).toBeNull();
  });

  it('imports a sound from Files, named after the file', async () => {
    mockPick = { status: 'ok', uri: 'file:///cache/Rooster_crow.mp3', fileName: 'Rooster_crow.mp3' };
    const result = await useAlarmStore.getState().importSound(NOW);
    expect(result.status).toBe('ok');
    const sound = useAlarmStore.getState().sounds[0];
    expect(sound).toMatchObject({ name: 'Rooster crow', addedAt: NOW.toISOString() });
    expect(mockInstall).toHaveBeenCalledWith('file:///cache/Rooster_crow.mp3', `custom:${sound.id}`);
    expect(JSON.parse(mockSettings.alarmSounds)).toEqual([sound]);
  });

  it('keeps nothing when the file can’t be converted', async () => {
    mockPick = { status: 'ok', uri: 'file:///cache/song.m4p', fileName: 'song.m4p' };
    mockInstall.mockResolvedValueOnce(false);
    expect(await useAlarmStore.getState().importSound(NOW)).toEqual({ status: 'failed' });
    expect(useAlarmStore.getState().sounds).toEqual([]);
  });

  it('imports nothing in demo mode', async () => {
    mockDemo = true;
    mockPick = { status: 'ok', uri: 'file:///cache/a.mp3', fileName: 'a.mp3' };
    expect(await useAlarmStore.getState().importSound(NOW)).toEqual({ status: 'canceled' });
    expect(mockInstall).not.toHaveBeenCalled();
  });

  it('adds a sound from a file another app opened, named after the file', async () => {
    const result = await useAlarmStore.getState().addOpenedSound('file:///Inbox/Rise%20(Chorus).m4a', 'Rise (Chorus).m4a', NOW);
    expect(result).toMatchObject({ status: 'ok', sound: { name: 'Rise (Chorus)' } });
    expect(result.status === 'ok' && result.replaced).toBeFalsy();
    const sound = useAlarmStore.getState().sounds[0];
    expect(mockInstall).toHaveBeenCalledWith('file:///Inbox/Rise%20(Chorus).m4a', `custom:${sound.id}`);
    expect(JSON.parse(mockSettings.alarmSounds)).toEqual([sound]);
  });

  it('replaces the file of a sound with the same name, keeping its id', async () => {
    const first = await useAlarmStore.getState().addOpenedSound('file:///Inbox/a.m4a', 'Rise (Chorus).m4a', NOW);
    if (first.status !== 'ok') throw new Error('add failed');
    const again = await useAlarmStore.getState().addOpenedSound('file:///Inbox/b.m4a', 'Rise (Chorus).m4a', NOW);
    expect(again).toEqual({ status: 'ok', sound: first.sound, replaced: true });
    expect(useAlarmStore.getState().sounds).toEqual([first.sound]);
    expect(mockInstall).toHaveBeenLastCalledWith('file:///Inbox/b.m4a', `custom:${first.sound.id}`);
  });

  it('adds it back as new when the sound it replaced was deleted during the install', async () => {
    const first = await useAlarmStore.getState().addOpenedSound('file:///Inbox/a.m4a', 'Rise.m4a', NOW);
    if (first.status !== 'ok') throw new Error('add failed');
    mockInstall.mockImplementationOnce(async () => {
      useAlarmStore.getState().deleteSound(first.sound.id);
      return true;
    });
    const again = await useAlarmStore.getState().addOpenedSound('file:///Inbox/b.m4a', 'Rise.m4a', NOW);
    expect(again).toEqual({ status: 'ok', sound: first.sound });
    expect(useAlarmStore.getState().sounds).toEqual([first.sound]);
  });

  it('keeps nothing when an opened file can’t be converted, and leaves the sound it would replace', async () => {
    const first = await useAlarmStore.getState().addOpenedSound('file:///Inbox/a.m4a', 'Rise.m4a', NOW);
    mockInstall.mockResolvedValueOnce(false);
    expect(await useAlarmStore.getState().addOpenedSound('file:///Inbox/b.pdf', 'Rise.pdf', NOW)).toEqual({ status: 'failed' });
    expect(useAlarmStore.getState().sounds).toEqual([first.status === 'ok' && first.sound]);
    mockInstall.mockResolvedValueOnce(false);
    expect(await useAlarmStore.getState().addOpenedSound('file:///Inbox/c.pdf', 'Other.pdf', NOW)).toEqual({ status: 'failed' });
    expect(useAlarmStore.getState().sounds).toHaveLength(1);
  });

  it('adds no opened sound in demo mode', async () => {
    mockDemo = true;
    expect(await useAlarmStore.getState().addOpenedSound('file:///Inbox/a.m4a', 'a.m4a', NOW)).toEqual({ status: 'canceled' });
    expect(mockInstall).not.toHaveBeenCalled();
  });

  it('deleting a sound puts the alarms that used it back on the default', async () => {
    mockPick = { status: 'ok', uri: 'file:///cache/a.mp3', fileName: 'a.mp3' };
    const result = await useAlarmStore.getState().importSound(NOW);
    if (result.status !== 'ok') throw new Error('import failed');
    const ref = `custom:${result.sound.id}`;
    const alarm = useAlarmStore.getState().saveAlarm({ label: '', hour: 7, minute: 0, repeatDays: [1], mission: null, sound: ref }, NOW);
    useAlarmStore.getState().addQuickAlarm(10, { mission: null, sound: ref }, NOW);
    mockSync.mockClear();
    useAlarmStore.getState().deleteSound(result.sound.id);
    expect(useAlarmStore.getState().sounds).toEqual([]);
    expect(mockRows.get(alarm.id)?.sound).toBeNull();
    expect(mockSync).toHaveBeenCalledWith(expect.objectContaining({ id: alarm.id, sound: null }));
    expect(mockRemoveSound).toHaveBeenCalledWith(ref);
    expect(useAlarmStore.getState().lastQuickSetup().sound).toBeNull();
  });

  it('picks a sound from the pool when an alarm is saved, and stamps when', () => {
    const alarm = useAlarmStore.getState().saveAlarm(
      { label: '', hour: 7, minute: 0, repeatDays: [1, 2], mission: null, soundPool: ['chime', 'rise', 'kazoo'] }, NOW);
    expect(alarm.soundPool).toEqual(['chime', 'rise']);
    expect(['chime', 'rise']).toContain(alarm.sound);
    expect(alarm.soundRolledAt).toBe(NOW.toISOString());
  });

  it('keeps no pool for a single sound', () => {
    const alarm = useAlarmStore.getState().saveAlarm(
      { label: '', hour: 7, minute: 0, repeatDays: [1], mission: null, sound: 'rise', soundPool: ['chime'] }, NOW);
    expect(alarm).toMatchObject({ sound: 'rise', soundPool: [], soundRolledAt: null });
  });

  it('re-picks the sound of an alarm that rang, to a different one, and puts it on the device', () => {
    const alarm = useAlarmStore.getState().saveAlarm(
      { label: '', hour: 7, minute: 0, repeatDays: [1, 2, 3, 4, 5], mission: null, soundPool: ['chime', 'rise'] }, NOW);
    mockSync.mockClear();
    // Thu 15 Oct 08:00: the 07:00 ring has passed.
    const later = new Date(2026, 9, 15, 8, 0);
    useAlarmStore.getState().rerollSounds(later, () => 0);
    const after = useAlarmStore.getState().alarms[0];
    expect(after.sound).not.toBe(alarm.sound);
    expect(after.soundRolledAt).toBe(later.toISOString());
    expect(mockSync).toHaveBeenCalledTimes(1);
    // Nothing has rung since, so a second pass leaves it alone.
    useAlarmStore.getState().rerollSounds(later, () => 0);
    expect(mockSync).toHaveBeenCalledTimes(1);
  });

  it('deleting a sound removes it from a pool, and ends the pool at one', async () => {
    mockPick = { status: 'ok', uri: 'file:///cache/a.mp3', fileName: 'a.mp3' };
    const result = await useAlarmStore.getState().importSound(NOW);
    if (result.status !== 'ok') throw new Error('import failed');
    const ref = `custom:${result.sound.id}`;
    const alarm = useAlarmStore.getState().saveAlarm(
      { label: '', hour: 7, minute: 0, repeatDays: [1], mission: null, soundPool: [ref, 'chime'] }, NOW);
    useAlarmStore.getState().deleteSound(result.sound.id);
    expect(mockRows.get(alarm.id)).toMatchObject({ sound: 'chime', soundPool: [], soundRolledAt: null });
  });

  it('switching a rung one-off back on sets it for the next time', () => {
    const once = useAlarmStore.getState().saveAlarm({ label: '', hour: 11, minute: 0, repeatDays: [], mission: null }, NOW);
    const nextDay = new Date(2026, 9, 15, 12, 0);
    useAlarmStore.getState().setEnabled(once.id, false, nextDay);
    useAlarmStore.getState().setEnabled(once.id, true, nextDay);
    expect(useAlarmStore.getState().alarms[0].fireAt).toBe(new Date(2026, 9, 16, 11, 0).toISOString());
  });

  it('deletes an alarm from the database and the device', () => {
    const alarm = useAlarmStore.getState().saveAlarm({ label: '', hour: 7, minute: 0, repeatDays: [1], mission: null }, NOW);
    useAlarmStore.getState().deleteAlarm(alarm.id);
    expect(mockRows.size).toBe(0);
    expect(mockRemove).toHaveBeenCalledWith(alarm.id);
  });

  it('stamps a finished mission, and lets a spent quick alarm go with it', () => {
    const wake = useAlarmStore.getState().saveAlarm({ label: '', hour: 7, minute: 0, repeatDays: [1, 2, 3, 4, 5], mission: pushups }, NOW);
    const nap = useAlarmStore.getState().addQuickAlarm(10, { mission: pushups, sound: null }, NOW);
    const after = new Date(2026, 9, 14, 10, 20);
    useAlarmStore.getState().markMissionDone(wake.id, true, after);
    useAlarmStore.getState().markMissionDone(nap.id, false, after);
    const ids = useAlarmStore.getState().alarms.map(a => a.id);
    expect(ids).toEqual([wake.id]);
    expect(useAlarmStore.getState().alarms[0]).toMatchObject({ missionDoneAt: after.toISOString(), missionGaveUp: true });
  });

  it('prunes spent quick alarms unless a mission is still owed for one', () => {
    const owedNap = useAlarmStore.getState().addQuickAlarm(10, { mission: pushups, sound: null }, NOW);
    const doneNap = useAlarmStore.getState().addQuickAlarm(10, { mission: null, sound: null }, NOW);
    const after = new Date(2026, 9, 14, 11, 0);
    useAlarmStore.getState().pruneSpent(new Set([owedNap.id]), after);
    expect(useAlarmStore.getState().alarms.map(a => a.id)).toEqual([owedNap.id]);
    expect(mockRows.has(doneNap.id)).toBe(false);
  });

  it('rings a repeating alarm at another time one morning only, and clears it after', () => {
    const wake = useAlarmStore.getState().saveAlarm({ label: '', hour: 7, minute: 0, repeatDays: [1, 2, 3, 4, 5], mission: null }, NOW);
    const thursday = new Date(2026, 9, 15);
    expect(useAlarmStore.getState().setOverride(wake.id, thursday, 6, 30)).toBe(true);
    expect(useAlarmStore.getState().alarms[0].override).toEqual({ date: '2026-10-15', hour: 6, minute: 30 });
    useAlarmStore.getState().clearSpentOverrides(new Date(2026, 9, 15, 12, 0));
    expect(useAlarmStore.getState().alarms[0].override).not.toBeNull();
    useAlarmStore.getState().clearSpentOverrides(new Date(2026, 9, 16, 0, 1));
    expect(mockRows.get(wake.id)?.override).toBeNull();
  });

  it('refuses an override on a day the alarm doesn’t ring, and clears it at its own time', () => {
    const wake = useAlarmStore.getState().saveAlarm({ label: '', hour: 7, minute: 0, repeatDays: [1, 2, 3, 4, 5], mission: null }, NOW);
    expect(useAlarmStore.getState().setOverride(wake.id, new Date(2026, 9, 17), 9, 0)).toBe(false);
    useAlarmStore.getState().setOverride(wake.id, new Date(2026, 9, 15), 6, 30);
    useAlarmStore.getState().setOverride(wake.id, new Date(2026, 9, 15), 7, 0);
    expect(useAlarmStore.getState().alarms[0].override).toBeNull();
  });

  it('a new time for every day replaces the override', () => {
    const wake = useAlarmStore.getState().saveAlarm({ label: '', hour: 7, minute: 0, repeatDays: [1, 2, 3, 4, 5], mission: null }, NOW);
    useAlarmStore.getState().setOverride(wake.id, new Date(2026, 9, 15), 6, 30);
    const edited = useAlarmStore.getState().saveAlarm({ id: wake.id, label: '', hour: 6, minute: 45, repeatDays: [1, 2, 3, 4, 5], mission: null }, NOW);
    expect(edited.override).toBeNull();
  });

  it('sets a one-off alarm that goes once it has rung', () => {
    const at = new Date(2026, 9, 17, 9, 0, 30);
    const once = useAlarmStore.getState().addOneOffAlarm(at, { mission: pushups, sound: 'chime' }, NOW);
    expect(once).toMatchObject({ quick: true, hour: 9, minute: 0, repeatDays: [], fireAt: new Date(2026, 9, 17, 9, 0).toISOString(), mission: pushups, sound: 'chime' });
    expect(mockSync).toHaveBeenCalledWith(once);
  });

  it('keeps the saved focus session an alarm offers when it is edited without naming one, and clears it on null', () => {
    const base = { label: 'Work', hour: 9, minute: 0, repeatDays: [1], mission: null };
    const alarm = useAlarmStore.getState().saveAlarm({ ...base, savedFocusId: 's1' }, NOW);
    expect(alarm.savedFocusId).toBe('s1');
    expect(useAlarmStore.getState().saveAlarm({ ...base, id: alarm.id, hour: 10 }, NOW).savedFocusId).toBe('s1');
    expect(useAlarmStore.getState().saveAlarm({ ...base, id: alarm.id, savedFocusId: null }, NOW).savedFocusId).toBeNull();
  });

  it('stops only the alarms that offered a deleted focus session, and puts them on the device again', () => {
    const base = { label: '', hour: 9, minute: 0, repeatDays: [1], mission: null };
    const a = useAlarmStore.getState().saveAlarm({ ...base, savedFocusId: 's1' }, NOW);
    const b = useAlarmStore.getState().saveAlarm({ ...base, savedFocusId: 's2' }, NOW);
    mockSync.mockClear();
    useAlarmStore.getState().unlinkSavedFocus('s1');
    const byId = new Map(useAlarmStore.getState().alarms.map(x => [x.id, x]));
    expect(byId.get(a.id)?.savedFocusId).toBeNull();
    expect(byId.get(b.id)?.savedFocusId).toBe('s2');
    expect(mockSync).toHaveBeenCalledTimes(1);
    expect(mockRows.get(a.id)?.savedFocusId).toBeNull();
  });

  it('gives a quick or one-off alarm no focus session', () => {
    expect(useAlarmStore.getState().addQuickAlarm(20, { mission: null, sound: null }, NOW).savedFocusId).toBeNull();
  });
});

describe('skip next', () => {
  const evening = { label: 'Evening', hour: 18, minute: 0, repeatDays: [0, 1, 2, 3, 4, 5, 6], mission: null };

  it('skips the next ring (today’s or a later day’s), puts the change on the device, and refuses when it is already skipped', () => {
    const alarm = useAlarmStore.getState().saveAlarm(evening, NOW);
    mockSync.mockClear();
    expect(useAlarmStore.getState().skipNext(alarm.id, NOW)).toBe(true);
    expect(useAlarmStore.getState().alarms[0].skippedOn).toBe('2026-10-14');
    expect(mockRows.get(alarm.id)?.skippedOn).toBe('2026-10-14');
    expect(mockSync).toHaveBeenCalledTimes(1);
    expect(useAlarmStore.getState().skipNext(alarm.id, NOW)).toBe(false);
    const morning = useAlarmStore.getState().saveAlarm({ ...evening, hour: 7 }, NOW);
    expect(useAlarmStore.getState().skipNext(morning.id, NOW)).toBe(true);
    expect(mockRows.get(morning.id)?.skippedOn).toBe('2026-10-15');
    const once = useAlarmStore.getState().addQuickAlarm(20, { mission: null, sound: null }, NOW);
    expect(useAlarmStore.getState().skipNext(once.id, NOW)).toBe(false);
  });

  it('takes a skip back, and clears it when the alarm is switched off and on', () => {
    const alarm = useAlarmStore.getState().saveAlarm(evening, NOW);
    useAlarmStore.getState().skipNext(alarm.id, NOW);
    expect(useAlarmStore.getState().undoSkip(alarm.id)).toBe(true);
    expect(useAlarmStore.getState().alarms[0].skippedOn).toBeNull();
    expect(useAlarmStore.getState().undoSkip(alarm.id)).toBe(false);
    useAlarmStore.getState().skipNext(alarm.id, NOW);
    useAlarmStore.getState().setEnabled(alarm.id, false, NOW);
    expect(useAlarmStore.getState().alarms[0].skippedOn).toBeNull();
  });

  it('puts an alarm back after a switch, skip included, unless it changed since', () => {
    const alarm = useAlarmStore.getState().saveAlarm(evening, NOW);
    useAlarmStore.getState().skipNext(alarm.id, NOW);
    const before = useAlarmStore.getState().alarms[0];
    useAlarmStore.getState().setEnabled(alarm.id, false, NOW);
    const after = useAlarmStore.getState().alarms[0];
    expect(useAlarmStore.getState().restoreAfterSwitch(before, after)).toBe(true);
    expect(useAlarmStore.getState().alarms[0]).toEqual(before);
    expect(mockRows.get(alarm.id)).toEqual(before);
    // An edit made after the switch is newer than it, so Undo leaves it alone.
    useAlarmStore.getState().setEnabled(alarm.id, false, NOW);
    const off = useAlarmStore.getState().alarms[0];
    useAlarmStore.getState().saveAlarm({ ...evening, id: alarm.id, label: 'Dinner' }, NOW);
    expect(useAlarmStore.getState().restoreAfterSwitch(before, off)).toBe(false);
    expect(useAlarmStore.getState().alarms[0].label).toBe('Dinner');
  });

  it('keeps a skip through an edit of the alarm, and drops it from one that no longer repeats', () => {
    const alarm = useAlarmStore.getState().saveAlarm(evening, NOW);
    useAlarmStore.getState().skipNext(alarm.id, NOW);
    expect(useAlarmStore.getState().saveAlarm({ ...evening, id: alarm.id, label: 'Dinner' }, NOW).skippedOn).toBe('2026-10-14');
    expect(useAlarmStore.getState().saveAlarm({ ...evening, id: alarm.id, repeatDays: [] }, NOW).skippedOn).toBeNull();
  });

  it('forgets the skip once its day is over, and a time chosen for that day takes it back', () => {
    const alarm = useAlarmStore.getState().saveAlarm(evening, NOW);
    useAlarmStore.getState().skipNext(alarm.id, NOW);
    useAlarmStore.getState().clearSpentOverrides(new Date(2026, 9, 14, 23, 0));
    expect(useAlarmStore.getState().alarms[0].skippedOn).toBe('2026-10-14');
    useAlarmStore.getState().clearSpentOverrides(new Date(2026, 9, 15, 0, 1));
    expect(useAlarmStore.getState().alarms[0].skippedOn).toBeNull();

    useAlarmStore.getState().skipNext(alarm.id, NOW);
    expect(useAlarmStore.getState().setOverride(alarm.id, new Date(2026, 9, 14), 19, 0)).toBe(true);
    expect(useAlarmStore.getState().alarms[0].skippedOn).toBeNull();
  });
});

describe('messages', () => {
  const thursday = new Date(2026, 9, 15);
  const input = { label: '', hour: 7, minute: 0, repeatDays: [1, 2, 3, 4, 5], mission: null };
  const store = () => useAlarmStore.getState();
  const stored = (id: string) => store().alarms.find(a => a.id === id)!.message;

  it('dates a message for one time with the next ring, and leaves one for every ring undated', () => {
    const once = store().saveAlarm({ ...input, message: { text: ' Passport ', detail: null, once: true } }, NOW);
    expect(once.message).toEqual({ text: 'Passport', detail: null, date: '2026-10-15' });
    const always = store().saveAlarm({ ...input, message: { text: 'Stretch', detail: null, once: false } }, NOW);
    expect(always.message?.date).toBeNull();
  });

  it('keeps the message through an edit that leaves it out, and clears it on null', () => {
    const a = store().saveAlarm({ ...input, message: { text: 'Passport', detail: null, once: true } }, NOW);
    store().saveAlarm({ ...input, id: a.id, hour: 6 }, NOW);
    expect(stored(a.id)?.text).toBe('Passport');
    store().saveAlarm({ ...input, id: a.id, message: null }, NOW);
    expect(stored(a.id)).toBeNull();
  });

  it('dates a one-off alarm’s message for the day it rings', () => {
    const a = store().addOneOffAlarm(new Date(2026, 9, 15, 6), { mission: null, sound: null }, NOW);
    store().setMessage(a.id, { text: 'Passport', detail: null }, null);
    expect(stored(a.id)?.date).toBe('2026-10-15');
  });

  it('clears a dated message once its day is over', () => {
    const a = store().saveAlarm(input, NOW);
    store().setMessage(a.id, { text: 'Passport', detail: null }, thursday);
    store().clearSpentOverrides(new Date(2026, 9, 15, 23, 59));
    expect(stored(a.id)).not.toBeNull();
    store().clearSpentOverrides(new Date(2026, 9, 16, 0, 1));
    expect(stored(a.id)).toBeNull();
  });
});
