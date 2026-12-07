import {
  cleanSymptomDetails, daysUntilDay, parseSymptomDetails, seeDoctorByCountdown, symptomDetailFor, withSymptomDetail,
} from '../utils/symptomDetails';

describe('parseSymptomDetails', () => {
  it('reads nothing, junk and a non-list as an empty list', () => {
    expect(parseSymptomDetails(null)).toEqual([]);
    expect(parseSymptomDetails('')).toEqual([]);
    expect(parseSymptomDetails('not json')).toEqual([]);
    expect(parseSymptomDetails('{"name":"Foot pain"}')).toEqual([]);
  });

  it('keeps a valid record and drops rows with no name or nothing to say', () => {
    const raw = JSON.stringify([
      { name: ' Foot pain ', startedOn: '2026-12-01', note: ' left side ' },
      { name: 'Empty' },
      { startedOn: '2026-12-01' },
      'x',
    ]);
    expect(parseSymptomDetails(raw)).toEqual([
      { name: 'Foot pain', startedOn: '2026-12-01', note: 'left side' },
    ]);
  });

  it('drops a start date that is not a real day but keeps the note', () => {
    expect(cleanSymptomDetails([{ name: 'A', startedOn: '2026-02-30', note: 'n' }])).toEqual([
      { name: 'A', note: 'n' },
    ]);
  });

  it('keeps one record per symptom, matched without regard to case', () => {
    expect(cleanSymptomDetails([
      { name: 'Foot pain', note: 'first' },
      { name: 'foot pain', note: 'second' },
    ])).toEqual([{ name: 'Foot pain', note: 'first' }]);
  });
});

describe('withSymptomDetail', () => {
  it('adds a record for a symptom with none', () => {
    expect(withSymptomDetail([], 'Foot pain', { startedOn: '2026-12-01' })).toEqual([
      { name: 'Foot pain', startedOn: '2026-12-01' },
    ]);
  });

  it('leaves a field the patch omits and clears one set to null', () => {
    const start = [{ name: 'Foot pain', startedOn: '2026-12-01', note: 'left side' }];
    expect(withSymptomDetail(start, 'foot pain', { note: 'outer edge' })).toEqual([
      { name: 'Foot pain', startedOn: '2026-12-01', note: 'outer edge' },
    ]);
    expect(withSymptomDetail(start, 'foot pain', { startedOn: null })).toEqual([
      { name: 'Foot pain', note: 'left side' },
    ]);
  });

  it('removes the record once both fields are cleared', () => {
    const start = [{ name: 'Foot pain', note: 'left side' }];
    expect(withSymptomDetail(start, 'Foot pain', { note: '  ' })).toEqual([]);
  });

  it('refuses a start date that is not a real day instead of clearing the one there', () => {
    const start = [{ name: 'Foot pain', startedOn: '2026-12-01' }];
    expect(() => withSymptomDetail(start, 'Foot pain', { startedOn: '12/1' })).toThrow(/YYYY-MM-DD/);
    expect(() => withSymptomDetail(start, 'Foot pain', { startedOn: '2026-02-30' })).toThrow(/real day/);
    expect(start).toEqual([{ name: 'Foot pain', startedOn: '2026-12-01' }]);
  });

  it('does nothing for a blank name', () => {
    expect(withSymptomDetail([], '  ', { note: 'x' })).toEqual([]);
  });
});

describe('symptomDetailFor', () => {
  it('finds a record by the symptom key', () => {
    const list = [{ name: 'Foot pain', note: 'x' }];
    expect(symptomDetailFor(list, ' FOOT PAIN ')).toEqual(list[0]);
    expect(symptomDetailFor(list, 'Headache')).toBeNull();
  });
});

describe('see a doctor by', () => {
  it('is kept on its own, and a record with only that date is kept', () => {
    expect(withSymptomDetail([], 'Foot pain', { seeDoctorBy: '2026-12-14' })).toEqual([
      { name: 'Foot pain', seeDoctorBy: '2026-12-14' },
    ]);
  });

  it('is cleared by null without touching the other fields', () => {
    const start = [{ name: 'Foot pain', note: 'x', seeDoctorBy: '2026-12-14' }];
    expect(withSymptomDetail(start, 'Foot pain', { seeDoctorBy: null })).toEqual([{ name: 'Foot pain', note: 'x' }]);
  });

  it('refuses a date that is not a real day', () => {
    expect(() => withSymptomDetail([], 'Foot pain', { seeDoctorBy: 'next week' })).toThrow(/see-a-doctor-by/);
  });

  it('counts calendar days from today, across a month end', () => {
    expect(daysUntilDay('2026-12-07', '2026-12-14')).toBe(7);
    expect(daysUntilDay('2026-12-30', '2027-01-02')).toBe(3);
    expect(daysUntilDay('2026-12-07', '2026-12-05')).toBe(-2);
  });

  it('words the countdown', () => {
    expect(seeDoctorByCountdown('2026-12-07', '2026-12-07')).toBe('Today');
    expect(seeDoctorByCountdown('2026-12-07', '2026-12-08')).toBe('Tomorrow');
    expect(seeDoctorByCountdown('2026-12-07', '2026-12-14')).toBe('In 7 days');
    expect(seeDoctorByCountdown('2026-12-07', '2026-12-06')).toBe('Yesterday');
    expect(seeDoctorByCountdown('2026-12-07', '2026-12-01')).toBe('6 days ago');
  });
});

describe('resolvedOn', () => {
  it('is kept on its own, cleared with null, and refused when it is not a real day', () => {
    const one = withSymptomDetail([], 'Foot pain', { resolvedOn: '2026-12-08' });
    expect(one).toEqual([{ name: 'Foot pain', resolvedOn: '2026-12-08' }]);
    expect(withSymptomDetail(one, 'foot pain', { note: 'x' })[0]).toMatchObject({ resolvedOn: '2026-12-08', note: 'x' });
    expect(withSymptomDetail(one, 'Foot pain', { resolvedOn: null })).toEqual([]);
    expect(() => withSymptomDetail(one, 'Foot pain', { resolvedOn: '2026-13-40' })).toThrow(/YYYY-MM-DD/);
    expect(cleanSymptomDetails([{ name: 'Foot pain', resolvedOn: '2026-12-08' }])).toEqual(one);
  });
});
