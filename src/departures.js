// -----------------------------------------------------------------------------
// Next departures of a stop: the theoretical timetable (static GTFS) corrected
// by the real-time feed (GTFS-Realtime), like the boards at the stops.
//
//   - a trip of the timetable with a real-time time at the stop takes it
//     (`realtime: true`, with its delay);
//   - a canceled trip or a skipped stop stays in the list, `canceled: true`,
//     so it can be announced, but never counts as the next departure;
//   - a trip of the real-time feed unknown to the timetable (an added trip)
//     is listed from the real-time data alone.
// -----------------------------------------------------------------------------

import { STOP_SCHEDULE } from './gtfsrt.js';
import { activeServices, normalizeName, splitList } from './gtfs.js';
import { addDays, localDate, serviceDayStart } from './time.js';

// A departure stays listed this long after its time: the bus may still be
// at the stop.
const PAST_GRACE_SECONDS = 30;
// How far ahead the departures are computed.
const HORIZON_SECONDS = 6 * 3600;
// A late bus can show up after its scheduled time: keep looking back this far.
const MAX_DELAY_SECONDS = 2 * 3600;

const quayNamesCache = new WeakMap();

// Name of the stop area of every boarding point, for the destination of the
// trips the timetable does not know.
function quayNames(schedule) {
  let names = quayNamesCache.get(schedule);
  if (!names) {
    names = new Map();
    for (const area of schedule.areas) {
      for (const quay of area.quays) names.set(quay, area.name);
    }
    quayNamesCache.set(schedule, names);
  }
  return names;
}

/** The `lines` config as a set of normalized line names (empty = every line). */
export function lineFilter(value) {
  return new Set(splitList(value).map(normalizeName));
}

function lineOf(schedule, routeId) {
  const route = schedule.routes[routeId];
  return { line: route?.name ?? routeId ?? '?', color: route?.color ?? '' };
}

function finalize(departure, nowSeconds) {
  return {
    ...departure,
    minutes: Math.max(0, Math.floor((departure.expected - nowSeconds) / 60)),
  };
}

/**
 * Compute the next departures of a stop area.
 * @param {object} schedule the static model (see parseStaticGtfs)
 * @param {object|null} realtime the real-time snapshot (see indexRealtime),
 *   null when the feed is unavailable: the timetable alone is used
 * @param {string} areaId
 * @param {{ nowSeconds: number, lines?: Set<string>, limit?: number }} options
 */
export function computeDepartures(schedule, realtime, areaId, options) {
  const { nowSeconds, lines = new Set(), limit = 10 } = options;
  const area = schedule.stops.find((stop) => stop.id === areaId);
  if (!area) return [];
  const quays = new Set(area.quays);
  const wantedLine = (line) => lines.size === 0 || lines.has(normalizeName(line));

  const departures = [];
  const seen = new Set();
  const today = localDate(nowSeconds * 1000);
  for (const date of [addDays(today, -1), today, addDays(today, 1)]) {
    const active = activeServices(schedule, date);
    const dayStart = serviceDayStart(date);
    for (const [tripId, stopId, seconds] of schedule.events[areaId] ?? []) {
      const scheduled = dayStart + seconds;
      if (scheduled < nowSeconds - MAX_DELAY_SECONDS) continue;
      if (scheduled > nowSeconds + HORIZON_SECONDS) break;
      const trip = schedule.trips[tripId];
      if (!trip || !active.has(trip.serviceId)) continue;
      const { line, color } = lineOf(schedule, trip.routeId);
      if (!wantedLine(line)) continue;

      const tripRealtime = realtime?.trips.get(tripId);
      // A real-time trip dated another day is another run of the same trip.
      const sameRun = tripRealtime && (!tripRealtime.startDate || tripRealtime.startDate === date);
      const update = sameRun ? realtime.stopUpdate(tripId, stopId) : undefined;
      let expected = scheduled;
      if (update?.time !== undefined) {
        expected = update.time;
      } else if (update?.delay !== undefined) {
        expected = scheduled + update.delay;
      } else if (sameRun && tripRealtime.delay !== undefined) {
        expected = scheduled + tripRealtime.delay;
      }
      if (expected < nowSeconds - PAST_GRACE_SECONDS) continue;

      const isRealtime = Boolean(sameRun && (update || tripRealtime.delay !== undefined));
      seen.add(`${tripId}|${stopId}`);
      departures.push({
        tripId,
        stopId,
        routeId: trip.routeId,
        line,
        color,
        destination: trip.headsign,
        scheduled,
        expected,
        // `+ 0` turns the -0 of a slightly early bus into 0.
        delayMinutes: isRealtime ? Math.round((expected - scheduled) / 60) + 0 : null,
        realtime: isRealtime,
        canceled: Boolean(sameRun && (tripRealtime.canceled || update?.skipped)),
      });
    }
  }

  // Trips of the real-time feed the timetable does not know (added trips).
  const names = quayNames(schedule);
  for (const [tripId, tripRealtime] of realtime?.trips ?? []) {
    if (schedule.trips[tripId] && !tripRealtime.added) continue;
    const updates = tripRealtime.updates;
    updates.forEach((update, index) => {
      if (!quays.has(update.stopId) || seen.has(`${tripId}|${update.stopId}`)) return;
      // The last stop of the trip: the bus ends there and takes nobody.
      if (index === updates.length - 1 && !update.departure) return;
      const time = (update.departure ?? update.arrival)?.time;
      if (!time || time < nowSeconds - PAST_GRACE_SECONDS) return;
      const { line, color } = lineOf(schedule, tripRealtime.routeId);
      if (!wantedLine(line)) return;
      departures.push({
        tripId,
        stopId: update.stopId,
        routeId: tripRealtime.routeId,
        line,
        color,
        destination: names.get(updates.at(-1).stopId) ?? '',
        scheduled: null,
        expected: time,
        delayMinutes: null,
        realtime: true,
        canceled: Boolean(
          tripRealtime.canceled || update.scheduleRelationship === STOP_SCHEDULE.SKIPPED,
        ),
      });
    });
  }

  return departures
    .sort((a, b) => a.expected - b.expected || a.line.localeCompare(b.line))
    .slice(0, limit)
    .map((departure) => finalize(departure, nowSeconds));
}

/** The departures a passenger can take: canceled ones left out. */
export function upcoming(departures) {
  return departures.filter((departure) => !departure.canceled);
}

/** "C1 → Valence Valensolles" */
export function describe(departure) {
  return departure.destination ? `${departure.line} → ${departure.destination}` : departure.line;
}
