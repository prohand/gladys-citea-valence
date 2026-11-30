import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { NEXT_DEPARTURES_WIDGET, WIDGETS, WIDGET_ACTIONS, refreshWidgets } from '../src/widgets.js';
import { stopDevice } from '../src/devices/stop.js';
import { normalizeConfig } from '../src/config.js';
import { ALERT_C1, fakeClient, realtimeFeeds } from './helpers/fixtures.js';
import { loadedNetwork } from './helpers/network.js';

const gladys = createFakeGladys();
const config = normalizeConfig({ stops: 'Pôle Bus, Victor Hugo' });
const widget = WIDGETS[NEXT_DEPARTURES_WIDGET];

const getContent = (network, settings = {}) =>
  widget.get(gladys, { settings, language: 'fr', units: 'metric', config, network });

test('the departure board is rendered exactly as sent', async (t) => {
  const client = fakeClient({ feeds: realtimeFeeds({ alerts: [ALERT_C1] }) });
  const { network } = await loadedNetwork(t, { client });
  const content = await getContent(network);
  assert.deepEqual(validateWidgetContent(content), []);
  const [heading, tile, list, status] = content.components;
  assert.equal(heading.text, 'Pole Bus', 'the first followed stop by default');
  assert.equal(tile.value, 8);
  assert.deepEqual(
    list.items.map((item) => [item.title, item.badge.text.fr ?? item.badge.text, item.badge.color]),
    [
      ['C1 → Valence Valensolles', '8 min', 'success'],
      ['12 → Gare', 'Supprimé', 'danger'],
      ['C1 → Valence Valensolles', '35 min', 'neutral'],
    ],
  );
  assert.equal(list.items[0].subtitle.fr, '08:03 (+3 min) · temps réel');
  assert.equal(list.items[2].subtitle.fr, '08:30 · théorique');
  assert.equal(status.items[0].value, 1, 'one disruption');
});

test('the stop chosen in the widget settings is shown', async (t) => {
  const { network } = await loadedNetwork(t);
  const hugo = stopDevice.deviceExternalId(gladys, network.stops[1]);
  const content = await getContent(network, { stop: hugo });
  assert.deepEqual(validateWidgetContent(content), []);
  assert.equal(content.components[0].text, 'Victor Hugo');
});

test('a board without departures nor real time is valid too', async (t) => {
  const { network, time } = await loadedNetwork(t);
  time.value += 4 * 86_400_000;
  const content = await getContent(network);
  assert.deepEqual(validateWidgetContent(content), []);
  assert.ok(content.components.some((c) => c.type === 'text' && c.variant === 'caption'));
  const status = content.components.find((c) => c.type === 'status');
  assert.equal(status.items.at(-1).color, 'danger', 'real time unavailable');
});

test('without a followed stop the widget explains what to do', async (t) => {
  const { network } = await loadedNetwork(t, { stops: '' });
  const content = await getContent(network);
  assert.deepEqual(validateWidgetContent(content), []);
  assert.match(content.components[0].text.fr, /Aucun arrêt suivi/);
});

test('the refresh button reads the real-time feeds again', async (t) => {
  const client = fakeClient();
  const { network } = await loadedNetwork(t, { client });
  const content = await getContent(network);
  const buttons = content.components.filter((c) => c.type === 'button');
  assert.deepEqual(
    buttons.map((b) => b.action.key),
    [WIDGET_ACTIONS.REFRESH],
  );
  let republished = 0;
  const toast = await widget.action(gladys, {
    actionKey: WIDGET_ACTIONS.REFRESH,
    params: {},
    network,
    onRefreshed: async () => {
      republished += 1;
    },
  });
  assert.equal(client.calls.realtime, 2);
  assert.equal(republished, 1);
  assert.ok(toast.fr.length <= 200);
  await assert.rejects(widget.action(gladys, { actionKey: 'nope', network }), /Unknown/);
});

test('refreshWidgets nudges every widget', () => {
  const fresh = createFakeGladys();
  refreshWidgets(fresh);
  assert.deepEqual(fresh.fake.widgetRefreshes, Object.keys(WIDGETS));
});
