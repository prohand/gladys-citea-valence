import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { TRIGGERS, createEventDetector } from '../src/events.js';
import { normalizeConfig } from '../src/config.js';
import { ALERT_C1, NOW, at } from './helpers/fixtures.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const config = normalizeConfig({ approaching_minutes: 5, delay_minutes: 3 });

function departure(overrides = {}) {
  return {
    tripId: 'T1',
    stopId: '0:POLE1',
    line: 'C1',
    destination: 'Valence Valensolles',
    scheduled: at(8, 0),
    expected: at(8, 3),
    delayMinutes: 3,
    realtime: true,
    canceled: false,
    minutes: 8,
    ...overrides,
  };
}

const stop = (departures) => ({ device: 'ext:test:stop:1-LPOLE', name: 'Pole Bus', departures });
const run = (detect, departures, { alerts = null, nowSeconds = NOW } = {}) =>
  detect({ stops: [stop(departures)], alerts, lineName: (id) => id, config, nowSeconds });

test('bus_approaching fires once when a bus gets within the configured minutes', () => {
  const detect = createEventDetector();
  assert.deepEqual(run(detect, [departure({ delayMinutes: 0 })]), [], '8 min: not yet');
  const events = run(detect, [departure({ delayMinutes: 0, minutes: 5 })]);
  assert.deepEqual(
    events.map((e) => e.key),
    [TRIGGERS.APPROACHING],
  );
  assert.deepEqual(events[0].data, {
    device: 'ext:test:stop:1-LPOLE',
    stop: 'Pole Bus',
    line: 'C1',
    destination: 'Valence Valensolles',
    minutes: 5,
    departure_time: '08:03',
    scheduled_time: '08:00',
    delay_minutes: 0,
  });
  assert.deepEqual(run(detect, [departure({ delayMinutes: 0, minutes: 4 })]), [], 'once only');
});

test('bus_delayed fires once from the delay threshold, real-time departures only', () => {
  const detect = createEventDetector();
  assert.deepEqual(
    run(detect, [departure()]).map((e) => e.key),
    [TRIGGERS.DELAYED],
  );
  assert.deepEqual(run(detect, [departure({ delayMinutes: 6 })]), []);
  const other = createEventDetector();
  assert.deepEqual(run(other, [departure({ realtime: false, delayMinutes: null })]), []);
  assert.deepEqual(run(other, [departure({ delayMinutes: 2 })]), [], 'under the threshold');
  assert.deepEqual(run(other, [departure({ minutes: 90 })]), [], 'too far ahead');
});

test('bus_canceled fires once, and a canceled bus never approaches', () => {
  const detect = createEventDetector();
  const canceled = departure({ canceled: true, minutes: 2 });
  assert.deepEqual(
    run(detect, [canceled]).map((e) => e.key),
    [TRIGGERS.CANCELED],
  );
  assert.deepEqual(run(detect, [canceled]), []);
});

test('a departure fired long ago is forgotten', () => {
  const detect = createEventDetector();
  run(detect, [departure()]);
  run(detect, [], { nowSeconds: at(8, 3) + 4 * 3600 });
  assert.equal(run(detect, [departure()]).length, 1, 'fired again: the memory was pruned');
});

test('service_alert fires for the new alerts only, one event per line', () => {
  const detect = createEventDetector();
  const snapshot = (id) => ({
    id,
    header: 'Travaux',
    description: 'Arrêt non desservi',
    routeIds: ['C1', '12'],
    stopIds: [],
  });
  assert.deepEqual(run(detect, [], { alerts: [snapshot('A1')] }), [], 'present at startup');
  const events = run(detect, [], { alerts: [snapshot('A1'), snapshot('A2')] });
  assert.deepEqual(
    events.map((e) => [e.key, e.data.line]),
    [
      [TRIGGERS.ALERT, 'C1'],
      [TRIGGERS.ALERT, '12'],
    ],
  );
  assert.deepEqual(events[0].data, {
    header: 'Travaux',
    description: 'Arrêt non desservi',
    lines: 'C1, 12',
    line: 'C1',
  });
  assert.deepEqual(run(detect, [], { alerts: [snapshot('A2')] }), []);
  const network = run(detect, [], { alerts: [{ ...snapshot('A3'), routeIds: [] }] });
  assert.deepEqual(
    network.map((e) => e.data.line),
    [null],
    'a network-wide alert',
  );
  assert.deepEqual(run(detect, [], { alerts: null }), [], 'feed unavailable');
});

test('the event data only carries keys the triggers declare', () => {
  const detect = createEventDetector();
  run(detect, [], { alerts: [] });
  const events = [
    ...run(detect, [departure({ minutes: 2 }), departure({ tripId: 'T4', canceled: true })], {
      alerts: [
        {
          id: ALERT_C1.id,
          header: 'h',
          description: 'd',
          routeIds: ['C1'],
          stopIds: [],
        },
      ],
    }),
  ];
  assert.deepEqual(
    [...new Set(events.map((e) => e.key))].sort(),
    Object.values(TRIGGERS).sort(),
    'every trigger fired',
  );
  for (const { key, data } of events) {
    const trigger = manifest.scene_triggers.find((entry) => entry.key === key);
    const declared = [...trigger.fields, ...trigger.variables].map((entry) => entry.key);
    for (const [dataKey, value] of Object.entries(data)) {
      assert.ok(declared.includes(dataKey), `${key}: data.${dataKey} is not declared`);
      assert.ok(value === null || typeof value !== 'object', `${key}: data.${dataKey} is flat`);
    }
  }
});
