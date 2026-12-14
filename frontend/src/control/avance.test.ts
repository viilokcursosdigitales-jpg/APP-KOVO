import { describe, expect, it } from 'vitest';
import { buildActuals, withOfficial } from './actuals';
import { assignSpend, decide, findCosting, orderMargin, planRow, target, totals, type ActiveCosting } from './avance';
import { EXAMPLE_LINES } from './costeo';
import type { OrderRow } from './pedidos';

const values = [112000, 36000, 40000, 7000, 5000, 23000, 35000, 30000];
const chair: ActiveCosting = {
  product_key: 'n:silla 7154a',
  product_name: 'Silla 7154A',
  price: 320000,
  lines: EXAMPLE_LINES.map((l, i) => ({ ...l, value: values[i] })),
  rates: { share_ant_pct: 70, reemb_ant_pct: 2, dev_cod_pct: 25, fee_ant_pct: 4, fee_cod_pct: 3, min_margin_pct: 10 },
};
const order = (over: Partial<OrderRow>): OrderRow => ({
  source: 'shopify', id: '1', created: '2027-01-02T10:00', products: 'Silla 7154A', payment: 'ant', total: 320000,
  phone: '', tracking: '', carrier: '', status: '', dispatched: true, canceled: false, items: [{ name: 'Silla 7154A - Negra', qty: 1 }],
  ...over,
});

describe('avance y rentabilidad', () => {
  it('encuentra el costeo aunque el pedido traiga la variante', () => {
    expect(findCosting('  SILLA 7154A - negra', [chair])?.product_key).toBe('n:silla 7154a');
    expect(findCosting('Silla 7154AB', [chair])).toBeNull();
  });

  it('un pedido sin publicidad deja lo mismo que el costeo más la publicidad', () => {
    expect(Math.round(orderMargin(order({}), [chair])!.antes)).toBe(47800 + 30000);
    expect(Math.round(orderMargin(order({ payment: 'cod' }), [chair])!.antes)).toBe(26800 + 30000);
    expect(orderMargin(order({ items: [{ name: 'Otro', qty: 1 }] }), [chair])).toBeNull();
  });

  it('reparte la publicidad entre los productos de la campaña y deja visible la que no tiene', () => {
    const out = assignSpend(
      [{ campaign_id: '1', date: 'd', spend: 100 }, { campaign_id: '2', date: 'd', spend: 40 }],
      { '1': 'shopify' },
      (id) => (id === '1' ? ['A', 'B'] : []),
    );
    expect(out.map((s) => [s.channel, s.product, s.spend])).toEqual([['shopify', 'A', 50], ['shopify', 'B', 50], [null, null, 40]]);
  });

  it('decide según margen, tope de publicidad y pedidos mínimos', () => {
    const margins = Array.from({ length: 40 }, () => orderMargin(order({}), [chair])!);
    expect(Math.round(target(chair).tope)).toBe(39500);
    expect(decide(totals(margins, 40 * 20000), chair, 30)).toBe('escalar');
    expect(decide(totals(margins, 40 * 45000), chair, 30)).toBe('corregir');
    expect(decide(totals(margins, 40 * 90000), chair, 30)).toBe('apagar');
    expect(decide(totals(margins.slice(0, 5), 0), chair, 30)).toBe('faltan');
  });

  it('calcula la fila del plan como en el diseño aprobado', () => {
    const r = planRow(chair, 300);
    expect(Math.round(r.entregas)).toBe(278);
    expect(Math.round(r.ventas)).toBe(88800000);
    expect(r.publicidad).toBe(9000000);
    expect(Math.round(r.deja)).toBe(12450000);
  });
});

describe('lo real de un rango', () => {
  const run = (over: Partial<OrderRow>[], posc: Partial<OrderRow>[] = [], dropi: Partial<OrderRow>[] = []) =>
    buildActuals({
      shopify: over.map(order), poscake: posc.map((o) => order({ source: 'poscake', ...o })), dropi: dropi.map((o) => order({ source: 'dropi', ...o })),
      until: '2027-01-31', costings: [chair], campaigns: [], channels: {}, campaignProducts: {},
    });

  it('cuenta solo lo despachado, sin cancelados ni repetidos', () => {
    const a = run(
      [{ id: '1', phone: '3001112233' }, { id: '2', dispatched: false }, { id: '3', canceled: true }],
      [{ id: 'p', phone: '3001112233' }],
    );
    expect(a.sold.length).toBe(1);
  });

  it('da por despachado el que ya viaja en Dropi y separa el que no tiene costeo', () => {
    const a = run(
      [{ id: '1', dispatched: false, phone: '3009998877' }, { id: '2', items: [{ name: 'Otro', qty: 1 }], products: 'Otro' }],
      [],
      [{ id: 'D1', phone: '3009998877', status: 'EN TRANSITO' }],
    );
    expect(a.sold.length).toBe(1);
    expect(a.uncosted).toEqual([{ channel: 'shopify', products: 'Otro' }]);
  });

  it('usa el costo y el flete oficiales cuando existen', () => {
    const [c] = withOfficial([chair], [{ name: 'silla 7154a', cost: 210000, freight: 25000 }]);
    expect(Math.round(orderMargin(order({}), [c])!.antes)).toBe(77800 - 12000);
  });
});
