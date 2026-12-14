import { describe, expect, it } from 'vitest';
import { contribution, periodMonths, planResult, realResult } from './analisis';
import type { ActiveCosting } from './avance';
import { costing, EXAMPLE_LINES } from './costeo';
import type { OrderRow } from './pedidos';

const values = [112000, 36000, 40000, 7000, 5000, 23000, 35000, 30000];
const chair: ActiveCosting = {
  product_key: 'n:silla',
  product_name: 'Silla 7154A',
  price: 320000,
  lines: EXAMPLE_LINES.map((l, i) => ({ ...l, value: values[i] })),
  rates: { share_ant_pct: 70, reemb_ant_pct: 2, dev_cod_pct: 25, fee_ant_pct: 4, fee_cod_pct: 3, min_margin_pct: 10 },
};
const ship = (status: string, over: Partial<OrderRow> = {}): OrderRow => ({
  source: 'dropi', id: 'd', created: '2027-01-05T10:00', products: 'Silla 7154A', payment: 'cod', total: 320000, phone: '', tracking: '',
  carrier: '', status, dispatched: true, canceled: false, items: [{ name: 'Silla 7154A', qty: 1 }], ...over,
});

describe('análisis de resultados', () => {
  it('arma los meses de cada vista', () => {
    expect(periodMonths('mensual', '2027-05')).toEqual(['2027-05']);
    expect(periodMonths('trimestral', '2027-05')).toEqual(['2027-04', '2027-05', '2027-06']);
    expect(periodMonths('anual', '2027-05').length).toBe(12);
  });

  it('el plan deja lo mismo que pedidos por el promedio del costeo', () => {
    const p = planResult([{ product_key: 'n:silla', orders: 300 }], [chair]);
    expect(Math.round(contribution(p))).toBe(Math.round(300 * costing(chair.price, chair.lines, chair.rates).promedio));
  });

  it('lo devuelto paga el flete de vuelta, lo que va en camino no cuenta y lo cancelado se ignora', () => {
    const r = realResult(
      [ship('ENTREGADO'), ship('DEVOLUCION'), ship('EN TRANSITO'), ship('CANCELADO'), ship('ENTREGADO', { items: [{ name: 'Otro', qty: 1 }], products: 'Otro', total: 50000 })],
      [chair],
      [{ product: 'Silla 7154A', spend: 30000 }, { product: null, spend: 5000 }],
    );
    const p = r.products.get('Silla 7154A')!;
    expect([p.delivered, p.returned, p.ventas, p.producto, p.fletes]).toEqual([1, 1, 320000, 200000, 58000]);
    expect(p.comisiones).toBeCloseTo(9600);
    expect(r.onTheWay).toBe(1);
    expect(r.uncosted).toEqual({ orders: 1, sales: 50000, names: ['Otro'] });
    expect(r.total.publicidad).toBe(35000);
    expect(r.adsWithoutProduct).toBe(5000);
  });
});
