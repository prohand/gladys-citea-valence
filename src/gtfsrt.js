// -----------------------------------------------------------------------------
// GTFS-Realtime decoder.
//
// Citéa publishes its real-time data (trip updates, vehicle positions, service
// alerts) as GTFS-Realtime feeds: Protocol Buffers messages. Rather than
// shipping a protobuf runtime and the generated schema (the SDK is the only
// runtime dependency of the image), this module reads the wire format itself
// and keeps only the fields the integration uses. Unknown fields are skipped,
// so a richer feed never breaks the decoder.
//
// Reference: https://gtfs.org/realtime/reference/
// -----------------------------------------------------------------------------

const WIRE = { VARINT: 0, FIXED64: 1, BYTES: 2, FIXED32: 5 };

// Enum values of the GTFS-Realtime schema the integration acts on.
export const TRIP_SCHEDULE = { SCHEDULED: 0, ADDED: 1, UNSCHEDULED: 2, CANCELED: 3 };
export const STOP_SCHEDULE = { SCHEDULED: 0, SKIPPED: 1, NO_DATA: 2 };

const textDecoder = new TextDecoder();

/**
 * Iterate over the fields of one protobuf message.
 * Yields `[fieldNumber, value]`: a number for varint / fixed fields, a
 * Uint8Array (the raw bytes) for length-delimited ones.
 */
function* fields(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 0;
  const readVarint = () => {
    // Numbers stay exact up to 2^53: enough for every timestamp and id the
    // feeds carry. Past 7 bytes the value is read as a BigInt: a negative
    // int32 (an early bus) is written as 10 bytes of two's complement.
    let result = 0;
    let factor = 1;
    for (let length = 0; ; length += 1) {
      if (pos >= bytes.length) {
        throw new Error('GTFS-RT: truncated varint');
      }
      const byte = bytes[pos++];
      if (length === 7) {
        let big = BigInt(result) + BigInt(byte & 0x7f) * BigInt(factor);
        let shift = 56n;
        let current = byte;
        while (current & 0x80) {
          if (pos >= bytes.length) {
            throw new Error('GTFS-RT: truncated varint');
          }
          current = bytes[pos++];
          big += BigInt(current & 0x7f) << shift;
          shift += 7n;
        }
        return Number(BigInt.asIntN(64, big));
      }
      result += (byte & 0x7f) * factor;
      if ((byte & 0x80) === 0) {
        return result;
      }
      factor *= 128;
    }
  };
  while (pos < bytes.length) {
    const key = readVarint();
    const field = Math.floor(key / 8);
    const wire = key % 8;
    if (wire === WIRE.VARINT) {
      yield [field, readVarint()];
    } else if (wire === WIRE.BYTES) {
      const length = readVarint();
      if (pos + length > bytes.length) {
        throw new Error('GTFS-RT: truncated message');
      }
      yield [field, bytes.subarray(pos, pos + length)];
      pos += length;
    } else if (wire === WIRE.FIXED32) {
      if (pos + 4 > bytes.length) {
        throw new Error('GTFS-RT: truncated message');
      }
      yield [field, view.getFloat32(pos, true)];
      pos += 4;
    } else if (wire === WIRE.FIXED64) {
      if (pos + 8 > bytes.length) {
        throw new Error('GTFS-RT: truncated message');
      }
      yield [field, view.getFloat64(pos, true)];
      pos += 8;
    } else {
      throw new Error(`GTFS-RT: unsupported wire type ${wire}`);
    }
  }
}

const text = (bytes) => textDecoder.decode(bytes);

function decodeTripDescriptor(bytes) {
  const trip = { scheduleRelationship: TRIP_SCHEDULE.SCHEDULED };
  for (const [field, value] of fields(bytes)) {
    if (field === 1) trip.tripId = text(value);
    else if (field === 2) trip.startTime = text(value);
    else if (field === 3) trip.startDate = text(value);
    else if (field === 4) trip.scheduleRelationship = value;
    else if (field === 5) trip.routeId = text(value);
    else if (field === 6) trip.directionId = value;
  }
  return trip;
}

function decodeStopTimeEvent(bytes) {
  const event = {};
  for (const [field, value] of fields(bytes)) {
    if (field === 1) event.delay = value;
    else if (field === 2) event.time = value;
  }
  return event;
}

function decodeStopTimeUpdate(bytes) {
  const update = { scheduleRelationship: STOP_SCHEDULE.SCHEDULED };
  for (const [field, value] of fields(bytes)) {
    if (field === 1) update.stopSequence = value;
    else if (field === 2) update.arrival = decodeStopTimeEvent(value);
    else if (field === 3) update.departure = decodeStopTimeEvent(value);
    else if (field === 4) update.stopId = text(value);
    else if (field === 5) update.scheduleRelationship = value;
  }
  return update;
}

