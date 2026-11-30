import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  activeServices,
  buildStopAreas,
  normalizeName,
  parseStaticGtfs,
  resolveStops,
  searchStops,
  splitList,
  titleCase,
} from '../src/gtfs.js';
import { buildGtfsZip } from './helpers/fixtures.js';

const schedule = await parseStaticGtfs(buildGtfsZip(), 'Pôle Bus, Libération, victor hugo');

test('names are compared without accents, case or punctuation', () => {
  assert.equal(normalizeName('Pôle  Bus'), 'POLE BUS');
  assert.equal(normalizeName("St-Jean d'Angély"), 'ST JEAN D ANGELY');
  assert.equal(titleCase('POLE BUS'), 'Pole Bus');
  assert.equal(titleCase("TERRE D'HORIZON"), "Terre D'Horizon");
  assert.deepEqual(splitList(' a, b ;c\n,, '), ['a', 'b', 'c']);
});

test('stations of the same name side by side make one stop, far apart two', () => {
  const pole = schedule.areas.filter((area) => area.name === 'Pole Bus');
  assert.equal(pole.length, 1);
  assert.deepEqual(pole[0].stationIds, ['1:LPOLE', '1:LPOLEB']);
  assert.deepEqual(pole[0].quays, ['0:POLE1', '0:POLE2', '0:POLE3']);
  assert.equal(pole[0].id, '1:LPOLE', 'the id is the smallest station id');
  const liberation = schedule.areas.filter((area) => area.name === 'Liberation');
  assert.deepEqual(liberation.map((area) => area.id).sort(), ['1:LLIB', '1:LLIBR']);
});

test('a boarding point without a station is a stop of its own', () => {
  const areas = buildStopAreas([
    { stop_id: 'Q1', stop_name: 'SEUL', stop_lat: '45', stop_lon: '5', location_type: '' },
  ]);
  assert.deepEqual(
    areas.map((area) => [area.id, area.name, area.quays]),
    [['Q1', 'Seul', ['Q1']]],
  );
});

test('the configured stops are found by name, accents ignored, or by id', () => {
  assert.deepEqual(
    schedule.stops.map((area) => area.id),
    ['1:LPOLE', '1:LLIB', '1:LLIBR', '1:LHUGO'],
  );
  assert.deepEqual(schedule.unknownStops, []);
  const { areas, unknown } = resolveStops(schedule.areas, '1:LLIBR, 0:POLE3, Nulle Part');
  assert.deepEqual(
    areas.map((area) => area.id),
    ['1:LLIBR', '1:LPOLE'],
  );
  assert.deepEqual(unknown, ['Nulle Part']);
});

test('the stop search lists the names starting with the text first', () => {
  assert.deepEqual(
    searchStops(schedule.areas, 'bus').map((area) => area.name),
    ['Pole Bus'],
  );
  assert.deepEqual(
    searchStops(schedule.areas, 'g').map((area) => area.name),
    ['Gare', 'Victor Hugo'],
  );
  assert.deepEqual(searchStops(schedule.areas, '  '), []);
});

test('the timetable keeps the departures of the followed stops only', () => {
  const pole = schedule.events['1:LPOLE'].map(([tripId, stopId]) => `${tripId}@${stopId}`);
  // T3 ends at Pôle Bus and T6 only drops off there in the morning: no
  // departure; T6 leaves at 24:10 from the other platform.
  assert.deepEqual(pole, ['T1@0:POLE1', 'T5@0:POLE1', 'T4@0:POLE3', 'T2@0:POLE2', 'T6@0:POLE2']);
  assert.equal(schedule.events['1:LLIBR'].length, 0);
  assert.equal(schedule.trips.T1.headsign, 'Valence Valensolles');
  assert.equal(schedule.trips.T7.routeId, '12', 'Victor Hugo is followed');
  assert.equal(schedule.trips.T3, undefined, 'a trip serving no followed stop is dropped');
  assert.equal(schedule.routes.C1.color, '477EC0');
});

test('the calendar applies the weekdays and the exceptions', () => {
  assert.deepEqual([...activeServices(schedule, '20261201')], ['semaine'], 'a Tuesday');
  assert.deepEqual([...activeServices(schedule, '20261205')], [], 'a Saturday');
  assert.deepEqual([...activeServices(schedule, '20261206')], ['dimanche'], 'added');
  assert.deepEqual([...activeServices(schedule, '20261225')], [], 'removed on Christmas');
  assert.deepEqual([...activeServices(schedule, '20280104')], [], 'after the end date');
});

test('an empty stop list still gives the stop search', async () => {
  const empty = await parseStaticGtfs(buildGtfsZip(), '');
  assert.equal(empty.stops.length, 0);
  assert.ok(empty.areas.length > 0);
});
