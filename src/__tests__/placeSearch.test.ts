/**
 * Tests for src/services/placeSearch.ts. Like geocode.test.ts, what matters is
 * the refusals: demo mode, the feature's own switch, and a query too short to
 * send. The call needs no key, so nothing else would stop it.
 */
import { searchPlaces } from '../services/placeSearch';
import { isDemoModeActive } from '../utils/demoState';

const settings = { placeSuggestionsEnabled: true };
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => settings },
}));
jest.mock('../utils/demoState', () => ({ isDemoModeActive: jest.fn(() => false) }));
const mockSearch = jest.fn();
jest.mock('todo-eventkit-bridge', () => ({ searchPlacesRaw: (q: string, near: unknown) => mockSearch(q, near) }));
const mockSaved = jest.fn(() => [] as unknown[]);
jest.mock('../db/database', () => ({
  dbGetSetting: () => JSON.stringify(mockSaved()),
  dbSetSetting: jest.fn(),
}));

const demoMock = isDemoModeActive as jest.MockedFunction<typeof isDemoModeActive>;

beforeEach(() => {
  settings.placeSuggestionsEnabled = true;
  demoMock.mockReturnValue(false);
  mockSearch.mockReset();
  mockSaved.mockReturnValue([]);
  mockSearch.mockResolvedValue([{ name: "Joe's Pizza", address: '7 Carmine St', latitude: 40.7, longitude: -74 }]);
});

it('asks Apple Maps and returns the parsed places', async () => {
  await expect(searchPlaces("  joe's pizza ")).resolves.toEqual([
    { name: "Joe's Pizza", address: '7 Carmine St', latitude: 40.7, longitude: -74 },
  ]);
  expect(mockSearch).toHaveBeenCalledWith("joe's pizza", null);
});

it('sends nothing while the setting is off', async () => {
  settings.placeSuggestionsEnabled = false;
  await expect(searchPlaces("joe's pizza")).resolves.toEqual([]);
  expect(mockSearch).not.toHaveBeenCalled();
});

it('sends nothing in demo mode', async () => {
  demoMock.mockReturnValue(true);
  await expect(searchPlaces("joe's pizza")).resolves.toEqual([]);
  expect(mockSearch).not.toHaveBeenCalled();
});

it('sends nothing for a query under three characters', async () => {
  await expect(searchPlaces(' jo ')).resolves.toEqual([]);
  expect(mockSearch).not.toHaveBeenCalled();
});

it('returns nothing when the search fails', async () => {
  mockSearch.mockRejectedValue(new Error('offline'));
  await expect(searchPlaces("joe's pizza")).resolves.toEqual([]);
});

it('biases the search to a saved Home pin and lists the closest match first', async () => {
  mockSaved.mockReturnValue([{ id: 'a', name: 'Home', text: '1 Main St', latitude: 39.78, longitude: -89.65, moodTag: false }]);
  mockSearch.mockResolvedValue([
    { name: 'Fernly', address: 'Far Rd', latitude: 41.5, longitude: -89 },
    { name: 'Fernly', address: '31 Sample Ave', latitude: 39.79, longitude: -89.64 },
  ]);
  const found = await searchPlaces('fernly');
  expect(mockSearch).toHaveBeenCalledWith('fernly', { latitude: 39.78, longitude: -89.65 });
  expect(found[0].address).toBe('31 Sample Ave');
});
