// -----------------------------------------------------------------------------
// Scene triggers (SDK v0.14+, Gladys 5.1+).
//
// After every refresh, the monitor hands the new departures and alerts to the
// detector, which tells what HAPPENED since the previous refresh:
//   - bus_approaching : a bus leaves a followed stop within the configured
//                       number of minutes;
//   - bus_delayed     : a bus is late by at least the configured minutes;
//   - bus_canceled    : a departure is canceled (trip canceled, stop skipped);
//   - service_alert   : a new disruption is published on the network.
//
// One event per transition: each departure fires each trigger once, however
// many refreshes see it. The core matches `device` (the stop) and `line`
// against the filters of the scenes.
// -----------------------------------------------------------------------------

import { formatClock } from './time.js';

// Keys of the manifest `scene_triggers`: forever, scenes store them.
export const TRIGGERS = {
  APPROACHING: 'bus_approaching',
  DELAYED: 'bus_delayed',
  CANCELED: 'bus_canceled',
  ALERT: 'service_alert',
};

export const SCENE_TRIGGER_KEYS = Object.values(TRIGGERS);

// Only the near future matters: a delay or a cancelation announced for a bus
// leaving in four hours may still change.
const DELAY_WINDOW_MINUTES = 60;
const CANCEL_WINDOW_MINUTES = 120;
// A fired departure is forgotten this long after it left.
const MEMORY_SECONDS = 3 * 3600;

const DESCRIPTION_MAX = 1000;

function departureData(stop, departure) {
  return {
    device: stop.device,
    stop: stop.name,
    line: departure.line,
    destination: departure.destination,
    minutes: departure.minutes,
    departure_time: formatClock(departure.expected),
    scheduled_time: departure.scheduled === null ? null : formatClock(departure.scheduled),
    delay_minutes: departure.delayMinutes,
  };
}

/**
 * Create a detector: a function remembering what it already fired.
 * @returns {(input: {
 *   stops: { device: string, name: string, departures: object[] }[],
 *   alerts: object[]|null,
 *   lineName: (routeId: string) => string,
 *   config: object,
 *   nowSeconds: number,
 * }) => { key: string, data: object }[]}
 */
export function createEventDetector() {
  const fired = new Map();
  let knownAlerts = null;

  const once = (id, expiresAt) => {
    if (fired.has(id)) return false;
    fired.set(id, expiresAt);
    return true;
  };

  return function detect({ stops, alerts, lineName, config, nowSeconds }) {
    for (const [id, expiresAt] of fired) {
      if (expiresAt < nowSeconds) fired.delete(id);
    }
    const events = [];

    for (const stop of stops) {
      for (const departure of stop.departures) {
        const id = `${stop.device}|${departure.tripId}|${departure.stopId}|${departure.scheduled ?? departure.expected}`;
        const expiresAt = departure.expected + MEMORY_SECONDS;
        if (departure.canceled) {
          if (departure.minutes <= CANCEL_WINDOW_MINUTES && once(`canceled|${id}`, expiresAt)) {
            events.push({ key: TRIGGERS.CANCELED, data: departureData(stop, departure) });
          }
          continue;
        }
        if (
          departure.realtime &&
          departure.delayMinutes >= config.delay_minutes &&
          departure.minutes <= DELAY_WINDOW_MINUTES &&
          once(`delayed|${id}`, expiresAt)
        ) {
          events.push({ key: TRIGGERS.DELAYED, data: departureData(stop, departure) });
        }
        if (
          departure.minutes <= config.approaching_minutes &&
          once(`approaching|${id}`, expiresAt)
        ) {
          events.push({ key: TRIGGERS.APPROACHING, data: departureData(stop, departure) });
        }
      }
    }

    // The alerts present at startup are not new: firing them again at every
    // restart of the integration would repeat the announcements.
    if (alerts) {
      const current = new Set(alerts.map((alert) => alert.id));
      if (knownAlerts !== null) {
        for (const alert of alerts) {
          if (knownAlerts.has(alert.id)) continue;
          const lines = alert.routeIds.map(lineName);
          const base = {
            header: alert.header.slice(0, DESCRIPTION_MAX),
            description: alert.description.slice(0, DESCRIPTION_MAX),
            lines: lines.join(', '),
          };
          // One event per line, so a scene filtering on a line catches it.
          for (const line of lines.length > 0 ? lines : [null]) {
            events.push({ key: TRIGGERS.ALERT, data: { ...base, line } });
          }
        }
      }
      knownAlerts = current;
    }

    return events;
  };
}
