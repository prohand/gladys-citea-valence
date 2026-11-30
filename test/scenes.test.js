import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { SCENE_ACTIONS } from '../src/scenes.js';
import { ACTIONS } from '../src/actions.js';
import { stopDevice } from '../src/devices/stop.js';
import { normalizeConfig } from '../src/config.js';
import { ALERT_C1, fakeClient, realtimeFeeds } from './helpers/fixtures.js';
import { loadedNetwork } from './helpers/network.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const config = normalizeConfig({ stops: 'Pôle Bus, Victor Hugo' });
const gladys = createFakeGladys();

const declaredOutputs = (key) =>
  manifest.scene_actions.find((entry) => entry.key === key).outputs.map((o) => o.key);

function assertDeclared(key, outputs) {
  assert.deepEqual(Object.keys(outputs).sort(), declaredOutputs(key).sort());
  for (const value of Object.values(outputs)) {
    assert.ok(['string', 'number', 'boolean'].includes(typeof value), 'outputs are scalars');
  }
}

test('get_next_departure gives the next bus of a stop', async (t) => {
  const { network } = await loadedNetwork(t);
  const device = stopDevice.deviceExternalId(gladys, network.stops[0]);
  const outputs = await SCENE_ACTIONS.get_next_departure(gladys, {
    fields: { device },
    config,
    network,
  });
  assertDeclared('get_next_departure', outputs);
  assert.deepEqual(outputs, {
    found: true,
    stop: 'Pole Bus',
    minutes: 8,
    line: 'C1',
    destination: 'Valence Valensolles',
    description: 'C1 → Valence Valensolles',
    departure_time: '08:03',
    delay_minutes: 3,
    realtime: true,
  });
});

test('get_next_departure filters on a line, and says when there is no bus', async (t) => {
  const { network } = await loadedNetwork(t);
  const device = stopDevice.deviceExternalId(gladys, network.stops[0]);
  // The only 12 is canceled.
  const outputs = await SCENE_ACTIONS.get_next_departure(gladys, {
    fields: { device, line: '12' },
    config,
    network,
  });
  assertDeclared('get_next_departure', outputs);
  assert.equal(outputs.found, false);
  assert.equal(outputs.stop, 'Pole Bus');
});

test('get_next_departure answers from the timetable when the real time fails', async (t) => {
  const client = fakeClient();
  const { network, time } = await loadedNetwork(t, { client });
  client.failRealtime = true;
  time.value += 15 * 60_000;
  const device = stopDevice.deviceExternalId(gladys, network.stops[0]);
  const outputs = await SCENE_ACTIONS.get_next_departure(gladys, {
    fields: { device },
    config,
    network,
  });
  assert.equal(outputs.found, true);
  assert.equal(outputs.realtime, false);
  assert.equal(outputs.departure_time, '08:30');
});

test('get_next_departure fails on a device that is not a followed stop', async (t) => {
  const { network } = await loadedNetwork(t);
  await assert.rejects(
    SCENE_ACTIONS.get_next_departure(gladys, { fields: { device: 'nope' }, config, network }),
    /Unknown stop/,
  );
});

test('get_disruptions counts the disruptions, of one line or all', async (t) => {
  const client = fakeClient({ feeds: realtimeFeeds({ alerts: [ALERT_C1] }) });
  const { network } = await loadedNetwork(t, { client });
  const all = await SCENE_ACTIONS.get_disruptions(gladys, { fields: {}, config, network });
  assertDeclared('get_disruptions', all);
  assert.deepEqual(all, { count: 1, summary: 'Travaux avenue Victor Hugo' });
  const c1 = await SCENE_ACTIONS.get_disruptions(gladys, {
    fields: { line: 'c1' },
    config,
    network,
  });
  assert.equal(c1.count, 1);
  const other = await SCENE_ACTIONS.get_disruptions(gladys, {
    fields: { line: 'C9' },
    config,
    network,
  });
  assert.deepEqual(other, { count: 0, summary: '' });
});

test('get_disruptions fails when the alerts feed is unavailable', async (t) => {
  const client = fakeClient({ feeds: { tripUpdates: realtimeFeeds().tripUpdates } });
  const { network } = await loadedNetwork(t, { client });
  await assert.rejects(
    SCENE_ACTIONS.get_disruptions(gladys, { fields: {}, config, network }),
    /unavailable/,
  );
});

test('test_connection reports the feeds and the stops found or not', async (t) => {
  const { network } = await loadedNetwork(t);
  const message = await ACTIONS.test_connection(gladys, {
    config: normalizeConfig({ stops: 'Pôle Bus, Nulle Part' }),
    network,
  });
  assert.deepEqual(Object.keys(message), ['en', 'fr', 'de', 'es']);
  assert.match(message.en, /2 trips in real time, 2 buses running/);
  assert.match(message.fr, /Arrêts suivis : Pole Bus\./);
  assert.match(message.fr, /Arrêts introuvables : Nulle Part/);
});

test('search_stops lists the matching stops, ids for the twins', async (t) => {
  const { network } = await loadedNetwork(t);
  const found = await ACTIONS.search_stops(gladys, { fields: { query: 'libér' }, config, network });
  assert.match(found.fr, /Liberation \(1:LLIB\), Liberation \(1:LLIBR\)/);
  assert.match(found.de, /Haltestellen/);
  const none = await ACTIONS.search_stops(gladys, { fields: { query: 'zzz' }, config, network });
  assert.match(none.en, /No stop matches "zzz"/);
});
