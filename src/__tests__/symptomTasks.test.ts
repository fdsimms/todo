import {
  SYMPTOM_CHECK_IN_EVERY_DAYS,
  SYMPTOM_CHECK_IN_NO_DOCTOR_DAYS,
  checkInPeriod,
  nameInSentence,
  parseSettledSymptoms,
  serializeSettledSymptoms,
  settleSymptomDetails,
  staleSymptomTasks,
  symptomTaskDrift,
  symptomLinkUrl,
  symptomWants,
} from '../utils/symptomTasks';
import { dayKeyToDate } from '../utils/dateUtils';
import { symptomKey } from '../utils/moodLog';

// dateUtils reaches the settings store, which opens SQLite.
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => ({ dayResetTime: '00:00' }) },
}));

const day = (key: string) => dayKeyToDate(key);
const wantsOn = (today: string, details: Parameters<typeof symptomWants>[0]) =>
  symptomWants(details, day(today));
const row = (generatedSourceId: string, extra: object = {}) =>
  ({ generatedKind: 'symptomWatch', generatedSourceId, completed: false, archived: false, ...extra }) as any;

describe('nameInSentence', () => {
  it('lowercases a sentence-case name and leaves an acronym alone', () => {
    expect(nameInSentence('Foot pain')).toBe('foot pain');
    expect(nameInSentence('GERD')).toBe('GERD');
    expect(nameInSentence('  ')).toBe('');
  });
});

describe('checkInPeriod', () => {
  it('puts three consecutive days in a block, the same on every call', () => {
    const a = checkInPeriod('2026-12-07');
    const days = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'].map(checkInPeriod);
    expect(days[0]).toBe(a);
    expect(new Set(days).size).toBe(2);
    expect(SYMPTOM_CHECK_IN_EVERY_DAYS).toBe(3);
  });
});

describe('symptomWants', () => {
  it('asks for nothing when a symptom has only a note', () => {
    expect(wantsOn('2026-12-07', [{ name: 'Foot pain', note: 'left foot' }])).toEqual([]);
  });

  it('gives a doctor task, an eve task and a check-in for a doctor date ahead', () => {
    const wants = wantsOn('2026-12-07', [
      { name: 'Foot pain', startedOn: '2026-12-01', seeDoctorBy: '2026-12-14' },
    ]);
    expect(wants.map(w => w.sourceId)).toEqual([
      `${symptomKey('Foot pain')}#doctor`,
      `${symptomKey('Foot pain')}#eve`,
      `${symptomKey('Foot pain')}#check:${checkInPeriod('2026-12-07')}`,
    ]);
    expect(wants[0].title).toBe('See a doctor about foot pain');
    expect(wants[1].dueDate).toEqual(day('2026-12-13'));
    expect(wants.every(w => w.create)).toBe(true);
  });

  it('does not start a part whose day has gone, but still lists it', () => {
    const wants = wantsOn('2026-12-14', [{ name: 'Foot pain', seeDoctorBy: '2026-12-14' }]);
    const eve = wants.find(w => w.part === 'eve')!;
    expect(eve.create).toBe(false);
    expect(wants.find(w => w.part === 'doctor')!.create).toBe(true);
    // The check-in stops the day before the doctor day.
    expect(wants.some(w => w.part === 'check')).toBe(false);
  });

  it('runs check-ins for a fixed stretch after a start date with no doctor date', () => {
    const inside = wantsOn('2026-12-07', [{ name: 'Foot pain', startedOn: '2026-12-01' }]);
    expect(inside.map(w => w.part)).toEqual(['check']);
    const last = '2026-12-29';
    expect(SYMPTOM_CHECK_IN_NO_DOCTOR_DAYS).toBe(28);
    expect(wantsOn(last, [{ name: 'Foot pain', startedOn: '2026-12-01' }])).toHaveLength(1);
    expect(wantsOn('2026-12-30', [{ name: 'Foot pain', startedOn: '2026-12-01' }])).toHaveLength(0);
  });

  it('does not ask for check-ins before the start date', () => {
    const wants = wantsOn('2026-12-07', [{ name: 'Foot pain', startedOn: '2026-12-10', seeDoctorBy: '2026-12-20' }]);
    expect(wants.some(w => w.part === 'check')).toBe(false);
  });

  it('carries the start date and note onto the doctor task', () => {
    const [doctor] = wantsOn('2026-12-07', [
      { name: 'Foot pain', startedOn: '2026-12-01', note: 'Outer left midfoot', seeDoctorBy: '2026-12-14' },
    ]);
    expect(doctor.notes).toBe('Started Dec 1, 2026\nOuter left midfoot');
  });
});

