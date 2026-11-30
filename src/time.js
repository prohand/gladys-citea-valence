// -----------------------------------------------------------------------------
// Time helpers. GTFS times are local to the network (Europe/Paris, from
// agency.txt) and relative to the service day: "25:10:00" is 1:10 the next
// morning, and a service day starts at "noon minus 12 hours" so the daylight
// saving changes land right. The container clock is UTC: every conversion
// goes through Intl, never through the local time of the process.
// -----------------------------------------------------------------------------

export const NETWORK_TIME_ZONE = 'Europe/Paris';

const partsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: NETWORK_TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

function localParts(epochMs) {
  const parts = {};
  for (const { type, value } of partsFormatter.formatToParts(new Date(epochMs))) {
    parts[type] = value;
  }
  return parts;
}

// Offset of the network time zone at an instant, in milliseconds.
function offsetAt(epochMs) {
  const p = localParts(epochMs);
  const asUtc = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
    Number(p.second),
  );
  return asUtc - Math.floor(epochMs / 1000) * 1000;
}

/** Local date of an instant, as a GTFS date `YYYYMMDD`. */
export function localDate(epochMs) {
  const p = localParts(epochMs);
  return `${p.year}${p.month}${p.day}`;
}

function dateToUtcMs(date) {
  return Date.UTC(Number(date.slice(0, 4)), Number(date.slice(4, 6)) - 1, Number(date.slice(6, 8)));
}

/** `YYYYMMDD` shifted by a number of days. */
export function addDays(date, days) {
  const shifted = new Date(dateToUtcMs(date) + days * 86_400_000);
  return shifted.toISOString().slice(0, 10).replaceAll('-', '');
}

/** Day of the week of a `YYYYMMDD` date: 0 = Sunday … 6 = Saturday. */
export function weekday(date) {
  return new Date(dateToUtcMs(date)).getUTCDay();
}

/**
 * Start of a GTFS service day, in epoch seconds: local noon minus 12 hours.
 */
export function serviceDayStart(date) {
  const noonUtc = dateToUtcMs(date) + 12 * 3_600_000;
  const noonLocal = noonUtc - offsetAt(noonUtc);
  return Math.round(noonLocal / 1000) - 12 * 3600;
}

/** GTFS time `H:MM:SS` (hours may exceed 24) → seconds, or NaN. */
export function parseGtfsTime(value) {
  const match = /^(\d{1,3}):(\d{2}):(\d{2})$/.exec(value ?? '');
  if (!match) {
    return Number.NaN;
  }
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

/** Local clock time `HH:MM` of an instant given in epoch seconds. */
export function formatClock(epochSeconds) {
  const p = localParts(epochSeconds * 1000);
  return `${p.hour}:${p.minute}`;
}
