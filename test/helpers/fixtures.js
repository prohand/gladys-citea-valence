// -----------------------------------------------------------------------------
// Test fixtures: a tiny Citéa network (static GTFS zipped in memory) and
// GTFS-Realtime feeds encoded on the fly. Tests never touch the network.
// -----------------------------------------------------------------------------

import { deflateRawSync } from 'node:zlib';

// ---------------------------------------------------------------- ZIP writer

/**
 * Build a ZIP archive. CRCs are left at 0: the reader does not check them.
 * @param {Record<string, string>} files name → content
 * @param {{ stored?: boolean }} [options]
 */
export function buildZip(files, { stored = false } = {}) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBytes = Buffer.from(name, 'utf8');
    const raw = Buffer.from(content, 'utf8');
    const data = stored ? raw : deflateRawSync(raw);
    const method = stored ? 0 : 8;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    locals.push(local, nameBytes, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBytes);

    offset += local.length + nameBytes.length + data.length;
  }
  const centralSize = centrals.reduce((sum, b) => sum + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

// ----------------------------------------------------------- protobuf writer

function varint(value) {
  let n = BigInt.asUintN(64, BigInt(value));
  const bytes = [];
  do {
    let byte = Number(n & 0x7fn);
    n >>= 7n;
    if (n > 0n) byte |= 0x80;
    bytes.push(byte);
  } while (n > 0n);
  return Buffer.from(bytes);
}

const tag = (field, wire) => varint(field * 8 + wire);
const vField = (field, value) =>
  value === undefined ? Buffer.alloc(0) : Buffer.concat([tag(field, 0), varint(value)]);
const bField = (field, bytes) =>
  bytes === undefined
    ? Buffer.alloc(0)
    : Buffer.concat([tag(field, 2), varint(bytes.length), bytes]);
const sField = (field, text) =>
  text === undefined ? Buffer.alloc(0) : bField(field, Buffer.from(text, 'utf8'));
const msg = (...parts) => Buffer.concat(parts);

const tripDescriptor = (trip) =>
  msg(
    sField(1, trip.tripId),
    sField(3, trip.startDate),
    vField(4, trip.scheduleRelationship),
    sField(5, trip.routeId),
    vField(6, trip.directionId),
  );

const stopTimeEvent = (event) =>
  event === undefined ? undefined : msg(vField(1, event.delay), vField(2, event.time));

const translated = (texts) =>
  texts === undefined
    ? undefined
    : msg(
        ...Object.entries(texts).map(([language, text]) =>
          bField(1, msg(sField(1, text), language ? sField(2, language) : Buffer.alloc(0))),
        ),
      );

function entity(e) {
  const parts = [sField(1, e.id)];
  if (e.tripUpdate) {
    const tu = e.tripUpdate;
    parts.push(
      bField(
        3,
        msg(
          bField(1, tripDescriptor(tu.trip)),
          ...(tu.stopTimeUpdates ?? []).map((u) =>
            bField(
              2,
              msg(
                vField(1, u.stopSequence),
                bField(2, stopTimeEvent(u.arrival)),
                bField(3, stopTimeEvent(u.departure)),
                sField(4, u.stopId),
                vField(5, u.scheduleRelationship),
              ),
            ),
          ),
          vField(5, tu.delay),
        ),
      ),
    );
  }
  if (e.vehicle) {
    parts.push(
      bField(
        4,
        msg(
          bField(1, tripDescriptor(e.vehicle.trip ?? {})),
          vField(5, e.vehicle.timestamp),
          sField(7, e.vehicle.stopId),
          bField(8, msg(sField(1, e.vehicle.id), sField(2, e.vehicle.id))),
        ),
      ),
    );
  }
  if (e.alert) {
    const a = e.alert;
    parts.push(
      bField(
        5,
        msg(
          ...(a.activePeriods ?? []).map((p) =>
            bField(1, msg(vField(1, p.start), vField(2, p.end))),
          ),
          ...(a.informedEntities ?? []).map((ie) =>
            bField(5, msg(sField(1, ie.agencyId), sField(2, ie.routeId), sField(5, ie.stopId))),
          ),
          vField(6, a.cause),
          vField(7, a.effect),
          bField(10, translated(a.headerText)),
          bField(11, translated(a.descriptionText)),
        ),
      ),
    );
  }
  return msg(...parts);
}

/** Encode a GTFS-Realtime FeedMessage. */
export function encodeFeed({ timestamp, entities = [] }) {
  return msg(
    bField(1, msg(sField(1, '2.0'), vField(2, 0), vField(3, timestamp))),
    ...entities.map((e) => bField(2, entity(e))),
  );
}

// --------------------------------------------------------- the test network

const csv = (rows) => `${rows.map((row) => row.join(',')).join('\r\n')}\r\n`;

// Tuesday 1 December 2026, 07:55 in Valence (UTC+1).
export const NOW_MS = Date.UTC(2026, 11, 1, 6, 55, 0);
export const NOW = NOW_MS / 1000;
// Start of the service day of 1 December 2026 (local midnight), in seconds.
export const DAY_START = Date.UTC(2026, 10, 30, 23, 0, 0) / 1000;
export const at = (hours, minutes) => DAY_START + hours * 3600 + minutes * 60;

export const GTFS_FILES = {
  'agency.txt': csv([
    ['agency_id', 'agency_name', 'agency_url', 'agency_timezone'],
    ['URB.Val', 'Valence Romans Mobilités', 'https://www.vrm.fr', 'Europe/Paris'],
  ]),
  // The BOM some exports start with.
  'stops.txt':
    '\uFEFF' +
    csv([
      [
        'stop_id',
        'stop_name',
        'stop_desc',
        'stop_lat',
        'stop_lon',
        'location_type',
        'parent_station',
      ],
      ['1:LPOLE', 'POLE BUS', '', '44.9300', '4.8900', '1', ''],
      ['0:POLE1', 'POLE BUS', '', '44.9300', '4.8900', '0', '1:LPOLE'],
      ['0:POLE2', 'POLE BUS', '', '44.9301', '4.8901', '0', '1:LPOLE'],
      // A second station of the same name, across the street: same stop.
      ['1:LPOLEB', 'POLE BUS', '', '44.9305', '4.8905', '1', ''],
      ['0:POLE3', 'POLE BUS', '', '44.9305', '4.8905', '0', '1:LPOLEB'],
      // Two Libération stops, one in Valence, one in Romans.
      ['1:LLIB', 'LIBERATION', '', '44.9462', '4.8466', '1', ''],
      ['0:LIB1', 'LIBERATION', '', '44.9462', '4.8466', '0', '1:LLIB'],
      ['1:LLIBR', 'LIBERATION', '', '45.0461', '5.0466', '1', ''],
      ['0:LIBR1', 'LIBERATION', '', '45.0461', '5.0466', '0', '1:LLIBR'],
      ['1:LGARE', 'GARE', '', '44.9280', '4.8950', '1', ''],
      ['0:GARE1', 'GARE', '', '44.9280', '4.8950', '0', '1:LGARE'],
      ['1:LHUGO', '"VICTOR HUGO"', '', '44.9320', '4.8920', '1', ''],
      ['0:HUGO1', 'VICTOR HUGO', '', '44.9320', '4.8920', '0', '1:LHUGO'],
    ]),
  'routes.txt': csv([
    ['route_id', 'agency_id', 'route_short_name', 'route_long_name', 'route_type', 'route_color'],
    ['C1', 'URB.Val', 'C1', 'C1', '3', '477EC0'],
    ['12', 'URB.Val', '12', '12', '3', 'E30613'],
  ]),
  'calendar.txt': csv([
    [
      'service_id',
      'monday',
      'tuesday',
      'wednesday',
      'thursday',
      'friday',
      'saturday',
      'sunday',
      'start_date',
      'end_date',
    ],
    ['semaine', '1', '1', '1', '1', '1', '0', '0', '20260101', '20271231'],
  ]),
  'calendar_dates.txt': csv([
    ['service_id', 'date', 'exception_type'],
    ['dimanche', '20261206', '1'],
    ['semaine', '20261225', '2'],
  ]),
  'trips.txt': csv([
    ['route_id', 'service_id', 'trip_id', 'trip_headsign', 'direction_id'],
    ['C1', 'semaine', 'T1', 'VALENCE VALENSOLLES', '0'],
    ['C1', 'semaine', 'T2', 'VALENCE VALENSOLLES', '0'],
    ['12', 'semaine', 'T3', 'POLE BUS', '1'],
    ['12', 'semaine', 'T4', 'GARE', '0'],
    ['C1', 'dimanche', 'T5', 'VALENCE VALENSOLLES', '0'],
    ['C1', 'semaine', 'T6', 'VALENCE VALENSOLLES', '0'],
    ['12', 'semaine', 'T7', 'GARE', '0'],
  ]),
  'stop_times.txt': csv([
    ['trip_id', 'arrival_time', 'departure_time', 'stop_id', 'stop_sequence', 'pickup_type'],
    ['T1', '08:00:00', '08:00:00', '0:POLE1', '1', ''],
    ['T1', '08:10:00', '08:10:00', '0:LIB1', '2', ''],
    ['T1', '08:20:00', '08:20:00', '0:GARE1', '3', ''],
    ['T2', '08:30:00', '08:30:00', '0:POLE2', '1', ''],
    ['T2', '08:45:00', '08:45:00', '0:GARE1', '2', ''],
    // T3 ends at Pôle Bus: nobody boards there.
    ['T3', '07:40:00', '07:40:00', '0:GARE1', '1', ''],
    ['T3', '07:58:00', '07:58:00', '0:POLE3', '2', ''],
    ['T4', '08:05:00', '08:05:00', '0:POLE3', '1', ''],
    ['T4', '08:15:00', '08:15:00', '0:GARE1', '2', ''],
    // Sunday only: not today.
    ['T5', '08:02:00', '08:02:00', '0:POLE1', '1', ''],
    ['T5', '08:12:00', '08:12:00', '0:GARE1', '2', ''],
    // A drop-off only stop, then a night bus after midnight (24:10).
    ['T6', '07:59:00', '07:59:00', '0:POLE1', '1', '1'],
    ['T6', '24:10:00', '24:10:00', '0:POLE2', '2', ''],
    ['T6', '24:20:00', '24:20:00', '0:GARE1', '3', ''],
    ['T7', '09:00:00', '09:00:00', '0:HUGO1', '1', ''],
    ['T7', '09:10:00', '09:10:00', '0:GARE1', '2', ''],
  ]),
};

export const buildGtfsZip = () => buildZip(GTFS_FILES);

/** The real-time feed of the scenario: T1 3 minutes late, T4 canceled. */
export function realtimeFeeds({ alerts = [], tripEntities } = {}) {
  return {
    tripUpdates: encodeFeed({
      timestamp: NOW - 20,
      entities: tripEntities ?? [
        {
          id: 'T1',
          tripUpdate: {
            trip: { tripId: 'T1', routeId: 'C1' },
            stopTimeUpdates: [
              { stopSequence: 1, stopId: '0:POLE1', departure: { time: at(8, 3) } },
              { stopSequence: 2, stopId: '0:LIB1', departure: { time: at(8, 12) } },
              { stopSequence: 3, stopId: '0:GARE1', arrival: { time: at(8, 22) } },
            ],
          },
        },
        {
          id: 'T4',
          tripUpdate: { trip: { tripId: 'T4', routeId: '12', scheduleRelationship: 3 } },
        },
      ],
    }),
    vehicles: encodeFeed({
      timestamp: NOW - 20,
      entities: [
        { id: 'V1', vehicle: { id: '101', trip: { tripId: 'T1', routeId: 'C1' }, timestamp: NOW } },
        { id: 'V2', vehicle: { id: '102', trip: { tripId: 'T3', routeId: '12' }, timestamp: NOW } },
      ],
    }),
    alerts: encodeFeed({ timestamp: NOW - 20, entities: alerts }),
  };
}

export const ALERT_C1 = {
  id: 'A1',
  alert: {
    activePeriods: [{ start: NOW - 3600, end: NOW + 3600 }],
    informedEntities: [{ routeId: 'C1' }, { routeId: '12' }],
    headerText: { fr: 'Travaux avenue Victor Hugo' },
    descriptionText: { fr: 'Arrêt Victor Hugo non desservi.' },
  },
};

/**
 * A fake open data client, counting its calls.
 * @param {object} [options]
 */
export function fakeClient({ zip = buildGtfsZip(), updated = 'v1', feeds = realtimeFeeds() } = {}) {
  const client = {
    calls: { find: 0, download: 0, realtime: 0 },
    zip,
    updated,
    feeds,
    failFind: false,
    failDownload: false,
    failRealtime: false,
    async findStaticGtfs() {
      client.calls.find += 1;
      if (client.failFind) throw new Error('portal down');
      return { url: 'https://example.invalid/gtfs.zip', updated: client.updated };
    },
    async downloadStaticGtfs() {
      client.calls.download += 1;
      if (client.failDownload) throw new Error('download failed');
      return client.zip;
    },
    async fetchRealtime() {
      client.calls.realtime += 1;
      if (client.failRealtime) throw new Error('feed down');
      return client.feeds;
    },
  };
  return client;
}