describe('settleSymptomDetails', () => {
  const foot = { name: 'Foot pain', seeDoctorBy: '2026-12-14' };
  const knee = { name: 'Knee pain', startedOn: '2026-12-01' };
  const footKey = symptomKey('Foot pain');

  it('acts on everything the first time, then only on what changed', () => {
    const first = settleSymptomDetails([], [foot, knee], false);
    expect([...first.changed].sort()).toEqual([footKey, symptomKey('Knee pain')].sort());
    expect(first.current).toEqual([foot, knee]);

    expect(settleSymptomDetails(first.settled, [foot, knee], false).changed.size).toBe(0);

    const moved = settleSymptomDetails(first.settled, [{ ...foot, seeDoctorBy: '2026-12-20' }, knee], false);
    expect([...moved.changed]).toEqual([footKey]);
  });

  it('counts a removed record as a change', () => {
    const { settled } = settleSymptomDetails([], [foot, knee], false);
    const after = settleSymptomDetails(settled, [knee], false);
    expect([...after.changed]).toEqual([footKey]);
    expect(after.settled).toEqual([{ detail: knee }]);
  });

  it('writes nothing from a copy that came over iCloud, until the person edits it here', () => {
    const arrived = settleSymptomDetails([], [foot, knee], true);
    expect(arrived.current).toEqual([]);
    expect(arrived.changed.size).toBe(0);

    // Editing one symptom makes the stored list this phone's own; the other is
    // still the copy that arrived.
    const edited = { ...knee, note: 'Worse on stairs' };
    const after = settleSymptomDetails(arrived.settled, [foot, edited], false);
    expect(after.current).toEqual([edited]);
    expect([...after.changed]).toEqual([symptomKey('Knee pain')]);
  });

  it('leaves a removal that came over iCloud to the phone it was made on', () => {
    const { settled } = settleSymptomDetails([], [foot, knee], false);
    expect(settleSymptomDetails(settled, [knee], true).changed.size).toBe(0);
  });

  it('is remembered as it was, and an unreadable value reads as never settled', () => {
    const { settled } = settleSymptomDetails([{ detail: foot }], [foot, knee], true);
    expect(parseSettledSymptoms(serializeSettledSymptoms(settled))).toEqual([
      { detail: foot },
      { detail: knee, older: true },
    ]);
    expect(parseSettledSymptoms(null)).toEqual([]);
    expect(parseSettledSymptoms('{"not":"a list"}')).toEqual([]);
    expect(parseSettledSymptoms('[null, {"detail": 3}]')).toEqual([]);
  });
});

