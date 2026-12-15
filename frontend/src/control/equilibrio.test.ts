import { describe, expect, it } from 'vitest';
import type { ActiveCosting } from './avance';
import { EXAMPLE_LINES } from './costeo';
import { equilibrium, levers, NO_TWEAKS, pace, tweakCosting } from './equilibrio';

const values = [112000, 36000, 40000, 7000, 5000, 23000, 35000, 30000];
const chair: ActiveCosting = {
  product_key: 'n:silla',
  product_name: 'Silla',
  price: 320000,
  lines: EXAMPLE_LINES.map((l, i) => ({ ...l, value: values[i] })),
  rates: { share_ant_pct: 70, reemb_ant_pct: 2, dev_cod_pct: 25, fee_ant_pct: 4, fee_cod_pct: 3, min_margin_pct: 10 },
};
// Deja $ 41.500 por pedido (70 % anticipado $ 47.800 y 30 % contra entrega $ 26.800).
const loss: ActiveCosting = { ...chair, product_key: 'n:perdida', product_name: 'Pierde', price: 150000 };

describe('punto de equilibrio', () => {
  it('pedidos de equilibrio y de meta salen de lo que deja cada pedido', () => {
    const e = equilibrium([chair], { 'n:silla': 100 }, 8_300_000, 10_000_000);
    expect(Math.round(e.perOrder)).toBe(41500);
    expect(e.breakEven).toBe(200);
    expect(e.goalOrders).toBe(441);
    expect(e.planTotal).toBe(4_150_000);
    expect(e.products[0].alone).toBe(200);
  });

  it('sin pedidos en el plan, cada producto pesa lo mismo', () => {
    const e = equilibrium([chair, loss], {}, 1_000_000, 0);
    const sold = equilibrium([chair], {}, 1_000_000, 0);
    expect(e.plannedOrders).toBe(0);
    expect(e.perOrder).toBeCloseTo((sold.perOrder + e.products[1].perOrder) / 2, 5);
  });

  it('pondera por los pedidos del plan', () => {
    const e = equilibrium([chair, loss], { 'n:silla': 300, 'n:perdida': 100 }, 0, 0);
    expect(e.perOrder).toBeCloseTo((300 * e.products[0].perOrder + 100 * e.products[1].perOrder) / 400, 5);
  });

  it('si cada pedido pierde dinero no hay equilibrio', () => {
    const bad = { ...chair, price: 100000 };
    const e = equilibrium([bad], { 'n:silla': 50 }, 5_000_000, 0);
    expect(e.perOrder).toBeLessThan(0);
    expect(e.breakEven).toBeNull();
    expect(e.goalOrders).toBeNull();
    expect(e.products[0].alone).toBeNull();
  });

  it('sin gastos fijos el equilibrio es cero', () => {
    expect(equilibrium([chair], {}, 0, 0).breakEven).toBe(0);
  });

  it('el simulador mueve el equilibrio en el sentido correcto', () => {
    const base = equilibrium([chair], {}, 8_300_000, 0).breakEven!;
    const less = (t: Partial<typeof NO_TWEAKS>) => equilibrium([chair], {}, 8_300_000, 0, { ...NO_TWEAKS, ...t }).breakEven!;
    expect(less({ returnsDelta: -5 })).toBeLessThan(base);
    expect(less({ adDelta: -5000 })).toBeLessThan(base);
    expect(less({ priceDeltaPct: 5 })).toBeLessThan(base);
    expect(less({ adDelta: 5000 })).toBeGreaterThan(base);
    expect(less({ fixed: 4_150_000 })).toBe(100);
  });

  it('la publicidad no baja de cero ni las devoluciones salen de 0–100 %', () => {
    const t = tweakCosting(chair, { ...NO_TWEAKS, adDelta: -99999, returnsDelta: -99 });
    expect(t.lines.filter((l) => l.group === 'publicidad').reduce((s, l) => s + l.value, 0)).toBe(0);
    expect(t.rates.dev_cod_pct).toBe(0);
    expect(tweakCosting(chair, { ...NO_TWEAKS, returnsDelta: 999 }).rates.dev_cod_pct).toBe(100);
  });

  it('las palancas se ordenan de la que más baja el equilibrio a la que menos', () => {
    const l = levers([chair], {}, 8_300_000, 0, NO_TWEAKS);
    expect(l).toHaveLength(4);
    expect(l.every((x) => x.delta !== null && x.delta < 0)).toBe(true);
    expect(l[0].delta!).toBeLessThanOrEqual(l[3].delta!);
  });

  it('ritmo del mes: proyecta pedidos, día de equilibrio, ganancia y pedidos por día para la meta', () => {
    const p = pace(96, 14, 31, 41500, 8_300_000, 200, 441);
    expect(p.perDay).toBeCloseTo(6.857, 2);
    expect(Math.round(p.projected)).toBe(213);
    expect(p.breakEvenDay).toBe(30);
    expect(Math.round(p.ebitda)).toBe(Math.round(p.projected * 41500 - 8_300_000));
    expect(p.neededPerDay).toBeCloseTo((441 - 96) / 17, 5);
  });

  it('si al ritmo actual no llega al equilibrio este mes, no inventa un día', () => {
    expect(pace(40, 14, 31, 41500, 8_300_000, 200, 441).breakEvenDay).toBeNull();
    expect(pace(0, 14, 31, 41500, 8_300_000, 200, 441).breakEvenDay).toBeNull();
    expect(pace(10, 31, 31, 41500, 0, 0, null).neededPerDay).toBeNull();
  });
});
