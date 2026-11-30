// -----------------------------------------------------------------------------
// Device type: NETWORK
// One device for the whole Citéa network: the disruptions in progress
// (service alerts) and the buses running (vehicle positions).
// -----------------------------------------------------------------------------

import { DEVICE_FEATURE_CATEGORIES, DEVICE_FEATURE_TYPES } from '@gladysassistant/integration-sdk';

const DEVICE_TYPE = 'network';

// The network itself: Citéa has a single one, its name is the platform id.
const PLATFORM_ID = 'citea';

export const NETWORK_FEATURES = {
  ALERTS: 'alerts',
  LATEST_ALERT: 'latest_alert',
  VEHICLES: 'vehicles',
};

const NO_ALERT = '—';
const MAX_TEXT_LENGTH = 250;

function counter(name, externalId, max) {
  return {
    name,
    external_id: externalId,
    category: DEVICE_FEATURE_CATEGORIES.COUNTER_SENSOR,
    type: DEVICE_FEATURE_TYPES.SENSOR.INTEGER,
    min: 0,
    max,
    read_only: true,
    has_feedback: false,
    keep_history: true,
  };
}

/** One line of text for an alert: its title, or the start of its description. */
export function alertTitle(alert) {
  const title = (alert.header || alert.description || '').replace(/\s+/g, ' ').trim();
  return title.length > MAX_TEXT_LENGTH ? `${title.slice(0, MAX_TEXT_LENGTH - 1)}…` : title;
}

export const networkDevice = {
  key: DEVICE_TYPE,

  deviceExternalId(gladys) {
    return gladys.externalIds(DEVICE_TYPE, PLATFORM_ID).device;
  },

  featureExternalId(gladys, featureKey) {
    return gladys.externalIds(DEVICE_TYPE, PLATFORM_ID).feature(featureKey);
  },

  buildDevices(gladys) {
    const { device, feature } = gladys.externalIds(DEVICE_TYPE, PLATFORM_ID);
    return [
      {
        name: 'Citéa network',
        external_id: device,
        features: [
          counter('Disruptions in progress', feature(NETWORK_FEATURES.ALERTS), 100),
          {
            name: 'Latest disruption',
            external_id: feature(NETWORK_FEATURES.LATEST_ALERT),
            category: DEVICE_FEATURE_CATEGORIES.TEXT,
            type: DEVICE_FEATURE_TYPES.TEXT.TEXT,
            min: 0,
            max: 0,
            read_only: true,
            has_feedback: false,
            keep_history: false,
          },
          counter('Buses running', feature(NETWORK_FEATURES.VEHICLES), 1000),
        ],
      },
    ];
  },

  states(gladys, { network }) {
    const realtime = network.currentRealtime;
    if (!realtime) return [];
    const { feature } = gladys.externalIds(DEVICE_TYPE, PLATFORM_ID);
    const states = [];
    // A feed that failed this time publishes nothing: no false "0".
    if (realtime.alertsAvailable) {
      states.push(
        {
          device_feature_external_id: feature(NETWORK_FEATURES.ALERTS),
          state: realtime.alerts.length,
        },
        {
          device_feature_external_id: feature(NETWORK_FEATURES.LATEST_ALERT),
          text: realtime.alerts.length > 0 ? alertTitle(realtime.alerts.at(-1)) : NO_ALERT,
        },
      );
    }
    if (realtime.vehicleCount !== null) {
      states.push({
        device_feature_external_id: feature(NETWORK_FEATURES.VEHICLES),
        state: realtime.vehicleCount,
      });
    }
    return states;
  },
};
