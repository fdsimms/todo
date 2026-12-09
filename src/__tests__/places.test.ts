import { parsePlaceResults, placeLocationText, placeRowTitle, placeSubtitle, rankPlaces } from '../utils/places';

const joes = { name: "Joe's Pizza", address: '7 Carmine St, New York, NY 10014', latitude: 40.73, longitude: -74.0 };

describe('parsePlaceResults', () => {
  it('keeps a well-formed place and trims its text', () => {
    expect(parsePlaceResults([{ ...joes, name: "  Joe's Pizza " }])).toEqual([joes]);
  });

  it('drops anything without a usable coordinate', () => {
    expect(parsePlaceResults([
      { name: 'A', latitude: '40', longitude: -74 },
      { name: 'B', latitude: 91, longitude: 0 },
      { name: 'C', latitude: 0, longitude: 181 },
      { name: 'D', latitude: NaN, longitude: 0 },
      null,
      'nope',
    ])).toEqual([]);
  });

  it('drops a place with neither a name nor an address', () => {
    expect(parsePlaceResults([{ latitude: 1, longitude: 1, name: ' ', address: '' }])).toEqual([]);
  });

  it('keeps a bare address, with no name', () => {
    expect(parsePlaceResults([{ address: '1 Main St', latitude: 1, longitude: 2 }])).toEqual([
      { name: null, address: '1 Main St', latitude: 1, longitude: 2 },
    ]);
  });
});

describe('placeLocationText', () => {
  it('writes the name and the address', () => {
    expect(placeLocationText(joes)).toBe("Joe's Pizza, 7 Carmine St, New York, NY 10014");
  });

  it('writes the address alone when it already starts with the name', () => {
    expect(placeLocationText({ ...joes, name: '7 Carmine St' })).toBe('7 Carmine St, New York, NY 10014');
  });

  it('falls back to whichever half there is', () => {
    expect(placeLocationText({ ...joes, address: null })).toBe("Joe's Pizza");
    expect(placeLocationText({ ...joes, name: null })).toBe('7 Carmine St, New York, NY 10014');
  });
});

describe('placeSubtitle', () => {
  it('shows the address under a named place', () => {
    expect(placeSubtitle(joes)).toBe('7 Carmine St, New York, NY 10014');
  });

  it('shows nothing when the address would repeat the name, or there is no second half', () => {
    expect(placeSubtitle({ ...joes, name: '7 Carmine St' })).toBeNull();
    expect(placeSubtitle({ ...joes, name: null })).toBeNull();
    expect(placeSubtitle({ ...joes, address: null })).toBeNull();
  });
});

describe('placeRowTitle', () => {
  it('shows the full address for an address-only result, so the city is visible', () => {
    expect(placeRowTitle({ ...joes, name: '7 Carmine St' })).toBe('7 Carmine St, New York, NY 10014');
  });

  it('keeps the name as the title when the address goes underneath it', () => {
    expect(placeRowTitle(joes)).toBe("Joe's Pizza");
  });

  it('falls back to whichever half there is', () => {
    expect(placeRowTitle({ ...joes, address: null })).toBe("Joe's Pizza");
    expect(placeRowTitle({ ...joes, name: null })).toBe('7 Carmine St, New York, NY 10014');
  });
});

describe('rankPlaces', () => {
  const tend = { name: 'Tend Park Slope', address: '215 Flatbush Ave, Brooklyn, NY', latitude: 40.68, longitude: -73.97 };
  const eyck = { name: null, address: 'Ten Eyck St, Brooklyn, NY', latitude: 40.71, longitude: -73.94 };

  it('puts the place containing more of the typed words first', () => {
    expect(rankPlaces('tend park slope', [eyck, tend])).toEqual([tend, eyck]);
  });

  it('matches a typed word as the start of a word, so a half-typed word counts', () => {
    expect(rankPlaces('tend park sl', [eyck, tend])[0]).toBe(tend);
  });

  it('keeps every place, since a category search matches no word', () => {
    expect(rankPlaces('dentist', [eyck, tend])).toEqual([eyck, tend]);
  });

  it('breaks a tie by distance from the anchor, then by Apple\'s order', () => {
    const near = { ...tend, latitude: 40.0 };
    const far = { ...tend, latitude: 45.0 };
    expect(rankPlaces('tend', [far, near], { latitude: 40, longitude: -73.97 })).toEqual([near, far]);
    expect(rankPlaces('tend', [far, near])).toEqual([far, near]);
  });
});
