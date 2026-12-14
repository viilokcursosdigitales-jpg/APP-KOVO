import { describe, expect, it } from 'vitest';
import { financeFallback, financeHidden } from './finanzas';

const drop = { business_model: 'fisico', physical_variant: 'dropshipping' };
const own = { business_model: 'fisico', physical_variant: 'propio' };

describe('pantallas de finanzas por tipo de empresa', () => {
  it('dropshipping conserva solo la ganancia diaria', () => {
    expect(financeHidden(drop, '/ganancia-diaria')).toBe(false);
    expect(financeHidden(drop, '/finanzas/tablero')).toBe(true);
  });

  it('producto propio, y las empresas antiguas sin tipo, no tienen finanzas', () => {
    for (const org of [own, { business_model: 'fisico', physical_variant: null }]) {
      expect(financeHidden(org, '/ganancia-diaria')).toBe(true);
      expect(financeHidden(org, '/analisis-producto/pedidos-por-variante')).toBe(true);
      expect(financeHidden(org, '/control/avance')).toBe(false);
    }
  });

  it('no toca otros modelos de negocio', () => {
    expect(financeHidden({ business_model: 'servicio' }, '/ganancia-diaria')).toBe(false);
  });

  it('nunca manda a una pantalla oculta', () => {
    for (const org of [drop, own]) {
      for (const can of [true, false]) expect(financeHidden(org, financeFallback(org, can))).toBe(false);
    }
  });
});
