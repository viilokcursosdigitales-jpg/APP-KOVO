import { describe, expect, it } from 'vitest';
import { partirTexto } from './estados';

describe('estados', () => {
  it('parte el texto y respeta los saltos de línea', () => {
    expect(partirTexto('uno dos tres\ncuatro', (r) => r.length <= 8)).toEqual(['uno dos', 'tres', 'cuatro']);
  });
  it('sin texto no hay renglones', () => {
    expect(partirTexto('  ', () => true)).toEqual([]);
  });
});
