import { describe, expect, it } from 'vitest';
import { usd } from './ia';

describe('usd', () => {
  it('muestra el dinero con su moneda', () => {
    expect(usd(30)).toBe('30 USD');
    expect(usd(4.2)).toMatch(/^4[,.]2 USD$/);
    expect(usd(0)).toBe('0 USD');
  });
});
