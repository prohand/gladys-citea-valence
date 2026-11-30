// -----------------------------------------------------------------------------
// Device type: STOP
// One device per followed stop (the `stops` config): its next departures,
// timetable corrected by the real-time feed.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';
import { describe, upcoming } from '../departures.js';

const DEVICE_TYPE = 'stop';

// Feature keys: forever, Gladys keys the history and the scenes on them.
export const STOP_FEATURES = {
  NEXT: 'next_departure',
  NEXT_LINE: 'next_departure_line',
  NEXT_DELAY: 'next_departure_delay',
  FOLLOWING: 'following_departure',
  FOLLOWING_LINE: 'following_departure_line',
  DEPARTURES: 'departures',
};

// Shown in a text feature when no bus is expected.
const NOTHING = '—';
// Gladys stores text states in a bounded column: stay well under it.
const MAX_TEXT_LENGTH = 250;

// The platform id is the stop id of the network ("1:LB_ABCD"): stable, given
// by Citéa, never the name. Its ":" and spaces are kept out of the external
// id, whose ":" separates the device from its features.
function platformId(area) {
  return area.id.replace(/[^A-Za-z0-9_]/g, '-');
}

function ids(gladys, area) {
  return gladys.externalIds(DEVICE_TYPE, platformId(area));
}

const minutesFeature = (name, externalId) => ({
  name,
  external_id: externalId,
  category: DEVICE_FEATURE_CATEGORIES.DURATION,
  type: DEVICE_FEATURE_TYPES.DURATION.INTEGER,
  unit: DEVICE_FEATURE_UNITS.MINUTES,
  min: 0,
  max: 1440,
  read_only: true,
  has_feedback: false,
  keep_history: false,
});

const textFeature = (name, externalId) => ({
  name,
  external_id: externalId,
  category: DEVICE_FEATURE_CATEGORIES.TEXT,
  type: DEVICE_FEATURE_TYPES.TEXT.TEXT,
  min: 0,
  max: 0,
  read_only: true,
  has_feedback: false,
  keep_history: false,
});

function summary(departures) {
  if (departures.length === 0) return NOTHING;
  const text = departures.map((d) => `${describe(d)}: ${d.minutes} min`).join(' · ');
  return text.length > MAX_TEXT_LENGTH ? `${text.slice(0, MAX_TEXT_LENGTH - 1)}…` : text;
}

export const stopDevice = {
  key: DEVICE_TYPE,

  deviceExternalId(gladys, area) {
    return ids(gladys, area).device;
  },

  /** The followed stop behind a device external_id, or undefined. */
  findStop(gladys, network, externalId) {
    return network.stops.find((area) => ids(gladys, area).device === externalId);
  },

  /** The external_id of a feature of a stop device. */
  featureExternalId(gladys, area, featureKey) {
    return ids(gladys, area).feature(featureKey);
  },

  buildDevices(gladys, { network }) {
    const stops = network.stops;
    // Two followed stops of the same name (Libération in Valence and in
    // Romans): their id tells them apart.
    const names = stops.map((area) => area.name);
    return stops.map((area) => {
      const { device, feature } = ids(gladys, area);
      const duplicate = names.filter((name) => name === area.name).length > 1;
      return {
        name: `Citéa ${area.name}${duplicate ? ` (${area.id})` : ''}`,
        external_id: device,
        features: [
          minutesFeature('Next departure', feature(STOP_FEATURES.NEXT)),
          textFeature('Next departure line', feature(STOP_FEATURES.NEXT_LINE)),
          {
            ...minutesFeature('Next departure delay', feature(STOP_FEATURES.NEXT_DELAY)),
            // Negative when the bus is early.
            min: -60,
            max: 240,
          },
          minutesFeature('Following departure', feature(STOP_FEATURES.FOLLOWING)),
          textFeature('Following departure line', feature(STOP_FEATURES.FOLLOWING_LINE)),
          textFeature('Next departures', feature(STOP_FEATURES.DEPARTURES)),
        ],
      };
    });
  },

  states(gladys, { network, config }) {
    const states = [];
    for (const area of network.stops) {
      const { feature } = ids(gladys, area);
      const departures = upcoming(
        network.departures(area.id, config, { limit: config.departures_count + 5 }),
      );
      const [next, following] = departures;
      const text = (key, value) =>
        states.push({ device_feature_external_id: feature(key), text: value });
      const number = (key, value) =>
        states.push({ device_feature_external_id: feature(key), state: value });

      // Without a bus, the minutes keep their last value: there is no
      // honest number for "nothing", the line features say it.
      if (next) {
        number(STOP_FEATURES.NEXT, next.minutes);
        // 0 when only the timetable is known.
        number(STOP_FEATURES.NEXT_DELAY, next.delayMinutes ?? 0);
      }
      text(STOP_FEATURES.NEXT_LINE, next ? describe(next) : NOTHING);
      if (following) {
        number(STOP_FEATURES.FOLLOWING, following.minutes);
      }
      text(STOP_FEATURES.FOLLOWING_LINE, following ? describe(following) : NOTHING);
      text(STOP_FEATURES.DEPARTURES, summary(departures.slice(0, config.departures_count)));
    }
    return states;
  },
};
