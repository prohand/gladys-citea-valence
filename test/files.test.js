// ZIP reader, CSV parser and time helpers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listEntries, readText, streamText } from '../src/zip.js';
import { parseCsv, parseCsvStream, parseLine } from '../src/csv.js';
import {
  addDays,
  formatClock,
  localDate,
  parseGtfsTime,
  serviceDayStart,
  weekday,
} from '../src/time.js';
import { buildZip } from './helpers/fixtures.js';

test('reads deflated and stored files of a ZIP archive', () => {
  for (const stored of [false, true]) {
    const zip = buildZip({ 'gtfs/stops.txt': 'a,b\n1,2\n', 'routes.txt': 'é' }, { stored });
    const entries = listEntries(zip);
    assert.equal(readText(zip, entries, 'stops.txt'), 'a,b\n1,2\n', 'files in a folder too');
    assert.equal(readText(zip, entries, 'routes.txt'), 'é');
    assert.equal(readText(zip, entries, 'missing.txt'), '');
  }
});

test('streams a big file of a ZIP archive', async () => {
  const big = `id,value\n${Array.from({ length: 20_000 }, (_, i) => `${i},é${i}`).join('\n')}\n`;
  const zip = buildZip({ 'stop_times.txt': big });
  let text = '';
  for await (const chunk of streamText(zip, listEntries(zip), 'stop_times.txt')) text += chunk;
  assert.equal(text, big);
});

test('refuses a file that is not a ZIP archive', () => {
  assert.throws(() => listEntries(Buffer.from('not a zip at all, sorry'.repeat(3))), /ZIP/);
});

test('parses CSV lines with quotes, escaped quotes and commas', () => {
  assert.deepEqual(parseLine('a,"b,c","d ""e"""'), ['a', 'b,c', 'd "e"']);
  assert.deepEqual(parseLine('a,,c'), ['a', '', 'c']);
});

test('parses a CSV text with a BOM and CRLF line endings', () => {
  const rows = parseCsv('\uFEFFid,name\r\n1, Pôle Bus \r\n\r\n2,"Gare"\r\n');
  assert.deepEqual(rows, [
    { id: '1', name: 'Pôle Bus' },
    { id: '2', name: 'Gare' },
  ]);
  assert.deepEqual(parseCsv(''), []);
});

test('parses a CSV stream split anywhere', async () => {
  const chunks = ['id,na', 'me\n1,a\n2', ',b\n3,c'];
  const rows = [];
  await parseCsvStream(chunks, (row) => rows.push(row));
  assert.deepEqual(
    rows.map((row) => row.name),
    ['a', 'b', 'c'],
  );
});

test('service days start at local midnight, daylight saving included', () => {
  // Winter (UTC+1), summer (UTC+2).
  assert.equal(serviceDayStart('20261201'), Date.UTC(2026, 10, 30, 23) / 1000);
  assert.equal(serviceDayStart('20260701'), Date.UTC(2026, 5, 30, 22) / 1000);
  // The day of the spring change starts at "noon minus 12 h": 23:00 UTC the
  // day before (local midnight is still UTC+1), so 08:00 on the timetable is
  // 08:00 local time once the clocks moved.
  assert.equal(serviceDayStart('20260329'), Date.UTC(2026, 2, 28, 22) / 1000);
  assert.equal(formatClock(serviceDayStart('20260329') + 8 * 3600), '08:00');
  assert.equal(formatClock(serviceDayStart('20261025') + 8 * 3600), '08:00');
});

test('dates and times of the network time zone', () => {
  // 23:30 UTC on 30 November is already 1 December in Valence.
  assert.equal(localDate(Date.UTC(2026, 10, 30, 23, 30)), '20261201');
  assert.equal(formatClock(Date.UTC(2026, 10, 30, 23, 30) / 1000), '00:30');
  assert.equal(addDays('20261231', 1), '20270101');
  assert.equal(addDays('20260301', -1), '20260228');
  assert.equal(weekday('20261201'), 2, 'a Tuesday');
  assert.equal(parseGtfsTime('25:10:00'), 25 * 3600 + 600);
  assert.ok(Number.isNaN(parseGtfsTime('8h10')));
});