function decodeVehicleDescriptor(bytes) {
  const vehicle = {};
  for (const [field, value] of fields(bytes)) {
    if (field === 1) vehicle.id = text(value);
    else if (field === 2) vehicle.label = text(value);
  }
  return vehicle;
}

function decodeTripUpdate(bytes) {
  const tripUpdate = { stopTimeUpdates: [] };
  for (const [field, value] of fields(bytes)) {
    if (field === 1) tripUpdate.trip = decodeTripDescriptor(value);
    else if (field === 2) tripUpdate.stopTimeUpdates.push(decodeStopTimeUpdate(value));
    else if (field === 3) tripUpdate.vehicle = decodeVehicleDescriptor(value);
    else if (field === 4) tripUpdate.timestamp = value;
    else if (field === 5) tripUpdate.delay = value;
  }
  return tripUpdate;
}

function decodeVehiclePosition(bytes) {
  const position = {};
  for (const [field, value] of fields(bytes)) {
    if (field === 1) position.trip = decodeTripDescriptor(value);
    else if (field === 5) position.timestamp = value;
    else if (field === 7) position.stopId = text(value);
    else if (field === 8) position.vehicle = decodeVehicleDescriptor(value);
  }
  return position;
}

function decodeTranslatedString(bytes) {
  // { language: text }, '' for a translation without a language.
  const translations = {};
  for (const [field, value] of fields(bytes)) {
    if (field !== 1) continue;
    let translationText = '';
    let language = '';
    for (const [innerField, innerValue] of fields(value)) {
      if (innerField === 1) translationText = text(innerValue);
      else if (innerField === 2) language = text(innerValue);
    }
    translations[language] = translationText;
  }
  return translations;
}

function decodeAlert(bytes) {
  const alert = { activePeriods: [], informedEntities: [] };
  for (const [field, value] of fields(bytes)) {
    if (field === 1) {
      const period = {};
      for (const [innerField, innerValue] of fields(value)) {
        if (innerField === 1) period.start = innerValue;
        else if (innerField === 2) period.end = innerValue;
      }
      alert.activePeriods.push(period);
    } else if (field === 5) {
      const entity = {};
      for (const [innerField, innerValue] of fields(value)) {
        if (innerField === 1) entity.agencyId = text(innerValue);
        else if (innerField === 2) entity.routeId = text(innerValue);
        else if (innerField === 4) entity.trip = decodeTripDescriptor(innerValue);
        else if (innerField === 5) entity.stopId = text(innerValue);
      }
      alert.informedEntities.push(entity);
    } else if (field === 6) alert.cause = value;
    else if (field === 7) alert.effect = value;
    else if (field === 8) alert.url = decodeTranslatedString(value);
    else if (field === 10) alert.headerText = decodeTranslatedString(value);
    else if (field === 11) alert.descriptionText = decodeTranslatedString(value);
  }
  return alert;
}

/**
 * Decode a GTFS-Realtime FeedMessage.
 * @param {Uint8Array} bytes the raw body of a feed
 * @returns {{ timestamp: number|undefined, entities: object[] }} each entity
 *   carries its `id` and one of `tripUpdate`, `vehicle` or `alert`
 */
export function decodeFeed(bytes) {
  const feed = { timestamp: undefined, entities: [] };
  for (const [field, value] of fields(bytes)) {
    if (field === 1) {
      for (const [headerField, headerValue] of fields(value)) {
        if (headerField === 3) feed.timestamp = headerValue;
      }
    } else if (field === 2) {
      const entity = {};
      for (const [entityField, entityValue] of fields(value)) {
        if (entityField === 1) entity.id = text(entityValue);
        else if (entityField === 2) entity.isDeleted = entityValue === 1;
        else if (entityField === 3) entity.tripUpdate = decodeTripUpdate(entityValue);
        else if (entityField === 4) entity.vehicle = decodeVehiclePosition(entityValue);
        else if (entityField === 5) entity.alert = decodeAlert(entityValue);
      }
      if (!entity.isDeleted) {
        feed.entities.push(entity);
      }
    }
  }
  return feed;
}

/**
 * Pick the text of a translated string: the wanted language, then French
 * (the language of the network), then any.
 */
export function pickTranslation(translations, language = 'fr') {
  if (!translations) return '';
  return (
    translations[language] ??
    translations.fr ??
    translations[''] ??
    Object.values(translations)[0] ??
    ''
  );
}
