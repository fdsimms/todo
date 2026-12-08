#!/usr/bin/env node
/**
 * Builds `src/utils/subwayGraph.json`, the subway's stations and the stop patterns each line runs, from the MTA's
 * static GTFS feed. Not part of `npm run docs` or CI: run it by hand when the MTA publishes a new schedule, then
 * commit the result.
 *
 *   curl -o /tmp/gtfs_subway.zip https://rrgtfsfeeds.s3.amazonaws.com/gtfs_subway.zip
 *   mkdir /tmp/gtfs && unzip -q /tmp/gtfs_subway.zip -d /tmp/gtfs
 *   node scripts/build-subway-graph.js /tmp/gtfs
 *
 * Output (compact on purpose, it ships in the app bundle):
 *   stations   [name, lat, lon] per parent station, indexed by position
 *   routes     { [route_id]: { c: color, t: text color, p: patterns } }
 *   pattern    { s: station indexes in running order, m: median minutes from the first stop, d: day bits }
 *              (day bits: 1 weekday, 2 Saturday, 4 Sunday), one per distinct stop list a route runs often enough
 *   transfers  [fromStation, toStation, seconds] between different stations (a complex's separate platforms)
 */
const fs = require('fs');
const path = require('path');

const dir = process.argv[2];
if (!dir) {
  console.error('usage: node scripts/build-subway-graph.js <unzipped gtfs folder>');
  process.exit(1);
}

function parseLine(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

function readTable(name) {
  const lines = fs.readFileSync(path.join(dir, name), 'utf8').split(/\r?\n/).filter(Boolean);
  const head = parseLine(lines[0]);
  return { head, rows: lines.slice(1).map(parseLine) };
}

const col = (table, name) => table.head.indexOf(name);

// Stations: parent stops (location_type 1). A platform stop maps to its parent.
const stops = readTable('stops.txt');
const [iId, iName, iLat, iLon, iType, iParent] = ['stop_id', 'stop_name', 'stop_lat', 'stop_lon', 'location_type', 'parent_station'].map(n => col(stops, n));
const stationIndex = new Map();
const stations = [];
const parentOf = new Map();
for (const r of stops.rows) {
  if (r[iType] === '1') {
    stationIndex.set(r[iId], stations.length);
    stations.push([r[iName], Math.round(Number(r[iLat]) * 1e5) / 1e5, Math.round(Number(r[iLon]) * 1e5) / 1e5]);
  }
}
for (const r of stops.rows) {
  if (r[iType] !== '1') parentOf.set(r[iId], r[iParent]);
}

const routes = readTable('routes.txt');
const routeMeta = {};
for (const r of routes.rows) {
  routeMeta[r[col(routes, 'route_id')]] = {
    c: (r[col(routes, 'route_color')] || '').toLowerCase(),
    t: (r[col(routes, 'route_text_color')] || '').toLowerCase(),
  };
}

const trips = readTable('trips.txt');
const tripInfo = new Map();
const dayBit = { Weekday: 1, Saturday: 2, Sunday: 4 };
for (const r of trips.rows) {
  const bit = dayBit[r[col(trips, 'service_id')]];
  if (bit) tripInfo.set(r[col(trips, 'trip_id')], { route: r[col(trips, 'route_id')], dir: r[col(trips, 'direction_id')], bit });
}

// stop_times grouped by trip.
const times = fs.readFileSync(path.join(dir, 'stop_times.txt'), 'utf8').split(/\r?\n/);
const head = parseLine(times[0]);
const [tTrip, tStop, tArr, tSeq] = ['trip_id', 'stop_id', 'arrival_time', 'stop_sequence'].map(n => head.indexOf(n));
const byTrip = new Map();
for (let i = 1; i < times.length; i++) {
  if (!times[i]) continue;
  const r = times[i].split(',');
  if (!tripInfo.has(r[tTrip])) continue;
  let list = byTrip.get(r[tTrip]);
  if (!list) byTrip.set(r[tTrip], (list = []));
  list.push([Number(r[tSeq]), r[tStop], r[tArr]]);
}
const seconds = text => {
  const [h, m, s] = text.split(':').map(Number);
  return h * 3600 + m * 60 + s;
};

// Distinct stop lists per route, with how often each runs and the minutes between stops.
const patterns = new Map();
for (const [tripId, list] of byTrip) {
  const info = tripInfo.get(tripId);
  list.sort((a, b) => a[0] - b[0]);
  const stationsOfTrip = [];
  const at = [];
  for (const [, stopId, arrival] of list) {
    const parent = stationIndex.has(stopId) ? stopId : parentOf.get(stopId);
    const idx = stationIndex.get(parent);
    if (idx === undefined || stationsOfTrip[stationsOfTrip.length - 1] === idx) continue;
    stationsOfTrip.push(idx);
    at.push(seconds(arrival));
  }
  if (stationsOfTrip.length < 2) continue;
  const key = `${info.route}|${stationsOfTrip.join(',')}`;
  let p = patterns.get(key);
  if (!p) patterns.set(key, (p = { route: info.route, stops: stationsOfTrip, runs: [], days: 0, count: 0 }));
  p.runs.push(at.map(t => t - at[0]));
  p.days |= info.bit;
  p.count++;
}

// Keep a pattern that runs at least 4% as often as its route's busiest (drops one-off short turns and depot moves).
const busiest = {};
for (const p of patterns.values()) busiest[p.route] = Math.max(busiest[p.route] || 0, p.count);
const outRoutes = {};
for (const p of patterns.values()) {
  if (p.count < Math.max(3, busiest[p.route] * 0.04)) continue;
  const median = i => {
    const v = p.runs.map(run => run[i]).sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)];
  };
  const m = p.stops.map((_, i) => Math.round((median(i) / 60) * 10) / 10);
  const route = (outRoutes[p.route] ||= { c: routeMeta[p.route]?.c ?? '', t: routeMeta[p.route]?.t ?? '', p: [] });
  route.p.push({ s: p.stops, m, d: p.days });
}

const transferRows = readTable('transfers.txt');
const transfers = [];
for (const r of transferRows.rows) {
  const a = stationIndex.get(r[0]);
  const b = stationIndex.get(r[1]);
  if (a === undefined || b === undefined || a === b) continue;
  transfers.push([a, b, Number(r[3]) || 180]);
}

const outPath = path.join(__dirname, '..', 'src', 'utils', 'subwayGraph.json');
fs.writeFileSync(outPath, JSON.stringify({ stations, routes: outRoutes, transfers }));
const patternCount = Object.values(outRoutes).reduce((n, r) => n + r.p.length, 0);
console.log(`${stations.length} stations, ${Object.keys(outRoutes).length} routes, ${patternCount} patterns, ${transfers.length} transfers -> ${path.relative(process.cwd(), outPath)} (${fs.statSync(outPath).size} bytes)`);
