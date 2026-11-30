// -----------------------------------------------------------------------------
// Real-time snapshot: the three GTFS-Realtime feeds of Citéa decoded and
// indexed for the departure computation.
// -----------------------------------------------------------------------------

import { STOP_SCHEDULE, TRIP_SCHEDULE, decodeFeed, pickTranslation } from './gtfsrt.js';

const stopKey = (tripId, stopId) => `${tripId}|${stopId}`;

function isActive(alert, nowSeconds) {
  if (alert.activePeriods.length === 0) return true;
  return alert.activePeriods.some(
    (period) =>
      (period.start === undefined || period.start === 0 || period.start <= nowSeconds) &&
      (period.end === undefined || period.end === 0 || period.end >= nowSeconds),
  );
}

/**
 * Index the decoded feeds.
 * @param {{ tripUpdates: Uint8Array, vehicles?: Uint8Array|null, alerts?: Uint8Array|null }} raw
 * @param {number} nowSeconds
 * @returns the snapshot: `trips` (tripId → { canceled, routeId, startDate,
 *   delay, updates }), `stopUpdates` (`tripId|stopId` → { time, delay,
 *   skipped }), `vehicleCount` (null when the feed failed), `alerts` (the
 *   active ones)
 */
export function indexRealtime(raw, nowSeconds) {
  const tripFeed = decodeFeed(raw.tripUpdates);
  const trips = new Map();
  const stopUpdates = new Map();
  for (const { tripUpdate } of tripFeed.entities) {
    if (!tripUpdate?.trip?.tripId) continue;
    const { trip } = tripUpdate;
    trips.set(trip.tripId, {
      canceled: trip.scheduleRelationship === TRIP_SCHEDULE.CANCELED,
      added: trip.scheduleRelationship === TRIP_SCHEDULE.ADDED,
      routeId: trip.routeId,
      startDate: trip.startDate,
      delay: tripUpdate.delay,
      updates: tripUpdate.stopTimeUpdates,
    });
    for (const update of tripUpdate.stopTimeUpdates) {
      if (!update.stopId) continue;
      const event = update.departure ?? update.arrival ?? {};
      stopUpdates.set(stopKey(trip.tripId, update.stopId), {
        time: event.time || undefined,
        delay: event.delay,
        skipped: update.scheduleRelationship === STOP_SCHEDULE.SKIPPED,
        hasDeparture: update.departure !== undefined,
      });
    }
  }

  let vehicleCount = null;
  if (raw.vehicles) {
    const vehicleFeed = decodeFeed(raw.vehicles);
    vehicleCount = vehicleFeed.entities.filter((entity) => entity.vehicle).length;
  }

  const alerts = [];
  if (raw.alerts) {
    for (const entity of decodeFeed(raw.alerts).entities) {
      if (!entity.alert || !isActive(entity.alert, nowSeconds)) continue;
      const { alert } = entity;
      const routeIds = [
        ...new Set(alert.informedEntities.map((e) => e.routeId ?? e.trip?.routeId).filter(Boolean)),
      ];
      alerts.push({
        id: entity.id,
        header: pickTranslation(alert.headerText),
        description: pickTranslation(alert.descriptionText),
        url: pickTranslation(alert.url),
        routeIds,
        stopIds: [...new Set(alert.informedEntities.map((e) => e.stopId).filter(Boolean))],
      });
    }
  }

  return {
    timestamp: tripFeed.timestamp,
    trips,
    stopUpdates,
    vehicleCount,
    alerts,
    alertsAvailable: Boolean(raw.alerts),
    stopUpdate: (tripId, stopId) => stopUpdates.get(stopKey(tripId, stopId)),
  };
}
