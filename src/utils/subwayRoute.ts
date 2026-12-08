import { TRANSIT_LINES } from './transitAlerts';
import rawGraph from './subwayGraph.json';

/**
 * Which subway line a trip would ride, worked out on the phone from the MTA's published schedule
 * (`subwayGraph.json`, built by `scripts/build-subway-graph.js`). **Nothing here reaches the network:** the
 * stations and the stops each line makes are bundled, and the two coordinates come from the caller.
 *
 * It exists because MapKit's ETA for transit returns minutes only, with no line, station or step
 * (`docs/arch/generated-tasks.md`, "The MTA note"), so a "Leave for X" row could say "45 min by transit" and not
 * which train. This is a planner of its own, deliberately small: walk to a station, ride one line, optionally
 * change once, walk on. It picks the quickest by its own sums, so its minutes can differ from Apple's, which is
 * why the row shows the route's legs and never claims they add up to the estimate beside it.
 *
 * It is the schedule, not live trains: no delay, reroute or "next train at 7:12" is known here.
 */

export type SubwayLeg =
  | { kind: 'walk'; minutes: number }
  | {
      kind: 'ride';
      /** What a rider calls it: "F", "6", "S" (`TRANSIT_LINES`). */
      line: string;
      from: string;
      to: string;
      stops: number;
      minutes: number;
      /** The line's colors as the MTA publishes them, hex without the "#". */
      color: string;
      textColor: string;
    };

export interface SubwayRoute {
  legs: SubwayLeg[];
}

export interface Coordinate {
  latitude: number;
  longitude: number;
}

interface Pattern {
  s: number[];
  m: number[];
  d: number;
}
interface Graph {
  stations: [string, number, number][];
  routes: Record<string, { c: string; t: string; p: Pattern[] }>;
  transfers: [number, number, number][];
}

const GRAPH = rawGraph as unknown as Graph;

/** Walking speed, and how much longer a street route is than the straight line. */
const WALK_METERS_PER_MINUTE = 80;
const STREET_DETOUR = 1.3;
/** Further than this from the start or the end and a station isn't a candidate. */
const MAX_WALK_METERS = 1500;
const CANDIDATE_STATIONS = 8;
/** Waiting for the train at the first station, and at a change. */
const WAIT_FIRST_MINUTES = 5;
const WAIT_CHANGE_MINUTES = 4;
/** Added on top of a change's real cost so a one-seat ride wins a near tie. */
const CHANGE_PENALTY_MINUTES = 3;

/** `Pattern.d` bits: weekday, Saturday, Sunday. */
const DAY_BITS = [4, 1, 1, 1, 1, 1, 2];

/** The day bit for a Date's local weekday (`getDay`: 0 is Sunday). */
export function subwayDayBit(when: Date): number {
  return DAY_BITS[when.getDay()];
}

const RIDER_KEY: Record<string, string> = {};
for (const line of TRANSIT_LINES) for (const id of line.routeIds) RIDER_KEY[id] = line.key;

interface Service {
  routeId: string;
  pattern: Pattern;
  index: number;
}

let servicesByStation: Map<number, Service[]> | null = null;
function servicesAt(station: number): Service[] {
  if (!servicesByStation) {
    servicesByStation = new Map();
    for (const [routeId, route] of Object.entries(GRAPH.routes)) {
      for (const pattern of route.p) {
        pattern.s.forEach((stationId, index) => {
          const list = servicesByStation!.get(stationId);
          const service = { routeId, pattern, index };
          if (list) list.push(service);
          else servicesByStation!.set(stationId, [service]);
        });
      }
    }
  }
  return servicesByStation.get(station) ?? [];
}

let transfersFrom: Map<number, [number, number][]> | null = null;
function changesFrom(station: number): [number, number][] {
  if (!transfersFrom) {
    transfersFrom = new Map();
    for (const [a, b, seconds] of GRAPH.transfers) {
      const list = transfersFrom.get(a);
      const entry: [number, number] = [b, seconds / 60];
      if (list) list.push(entry);
      else transfersFrom.set(a, [entry]);
    }
  }
  // Staying put is a change too: the same station, another line.
  return [[station, 0], ...(transfersFrom.get(station) ?? [])];
}

