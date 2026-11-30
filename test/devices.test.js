import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEVICE_FEATURE_CATEGORIES, DEVICE_FEATURE_UNITS } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { DEVICE_BLUEPRINTS, buildDiscoveredDevices, buildStates } from '../src/devices/index.js';
import { STOP_FEATURES, stopDevice } from '../src/devices/stop.js';
import { NETWORK_FEATURES, networkDevice } from '../src/devices/networkStatus.js';
import { normalizeConfig } from '../src/config.js';
import { ALERT_C1, at, fakeClient, realtimeFeeds } from './helpers/fixtures.js';
import { loadedNetwork } from './helpers/network.js';

const config = normalizeConfig({ stops: 'Pôle Bus, Victor Hugo, Libération' });

test('every blueprint exposes the required shape', () => {
  for (const bp of DEVICE_BLUEPRINTS) {
    assert.equal(typeof bp.key, 'string');
    assert.equal(typeof bp.buildDevices, 'function');
    assert.equal(typeof bp.states, 'function');
  }
});

test('one device per followed stop, plus the network', async (t) => {
  const { network } = await loadedNetwork(t, { stops: config.stops });
  const gladys = createFakeGladys();
  const devices = buildDiscoveredDevices(gladys, { network, config });
  assert.deepEqual(
    devices.map((device) => device.name),
    [
      'Citéa Pole Bus',
      'Citéa Victor Hugo',
      'Citéa Liberation (1:LLIB)',
      'Citéa Liberation (1:LLIBR)',
      'Citéa network',
    ],
  );
  // The external id comes from the stop id of the network, never the name.
  assert.equal(devices[0].external_id, 'ext:test-integration:stop:1-LPOLE');
  assert.equal(devices.at(-1).external_id, 'ext:test-integration:network:citea');
  const ids = devices.map((device) => device.external_id);
  assert.equal(new Set(ids).size, ids.length, 'no two devices share an external_id');
});

test('Gladys accepts the discovery payload', async (t) => {
  // The SDK fake checks it like the host API: external_id prefix, known
  // category/type/unit, the columns every feature needs.
  const { network } = await loadedNetwork(t, { stops: config.stops });
  const gladys = createFakeGladys();
  await gladys.publishDiscoveredDevices(buildDiscoveredDevices(gladys, { network, config }));
  assert.equal(gladys.fake.discoveredDevices.length, 5);
});

test('every feature carries the columns Gladys needs to create it', async (t) => {
  const { network } = await loadedNetwork(t, { stops: config.stops });
  const gladys = createFakeGladys();
  for (const device of buildDiscoveredDevices(gladys, { network, config })) {
    assert.equal(device.poll_frequency, undefined, `${device.name}: refreshed by the monitor`);
    for (const feature of device.features) {
      const where = `${device.name} / ${feature.name}`;
      assert.ok(typeof feature.name === 'string' && feature.name.length > 0, `${where}: name`);
      assert.ok(Number.isFinite(feature.min), `${where}: min`);
      assert.ok(Number.isFinite(feature.max), `${where}: max`);
      assert.ok(feature.min <= feature.max, `${where}: min must not exceed max`);
      assert.equal(typeof feature.read_only, 'boolean', `${where}: read_only`);
      assert.equal(typeof feature.has_feedback, 'boolean', `${where}: has_feedback`);
    }
  }
});

test('the stop features are durations in minutes and texts', async (t) => {
  const { network } = await loadedNetwork(t);
  const gladys = createFakeGladys();
  const [stop] = stopDevice.buildDevices(gladys, { network, config });
  const next = stop.features.find((f) => f.external_id.endsWith(`:${STOP_FEATURES.NEXT}`));
  assert.equal(next.category, DEVICE_FEATURE_CATEGORIES.DURATION);
  assert.equal(next.unit, DEVICE_FEATURE_UNITS.MINUTES);
  const line = stop.features.find((f) => f.external_id.endsWith(`:${STOP_FEATURES.NEXT_LINE}`));
  assert.equal(line.category, DEVICE_FEATURE_CATEGORIES.TEXT);
});

test('the states give the next departures of each stop', async (t) => {
  const { network } = await loadedNetwork(t);
  const gladys = createFakeGladys();
  await gladys.publishStates(buildStates(gladys, { network, config }));
  const area = network.stops[0];
  const id = (key) => stopDevice.featureExternalId(gladys, area, key);
  // T1 late (8 min), T4 canceled, then T2 in 35 min.
  assert.equal(gladys.fake.lastState(id(STOP_FEATURES.NEXT)), 8);
  assert.equal(gladys.fake.lastState(id(STOP_FEATURES.NEXT_DELAY)), 3);
  assert.equal(gladys.fake.lastState(id(STOP_FEATURES.FOLLOWING)), 35);
  const texts = Object.fromEntries(
    gladys.fake.states
      .filter((s) => s.text !== undefined)
      .map((s) => [s.device_feature_external_id, s.text]),
  );
  assert.equal(texts[id(STOP_FEATURES.NEXT_LINE)], 'C1 → Valence Valensolles');
  assert.equal(texts[id(STOP_FEATURES.FOLLOWING_LINE)], 'C1 → Valence Valensolles');
  assert.equal(
    texts[id(STOP_FEATURES.DEPARTURES)],
    'C1 → Valence Valensolles: 8 min · C1 → Valence Valensolles: 35 min',
  );
});

test('a stop without a bus says so in its texts and keeps its numbers', async (t) => {
  const { network, time } = await loadedNetwork(t);
  // Saturday 5 December at noon: no bus on the test network.
  time.value = (at(12, 0) + 4 * 86_400) * 1000;
  const gladys = createFakeGladys();
  const states = stopDevice.states(gladys, { network, config });
  assert.ok(
    states.every((s) => s.state === undefined),
    'no number for "nothing"',
  );
  assert.ok(states.filter((s) => s.text !== undefined).every((s) => s.text === '—'));
});

test('the network device counts the disruptions and the buses running', async (t) => {
  const client = fakeClient({ feeds: realtimeFeeds({ alerts: [ALERT_C1] }) });
  const { network } = await loadedNetwork(t, { client });
  const gladys = createFakeGladys();
  await gladys.publishStates(networkDevice.states(gladys, { network, config }));
  const id = (key) => networkDevice.featureExternalId(gladys, key);
  assert.equal(gladys.fake.lastState(id(NETWORK_FEATURES.ALERTS)), 1);
  assert.equal(gladys.fake.lastState(id(NETWORK_FEATURES.VEHICLES)), 2);
  const latest = gladys.fake.states.find(
    (s) => s.device_feature_external_id === id(NETWORK_FEATURES.LATEST_ALERT),
  );
  assert.equal(latest.text, 'Travaux avenue Victor Hugo');
});

test('the network device publishes nothing it does not know', async (t) => {
  const client = fakeClient({ feeds: { tripUpdates: realtimeFeeds().tripUpdates } });
  const { network } = await loadedNetwork(t, { client });
  const gladys = createFakeGladys();
  assert.deepEqual(networkDevice.states(gladys, { network, config }), []);
  const { network: offline } = await loadedNetwork(t, { load: false });
  assert.deepEqual(networkDevice.states(gladys, { network: offline, config }), []);
});
