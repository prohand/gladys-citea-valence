import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseStaticGtfs } from '../src/gtfs.js';
import { indexRealtime } from '../src/realtime.js';
import { computeDepartures, describe, lineFilter, upcoming } from '../src/departures.js';
import { NOW, at, buildGtfsZip, realtimeFeeds } from './helpers/fixtures.js';

const schedule = await parseStaticGtfs(buildGtfsZip(), 'Pôle Bus, Libération');
const realtime = indexRealtime(realtimeFeeds(), NOW);
const departuresAt = (areaId, options = {}) =>
  computeDepartures(
    schedule,
    options.realtime === undefined ? realtime : options.realtime,
    areaId,
    {
      nowSeconds: NOW,
      ...options,
    },
  );
const summary = (list) =>
  list.map((d) => `${d.tripId} ${d.minutes}min${d.canceled ? ' canceled' : ''}`);

test('the timetable alone gives the theoretical departures', () => {
  const list = departuresAt('1:LPOLE', { realtime: null });
  assert.deepEqual(summary(list), ['T1 5min', 'T4 10min', 'T2 35min']);
  assert.equal(list[0].realtime, false);
  assert.equal(list[0].delayMinutes, null);
  assert.equal(list[0].scheduled, at(8, 0));
  assert.equal(describe(list[0]), 'C1 → Valence Valensolles');
  assert.equal(list[0].color, '477EC0');
});

test('the real-time feed moves the departures and cancels some', () => {
  const list = departuresAt('1:LPOLE');
  assert.deepEqual(summary(list), ['T1 8min', 'T4 10min canceled', 'T2 35min']);
  const [t1] = list;
  assert.equal(t1.realtime, true);
  assert.equal(t1.delayMinutes, 3);
  assert.equal(t1.expected, at(8, 3));
  assert.deepEqual(summary(upcoming(list)), ['T1 8min', 'T2 35min']);
});

test('a departure past its time disappears, a late one stays', () => {
  const late = computeDepartures(schedule, realtime, '1:LPOLE', { nowSeconds: at(8, 1) });
  assert.equal(late[0].tripId, 'T1', 'scheduled 08:00, expected 08:03');
  const gone = computeDepartures(schedule, realtime, '1:LPOLE', { nowSeconds: at(8, 4) });
  assert.notEqual(gone[0].tripId, 'T1');
});

test('the line filter keeps the lines asked, case ignored', () => {
  const list = departuresAt('1:LPOLE', { lines: lineFilter('c1') });
  assert.deepEqual(
    list.map((d) => d.line),
    ['C1', 'C1'],
  );
  assert.equal(lineFilter('').size, 0);
});

test('a bus after midnight belongs to the previous service day', () => {
  // T6 leaves Pôle Bus at "24:10" on the timetable of 1 December.
  const night = computeDepartures(schedule, null, '1:LPOLE', { nowSeconds: at(23, 50) });
  assert.equal(night[0].tripId, 'T6');
  assert.equal(night[0].minutes, 20);
});

test('a skipped stop and an added trip come from the real-time feed', () => {
  const feeds = realtimeFeeds({
    tripEntities: [
      {
        id: 'T2',
        tripUpdate: {
          trip: { tripId: 'T2', routeId: 'C1' },
          stopTimeUpdates: [{ stopId: '0:POLE2', scheduleRelationship: 1 }],
        },
      },
      {
        id: 'EXTRA',
        tripUpdate: {
          trip: { tripId: 'EXTRA', routeId: '12', scheduleRelationship: 1 },
          stopTimeUpdates: [
            { stopId: '0:POLE3', departure: { time: at(8, 20) } },
            { stopId: '0:GARE1', arrival: { time: at(8, 30) } },
          ],
        },
      },
      {
        // An added trip ending at Pôle Bus: nobody boards.
        id: 'EXTRA2',
        tripUpdate: {
          trip: { tripId: 'EXTRA2', routeId: '12', scheduleRelationship: 1 },
          stopTimeUpdates: [
            { stopId: '0:GARE1', departure: { time: at(8, 0) } },
            { stopId: '0:POLE1', arrival: { time: at(8, 10) } },
          ],
        },
      },
    ],
  });
  const list = departuresAt('1:LPOLE', { realtime: indexRealtime(feeds, NOW) });
  assert.deepEqual(summary(list), ['T1 5min', 'T4 10min', 'EXTRA 25min', 'T2 35min canceled']);
  const extra = list.find((d) => d.tripId === 'EXTRA');
  assert.equal(extra.destination, 'Gare');
  assert.equal(extra.line, '12');
  assert.equal(extra.scheduled, null);
});

test('a trip delay applies to the stops without their own time', () => {
  const feeds = realtimeFeeds({
    tripEntities: [{ id: 'T2', tripUpdate: { trip: { tripId: 'T2' }, delay: 120 } }],
  });
  const t2 = departuresAt('1:LPOLE', { realtime: indexRealtime(feeds, NOW) }).find(
    (d) => d.tripId === 'T2',
  );
  assert.equal(t2.delayMinutes, 2);
  assert.equal(t2.realtime, true);
});

test('a real-time update of another day does not move today', () => {
  const feeds = realtimeFeeds({
    tripEntities: [
      {
        id: 'T1',
        tripUpdate: {
          trip: { tripId: 'T1', startDate: '20261202' },
          stopTimeUpdates: [{ stopId: '0:POLE1', departure: { time: at(8, 30) } }],
        },
      },
    ],
  });
  const t1 = departuresAt('1:LPOLE', { realtime: indexRealtime(feeds, NOW) })[0];
  assert.equal(t1.tripId, 'T1');
  assert.equal(t1.realtime, false);
});

test('an unknown stop has no departure, and the limit applies', () => {
  assert.deepEqual(departuresAt('nowhere'), []);
  assert.equal(departuresAt('1:LPOLE', { limit: 1 }).length, 1);
});

test('the real-time snapshot counts the buses and keeps the active alerts', () => {
  const ended = {
    id: 'OLD',
    alert: { activePeriods: [{ start: NOW - 7200, end: NOW - 3600 }], headerText: { fr: 'Fini' } },
  };
  const always = { id: 'ALWAYS', alert: { descriptionText: { fr: 'Sans période' } } };
  const snapshot = indexRealtime(realtimeFeeds({ alerts: [ended, always] }), NOW);
  assert.equal(snapshot.vehicleCount, 2);
  assert.deepEqual(
    snapshot.alerts.map((alert) => alert.id),
    ['ALWAYS'],
  );
  const partial = indexRealtime({ tripUpdates: realtimeFeeds().tripUpdates }, NOW);
  assert.equal(partial.vehicleCount, null);
  assert.equal(partial.alertsAvailable, false);
});