function distanceMeters(a: Coordinate, lat: number, lon: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat - a.latitude) * rad;
  const dLon = (lon - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

function walkMinutes(meters: number): number {
  return Math.max(1, Math.round((meters * STREET_DETOUR) / WALK_METERS_PER_MINUTE));
}

/** The stations a person would walk to from here, nearest first, with the walk in minutes. */
function nearbyStations(at: Coordinate): { station: number; walk: number }[] {
  const found: { station: number; meters: number }[] = [];
  GRAPH.stations.forEach(([, lat, lon], station) => {
    const meters = distanceMeters(at, lat, lon);
    if (meters <= MAX_WALK_METERS) found.push({ station, meters });
  });
  found.sort((a, b) => a.meters - b.meters);
  return found.slice(0, CANDIDATE_STATIONS).map(f => ({ station: f.station, walk: walkMinutes(f.meters) }));
}

interface Candidate {
  cost: number;
  changes: number;
  legs: SubwayLeg[];
}

function ride(service: Service, to: number, line: string): SubwayLeg {
  const { pattern, index, routeId } = service;
  const j = pattern.s.indexOf(to, index + 1);
  const meta = GRAPH.routes[routeId];
  return {
    kind: 'ride',
    line,
    from: GRAPH.stations[pattern.s[index]][0],
    to: GRAPH.stations[to][0],
    stops: j - index,
    minutes: Math.max(1, Math.round(pattern.m[j] - pattern.m[index])),
    color: meta.c,
    textColor: meta.t,
  };
}

/**
 * The quickest way by subway from `from` to `to` on the day `dayBit` (`subwayDayBit`), or null when no station
 * is a walk away at either end or no line connects them within one change. Never throws.
 */
export function planSubwayRoute(from: Coordinate, to: Coordinate, dayBit: number): SubwayRoute | null {
  const starts = nearbyStations(from);
  const ends = nearbyStations(to);
  if (starts.length === 0 || ends.length === 0) return null;
  const endWalk = new Map(ends.map(e => [e.station, e.walk]));

  let best: Candidate | null = null;
  const consider = (candidate: Candidate) => {
    if (!best || candidate.cost < best.cost || (candidate.cost === best.cost && candidate.changes < best.changes)) best = candidate;
  };
  const runsToday = (s: Service) => (s.pattern.d & dayBit) !== 0;

  for (const start of starts) {
    for (const first of servicesAt(start.station)) {
      if (!runsToday(first)) continue;
      const firstLine = RIDER_KEY[first.routeId] ?? first.routeId;
      const { s: stops, m } = first.pattern;
      for (let k = first.index + 1; k < stops.length; k++) {
        const ride1Minutes = m[k] - m[first.index];
        const lastWalk = endWalk.get(stops[k]);
        if (lastWalk !== undefined) {
          consider({
            cost: start.walk + WAIT_FIRST_MINUTES + ride1Minutes + lastWalk,
            changes: 0,
            legs: [{ kind: 'walk', minutes: start.walk }, ride(first, stops[k], firstLine), { kind: 'walk', minutes: lastWalk }],
          });
        }
        for (const [changeTo, changeWalk] of changesFrom(stops[k])) {
          for (const second of servicesAt(changeTo)) {
            if (second.routeId === first.routeId || !runsToday(second)) continue;
            const { s: stops2, m: m2 } = second.pattern;
            for (let j = second.index + 1; j < stops2.length; j++) {
              const walkOut = endWalk.get(stops2[j]);
              if (walkOut === undefined) continue;
              const secondLine = RIDER_KEY[second.routeId] ?? second.routeId;
              if (secondLine === firstLine) continue;
              const legs: SubwayLeg[] = [{ kind: 'walk', minutes: start.walk }, ride(first, stops[k], firstLine)];
              if (changeWalk >= 1) legs.push({ kind: 'walk', minutes: Math.round(changeWalk) });
              legs.push(ride(second, stops2[j], secondLine), { kind: 'walk', minutes: walkOut });
              consider({
                cost:
                  start.walk + WAIT_FIRST_MINUTES + ride1Minutes + changeWalk + WAIT_CHANGE_MINUTES
                  + (m2[j] - m2[second.index]) + walkOut + CHANGE_PENALTY_MINUTES,
                changes: 1,
                legs,
              });
            }
          }
        }
      }
    }
  }
  return best ? { legs: (best as Candidate).legs } : null;
}

/** The line badges of a route in riding order, one per ride ("F", then "G"). */
export function routeLines(route: SubwayRoute): string[] {
  return route.legs.flatMap(leg => (leg.kind === 'ride' ? [leg.line] : []));
}
