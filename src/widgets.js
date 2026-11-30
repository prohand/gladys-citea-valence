// -----------------------------------------------------------------------------
// Dashboard widgets (SDK v0.14+, Gladys 5.1+).
//
// `next_departures`: the departure board of a followed stop — the next buses
// with their line, destination, time and delay, the disruptions in progress,
// and a button to refresh the real-time data.
//
// Each entry of WIDGETS is keyed by the widget `key` of the manifest and
// exposes:
//   - get(gladys, { settings, language, units, config, network }): the
//     content, registered by index.js with `gladys.onWidgetGet(key, ...)`;
//   - action(gladys, { actionKey, params, settings, config, network }): a
//     tapped `button`, registered with `gladys.onWidgetAction`.
// -----------------------------------------------------------------------------

import { createLogger, WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { describe, upcoming } from './departures.js';
import { stopDevice } from './devices/stop.js';
import { formatClock } from './time.js';

const logger = createLogger({ name: 'widgets' });

// Widget key, as declared in the manifest `widgets` field.
export const NEXT_DEPARTURES_WIDGET = 'next_departures';

// Keys of the `button` actions the content declares.
export const WIDGET_ACTIONS = { REFRESH: 'refresh' };

const LIST_SIZE = 8;

const t = (en, fr, de, es) => ({ en, fr, de, es });

function badge(departure, config) {
  if (departure.canceled) {
    return {
      text: t('Canceled', 'Supprimé', 'Entfällt', 'Cancelado'),
      color: WIDGET_COLORS.DANGER,
    };
  }
  let color = WIDGET_COLORS.NEUTRAL;
  if (departure.realtime) {
    color =
      departure.delayMinutes >= config.delay_minutes
        ? WIDGET_COLORS.WARNING
        : WIDGET_COLORS.SUCCESS;
  }
  return { text: `${departure.minutes} min`, color };
}

function subtitle(departure) {
  const time = formatClock(departure.expected);
  if (!departure.realtime) {
    return t(
      `${time} · timetable`,
      `${time} · théorique`,
      `${time} · Fahrplan`,
      `${time} · horario`,
    );
  }
  const delay = departure.delayMinutes;
  if (delay !== null && delay > 0) {
    const late = `${time} (+${delay} min)`;
    return t(
      `${late} · real time`,
      `${late} · temps réel`,
      `${late} · Echtzeit`,
      `${late} · tiempo real`,
    );
  }
  return t(
    `${time} · real time`,
    `${time} · temps réel`,
    `${time} · Echtzeit`,
    `${time} · tiempo real`,
  );
}

function emptyContent(message) {
  return { ttl_seconds: 60, components: [{ type: 'text', variant: 'body', text: message }] };
}

export const WIDGETS = {
  [NEXT_DEPARTURES_WIDGET]: {
    async get(gladys, { settings = {}, config, network }) {
      logger.debug(`onWidgetGet <- ${NEXT_DEPARTURES_WIDGET}`);
      const area = settings.stop
        ? stopDevice.findStop(gladys, network, settings.stop)
        : network.stops[0];
      if (!area) {
        return emptyContent(
          t(
            'No stop followed yet: enter one in the configuration of the Citéa Valence integration.',
            "Aucun arrêt suivi : renseignez-en un dans la configuration de l'intégration Citéa Valence.",
            'Noch keine Haltestelle: Tragen Sie eine in der Konfiguration der Integration Citéa Valence ein.',
            'Ninguna parada seguida: indique una en la configuración de la integración Citéa Valence.',
          ),
        );
      }
      const departures = network.departures(area.id, config, { limit: LIST_SIZE });
      const next = upcoming(departures)[0];
      const realtime = network.currentRealtime;

      const components = [
        { type: 'text', variant: 'heading', text: area.name },
        next
          ? {
              type: 'value',
              label: t('Next bus', 'Prochain bus', 'Nächster Bus', 'Próximo bus'),
              icon: 'clock',
              value: next.minutes,
              unit: 'min',
              color: WIDGET_COLORS.PRIMARY,
            }
          : {
              type: 'value',
              label: t('Next bus', 'Prochain bus', 'Nächster Bus', 'Próximo bus'),
              icon: 'clock',
              value: '—',
            },
      ];
      if (departures.length > 0) {
        components.push({
          type: 'card-list',
          display: 'list',
          items: departures.map((departure) => ({
            title: describe(departure).slice(0, 60),
            subtitle: subtitle(departure),
            badge: badge(departure, config),
          })),
        });
      } else {
        components.push({
          type: 'text',
          variant: 'caption',
          text: t(
            'No departure in the next hours.',
            'Aucun départ dans les prochaines heures.',
            'Keine Abfahrt in den nächsten Stunden.',
            'Ninguna salida en las próximas horas.',
          ),
        });
      }
      const status = [];
      if (realtime?.alertsAvailable) {
        status.push({
          label: t('Disruptions', 'Perturbations', 'Störungen', 'Incidencias'),
          icon: 'alert-triangle',
          value: realtime.alerts.length,
          color: realtime.alerts.length > 0 ? WIDGET_COLORS.WARNING : WIDGET_COLORS.SUCCESS,
        });
      }
      status.push(
        realtime?.timestamp
          ? {
              label: t('Real time', 'Temps réel', 'Echtzeit', 'Tiempo real'),
              icon: 'radio',
              value: formatClock(realtime.timestamp),
              color: WIDGET_COLORS.SUCCESS,
            }
          : {
              label: t('Real time', 'Temps réel', 'Echtzeit', 'Tiempo real'),
              icon: 'radio',
              value: t('Unavailable', 'Indisponible', 'Nicht verfügbar', 'No disponible'),
              color: WIDGET_COLORS.DANGER,
            },
      );
      components.push({ type: 'status', items: status });
      components.push({
        type: 'button',
        label: t('Refresh', 'Actualiser', 'Aktualisieren', 'Actualizar'),
        icon: 'refresh-cw',
        style: 'secondary',
        action: { key: WIDGET_ACTIONS.REFRESH },
      });
      return { ttl_seconds: 60, components };
    },

    // After a successful action the core drops the cached content and every
    // open dashboard refetches it: no nudge needed.
    async action(gladys, { actionKey, network, onRefreshed }) {
      logger.info(`onWidgetAction <- ${NEXT_DEPARTURES_WIDGET}.${actionKey}`);
      if (actionKey !== WIDGET_ACTIONS.REFRESH) {
        // Throwing acks the action as failed: the message reaches the user.
        throw new Error(`Unknown widget action: ${actionKey}`);
      }
      await network.refreshRealtime();
      await onRefreshed?.();
      return t(
        'Departures refreshed',
        'Départs actualisés',
        'Abfahrten aktualisiert',
        'Salidas actualizadas',
      );
    },
  },
};

/**
 * Freshness nudge: ask the core to re-pull every widget NOW instead of
 * waiting for the content TTL (rate-limited 1 per 10 s per widget, dropped
 * silently while disconnected).
 */
export function refreshWidgets(gladys) {
  for (const key of Object.keys(WIDGETS)) {
    gladys.requestWidgetRefresh(key);
  }
}
