/**
 * Tests for src/services/subwayRouteLookup.ts: the refusals, and where the two ends come from. It reads the
 * phone's position and asks Apple Maps for the address, so its switch and demo mode are what stand in front.
 */
import { lookupSubwayRoute } from '../services/subwayRouteLookup';
import { isDemoModeActive } from '../utils/demoState';

const settings = { travelTasks: true, travelEstimates: true };
jest.mock('../store/useSettingsStore', () => ({ useSettingsStore: { getState: () => settings } }));
jest.mock('../utils/demoState', () => ({ isDemoModeActive: jest.fn(() => false) }));
const mockPin = jest.fn();
jest.mock('../utils/calendarSync', () => ({ eventCoordinate: (...args: unknown[]) => mockPin(...args) }));
const mockPosition = jest.fn();
jest.mock('../utils/weatherLocation', () => ({ getCurrentLocation: (...args: unknown[]) => mockPosition(...args) }));
const mockSearch = jest.fn();
jest.mock('todo-eventkit-bridge', () => ({ searchPlacesRaw: (...args: unknown[]) => mockSearch(...args) }));

const demoMock = isDemoModeActive as jest.MockedFunction<typeof isDemoModeActive>;
const departAt = new Date(2026, 11, 7, 19, 5);
const party = { id: 'e-1', location: ' 1 Main St ' };
const CONEY_ISLAND = { latitude: 40.5774, longitude: -73.9812 };
const DOWNTOWN_BK = { latitude: 40.6925, longitude: -73.9866 };

beforeEach(() => {
  settings.travelTasks = true;
  settings.travelEstimates = true;
  demoMock.mockReturnValue(false);
  mockPin.mockReset();
  mockPin.mockResolvedValue(null);
  mockPosition.mockReset();
  mockPosition.mockResolvedValue(CONEY_ISLAND);
  mockSearch.mockReset();
  mockSearch.mockResolvedValue([{ name: 'Party', address: '1 Main St', ...DOWNTOWN_BK }]);
});

it('routes from the phone to the first Apple Maps match for the address', async () => {
  const route = await lookupSubwayRoute(party, departAt, null);
  expect(route?.legs.some(l => l.kind === 'ride')).toBe(true);
  expect(mockSearch).toHaveBeenCalledWith('1 Main St');
});

it('uses the event pin and the saved place without asking for either', async () => {
  mockPin.mockResolvedValue(DOWNTOWN_BK);
  const route = await lookupSubwayRoute(party, departAt, { name: 'Home', ...CONEY_ISLAND });
  expect(route).not.toBeNull();
  expect(mockSearch).not.toHaveBeenCalled();
  expect(mockPosition).not.toHaveBeenCalled();
});

it('does nothing while estimates or travel tasks are off, in demo mode, or with no location', async () => {
  settings.travelEstimates = false;
  await expect(lookupSubwayRoute(party, departAt, null)).resolves.toBeNull();
  settings.travelEstimates = true;
  settings.travelTasks = false;
  await expect(lookupSubwayRoute(party, departAt, null)).resolves.toBeNull();
  settings.travelTasks = true;
  demoMock.mockReturnValue(true);
  await expect(lookupSubwayRoute(party, departAt, null)).resolves.toBeNull();
  demoMock.mockReturnValue(false);
  await expect(lookupSubwayRoute({ id: 'e-2', location: '  ' }, departAt, null)).resolves.toBeNull();
  expect(mockPosition).not.toHaveBeenCalled();
  expect(mockSearch).not.toHaveBeenCalled();
});

it('returns null when there is no position, no match, or a throw', async () => {
  mockPosition.mockResolvedValue(null);
  await expect(lookupSubwayRoute(party, departAt, null)).resolves.toBeNull();
  mockPosition.mockResolvedValue(CONEY_ISLAND);
  mockSearch.mockResolvedValue([]);
  await expect(lookupSubwayRoute(party, departAt, null)).resolves.toBeNull();
  mockSearch.mockRejectedValue(new Error('offline'));
  await expect(lookupSubwayRoute(party, departAt, null)).resolves.toBeNull();
});
