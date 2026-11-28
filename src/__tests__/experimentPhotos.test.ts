import {
  cleanPhotoAngles,
  comparePhotos,
  experimentPhotoNamesInUse,
  parseExperimentPhotos,
  photoRefusal,
  photoTargets,
  photosForAngle,
  serializeExperimentPhotos,
  trackedAngles,
  tracksPhotos,
  unreferencedExperimentPhotos,
  MAX_EXPERIMENT_PHOTOS,
  MAX_PHOTO_ANGLES,
} from '../utils/experimentPhotos';
import type { ExperimentPhoto } from '../types';

jest.mock('../utils/recipePhoto', () => ({
  listStoredFiles: jest.fn(() => []),
  deleteStoredFile: jest.fn(),
  storedFileOnDevice: jest.fn(() => true),
  storedFileUri: jest.fn((_f: string, n: string) => `file:///${n}`),
}));

const photo = (name: string, dayKey: string, angle = 'Hairline'): ExperimentPhoto => ({
  name, angle, dayKey, takenAt: `${dayKey}T09:00:00`,
});

// Starts Nov 10, ends Nov 19 (10 days), so its baseline is Oct 31 to Nov 9.
const exp = { startDate: '2026-11-10T12:00:00', endDate: '2026-11-19T12:00:00' };

describe('angles', () => {
  it('trims, drops blanks and repeats ignoring case, and caps the count', () => {
    expect(cleanPhotoAngles([' Hairline ', 'hairline', '', 'Crown'])).toEqual(['Hairline', 'Crown']);
    expect(cleanPhotoAngles(Array.from({ length: 10 }, (_, i) => `A${i}`))).toHaveLength(MAX_PHOTO_ANGLES);
    expect(cleanPhotoAngles(undefined)).toEqual([]);
  });

  it('tracks photos only when it has an angle', () => {
    expect(tracksPhotos({})).toBe(false);
    expect(tracksPhotos({ photoAngles: [] })).toBe(false);
    expect(tracksPhotos({ photoAngles: ['Front'] })).toBe(true);
  });

  it('still shows an angle a synced edit dropped while photos are filed under it', () => {
    const e = { photoAngles: ['Crown'], photos: [photo('a.jpg', '2026-11-01', 'Hairline')] };
    expect(trackedAngles(e)).toEqual(['Crown', 'Hairline']);
    expect(tracksPhotos({ photos: e.photos })).toBe(true);
    expect(photoRefusal(e, 'Hairline')).toBeNull();
  });
});

describe('the stored column', () => {
  it('round-trips and reads a malformed cell as none', () => {
    const photos = [photo('a.jpg', '2026-11-01')];
    expect(parseExperimentPhotos(serializeExperimentPhotos(photos))).toEqual(photos);
    expect(serializeExperimentPhotos([])).toBeNull();
    expect(parseExperimentPhotos('not json')).toEqual([]);
    expect(parseExperimentPhotos(null)).toEqual([]);
  });

  it('keeps only whole entries with a plain file name', () => {
    const raw = JSON.stringify([
      photo('ok.jpg', '2026-11-01'),
      { name: '../escape.jpg', angle: 'A', takenAt: 't', dayKey: 'd' },
      { name: 'half.jpg' },
      'x',
    ]);
    expect(parseExperimentPhotos(raw).map(p => p.name)).toEqual(['ok.jpg']);
  });
});

describe('adding', () => {
  it('refuses an angle the experiment does not track, and a full series', () => {
    expect(photoRefusal({ photoAngles: ['Hairline'] }, 'crown')).toMatch(/isn’t one of this experiment’s/);
    expect(photoRefusal({ photoAngles: ['Hairline'] }, 'hairline')).toBeNull();
    const full = Array.from({ length: MAX_EXPERIMENT_PHOTOS }, (_, i) => photo(`p${i}.jpg`, '2026-11-01'));
    expect(photoRefusal({ photoAngles: ['Hairline'], photos: full }, 'Hairline')).toMatch(/up to/);
  });
});

