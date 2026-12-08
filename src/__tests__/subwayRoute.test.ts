import { planSubwayRoute, routeLines, subwayDayBit } from '../utils/subwayRoute';

// Real places: Park Slope's 9th St corner, Jay St-MetroTech, Times Sq, Prospect Park, Astoria.
const PARK_SLOPE = { latitude: 40.6702, longitude: -73.9884 };
const DOWNTOWN_BK = { latitude: 40.6925, longitude: -73.9866 };
const TIMES_SQ = { latitude: 40.7559, longitude: -73.9871 };

describe('planSubwayRoute', () => {
  it('rides one line between two stops on it', () => {
    const route = planSubwayRoute(PARK_SLOPE, DOWNTOWN_BK, subwayDayBit(new Date(2026, 11, 7)));
    expect(route).not.toBeNull();
    const rides = route!.legs.filter(l => l.kind === 'ride');
    expect(rides).toHaveLength(1);
    expect(route!.legs[0].kind).toBe('walk');
    expect(route!.legs[route!.legs.length - 1].kind).toBe('walk');
  });

  it('changes once when no single line connects', () => {
    const route = planSubwayRoute(PARK_SLOPE, TIMES_SQ, subwayDayBit(new Date(2026, 11, 7)));
    expect(route).not.toBeNull();
    expect(routeLines(route!).length).toBeLessThanOrEqual(2);
  });

  it('gives nothing when no station is within a walk of either end', () => {
    expect(planSubwayRoute({ latitude: 41.5, longitude: -72 }, DOWNTOWN_BK, 1)).toBeNull();
    expect(planSubwayRoute(PARK_SLOPE, { latitude: 41.5, longitude: -72 }, 1)).toBeNull();
  });
});

describe('subwayDayBit', () => {
  it('maps the local weekday to weekday, Saturday or Sunday', () => {
    expect(subwayDayBit(new Date(2026, 11, 7))).toBe(1);
    expect(subwayDayBit(new Date(2026, 11, 5))).toBe(2);
    expect(subwayDayBit(new Date(2026, 11, 6))).toBe(4);
  });
});
