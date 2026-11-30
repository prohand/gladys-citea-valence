// -----------------------------------------------------------------------------
// Integration configuration.
//
// The configuration is filled in by the user in Gladys, from the `config_schema`
// declared in `gladys-assistant-integration.json`. The SDK fetches it for you
// (`gladys.getConfig()`) and notifies you of every change through
// `gladys.onConfigUpdated()`.
//
// This module only provides defaults and normalizes the received object, so the
// rest of the code never has to deal with `undefined` or out-of-range values.
// -----------------------------------------------------------------------------

// Defaults: they MUST stay consistent with the `default` values declared in the
// `config_schema` of the manifest (checked by test/manifest.test.js).
export const DEFAULT_CONFIG = {
  // Stops to follow: names or ids separated by commas (required, no default
  // in the manifest).
  stops: '',
  // Lines to keep, separated by commas; empty keeps every line.
  lines: '',
  // Departures listed in the summary feature and the widget.
  departures_count: 5,
  // A bus leaving within this many minutes fires `bus_approaching`.
  approaching_minutes: 5,
  // A bus late by at least this many minutes fires `bus_delayed`.
  delay_minutes: 5,
  // Seconds between two reads of the real-time feed.
  poll_frequency: 60,
};

// Bounds of the numeric fields, as declared in the manifest.
const BOUNDS = {
  departures_count: [1, 10],
  approaching_minutes: [1, 30],
  delay_minutes: [1, 60],
  poll_frequency: [30, 600],
};

function boundedNumber(raw, key) {
  const value = Number(raw ?? DEFAULT_CONFIG[key]);
  if (!Number.isFinite(value)) {
    return DEFAULT_CONFIG[key];
  }
  const [min, max] = BOUNDS[key];
  return Math.min(max, Math.max(min, Math.round(value)));
}

/**
 * Merge the user config with the defaults.
 * @param {Record<string, unknown>} raw config returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const config = { ...DEFAULT_CONFIG, ...raw };
  config.stops = String(raw.stops ?? DEFAULT_CONFIG.stops).trim();
  config.lines = String(raw.lines ?? DEFAULT_CONFIG.lines).trim();
  for (const key of Object.keys(BOUNDS)) {
    config[key] = boundedNumber(raw[key], key);
  }
  return config;
}
