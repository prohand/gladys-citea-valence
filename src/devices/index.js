// -----------------------------------------------------------------------------
// Device registry.
//
// Each device type lives in its own file and exposes the same shape:
//   - key                          : short identifier (used in logs)
//   - buildDevices(gladys, context): the discovery payloads of this type.
//     Every feature carries `name`, `min`, `max`, `read_only` and
//     `has_feedback`, even a text one (min: 0, max: 0)
//   - states(gladys, context)      : the states to publish after a refresh
//
// `context` is `{ network, config }`: the CiteaNetwork (timetable + real-time
// snapshot, see src/network.js) and the normalized configuration.
//
// No device is polled by Gladys: the monitor (src/monitor.js) reads the
// network once per refresh interval and publishes every device at once, so
// the feeds are downloaded once whatever the number of stops.
// -----------------------------------------------------------------------------

import { stopDevice } from './stop.js';
import { networkDevice } from './networkStatus.js';

export const DEVICE_BLUEPRINTS = [stopDevice, networkDevice];

/** The discovery payload for Gladys (all devices). */
export function buildDiscoveredDevices(gladys, context) {
  return DEVICE_BLUEPRINTS.flatMap((bp) => bp.buildDevices(gladys, context));
}

/** The states of every device, from the current network data. */
export function buildStates(gladys, context) {
  return DEVICE_BLUEPRINTS.flatMap((bp) => bp.states(gladys, context));
}
