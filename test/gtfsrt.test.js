import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeFeed, pickTranslation, TRIP_SCHEDULE } from '../src/gtfsrt.js';
import { ALERT_C1, NOW, encodeFeed, realtimeFeeds } from './helpers/fixtures.js';

test('decodes the trip updates: trip, stop times, schedule relationship', () => {
  const feed = decodeFeed(realtimeFeeds().tripUpdates);
  assert.equal(feed.timestamp, NOW - 20);
  assert.equal(feed.entities.length, 2);
  const [t1, t4] = feed.entities.map((entity) => entity.tripUpdate);
  assert.equal(t1.trip.tripId, 'T1');
  assert.equal(t1.trip.routeId, 'C1');
  assert.equal(t1.stopTimeUpdates.length, 3);
  assert.equal(t1.stopTimeUpdates[0].stopId, '0:POLE1');
  assert.equal(typeof t1.stopTimeUpdates[0].departure.time, 'number');
  assert.equal(t1.stopTimeUpdates[2].departure, undefined, 'the terminus has an arrival only');
  assert.equal(t4.trip.scheduleRelationship, TRIP_SCHEDULE.CANCELED);
});

test('decodes negative delays (early buses)', () => {
  const bytes = encodeFeed({
    timestamp: NOW,
    entities: [
      {
        id: 'X',
        tripUpdate: {
          trip: { tripId: 'X' },
          delay: -90,
          stopTimeUpdates: [{ stopId: 'S', departure: { delay: -120 } }],
        },
      },
    ],
  });
  const [{ tripUpdate }] = decodeFeed(bytes).entities;
  assert.equal(tripUpdate.delay, -90);
  assert.equal(tripUpdate.stopTimeUpdates[0].departure.delay, -120);
});

test('decodes the vehicle positions and the alerts', () => {
  const feeds = realtimeFeeds({ alerts: [ALERT_C1] });
  const vehicles = decodeFeed(feeds.vehicles).entities;
  assert.equal(vehicles.length, 2);
  assert.equal(vehicles[0].vehicle.vehicle.id, '101');
  const [{ alert }] = decodeFeed(feeds.alerts).entities;
  assert.deepEqual(
    alert.informedEntities.map((e) => e.routeId),
    ['C1', '12'],
  );
  assert.equal(pickTranslation(alert.headerText), 'Travaux avenue Victor Hugo');
  assert.equal(alert.activePeriods[0].end, NOW + 3600);
});

test('skips the fields it does not know', () => {
  // Fields 15 and 16 (a fixed32, a fixed64 and a string) the decoder
  // ignores, in front of the known ones.
  const unknown = Buffer.from([
    0x7d, 0, 0, 0x80, 0x3f, 0x81, 0x01, 0, 0, 0, 0, 0, 0, 0xf0, 0x3f, 0x7a, 0x01, 0x41,
  ]);
  const feed = Buffer.concat([unknown, encodeFeed({ timestamp: 5, entities: [{ id: 'A' }] })]);
  const decoded = decodeFeed(feed);
  assert.equal(decoded.timestamp, 5);
  assert.equal(decoded.entities[0].id, 'A');
});

test('refuses a truncated feed', () => {
  const bytes = realtimeFeeds().tripUpdates;
  assert.throws(() => decodeFeed(bytes.subarray(0, bytes.length - 3)), /truncated/);
});

test('an empty feed has no entity', () => {
  assert.deepEqual(decodeFeed(new Uint8Array(0)).entities, []);
});

test('pickTranslation prefers the language asked, then French, then any', () => {
  assert.equal(pickTranslation({ en: 'Works', fr: 'Travaux' }, 'en'), 'Works');
  assert.equal(pickTranslation({ en: 'Works', fr: 'Travaux' }, 'de'), 'Travaux');
  assert.equal(pickTranslation({ '': 'Sans langue' }), 'Sans langue');
  assert.equal(pickTranslation({ it: 'Lavori' }), 'Lavori');
  assert.equal(pickTranslation(undefined), '');
});
