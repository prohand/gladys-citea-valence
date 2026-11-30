// -----------------------------------------------------------------------------
// Entry point of the Citéa Valence integration for Gladys Assistant.
//
// SDK wiring only: the handlers live in src/app.js (tested against the SDK's
// fake Gladys), the network logic in src/network.js.
//
// Environment variables provided by the Gladys supervisor to the container:
//   - GLADYS_HOST_API_URL         (host API URL)
//   - GLADYS_INTEGRATION_TOKEN    (integration-scoped JWT)
//   - GLADYS_INTEGRATION_SELECTOR (integration identifier)
// The SDK reads them automatically: `new GladysIntegration()` is enough.
// -----------------------------------------------------------------------------

import { GladysIntegration, logger } from '@gladysassistant/integration-sdk';
import { registerHandlers } from './src/app.js';
import { CiteaNetwork } from './src/network.js';

const gladys = new GladysIntegration();

// The timetable is kept under /data, the only writable volume of the
// container (CITEA_DATA_DIR overrides it for development outside Docker).
const network = new CiteaNetwork({ dataDir: process.env.CITEA_DATA_DIR || '/data' });

const { monitor } = registerHandlers(gladys, { network });

// --- Graceful shutdown -------------------------------------------------------
// The SDK disconnects cleanly and exits with code 0 when the supervisor stops
// the container (SIGTERM/SIGINT).
gladys.handleShutdown((signal) => {
  logger.info(`Received ${signal} -> graceful shutdown`);
  monitor.stop();
});

// --- Startup -----------------------------------------------------------------
logger.info('Starting the Citéa Valence integration...');
gladys.connect().catch((err) => {
  logger.error('Initial connection failed', err);
  process.exit(1);
});
