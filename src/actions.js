// -----------------------------------------------------------------------------
// Manifest actions: the buttons of the Configuration screen.
//
//   - test_connection : download the real-time feeds and tell what they hold,
//     and which configured stops were found;
//   - search_stops    : find the exact name (or id) of a stop to type in the
//     `stops` field.
//
// The resolved message (multi-language object) is shown under the button; a
// thrown error is shown too.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { searchStops } from './gtfs.js';

const logger = createLogger({ name: 'actions' });

const SEARCH_LIMIT = 8;

export const ACTIONS = {
  async test_connection(gladys, { config, network }) {
    logger.info('Action test_connection');
    await network.ensureSchedule(config.stops);
    const realtime = await network.refreshRealtime();
    const trips = realtime.trips.size;
    const vehicles = realtime.vehicleCount ?? '?';
    const found = network.stops.map((area) => area.name).join(', ') || '—';
    const unknown = network.schedule.unknownStops;
    const missing =
      unknown.length > 0
        ? {
            en: ` Stops not found: ${unknown.join(', ')}.`,
            fr: ` Arrêts introuvables : ${unknown.join(', ')}.`,
            de: ` Nicht gefundene Haltestellen: ${unknown.join(', ')}.`,
            es: ` Paradas no encontradas: ${unknown.join(', ')}.`,
          }
        : { en: '', fr: '', de: '', es: '' };
    return {
      en: `Citéa reached: ${trips} trips in real time, ${vehicles} buses running. Followed stops: ${found}.${missing.en}`,
      fr: `Citéa joint : ${trips} courses en temps réel, ${vehicles} bus en circulation. Arrêts suivis : ${found}.${missing.fr}`,
      de: `Citéa erreicht: ${trips} Fahrten in Echtzeit, ${vehicles} Busse unterwegs. Verfolgte Haltestellen: ${found}.${missing.de}`,
      es: `Citéa conectado: ${trips} viajes en tiempo real, ${vehicles} autobuses en circulación. Paradas seguidas: ${found}.${missing.es}`,
    };
  },

  async search_stops(gladys, { fields, config, network }) {
    const query = String(fields.query ?? '').trim();
    logger.info(`Action search_stops <- "${query}"`);
    await network.ensureSchedule(config.stops);
    const matches = searchStops(network.schedule.areas, query, SEARCH_LIMIT);
    if (matches.length === 0) {
      return {
        en: `No stop matches "${query}".`,
        fr: `Aucun arrêt ne correspond à « ${query} ».`,
        de: `Keine Haltestelle passt zu „${query}“.`,
        es: `Ninguna parada coincide con «${query}».`,
      };
    }
    // Two stops of the same name are told apart by their id.
    const list = matches
      .map((area) => {
        const twins = matches.filter((other) => other.name === area.name).length > 1;
        return twins ? `${area.name} (${area.id})` : area.name;
      })
      .join(', ');
    return {
      en: `Stops found: ${list}. Copy a name (or an id) into the "Stops" field.`,
      fr: `Arrêts trouvés : ${list}. Copiez un nom (ou un identifiant) dans le champ « Arrêts ».`,
      de: `Gefundene Haltestellen: ${list}. Kopieren Sie einen Namen (oder eine ID) in das Feld „Haltestellen“.`,
      es: `Paradas encontradas: ${list}. Copie un nombre (o un identificador) en el campo «Paradas».`,
    };
  },
};
