import {
  assertNonNegativePaisa,
  assertPositivePaisa,
  bdtToPaisa,
  paisaToBdtString,
} from '../src/utils/money';

describe('Money minor-unit (paisa) utilities', () => {
  it('converts BDT to integer paisa without float drift', () => {
    expect(bdtToPaisa('500')).toBe(50000);
    expect(bdtToPaisa('19.99')).toBe(1999);
    expect(bdtToPaisa(0.1)).toBe(10);
    expect(bdtToPaisa('0.01')).toBe(1);
  });

  it('formats paisa back to BDT string', () => {
    expect(paisaToBdtString(50000)).toBe('500.00');
    expect(paisaToBdtString(1999)).toBe('19.99');
    expect(paisaToBdtString(5)).toBe('0.05');
  });

  it('rejects invalid formats and negative assertions', () => {
    expect(() => bdtToPaisa('12.345')).toThrow();
    expect(() => assertNonNegativePaisa(-1)).toThrow();
    expect(() => assertPositivePaisa(0)).toThrow();
  });
});
