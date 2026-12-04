/**
 * Authoritative monetary calculations in integer minor units (paisa).
 * 1 BDT = 100 paisa.
 * JavaScript floating-point arithmetic must never be used for financial math.
 */
export const PAISA_PER_BDT = 100;

export function bdtToPaisa(bdtAmount: number | string): number {
  const str = typeof bdtAmount === 'number' ? bdtAmount.toString() : bdtAmount.trim();
  if (!/^-?\d+(\.\d{1,2})?$/.test(str)) {
    throw new Error(`Invalid BDT amount format: "${str}"`);
  }
  const negative = str.startsWith('-');
  const unsigned = negative ? str.slice(1) : str;
  const [wholePart, fracPart = ''] = unsigned.split('.');
  const paddedFrac = fracPart.padEnd(2, '0');
  const paisa = Number(wholePart) * PAISA_PER_BDT + Number(paddedFrac);
  if (!Number.isSafeInteger(paisa)) {
    throw new Error(`Monetary amount exceeds safe integer range: "${str}"`);
  }
  return negative ? -paisa : paisa;
}

export function paisaToBdtString(paisa: number): string {
  if (!Number.isSafeInteger(paisa)) {
    throw new Error(`Invalid paisa integer: ${paisa}`);
  }
  const negative = paisa < 0;
  const abs = Math.abs(paisa);
  const whole = Math.floor(abs / PAISA_PER_BDT);
  const frac = (abs % PAISA_PER_BDT).toString().padStart(2, '0');
  return `${negative ? '-' : ''}${whole}.${frac}`;
}

export function assertNonNegativePaisa(paisa: number, label = 'Amount'): void {
  if (!Number.isSafeInteger(paisa) || paisa < 0) {
    throw new Error(`${label} must be a non-negative integer in paisa`);
  }
}

export function assertPositivePaisa(paisa: number, label = 'Amount'): void {
  if (!Number.isSafeInteger(paisa) || paisa <= 0) {
    throw new Error(`${label} must be a positive integer in paisa`);
  }
}
