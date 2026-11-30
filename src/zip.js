// -----------------------------------------------------------------------------
// Minimal ZIP reader.
//
// The static GTFS of Citéa is a ZIP archive. Node has no ZIP API but ships
// zlib: this module reads the central directory and inflates only the files
// the integration needs, without any dependency. ZIP64, encryption and
// multi-disk archives are not supported (a GTFS never uses them).
// -----------------------------------------------------------------------------

import { createInflateRaw, inflateRawSync } from 'node:zlib';
import { Readable } from 'node:stream';

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const METHOD = { STORED: 0, DEFLATE: 8 };

/**
 * List the entries of a ZIP archive.
 * @param {Buffer} buffer the whole archive
 * @returns {Map<string, { method: number, compressedSize: number, offset: number }>}
 */
export function listEntries(buffer) {
  // The End Of Central Directory record sits at the end, followed by a
  // comment of at most 65535 bytes.
  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 65535); i -= 1) {
    if (buffer.readUInt32LE(i) === EOCD_SIGNATURE) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) {
    throw new Error('Not a ZIP archive');
  }
  const count = buffer.readUInt16LE(eocd + 10);
  let pos = buffer.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let i = 0; i < count; i += 1) {
    if (buffer.readUInt32LE(pos) !== CENTRAL_SIGNATURE) {
      throw new Error('Corrupted ZIP central directory');
    }
    const method = buffer.readUInt16LE(pos + 10);
    const compressedSize = buffer.readUInt32LE(pos + 20);
    const nameLength = buffer.readUInt16LE(pos + 28);
    const extraLength = buffer.readUInt16LE(pos + 30);
    const commentLength = buffer.readUInt16LE(pos + 32);
    const localOffset = buffer.readUInt32LE(pos + 42);
    const name = buffer.toString('utf8', pos + 46, pos + 46 + nameLength);
    // Files may sit in a folder of the archive: key them by base name.
    const baseName = name.split('/').pop();
    if (baseName && !entries.has(baseName)) {
      entries.set(baseName, { method, compressedSize, offset: localOffset });
    }
    pos += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function compressedData(buffer, entry) {
  if (buffer.readUInt32LE(entry.offset) !== LOCAL_SIGNATURE) {
    throw new Error('Corrupted ZIP entry');
  }
  const nameLength = buffer.readUInt16LE(entry.offset + 26);
  const extraLength = buffer.readUInt16LE(entry.offset + 28);
  const start = entry.offset + 30 + nameLength + extraLength;
  return buffer.subarray(start, start + entry.compressedSize);
}

function checkMethod(name, entry) {
  if (entry.method !== METHOD.STORED && entry.method !== METHOD.DEFLATE) {
    throw new Error(`Unsupported ZIP compression for ${name}`);
  }
}

/**
 * Read one file of the archive, as a UTF-8 string ('' when absent).
 */
export function readText(buffer, entries, name) {
  const entry = entries.get(name);
  if (!entry) {
    return '';
  }
  checkMethod(name, entry);
  const data = compressedData(buffer, entry);
  const raw = entry.method === METHOD.STORED ? data : inflateRawSync(data);
  return raw.toString('utf8');
}

/**
 * Stream one file of the archive, as UTF-8 text chunks: for the big files
 * (stop_times.txt is tens of megabytes) that must not be inflated at once.
 * @returns {AsyncIterable<string>}
 */
export function streamText(buffer, entries, name) {
  const entry = entries.get(name);
  if (!entry) {
    return Readable.from([]);
  }
  checkMethod(name, entry);
  const data = compressedData(buffer, entry);
  if (entry.method === METHOD.STORED) {
    return Readable.from([data.toString('utf8')]);
  }
  const inflate = createInflateRaw();
  inflate.setEncoding('utf8');
  inflate.end(data);
  return inflate;
}
