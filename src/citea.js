// -----------------------------------------------------------------------------
// Citéa open data client.
//
// Valence Romans Mobilités publishes the Citéa network on the French national
// access point (transport.data.gouv.fr), free and without an account:
//   - the static GTFS: stops, lines and theoretical timetables, a ZIP archive
//     refreshed a few times a year;
//   - three GTFS-Realtime feeds: trip updates (real-time times at the stops),
//     vehicle positions and service alerts.
//
// Node 22 provides `fetch` natively: no dependency needed.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';

const logger = createLogger({ name: 'citea' });

// The dataset page, on the national access point.
export const DATASET_PAGE_URL =
  'https://transport.data.gouv.fr/datasets/ce-jeu-de-donnees-contient-la-liste-des-arrets-des-horaires-et-des-parcours-theoriques-du-reseau-de-transport-urbain-et-interurbain-de-vrm';
// The dataset API: tells the URL and the update date of the current GTFS.
export const DATASET_API_URL =
  'https://transport.data.gouv.fr/api/datasets/649c3cc8d773e2df916455c7';
// Stable link to the GTFS resource, used when the API does not answer.
export const FALLBACK_GTFS_URL =
  'https://www.data.gouv.fr/api/1/datasets/r/46bf6b5c-68c1-4198-a982-caeee88540a3';

const PROXY = 'https://proxy.transport.data.gouv.fr/resource';
export const REALTIME_URLS = {
  tripUpdates: `${PROXY}/citea-valence-gtfs-rt-trip-update`,
  vehicles: `${PROXY}/citea-valence-gtfs-rt-vehicle-position`,
  alerts: `${PROXY}/citea-valence-gtfs-rt-service-alert`,
};

const HEADERS = { 'User-Agent': 'gladys-citea-valence (Gladys Assistant integration)' };
const REALTIME_TIMEOUT_MS = 15_000;
const STATIC_TIMEOUT_MS = 120_000;

async function fetchBytes(url, timeoutMs) {
  const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} on ${url}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

/**
 * Download the three real-time feeds. The trip updates are required; the
 * vehicle positions and the alerts are a bonus: a failure leaves them null.
 * @returns {Promise<{ tripUpdates: Buffer, vehicles: Buffer|null, alerts: Buffer|null }>}
 */
export async function fetchRealtime() {
  const [tripUpdates, vehicles, alerts] = await Promise.allSettled([
    fetchBytes(REALTIME_URLS.tripUpdates, REALTIME_TIMEOUT_MS),
    fetchBytes(REALTIME_URLS.vehicles, REALTIME_TIMEOUT_MS),
    fetchBytes(REALTIME_URLS.alerts, REALTIME_TIMEOUT_MS),
  ]);
  if (tripUpdates.status === 'rejected') {
    throw tripUpdates.reason;
  }
  for (const [name, result] of [
    ['vehicle positions', vehicles],
    ['service alerts', alerts],
  ]) {
    if (result.status === 'rejected') {
      logger.warn(`Real-time ${name} unavailable: ${result.reason.message}`);
    }
  }
  return {
    tripUpdates: tripUpdates.value,
    vehicles: vehicles.status === 'fulfilled' ? vehicles.value : null,
    alerts: alerts.status === 'fulfilled' ? alerts.value : null,
  };
}

/**
 * Locate the current static GTFS: its URL and its update date (the archive
 * is only downloaded again when that date changes).
 * @returns {Promise<{ url: string, updated: string|null }>}
 */
export async function findStaticGtfs() {
  try {
    const response = await fetch(DATASET_API_URL, {
      headers: HEADERS,
      signal: AbortSignal.timeout(REALTIME_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const dataset = await response.json();
    const resource = (dataset.resources ?? []).find(
      (candidate) => candidate.format === 'GTFS' && candidate.is_available !== false,
    );
    if (resource?.url) {
      return { url: resource.url, updated: resource.updated ?? null };
    }
    throw new Error('no GTFS resource in the dataset');
  } catch (err) {
    logger.warn(`Dataset API unavailable (${err.message}), using the stable GTFS link`);
    return { url: FALLBACK_GTFS_URL, updated: null };
  }
}

/** Download the static GTFS archive. */
export function downloadStaticGtfs(url) {
  return fetchBytes(url, STATIC_TIMEOUT_MS);
}
