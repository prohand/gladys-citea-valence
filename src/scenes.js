// -----------------------------------------------------------------------------
// Scene actions (SDK v0.14+, Gladys 5.1+).
//
//   - get_next_departure : the next bus at a followed stop (optionally of one
//     line), for a scene that announces it ("the C1 leaves in 4 minutes");
//   - get_disruptions    : the disruptions in progress (optionally of one
//     line), for a morning briefing.
//
// The rules that matter:
//   - `fields` arrive RESOLVED (scene variables substituted, defaults
//     applied); a `"source": "devices"` field is the chosen device external_id;
//   - resolve an object of the declared `outputs` (scalars only);
//   - throwing fails THIS action only. "No bus" is not a failure: the `found`
//     output says it, the scene author gates on it;
//   - never fire a scene event from an action (a scene could loop).
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { describe, upcoming } from './departures.js';
import { stopDevice } from './devices/stop.js';
import { normalizeName } from './gtfs.js';
import { alertTitle } from './devices/networkStatus.js';
import { formatClock } from './time.js';

const logger = createLogger({ name: 'scenes' });

// A snapshot younger than this is fresh enough for a scene.
const MAX_REALTIME_AGE_MS = 30_000;

async function freshRealtime(network) {
  try {
    await network.refreshRealtime({ maxAgeMs: MAX_REALTIME_AGE_MS });
  } catch (err) {
    // The timetable alone still answers.
    logger.warn(`Real-time refresh failed, using the timetable: ${err.message}`);
  }
}

export const SCENE_ACTIONS = {
  async get_next_departure(gladys, { fields, config, network }) {
    logger.info(`Scene action get_next_departure <- ${fields.device}`);
    await network.ensureSchedule(config.stops);
    const area = stopDevice.findStop(gladys, network, fields.device);
    if (!area) {
      throw new Error(`Unknown stop device: ${fields.device}`);
    }
    await freshRealtime(network);
    const line = String(fields.line ?? '').trim();
    const [next] = upcoming(
      network.departures(area.id, config, { limit: 20, lines: line || undefined }),
    );
    if (!next) {
      return {
        found: false,
        stop: area.name,
        minutes: 0,
        line: '',
        destination: '',
        description: '',
        departure_time: '',
        delay_minutes: 0,
        realtime: false,
      };
    }
    return {
      found: true,
      stop: area.name,
      minutes: next.minutes,
      line: next.line,
      destination: next.destination,
      description: describe(next),
      departure_time: formatClock(next.expected),
      delay_minutes: next.delayMinutes ?? 0,
      realtime: next.realtime,
    };
  },

  async get_disruptions(gladys, { fields, config, network }) {
    logger.info('Scene action get_disruptions');
    await network.ensureSchedule(config.stops);
    await network.refreshRealtime({ maxAgeMs: MAX_REALTIME_AGE_MS });
    const realtime = network.currentRealtime;
    if (!realtime?.alertsAvailable) {
      throw new Error('The Citéa service alerts are unavailable');
    }
    const line = normalizeName(fields.line ?? '');
    const alerts = realtime.alerts.filter(
      (alert) =>
        line === '' ||
        alert.routeIds.some((routeId) => normalizeName(network.lineName(routeId)) === line),
    );
    return {
      count: alerts.length,
      summary: alerts.map(alertTitle).join('\n').slice(0, 10_000),
    };
  },
};
