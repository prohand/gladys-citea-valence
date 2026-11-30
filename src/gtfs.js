// -----------------------------------------------------------------------------
// Static GTFS of the Citéa network: stops, lines and theoretical timetables.
//
// The archive is large (stop_times.txt alone weighs tens of megabytes), so it
// is never held parsed as a whole: `parseStaticGtfs` keeps the whole stop list
// (for the stop search) but the timetable of the CONFIGURED stops only.
// -----------------------------------------------------------------------------

import { parseCsv, parseCsvStream } from './csv.js';
import { listEntries, readText, streamText } from './zip.js';
import { parseGtfsTime, weekday } from './time.js';

// Two stations of the same name closer than this are platforms of one stop
// (Pôle Briffaut has two stations side by side); further apart, they are two
// different stops of two towns (there is a Libération in Valence and one in
// Romans).
const SAME_STOP_DISTANCE_METERS = 400;

const LOCATION_TYPE = { STOP: '0', STATION: '1' };

/** Upper-case, accent-free, single-spaced form of a name, for comparisons. */
export function normalizeName(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

/** "POLE BRIFFAUT" → "Pole Briffaut": the GTFS names are upper-case. */
export function titleCase(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/(^|[\s\-'’./(])(\p{L})/gu, (_match, before, letter) => before + letter.toUpperCase());
}

function distanceMeters(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/**
 * Build the stop areas from stops.txt: every station with its boarding
 * points, then the stations of the same name standing side by side merged
 * into one stop area. The id of an area is the smallest id of its stations:
 * it comes from the network, not from the name, and stays stable as long as
 * the network keeps its ids.
 * @param {Record<string, string>[]} rows of stops.txt
 */
export function buildStopAreas(rows) {
  const stations = new Map();
  const addStation = (row) => {
    stations.set(row.stop_id, {
      id: row.stop_id,
      name: row.stop_name,
      lat: Number(row.stop_lat),
      lon: Number(row.stop_lon),
      quays: [],
    });
  };
  for (const row of rows) {
    if (row.location_type === LOCATION_TYPE.STATION) {
      addStation(row);
    }
  }
  for (const row of rows) {
    const type = row.location_type || LOCATION_TYPE.STOP;
    if (type !== LOCATION_TYPE.STOP) {
      continue;
    }
    if (!row.parent_station || !stations.has(row.parent_station)) {
      // A boarding point without a station is a stop of its own.
      addStation(row);
      stations.get(row.stop_id).quays.push(row.stop_id);
    } else {
      stations.get(row.parent_station).quays.push(row.stop_id);
    }
  }

  const byName = new Map();
  for (const station of [...stations.values()].sort((a, b) => a.id.localeCompare(b.id))) {
    if (station.quays.length === 0) continue;
    const key = normalizeName(station.name);
    const areas = byName.get(key) ?? [];
    const area = areas.find((candidate) =>
      candidate.stations.some((s) => distanceMeters(s, station) <= SAME_STOP_DISTANCE_METERS),
    );
    if (area) {
      area.stations.push(station);
      area.quays.push(...station.quays);
    } else {
      areas.push({
        id: station.id,
        name: titleCase(station.name),
        lat: station.lat,
        lon: station.lon,
        stations: [station],
        quays: [...station.quays],
      });
    }
    byName.set(key, areas);
  }

  return [...byName.values()].flat().map(({ id, name, lat, lon, stations: members, quays }) => ({
    id,
    name,
    lat,
    lon,
    stationIds: members.map((s) => s.id),
    quays: quays.sort(),
  }));
}

/** Split the `stops` config: names or ids separated by commas, semicolons or lines. */
export function splitList(value) {
  return String(value ?? '')
    .split(/[,;\n]/)
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

/**
 * Find the stop areas the user asked for: by id (an area, station or
 * boarding point id) or by name, accents and case ignored.
 * @returns {{ areas: object[], unknown: string[] }}
 */
export function resolveStops(areas, query) {
  const found = new Map();
  const unknown = [];
  for (const term of splitList(query)) {
    const byId = areas.filter(
      (area) => area.id === term || area.stationIds.includes(term) || area.quays.includes(term),
    );
    const normalized = normalizeName(term);
    const matches =
      byId.length > 0 ? byId : areas.filter((area) => normalizeName(area.name) === normalized);
    if (matches.length === 0) {
      unknown.push(term);
    }
    for (const area of matches) {
      found.set(area.id, area);
    }
  }
  return { areas: [...found.values()], unknown };
}

/** Stop areas whose name contains the text, the ones starting with it first. */
export function searchStops(areas, text, limit = 10) {
  const needle = normalizeName(text);
  if (needle === '') return [];
  return areas
    .filter((area) => normalizeName(area.name).includes(needle))
    .sort((a, b) => {
      const aStarts = normalizeName(a.name).startsWith(needle) ? 0 : 1;
      const bStarts = normalizeName(b.name).startsWith(needle) ? 0 : 1;
      return aStarts - bStarts || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
    })
    .slice(0, limit);
}

function parseRoutes(rows) {
  const routes = {};
  for (const row of rows) {
    routes[row.route_id] = {
      name: row.route_short_name || row.route_long_name || row.route_id,
      color: row.route_color || '',
    };
  }
  return routes;
}

function parseCalendar(calendarRows, calendarDateRows) {
  const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const services = {};
  for (const row of calendarRows) {
    services[row.service_id] = {
      days: DAYS.map((day) => row[day] === '1'),
      start: row.start_date,
      end: row.end_date,
    };
  }
  const exceptions = {};
  for (const row of calendarDateRows) {
    const day = (exceptions[row.date] ??= { added: [], removed: [] });
    (row.exception_type === '2' ? day.removed : day.added).push(row.service_id);
  }
  return { services, exceptions };
}

/** The service ids running on a `YYYYMMDD` date (calendar.txt + calendar_dates.txt). */
export function activeServices(schedule, date) {
  const active = new Set();
  const day = weekday(date);
  for (const [serviceId, service] of Object.entries(schedule.services)) {
    if (service.days[day] && date >= service.start && date <= service.end) {
      active.add(serviceId);
    }
  }
  const exception = schedule.exceptions[date];
  for (const serviceId of exception?.added ?? []) active.add(serviceId);
  for (const serviceId of exception?.removed ?? []) active.delete(serviceId);
  return active;
}

/**
 * Parse a static GTFS archive.
 * @param {Buffer} zip the archive
 * @param {string} stopsQuery the `stops` config: the timetable is kept for
 *   these stops only
 * @returns {Promise<object>} the schedule model: `areas` (every stop area),
 *   `routes`, `services`/`exceptions` (calendar), `stops` (the resolved
 *   areas), `unknownStops`, `trips` (the trips serving them) and `events`
 *   (per area id, the departures `[tripId, stopId, seconds]`)
 */
export async function parseStaticGtfs(zip, stopsQuery) {
  const entries = listEntries(zip);
  const areas = buildStopAreas(parseCsv(readText(zip, entries, 'stops.txt')));
  const routes = parseRoutes(parseCsv(readText(zip, entries, 'routes.txt')));
  const { services, exceptions } = parseCalendar(
    parseCsv(readText(zip, entries, 'calendar.txt')),
    parseCsv(readText(zip, entries, 'calendar_dates.txt')),
  );
  const { areas: wanted, unknown } = resolveStops(areas, stopsQuery);

  const areaOfQuay = new Map();
  for (const area of wanted) {
    for (const quay of area.quays) areaOfQuay.set(quay, area.id);
  }

  // One pass over stop_times.txt: keep the rows of the wanted stops, and
  // the last stop of every trip (a bus ending its trip there takes nobody).
  const lastSequence = new Map();
  const kept = [];
  await parseCsvStream(streamText(zip, entries, 'stop_times.txt'), (row) => {
    const sequence = Number(row.stop_sequence);
    if (sequence > (lastSequence.get(row.trip_id) ?? -1)) {
      lastSequence.set(row.trip_id, sequence);
    }
    if (areaOfQuay.has(row.stop_id) && row.pickup_type !== '1') {
      const seconds = parseGtfsTime(row.departure_time || row.arrival_time);
      if (Number.isFinite(seconds)) {
        kept.push({ tripId: row.trip_id, stopId: row.stop_id, sequence, seconds });
      }
    }
  });

  const events = Object.fromEntries(wanted.map((area) => [area.id, []]));
  const tripIds = new Set();
  for (const row of kept) {
    if (row.sequence === lastSequence.get(row.tripId)) continue;
    events[areaOfQuay.get(row.stopId)].push([row.tripId, row.stopId, row.seconds]);
    tripIds.add(row.tripId);
  }
  for (const list of Object.values(events)) {
    list.sort((a, b) => a[2] - b[2]);
  }

  const trips = {};
  for (const row of parseCsv(readText(zip, entries, 'trips.txt'))) {
    if (tripIds.has(row.trip_id)) {
      trips[row.trip_id] = {
        routeId: row.route_id,
        serviceId: row.service_id,
        headsign: titleCase(row.trip_headsign),
      };
    }
  }

  return {
    areas,
    routes,
    services,
    exceptions,
    stops: wanted,
    unknownStops: unknown,
    trips,
    events,
  };
}
