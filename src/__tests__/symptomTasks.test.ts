import {
  SYMPTOM_CHECK_IN_EVERY_DAYS,
  SYMPTOM_CHECK_IN_NO_DOCTOR_DAYS,
  checkInPeriod,
  nameInSentence,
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

describe('staleSymptomTasks', () => {
  it('keeps rows something still asks for and drops the rest', () => {
    const wants = wantsOn('2026-12-07', [{ name: 'Foot pain', seeDoctorBy: '2026-12-14' }]);
    const key = symptomKey('Foot pain');
    const keep = row(`${key}#doctor`);
    const oldCheck = row(`${key}#check:${checkInPeriod('2026-12-07') - 1}`);
    const gone = row('knee#doctor');
    const finished = row('knee#eve', { completed: true });
    expect(staleSymptomTasks([keep, oldCheck, gone, finished], wants)).toEqual([oldCheck, gone]);
  });

  it('does not treat a part whose day passed as stale', () => {
    const wants = wantsOn('2026-12-14', [{ name: 'Foot pain', seeDoctorBy: '2026-12-14' }]);
    const eve = row(`${symptomKey('Foot pain')}#eve`);
    expect(staleSymptomTasks([eve], wants)).toEqual([]);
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
    expect(staleSymptomTasks(rows, wants)).toEqual(rows);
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
