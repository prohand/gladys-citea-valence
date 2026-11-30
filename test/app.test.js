// The whole integration against the SDK's fake Gladys: what Gladys receives
// on connection, on a refresh, on a configuration change, and the handlers it
// reaches through the SDK.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../src/app.js';
import { TRIGGERS } from '../src/events.js';
import { ALERT_C1, fakeClient, realtimeFeeds } from './helpers/fixtures.js';
import { loadedNetwork } from './helpers/network.js';

async function start(t, { config = { stops: 'Pôle Bus' }, client = fakeClient() } = {}) {
  const { network, time } = await loadedNetwork(t, { client, load: false });
  const gladys = createFakeGladys({ config });
  const app = registerHandlers(gladys, { network });
  await gladys.connect();
  t.after(() => gladys.disconnect());
  return { gladys, network, client, time, ...app };
}

test('on connection: devices, states, scene events and status', async (t) => {
  const { gladys } = await start(t, { config: { stops: 'Pôle Bus', approaching_minutes: 10 } });
  assert.deepEqual(
    gladys.fake.discoveredDevices.map((device) => device.name),
    ['Citéa Pole Bus', 'Citéa network'],
  );
  assert.equal(gladys.fake.lastState('ext:test-integration:stop:1-LPOLE:next_departure'), 8);
  assert.equal(gladys.fake.lastState('ext:test-integration:network:citea:vehicles'), 2);
  assert.deepEqual(
    gladys.fake.sceneEvents.map((e) => e.key),
    [TRIGGERS.APPROACHING, TRIGGERS.CANCELED],
  );
  assert.deepEqual(gladys.fake.connectionStatus, { connected: true });
});

test('a refresh fires only what is new', async (t) => {
  const client = fakeClient();
  const { gladys, monitor } = await start(t, { client });
  const before = gladys.fake.sceneEvents.length;
  client.feeds = realtimeFeeds({ alerts: [ALERT_C1] });
  const events = await monitor.runCycle();
  assert.deepEqual(
    events.map((e) => [e.key, e.data.line]),
    [
      [TRIGGERS.ALERT, 'C1'],
      [TRIGGERS.ALERT, '12'],
    ],
  );
  assert.equal(gladys.fake.sceneEvents.length, before + 2);
  assert.equal(gladys.fake.lastState('ext:test-integration:network:citea:alerts'), 1);
});

test('a failing feed is reported, and the timetable still feeds the states', async (t) => {
  const client = fakeClient();
  const { gladys, monitor, time } = await start(t, { client });
  client.failRealtime = true;
  time.value += 11 * 60_000;
  await monitor.runCycle();
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.ok(gladys.fake.connectionStatus.message.fr);
  // 08:06: T1 (08:00) left, T4 (08:05) too, T2 at 08:30.
  assert.equal(gladys.fake.lastState('ext:test-integration:stop:1-LPOLE:next_departure'), 24);
  client.failRealtime = false;
  await monitor.runCycle();
  assert.equal(gladys.fake.connectionStatus.connected, true);
});

test('without a timetable, only the network device is published', async (t) => {
  const client = fakeClient();
  client.failDownload = true;
  const { gladys } = await start(t, { client });
  assert.deepEqual(
    gladys.fake.discoveredDevices.map((device) => device.name),
    ['Citéa network'],
  );
  assert.equal(gladys.fake.connectionStatus.connected, false);
});

test('a configuration change follows the new stops at once', async (t) => {
  const { gladys } = await start(t);
  await gladys.fake.configUpdated({ stops: 'Victor Hugo, Gare' });
  assert.deepEqual(
    gladys.fake.discoveredDevices.map((device) => device.name),
    ['Citéa Victor Hugo', 'Citéa Gare', 'Citéa network'],
  );
});

test('a scan publishes the devices again', async (t) => {
  const { gladys } = await start(t);
  await gladys.fake.scanRequest();
  assert.equal(gladys.fake.discoveredDevices.length, 2);
});

test('a device created gets its values without waiting for the next refresh', async (t) => {
  const { gladys } = await start(t);
  const [stop] = gladys.fake.discoveredDevices;
  await gladys.fake.deviceCreated(stop);
  // The SDK forgot the values of the new device: they are sent again.
  assert.equal(gladys.fake.lastState(`${stop.external_id}:next_departure`), 8);
});

test('the handlers are reachable through Gladys', async (t) => {
  const { gladys } = await start(t);
  const action = await gladys.fake.action('search_stops', { query: 'gare' });
  assert.equal(action.success, true);
  assert.match(action.data.message.en, /Gare/);
  const [stop] = gladys.fake.discoveredDevices;
  const scene = await gladys.fake.sceneAction('get_next_departure', { device: stop.external_id });
  assert.equal(scene.data.outputs.minutes, 8);
  const widget = await gladys.fake.widgetGet('next_departures', { language: 'en' });
  assert.equal(widget.success, true);
  assert.equal(widget.data.content.components[0].text, 'Pole Bus');
  const tap = await gladys.fake.widgetAction('next_departures', 'refresh', {});
  assert.equal(tap.success, true);
});

test('a disconnection stops the refresh loop', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const client = fakeClient();
  const { gladys } = await start(t, { client });
  const reads = client.calls.realtime;
  t.mock.timers.tick(60_000);
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(client.calls.realtime > reads, 'refreshed after the interval');
  await gladys.disconnect();
  const after = client.calls.realtime;
  t.mock.timers.tick(10 * 60_000);
  assert.equal(client.calls.realtime, after);
});