describe('the sweep', () => {
  it('takes the files no experiment names', () => {
    const inUse = experimentPhotoNamesInUse([{ photos: [photo('a.jpg', '2026-11-01')] }, {}]);
    expect(unreferencedExperimentPhotos(['a.jpg', 'b.jpg'], inUse)).toEqual(['b.jpg']);
  });
});

describe('photosForAngle', () => {
  it('filters one angle ignoring case, oldest first', () => {
    const all = [photo('b.jpg', '2026-11-05'), photo('c.jpg', '2026-11-01', 'Crown'), photo('a.jpg', '2026-11-02')];
    expect(photosForAngle(all, 'hairline').map(p => p.name)).toEqual(['a.jpg', 'b.jpg']);
  });
});

describe('comparePhotos', () => {
  const today = '2026-11-15';

  it('pairs the last baseline photo with the latest one during', () => {
    const photos = [
      photo('old.jpg', '2026-10-20'), // before the baseline starts
      photo('b1.jpg', '2026-11-01'),
      photo('b2.jpg', '2026-11-08'),
      photo('d1.jpg', '2026-11-11'),
      photo('d2.jpg', '2026-11-14'),
    ];
    const c = comparePhotos(exp, photos, 'Hairline', today)!;
    expect([c.before.name, c.after.name, c.beforeIs]).toEqual(['b2.jpg', 'd2.jpg', 'baseline']);
  });

  it('falls back to the first photo during it when none was taken before', () => {
    const c = comparePhotos(exp, [photo('d1.jpg', '2026-11-10'), photo('d2.jpg', '2026-11-14')], 'Hairline', today)!;
    expect([c.before.name, c.after.name, c.beforeIs]).toEqual(['d1.jpg', 'd2.jpg', 'first']);
  });

  it('has nothing to compare with one photo, none during it, or in another angle', () => {
    expect(comparePhotos(exp, [photo('d1.jpg', '2026-11-12')], 'Hairline', today)).toBeNull();
    expect(comparePhotos(exp, [photo('b.jpg', '2026-11-05')], 'Hairline', today)).toBeNull();
    expect(comparePhotos(exp, [photo('b.jpg', '2026-11-05'), photo('d.jpg', '2026-11-12')], 'Crown', today)).toBeNull();
  });

  it('is null while planned or upcoming', () => {
    const photos = [photo('b.jpg', '2026-11-05'), photo('d.jpg', '2026-11-12')];
    expect(comparePhotos({ startDate: null, endDate: null }, photos, 'Hairline', today)).toBeNull();
    expect(comparePhotos(exp, photos, 'Hairline', '2026-11-08')).toBeNull();
  });

  it('stops at the last day of a finished experiment', () => {
    const photos = [photo('b.jpg', '2026-11-05'), photo('d.jpg', '2026-11-15'), photo('late.jpg', '2026-12-01')];
    expect(comparePhotos(exp, photos, 'Hairline', '2026-12-05')!.after.name).toBe('d.jpg');
  });
});

describe('photoTargets', () => {
  const make = (id: string, over: object) => ({
    id, label: id, startDate: null, endDate: null, days: 28, startedAt: null, symptoms: [], note: null,
    createdAt: '2026-11-01T00:00:00.000Z', ...over,
  }) as never;

  it('lists each angle of the experiments that track photos and are not over', () => {
    const running = make('running', { startDate: '2026-11-10T12:00:00', endDate: '2026-11-30T12:00:00', photoAngles: ['Hairline', 'Crown'] });
    const planned = make('planned', { photoAngles: ['Front'] });
    const finished = make('finished', { startDate: '2026-10-01T12:00:00', endDate: '2026-10-10T12:00:00', photoAngles: ['Front'] });
    const plain = make('plain', { startDate: '2026-11-10T12:00:00', endDate: '2026-11-30T12:00:00' });
    expect(photoTargets([running, planned, finished, plain], '2026-11-15').map(t => `${t.experimentId}/${t.angle}`))
      .toEqual(['running/Hairline', 'running/Crown', 'planned/Front']);
  });
});
