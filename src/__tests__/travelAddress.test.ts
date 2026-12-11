import type { SavedPlace } from '../utils/savedPlaces';
import { SAVED_PLACES_LIMIT } from '../utils/savedPlaces';
import { customOriginFromPlace, originPlaceNameRefusal, saveOriginAsPlace } from '../utils/travelAddress';

jest.mock('../db/database', () => ({ dbGetSetting: jest.fn(), dbSetSetting: jest.fn() }));

const address = { name: '156 William St', text: '156 William St, New York, NY', latitude: 40.709, longitude: -74.006 };
const place = (id: string, name: string): SavedPlace => ({ id, name, text: `${name} St`, latitude: 1, longitude: 2, moodTag: false });

describe('customOriginFromPlace', () => {
  it('titles the address like its suggestion row and keeps the pin', () => {
    expect(customOriginFromPlace({ name: 'Joe\'s Pizza', address: '7 Carmine St, New York, NY', latitude: 40.73, longitude: -74 })).toEqual({
      name: 'Joe\'s Pizza', text: 'Joe\'s Pizza, 7 Carmine St, New York, NY', latitude: 40.73, longitude: -74,
    });
    expect(customOriginFromPlace({ name: '156 William St', address: '156 William St, New York, NY', latitude: 1, longitude: 2 }).name)
      .toBe('156 William St, New York, NY');
  });
});

describe('saving the address as a place', () => {
  it('adds a pinned place and returns its id', () => {
    const saved = saveOriginAsPlace([place('a', 'Home')], address, "Mom's apartment");
    expect(saved?.places).toHaveLength(2);
    const added = saved?.places.find(p => p.id === saved.id);
    expect(added).toMatchObject({ name: "Mom's apartment", text: address.text, latitude: 40.709, longitude: -74.006 });
  });

  it('refuses a name another place has, in any case or spacing', () => {
    const places = [place('a', 'Home')];
    expect(originPlaceNameRefusal(places, address, ' home ')).toBe('That name is taken.');
    expect(saveOriginAsPlace(places, address, 'HOME')).toBeNull();
  });

  it('refuses a new name once the list is full, with the same sentence Settings uses', () => {
    const full = Array.from({ length: SAVED_PLACES_LIMIT }, (_, i) => place(`p${i}`, `Place ${i}`));
    expect(originPlaceNameRefusal(full, address, 'One more')).toMatch(/^Too many saved places/);
    expect(saveOriginAsPlace(full, address, 'One more')).toBeNull();
  });

  it('has nothing to refuse, and nothing to save, for a blank name', () => {
    expect(originPlaceNameRefusal([], address, '  ')).toBeNull();
    expect(saveOriginAsPlace([], address, '  ')).toBeNull();
  });
});
