import { describe, expect, it } from 'vitest';
import { financeFallback, financeHidden } from './finanzas';

const orgs = [{ business_model: 'fisico', physical_variant: 'dropshipping' }, { business_model: 'fisico', physical_variant: 'propio' }, { business_model: 'fisico' }];

describe('pantallas de finanzas en productos físicos', () => {
  it('solo conservan la ganancia diaria', () => {
    for (const org of orgs) {
      expect(financeHidden(org, '/ganancia-diaria')).toBe(false);
      expect(financeHidden(org, '/finanzas/tablero')).toBe(true);
      expect(financeHidden(org, '/analisis-producto/pedidos-por-variante')).toBe(true);
      expect(financeHidden(org, '/control/avance')).toBe(false);
    }
  });

  it('no toca otros modelos de negocio', () => {
    expect(financeHidden({ business_model: 'servicio' }, '/finanzas/tablero')).toBe(false);
  });

  it('nunca manda a una pantalla oculta', () => {
    for (const org of orgs) {
      for (const can of [true, false]) expect(financeHidden(org, financeFallback(can))).toBe(false);
    }
  });
});
