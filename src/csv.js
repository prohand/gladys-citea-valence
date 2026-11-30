// -----------------------------------------------------------------------------
// CSV helpers for the GTFS text files (RFC 4180: comma separated, optional
// double quotes, "" escapes a quote). A GTFS row never spans several lines in
// practice, so rows are split on line breaks.
// -----------------------------------------------------------------------------

/**
 * Split one CSV line into its fields.
 * @param {string} line
 * @returns {string[]}
 */
export function parseLine(line) {
  if (!line.includes('"')) {
    return line.split(',');
  }
  const result = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        current += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      result.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current);
  return result;
}

function cleanLine(line) {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

function headerIndex(headerLine) {
  // Strip the UTF-8 byte order mark some exports start with.
  const header = parseLine(cleanLine(headerLine).replace(/^\uFEFF/, '')).map((name) => name.trim());
  return (row) => Object.fromEntries(header.map((name, i) => [name, (row[i] ?? '').trim()]));
}

/**
 * Parse a whole CSV text into objects keyed by the header names.
 * @param {string} text
 * @returns {Record<string, string>[]}
 */
export function parseCsv(text) {
  const lines = text.split('\n');
  if (lines.length === 0 || lines[0].trim() === '') {
    return [];
  }
  const toObject = headerIndex(lines[0]);
  const rows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const line = cleanLine(lines[i]);
    if (line.trim() !== '') {
      rows.push(toObject(parseLine(line)));
    }
  }
  return rows;
}

/**
 * Parse a CSV text arriving in chunks, without holding it whole in memory.
 * @param {AsyncIterable<string>} chunks
 * @param {(row: Record<string, string>) => void} onRow
 */
export async function parseCsvStream(chunks, onRow) {
  let toObject;
  let rest = '';
  const handle = (rawLine) => {
    const line = cleanLine(rawLine);
    if (toObject === undefined) {
      toObject = headerIndex(line);
    } else if (line.trim() !== '') {
      onRow(toObject(parseLine(line)));
    }
  };
  for await (const chunk of chunks) {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop();
    for (const line of lines) {
      handle(line);
    }
  }
  if (rest.trim() !== '') {
    handle(rest);
  }
}
