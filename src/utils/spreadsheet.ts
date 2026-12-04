const FORMULA_PREFIXES = ['=', '+', '-', '@', '\t', '\r'];

/**
 * Neutralizes CSV/Excel formula injection (DDE / spreadsheet macro execution)
 * by prefixing dangerous leading characters with a single quote.
 */
export function sanitizeSpreadsheetCell(value: unknown): unknown {
  if (typeof value !== 'string' || value.length === 0) {
    return value;
  }
  if (FORMULA_PREFIXES.some((prefix) => value.startsWith(prefix))) {
    return `'${value}`;
  }
  return value;
}

export function sanitizeSpreadsheetRow(
  row: Record<string, unknown>
): Record<string, unknown> {
  const sanitized: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    sanitized[k] = sanitizeSpreadsheetCell(v);
  }
  return sanitized;
}
