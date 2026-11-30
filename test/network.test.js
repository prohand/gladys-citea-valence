import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CiteaNetwork } from '../src/network.js';
import { NOW_MS, buildZip, GTFS_FILES, fakeClient } from './helpers/fixtures.js';

const DAY = 24 * 3600 * 1000;

async function tempDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'citea-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function clock(start = NOW_MS) {
  const c = { value: start, now: () => c.value };
  return c;
}

test('the timetable is downloaded once and kept under the data folder', async (t) => {
  const dataDir = await tempDir(t);
  const client = fakeClient();
  const network = new CiteaNetwork({ client, dataDir, now: () => NOW_MS });
  const schedule = await network.ensureSchedule('Pôle Bus');
  assert.deepEqual(
    network.stops.map((s) => s.name),
    ['Pole Bus'],
  );
  await network.ensureSchedule('Pôle Bus');
  assert.equal(client.calls.download, 1);
  assert.deepEqual((await readdir(dataDir)).sort(), ['citea-gtfs.json', 'citea-gtfs.zip']);
  assert.equal(await network.ensureSchedule('Pôle Bus'), schedule, 'same model while fresh');

  // A restart reads the archive from the data folder, without downloading.
  const restarted = new CiteaNetwork({ client, dataDir, now: () => NOW_MS + 1000 });
  await restarted.ensureSchedule('Pôle Bus');
  assert.equal(client.calls.download, 1);
  assert.equal(client.calls.find, 1, 'checked once a day only');
});

test('other stops reload the timetable from the local archive', async (t) => {
  const dataDir = await tempDir(t);
  const client = fakeClient();
  const network = new CiteaNetwork({ client, dataDir, now: () => NOW_MS });
  await network.ensureSchedule('Pôle Bus');
  await network.ensureSchedule('Gare');
  assert.deepEqual(
    network.stops.map((s) => s.name),
    ['Gare'],
  );
  assert.equal(client.calls.download, 1);
});

test('the timetable is downloaded again only when the portal says it changed', async (t) => {
  const dataDir = await tempDir(t);
  const client = fakeClient();
  const time = clock();
  const network = new CiteaNetwork({ client, dataDir, now: time.now });
  await network.ensureSchedule('Pôle Bus');

  time.value += DAY + 1;
  await network.ensureSchedule('Pôle Bus');
  assert.equal(client.calls.find, 2);
  assert.equal(client.calls.download, 1, 'unchanged: no download');

  time.value += DAY + 1;
  client.updated = 'v2';
  client.zip = buildZip({
    ...GTFS_FILES,
    'stops.txt': 'stop_id,stop_name,stop_lat,stop_lon,location_type\nN1,NOUVEL ARRET,45,5,0\n',
  });
  await network.ensureSchedule('Nouvel arrêt');
  assert.equal(client.calls.download, 2);
  assert.deepEqual(
    network.stops.map((s) => s.name),
    ['Nouvel Arret'],
  );
});

test('a failed check keeps the archive already downloaded', async (t) => {
  const dataDir = await tempDir(t);
  const client = fakeClient();
  const time = clock();
  const network = new CiteaNetwork({ client, dataDir, now: time.now });
  await network.ensureSchedule('Pôle Bus');
  time.value += DAY + 1;
  client.failFind = true;
  await network.ensureSchedule('Pôle Bus');
  assert.equal(network.stops.length, 1);
});

test('without any archive, a failure is reported and retried later, not every minute', async (t) => {
  const dataDir = await tempDir(t);
  const client = fakeClient();
  client.failDownload = true;
  const time = clock();
  const network = new CiteaNetwork({ client, dataDir, now: time.now });
  await assert.rejects(network.ensureSchedule('Pôle Bus'), /could not be downloaded/);
  time.value += 60_000;
  await assert.rejects(network.ensureSchedule('Pôle Bus'));
  assert.equal(client.calls.download, 1, 'no new download one minute later');
  time.value += 10 * 60_000;
  client.failDownload = false;
  await network.ensureSchedule('Pôle Bus');
  assert.equal(client.calls.download, 2);
});

test('a data folder that cannot be written keeps the archive in memory', async (t) => {
  const dir = await tempDir(t);
  // A file where the folder should be: mkdir fails.
  const dataDir = join(dir, 'blocked');
  await writeFile(dataDir, 'not a folder');
  const client = fakeClient();
  const time = clock();
  const network = new CiteaNetwork({ client, dataDir, now: time.now });
  await network.ensureSchedule('Pôle Bus');
  await network.ensureSchedule('Gare');
  assert.equal(network.stops[0].name, 'Gare');
});

test('the real-time feeds are read once for concurrent callers, and age out', async (t) => {
  const dataDir = await tempDir(t);
  const client = fakeClient();
  const time = clock();
  const network = new CiteaNetwork({ client, dataDir, now: time.now });
  await Promise.all([network.refreshRealtime(), network.refreshRealtime()]);
  assert.equal(client.calls.realtime, 1);
  await network.refreshRealtime({ maxAgeMs: 30_000 });
  assert.equal(client.calls.realtime, 1, 'fresh enough');
  await network.refreshRealtime();
  assert.equal(client.calls.realtime, 2);
  assert.ok(network.currentRealtime);
  time.value += 11 * 60_000;
  assert.equal(network.currentRealtime, null, 'too old to be trusted');
});

test('departures are empty before the timetable, and use it once loaded', async (t) => {
  const dataDir = await tempDir(t);
  const network = new CiteaNetwork({ client: fakeClient(), dataDir, now: () => NOW_MS });
  assert.deepEqual(network.departures('1:LPOLE', { lines: '' }), []);
  await network.ensureSchedule('Pôle Bus');
  await network.refreshRealtime();
  const [first] = network.departures('1:LPOLE', { lines: '' });
  assert.equal(first.tripId, 'T1');
  assert.equal(first.delayMinutes, 3);
  assert.equal(network.lineName('12'), '12');
  assert.equal(network.lineName('unknown'), 'unknown');
  assert.equal(
    network.departures('1:LPOLE', { lines: '' }, { lines: '12' })[0].tripId,
    'T4',
    'the lines option overrides the config',
  );
});
