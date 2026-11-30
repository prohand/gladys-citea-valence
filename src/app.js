// -----------------------------------------------------------------------------
// SDK wiring: every handler of the integration, registered on a Gladys client.
//
// Kept apart from index.js so the tests run the whole integration against the
// SDK's fake Gladys (`createFakeGladys()`), with a fake network client.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { normalizeConfig } from './config.js';
import { buildDiscoveredDevices } from './devices/index.js';
import { ACTIONS } from './actions.js';
import { SCENE_ACTIONS } from './scenes.js';
import { WIDGETS } from './widgets.js';
import { createMonitor } from './monitor.js';

const logger = createLogger({ name: 'app' });

/**
 * Register the handlers. Call before `gladys.connect()`.
 * @param {object} gladys the SDK client (or the fake one)
 * @param {{ network: import('./network.js').CiteaNetwork }} options
 * @returns {{ monitor: object, getConfig: () => object }}
 */
export function registerHandlers(gladys, { network }) {
  // Current configuration (hot-reloaded via onConfigUpdated).
  let config = normalizeConfig();
  const getConfig = () => config;
  async function publishDevices() {
    await gladys.publishDiscoveredDevices(buildDiscoveredDevices(gladys, { network, config }));
  }

  // A new timetable may follow other stops: publish their devices.
  const monitor = createMonitor({ gladys, network, getConfig, onScheduleLoaded: publishDevices });

  // --- Discovery: Gladys asks for the list of devices ------------------------
  gladys.onScanRequest(async () => {
    logger.info('onScanRequest -> publishing the followed stops');
    try {
      await network.ensureSchedule(config.stops);
    } catch (err) {
      // Without the timetable, the network device is still published.
      logger.error('Timetable unavailable for the discovery', err);
    }
    await publishDevices();
  });

  // --- A device was added: send its values now, not at the next refresh ------
  gladys.onDeviceCreated(async () => {
    await monitor.publishStates();
  });

  // --- Manifest actions: buttons in the Configuration screen -----------------
  for (const [key, handler] of Object.entries(ACTIONS)) {
    gladys.onAction(key, (fields) => handler(gladys, { fields, config, network }));
  }

  // --- Scene actions ---------------------------------------------------------
  for (const [key, handler] of Object.entries(SCENE_ACTIONS)) {
    gladys.onSceneAction(key, (fields) => handler(gladys, { fields, config, network }));
  }

  // --- Dashboard widgets -----------------------------------------------------
  for (const [key, widget] of Object.entries(WIDGETS)) {
    gladys.onWidgetGet(key, (request) => widget.get(gladys, { ...request, config, network }));
    gladys.onWidgetAction(key, (actionKey, params, { settings } = {}) =>
      widget.action(gladys, {
        actionKey,
        params,
        settings,
        config,
        network,
        onRefreshed: () => monitor.publishStates(),
      }),
    );
  }

  // --- Configuration updated by the user -------------------------------------
  gladys.onConfigUpdated(async (newConfig) => {
    logger.info('onConfigUpdated -> new configuration received');
    config = normalizeConfig(newConfig);
    // New stops: load their timetable (the monitor then publishes their
    // devices) and refresh at the new interval.
    await monitor.restart();
  });

  // --- Connection lifecycle --------------------------------------------------
  gladys.on('connected', async () => {
    try {
      config = normalizeConfig(await gladys.getConfig());
      // Publish the devices known so far (at least the network one), then the
      // first refresh loads the timetable and re-publishes them.
      await publishDevices();
      await monitor.start();
    } catch (err) {
      logger.error('Post-connection initialization failed', err);
      await gladys
        .setConnectionStatus(false, {
          en: 'Initialization failed, check the integration logs.',
          fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
          de: 'Initialisierung fehlgeschlagen, prüfen Sie die Protokolle der Integration.',
          es: 'La inicialización falló, consulte los registros de la integración.',
        })
        .catch(() => {});
    }
  });

  gladys.on('disconnected', () => {
    monitor.stop();
  });

  return { monitor, getConfig };
}