describe('staleSymptomTasks', () => {
  const key = symptomKey('Foot pain');
  const foot = { name: 'Foot pain', seeDoctorBy: '2026-12-14' };
  const settled = (details: Parameters<typeof symptomWants>[0], changedNames: string[] = []) => ({
    current: [...details],
    changed: new Set(changedNames.map(symptomKey)),
  });

  it('keeps rows something still asks for and drops the rest', () => {
    const wants = wantsOn('2026-12-07', [foot]);
    const keep = row(`${key}#doctor`);
    const oldCheck = row(`${key}#check:${checkInPeriod('2026-12-07') - 1}`);
    const gone = row('knee#doctor');
    const finished = row('knee#eve', { completed: true });
    expect(staleSymptomTasks([keep, oldCheck, gone, finished], wants, settled([foot], ['Foot pain', 'knee']), day('2026-12-07')))
      .toEqual([oldCheck, gone]);
  });

  it('does not treat a part whose day passed as stale', () => {
    const wants = wantsOn('2026-12-14', [foot]);
    const eve = row(`${key}#eve`);
    expect(staleSymptomTasks([eve], wants, settled([foot], ['Foot pain']), day('2026-12-14'))).toEqual([]);
  });

  it('leaves the rows of a symptom this phone has no details for', () => {
    const today = '2026-12-07';
    const rows = [row(`${key}#doctor`), row(`${key}#eve`), row(`${key}#check:${checkInPeriod(today)}`)];
    expect(staleSymptomTasks(rows, [], settled([]), day(today))).toEqual([]);
  });

  it('drops a check-in from an earlier block on any phone', () => {
    const over = row(`${key}#check:${checkInPeriod('2026-12-07') - 1}`);
    expect(staleSymptomTasks([over], [], settled([]), day('2026-12-07'))).toEqual([over]);
  });

  it('drops a check-in on the doctor day, on the phone whose details say so', () => {
    // Dec 6 to 8 are one block, so the doctor day comes before the block is over.
    expect(checkInPeriod('2026-12-08')).toBe(checkInPeriod('2026-12-06'));
    const details = [{ name: 'Foot pain', seeDoctorBy: '2026-12-08' }];
    const check = row(`${key}#check:${checkInPeriod('2026-12-08')}`);
    const wants = wantsOn('2026-12-08', details);
    expect(staleSymptomTasks([check], wants, settled(details), day('2026-12-08'))).toEqual([check]);
    expect(staleSymptomTasks([check], [], settled([]), day('2026-12-08'))).toEqual([]);
  });
});

describe('symptomTaskDrift', () => {
  it('rewrites a doctor row only when the date moved', () => {
    const [doctor] = wantsOn('2026-12-07', [{ name: 'Foot pain', seeDoctorBy: '2026-12-14' }]);
    expect(symptomTaskDrift({ dueDate: day('2026-12-14').toISOString() }, doctor)).toBeNull();
    expect(symptomTaskDrift({ dueDate: day('2026-12-12').toISOString() }, doctor)).toEqual({
      dueDate: day('2026-12-14').toISOString(),
    });
  });

  it('never moves a check-in', () => {
    const check = wantsOn('2026-12-07', [{ name: 'Foot pain', startedOn: '2026-12-01' }])[0];
    expect(symptomTaskDrift({ dueDate: day('2026-11-01').toISOString() }, check)).toBeNull();
  });
});

describe('a symptom that went away', () => {
  it('asks for nothing, and its live rows are stale', () => {
    const details = [{ name: 'Foot pain', seeDoctorBy: '2026-12-14', resolvedOn: '2026-12-08' }];
    const wants = wantsOn('2026-12-09', details);
    expect(wants).toEqual([]);
    const rows = [row(`${symptomKey('Foot pain')}#doctor`), row(`${symptomKey('Foot pain')}#check:1`)];
    const settling = settleSymptomDetails([], details, false);
    expect(staleSymptomTasks(rows, wants, settling, day('2026-12-09'))).toEqual(rows);
  });
});

describe('the link', () => {
  it('opens the symptom page on every part', () => {
    const wants = wantsOn('2026-12-07', [{ name: 'Foot pain', seeDoctorBy: '2026-12-14', startedOn: '2026-12-01' }]);
    expect(wants).toHaveLength(3);
    for (const w of wants) expect(w.linkUrl).toBe(symptomLinkUrl(symptomKey('Foot pain')));
    expect(symptomLinkUrl('foot pain')).toBe('dundundun://symptom?key=foot%20pain');
  });
});
