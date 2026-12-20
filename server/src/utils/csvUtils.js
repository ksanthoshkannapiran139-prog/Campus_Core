const FORMULA_PREFIXES = ['=', '+', '-', '@', '\t', '\r'];

function neutralizeFormula(value) {
  const str = value === null || value === undefined ? '' : String(value);
  if (str.length > 0 && FORMULA_PREFIXES.includes(str[0])) {
    return `'${str}`;
  }
  return str;
}

export function escapeCsvCell(value) {
  const safe = neutralizeFormula(value);
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function serializeCsv(headers, rows) {
  const headerLine = headers.map((header) => escapeCsvCell(header)).join(',');
  const dataLines = rows.map((row) =>
    headers.map((header) => escapeCsvCell(row[header])).join(',')
  );
  return [headerLine, ...dataLines].join('\r\n');
}

export function parseCsv(text) {
  if (typeof text !== 'string') {
    return { headers: [], rows: [] };
  }

  const input = text.replace(/^\uFEFF/, '');
  const records = [];
  let currentRow = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    const next = input[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField);
      records.push(currentRow);
      currentRow = [];
      currentField = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField);
      records.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (inQuotes) {
    throw new Error('Malformed CSV: unterminated quoted field');
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    records.push(currentRow);
  }

  const nonEmptyRecords = records.filter((row) =>
    row.some((cell) => cell.trim() !== '')
  );

  if (nonEmptyRecords.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = nonEmptyRecords[0].map((header) => header.trim());
  const rows = nonEmptyRecords.slice(1).map((values) => {
    const entry = {};
    headers.forEach((header, idx) => {
      entry[header] = (values[idx] ?? '').trim();
    });
    return entry;
  });

  return { headers, rows };
}
