// -----------------------------------------------------------------------------
// The refresh loop: once per refresh interval (`poll_frequency` config), read
// the network, publish the states of every device, fire the scene triggers
// and nudge the dashboard widgets.
//
// It replaces the Gladys polling (`onPoll`, one call per device): the three
// feeds are read ONCE per interval whatever the number of followed stops, and
// the scene triggers fire even for stops whose device was not added.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { buildStates } from './devices/index.js';
import { stopDevice } from './devices/stop.js';
import { createEventDetector } from './events.js';
import { refreshWidgets } from './widgets.js';

const logger = createLogger({ name: 'monitor' });

// Re-send an unchanged value every 30 minutes, so it stays recently dated.
const HEARTBEAT_MS = 30 * 60 * 1000;
// Departures handed to the trigger detector, per stop.
const DETECTED_DEPARTURES = 20;

const FAILURE_MESSAGE = {
  en: 'Citéa real-time data unreachable, see the integration logs.',
  fr: "Données temps réel Citéa injoignables, consultez les logs de l'intégration.",
  de: 'Citéa-Echtzeitdaten nicht erreichbar, siehe Protokolle der Integration.',
  es: 'Datos en tiempo real de Citéa inaccesibles, consulte los registros de la integración.',
};

/**
 * @param {object} options
 * @param {object} options.gladys the SDK client
 * @param {import('./network.js').CiteaNetwork} options.network
 * @param {() => object} options.getConfig the current normalized config
 * @param {() => Promise<void>} [options.onScheduleLoaded] called when a new
 *   timetable is loaded (other stops: the devices to publish change)
 */
export function createMonitor({ gladys, network, getConfig, onScheduleLoaded }) {
  const detect = createEventDetector();
  let timer = null;
  // Bumped by every start/stop: a loop of an older generation ends itself,
  // so two quick restarts never leave two loops running.
  let generation = 0;
  let lastStatus = null;
  let lastSchedule = null;

  async function setStatus(connected) {
    if (lastStatus === connected) return;
    lastStatus = connected;
    await gladys
      .setConnectionStatus(connected, connected ? undefined : FAILURE_MESSAGE)
      .catch((err) => logger.warn(`Connection status not published: ${err.message}`));
  }

  /** Publish the states of every device from the data in memory. */
  async function publishStates(config) {
    await gladys.publishChangedStates(buildStates(gladys, { network, config }), {
      heartbeat: HEARTBEAT_MS,
    });
  }

  async function fireEvents(config) {
    const stops = network.stops.map((area) => ({
      device: stopDevice.deviceExternalId(gladys, area),
      name: area.name,
      departures: network.departures(area.id, config, { limit: DETECTED_DEPARTURES }),
    }));
    const realtime = network.currentRealtime;
    const events = detect({
      stops,
      alerts: realtime?.alertsAvailable ? realtime.alerts : null,
      lineName: (routeId) => network.lineName(routeId),
      config,
      nowSeconds: Math.floor(network.now() / 1000),
    });
    for (const { key, data } of events) {
      try {
        await gladys.publishSceneEvent(key, data);
      } catch (err) {
        logger.warn(`Scene event ${key} refused: ${err.message}`);
      }
    }
    return events;
  }

  /**
   * One refresh: timetable (when due), real-time feeds, states, scene
   * triggers, widgets. Resolves the fired events.
   */
  async function runCycle() {
    const config = getConfig();
    try {
      const schedule = await network.ensureSchedule(config.stops);
      if (schedule !== lastSchedule) {
        lastSchedule = schedule;
        await onScheduleLoaded?.().catch((err) => logger.error('Device publication failed', err));
      }
      await network.refreshRealtime();
    } catch (err) {
      logger.error('Citéa refresh failed', err);
      await setStatus(false);
      // The timetable alone still gives the departures.
      if (network.schedule) {
        await publishStates(config).catch((e) => logger.error('State publication failed', e));
      }
      return [];
    }
    await setStatus(true);
    await publishStates(config).catch((err) => logger.error('State publication failed', err));
    const events = await fireEvents(config);
    refreshWidgets(gladys);
    return events;
  }

  function scheduleNext(loop) {
    if (loop !== generation) return;
    timer = setTimeout(async () => {
      if (loop !== generation) return;
      await runCycle();
      scheduleNext(loop);
    }, getConfig().poll_frequency * 1000);
  }

  return {
    runCycle,
    publishStates: () => publishStates(getConfig()),

    /** Start the loop: one refresh now, then one per refresh interval. */
    async start() {
      this.stop();
      const loop = generation;
      await runCycle();
      scheduleNext(loop);
    },

    stop() {
      generation += 1;
      clearTimeout(timer);
      timer = null;
    },

    /** The config changed: restart, so a new interval applies at once. */
    async restart() {
      lastStatus = null;
      await this.start();
    },
  };
}
