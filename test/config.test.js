import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig, DEFAULT_CONFIG } from '../src/config.js';

test('normalizeConfig returns the defaults when called with no argument', () => {
  assert.deepEqual(normalizeConfig(), DEFAULT_CONFIG);
});

test('normalizeConfig keeps user values over the defaults', () => {
  const config = normalizeConfig({
    stops: ' Pôle Bus, Gare ',
    lines: 'C1',
    approaching_minutes: 8,
  });
  assert.equal(config.stops, 'Pôle Bus, Gare');
  assert.equal(config.lines, 'C1');
  assert.equal(config.approaching_minutes, 8);
});

test('normalizeConfig coerces numeric strings coming from a form', () => {
  const config = normalizeConfig({ poll_frequency: '120', delay_minutes: '10' });
  assert.equal(config.poll_frequency, 120);
  assert.equal(config.delay_minutes, 10);
});

test('normalizeConfig keeps the numbers within the manifest bounds', () => {
  const config = normalizeConfig({ poll_frequency: 5, departures_count: 99, delay_minutes: 'abc' });
  assert.equal(config.poll_frequency, 30, 'the feed is not read more than twice a minute');
  assert.equal(config.departures_count, 10);
  assert.equal(config.delay_minutes, DEFAULT_CONFIG.delay_minutes);
});

test('normalizeConfig turns a missing or null text into an empty one', () => {
  const config = normalizeConfig({ stops: null });
  assert.equal(config.stops, '');
  assert.equal(config.lines, '');
});
