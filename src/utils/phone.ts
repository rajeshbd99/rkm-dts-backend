import { ValidationError } from '../errors/AppError';

export interface NormalizedBdPhone {
  e164: string; // +8801XXXXXXXXX
  local: string; // 01XXXXXXXXX
}

/**
 * Normalizes Bangladeshi mobile numbers from:
 * - 01XXXXXXXXX (11 digits)
 * - 8801XXXXXXXXX (13 digits)
 * - +8801XXXXXXXXX (14 chars)
 * Valid BD mobile prefixes: 013 - 019.
 */
export function normalizeBdPhone(raw: string): NormalizedBdPhone {
  const cleaned = raw.replace(/[\s\-()]/g, '').trim();

  let local: string;
  if (/^\+8801[3-9]\d{8}$/.test(cleaned)) {
    local = `0${cleaned.slice(4)}`;
  } else if (/^8801[3-9]\d{8}$/.test(cleaned)) {
    local = `0${cleaned.slice(3)}`;
  } else if (/^01[3-9]\d{8}$/.test(cleaned)) {
    local = cleaned;
  } else {
    throw new ValidationError(
      `Invalid Bangladeshi phone number: "${raw}". Expected 01XXXXXXXXX, +8801XXXXXXXXX, or 8801XXXXXXXXX.`
    );
  }

  return {
    e164: `+88${local}`,
    local,
  };
}

export function tryNormalizeBdPhone(raw?: string | null): NormalizedBdPhone | null {
  if (!raw || raw.trim().length === 0) return null;
  return normalizeBdPhone(raw);
}
