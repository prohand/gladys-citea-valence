// -----------------------------------------------------------------------------
// The Citéa network as the integration sees it: the static timetable of the
// configured stops and the last real-time snapshot, kept fresh.
//
// The static GTFS (about ten megabytes) is downloaded once, kept under /data
// (the only writable volume of the container), and checked once a day: it is
// downloaded again only when the open data portal says it changed.
// -----------------------------------------------------------------------------

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createLogger } from '@gladysassistant/integration-sdk';
import * as citeaClient from './citea.js';
import { parseStaticGtfs } from './gtfs.js';
import { indexRealtime } from './realtime.js';
import { computeDepartures, lineFilter } from './departures.js';

const logger = createLogger({ name: 'network' });

const SCHEDULE_CHECK_MS = 24 * 3600 * 1000;
// After a failed download, wait this long before trying again: the refresh
// loop must not download ten megabytes every minute while the portal is down.
const SCHEDULE_RETRY_MS = 10 * 60 * 1000;
// Past this age, the real-time snapshot is not trusted any more: the
// departures fall back to the timetable alone.
const REALTIME_MAX_AGE_MS = 10 * 60 * 1000;

const ZIP_FILE = 'citea-gtfs.zip';
const META_FILE = 'citea-gtfs.json';

export class CiteaNetwork {
  /**
   * @param {object} [options]
   * @param {object} [options.client] the open data client (see citea.js),
   *   replaced in the tests
   * @param {string} [options.dataDir] where the timetable is kept
   * @param {() => number} [options.now] clock, in milliseconds
   */
  constructor({ client = citeaClient, dataDir = '/data', now = () => Date.now() } = {}) {
    this.client = client;
    this.dataDir = dataDir;
    this.now = now;
    this.schedule = null;
    this.scheduleQuery = null;
    this.scheduleLoadedAt = 0;
    this.scheduleSource = null;
    this.scheduleFailedAt = null;
    this.realtime = null;
    this.realtimeAt = 0;
    this.loadingSchedule = null;
    this.loadingRealtime = null;
    // Kept in memory only when /data cannot be written (development).
    this.memoryZip = null;
  }

  /** The stop areas the configuration resolved to. */
  get stops() {
    return this.schedule?.stops ?? [];
  }

  /**
   * Make sure the timetable of the configured stops is loaded and fresh.
   * @param {string} stopsQuery the `stops` config
   */
  async ensureSchedule(stopsQuery, { force = false } = {}) {
    const fresh =
      this.schedule &&
      this.scheduleQuery === stopsQuery &&
      this.now() - this.scheduleLoadedAt < SCHEDULE_CHECK_MS;
    if (fresh && !force) {
      return this.schedule;
    }
    // One load at a time: a poll and an action asking together share it.
    while (this.loadingSchedule) {
      await this.loadingSchedule.catch(() => {});
    }
    if (
      !force &&
      this.schedule &&
      this.scheduleQuery === stopsQuery &&
      this.now() - this.scheduleLoadedAt < SCHEDULE_CHECK_MS
    ) {
      return this.schedule;
    }
    this.loadingSchedule = this.loadSchedule(stopsQuery, force);
    try {
      return await this.loadingSchedule;
    } finally {
      this.loadingSchedule = null;
    }
  }

  async loadSchedule(stopsQuery, force) {
    let meta = await this.readMeta();
    let zip = null;
    const retryAllowed =
      this.scheduleFailedAt === null || this.now() - this.scheduleFailedAt >= SCHEDULE_RETRY_MS;
    const due = !meta || this.now() - meta.checkedAt >= SCHEDULE_CHECK_MS;
    if (force || (due && retryAllowed)) {
      try {
        const { url, updated } = await this.client.findStaticGtfs();
        const cached = await this.readZip();
        if (!cached || updated === null || updated !== meta?.updated) {
          logger.info('Downloading the Citéa timetable...');
          zip = await this.client.downloadStaticGtfs(url);
          await this.writeZip(zip);
        } else {
          zip = cached;
        }
        meta = { updated, checkedAt: this.now() };
        await this.writeData(META_FILE, JSON.stringify(meta));
        this.scheduleFailedAt = null;
      } catch (err) {
        this.scheduleFailedAt = this.now();
        logger.warn(`Timetable update failed: ${err.message}`);
      }
    }
    zip ??= await this.readZip();
    if (!zip) {
      throw new Error('The Citéa timetable could not be downloaded');
    }
    const schedule = await parseStaticGtfs(zip, stopsQuery);
    if (schedule.unknownStops.length > 0) {
      logger.warn(`Unknown stops: ${schedule.unknownStops.join(', ')}`);
    }
    logger.info(`Timetable loaded: ${schedule.stops.length} stop(s) followed`);
    this.schedule = schedule;
    this.scheduleQuery = stopsQuery;
    this.scheduleLoadedAt = this.now();
    this.scheduleSource = meta?.updated ?? null;
    return schedule;
  }

  /**
   * Read the real-time feeds, unless the last snapshot is younger than
   * `maxAgeMs`. Concurrent calls share one download.
   */
  async refreshRealtime({ maxAgeMs = 0 } = {}) {
    if (this.realtime && this.now() - this.realtimeAt < maxAgeMs) {
      return this.realtime;
    }
    this.loadingRealtime ??= (async () => {
      try {
        const raw = await this.client.fetchRealtime();
        this.realtime = indexRealtime(raw, Math.floor(this.now() / 1000));
        this.realtimeAt = this.now();
        return this.realtime;
      } finally {
        this.loadingRealtime = null;
      }
    })();
    return this.loadingRealtime;
  }

  /** The real-time snapshot, or null when missing or too old to be trusted. */
  get currentRealtime() {
    if (!this.realtime || this.now() - this.realtimeAt > REALTIME_MAX_AGE_MS) {
      return null;
    }
    return this.realtime;
  }

  /** Name of a line from its route id. */
  lineName(routeId) {
    return this.schedule?.routes[routeId]?.name ?? routeId;
  }

  /**
   * Next departures of a followed stop (canceled ones included).
   * @param {string} areaId
   * @param {{ lines?: string }} config
   * @param {{ limit?: number, lines?: string }} [options] `lines` overrides
   *   the config filter
   */
  departures(areaId, config, { limit = 10, lines } = {}) {
    if (!this.schedule) return [];
    return computeDepartures(this.schedule, this.currentRealtime, areaId, {
      nowSeconds: Math.floor(this.now() / 1000),
      lines: lineFilter(lines ?? config.lines),
      limit,
    });
  }

  async readMeta() {
    try {
      return JSON.parse(await readFile(join(this.dataDir, META_FILE), 'utf8'));
    } catch {
      return null;
    }
  }

  async readZip() {
    try {
      return await readFile(join(this.dataDir, ZIP_FILE));
    } catch {
      return this.memoryZip;
    }
  }

  async writeZip(zip) {
    if (await this.writeData(ZIP_FILE, zip)) {
      this.memoryZip = null;
    } else {
      this.memoryZip = zip;
    }
  }

  async writeData(name, content) {
    try {
      await mkdir(this.dataDir, { recursive: true });
      await writeFile(join(this.dataDir, name), content);
      return true;
    } catch (err) {
      logger.warn(`Cannot write ${name} in ${this.dataDir}: ${err.message}`);
      return false;
    }
  }
}
