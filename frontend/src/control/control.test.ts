import { describe, expect, it } from 'vitest';
import { costing, type CostLine, type Rates } from './costeo';
import { duplicates, fromDropi, fromPancake, fromShopify, matchDropi, phoneKey } from './pedidos';

const lines: CostLine[] = [
  { name: 'Mercancía', group: 'producto', value: 200000 },
  { name: 'Flete', group: 'envio', value: 23000 },
  { name: 'Devolución', group: 'devolucion', value: 35000 },
  { name: 'Pauta', group: 'publicidad', value: 30000 },
];
const rates: Rates = { share_ant_pct: 70, reemb_ant_pct: 2, dev_cod_pct: 25, fee_ant_pct: 4, fee_cod_pct: 3, min_margin_pct: 10 };

describe('costing', () => {
  it('reproduce el ejemplo aprobado de la maqueta', () => {
    const c = costing(320000, lines, rates);
    expect(Math.round(c.ant.queda)).toBe(47800);
    expect(Math.round(c.cod.queda)).toBe(26800);
    expect(Math.round(c.promedio)).toBe(41500);
    expect(Math.round(c.publicidadMaxima)).toBe(39500);
    expect(Math.round(c.publicidadTope)).toBe(71500);
  });

  it('no divide por cero sin precio', () => {
    expect(costing(0, [], rates).margen).toBe(0);
  });
});

describe('pedidos', () => {
  const shop = fromShopify({ id: 1, orderName: '#1', createdAt: '2026-12-13T12:00:00-05:00', total: '95000', phoneLocal: '3001112233', financialStatus: 'pending' });
  const pos = fromPancake({ order_id: 'p1', status_name: 'Nuevo', total_price: 95000, payment_type: 'cod', items: [{ name: 'Reloj', qty: 2 }], phone: '+57 300 111 2233', tracking_code: 'G1', created: '2026-12-13T12:05' });
  const env = fromDropi({ order_id: 'd1', status: 'GUIA GENERADA', total: 95000, rate_type: 'CON RECAUDO', items: null, carrier: 'X', tracking_code: 'G1', customer_phone: '573001112233', created: '2026-12-13T13:00' });

  it('normaliza el teléfono', () => {
    expect(phoneKey('+57 300 111 2233')).toBe('3001112233');
    expect(phoneKey('12')).toBe('');
  });

  it('cuenta una sola vez el pedido que está en Shopify y en Poscake', () => {
    expect(duplicates([shop], [pos])).toHaveLength(1);
    expect(duplicates([shop], [{ ...pos, total: 1 }])).toHaveLength(0);
  });

  it('cruza por guía y no usa el mismo envío dos veces', () => {
    const m = matchDropi([shop, pos], [env]);
    expect(m.get('poscake:p1')?.id).toBe('d1');
    expect(m.has('shopify:#1')).toBe(false);
    expect(matchDropi([shop], [env]).get('shopify:#1')?.id).toBe('d1');
  });

  it('une productos con cantidad', () => {
    expect(pos.products).toBe('Reloj x2');
  });
});
