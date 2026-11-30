// A CiteaNetwork loaded with the test network, at a fixed time.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CiteaNetwork } from '../../src/network.js';
import { NOW_MS, fakeClient } from './fixtures.js';

/**
 * @param {import('node:test').TestContext} t
 * @param {{ stops?: string, client?: object, load?: boolean }} [options]
 */
export async function loadedNetwork(
  t,
  { stops = 'Pôle Bus, Victor Hugo', client, load = true } = {},
) {
  const dataDir = await mkdtemp(join(tmpdir(), 'citea-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const time = { value: NOW_MS };
  const network = new CiteaNetwork({
    client: client ?? fakeClient(),
    dataDir,
    now: () => time.value,
  });
  if (load) {
    await network.ensureSchedule(stops);
    await network.refreshRealtime();
  }
  return { network, time };
}
