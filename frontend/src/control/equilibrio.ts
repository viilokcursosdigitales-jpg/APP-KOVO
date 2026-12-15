/**
 * Punto de equilibrio de un negocio de producto físico. Sin dependencias de la interfaz para poder probarlo.
 * Usa lo mismo que «Meta y presupuesto»: lo que deja cada pedido según el costeo y los pedidos del plan.
 */
import { costing, sumGroup, type CostLine } from './costeo';
import type { ActiveCosting } from './avance';

/** Cambios de «¿y si cambia algo?». Todo en cero = sin cambios. */
export type Tweaks = {
  /** Gastos fijos del mes que se simulan (null = los del presupuesto). */
  fixed: number | null;
  /** Diferencia de publicidad por pedido, en dinero (puede ser negativa). */
  adDelta: number;
  /** Diferencia de devoluciones contra entrega, en puntos porcentuales. */
  returnsDelta: number;
  /** Cambio de precio de venta, en %. */
  priceDeltaPct: number;
};

export const NO_TWEAKS: Tweaks = { fixed: null, adDelta: 0, returnsDelta: 0, priceDeltaPct: 0 };

export type EqProduct = {
  key: string;
  name: string;
  price: number;
  /** Lo que deja un pedido de este producto (promedio entre anticipado y contra entrega). */
  perOrder: number;
  publicidad: number;
  /** Publicidad máxima por pedido para no bajar del margen mínimo. */
  adMax: number;
  orders: number;
  /** Lo que aporta al mes con los pedidos del plan. */
  total: number;
  /** Pedidos para el equilibrio si solo se vendiera este producto. null si cada pedido pierde. */
  alone: number | null;
};

export type Equilibrium = {
  products: EqProduct[];
  /** Pedidos del plan. */
  plannedOrders: number;
  /** Lo que deja un pedido, promedio del plan (con partes iguales si el plan está vacío). */
  perOrder: number;
  publicidad: number;
  fixed: number;
  goal: number;
  /** Pedidos para no perder. null si cada pedido pierde dinero. */
  breakEven: number | null;
  /** Pedidos para llegar a la meta de EBITDA. */
  goalOrders: number | null;
  /** Lo que aportaría el plan completo. */
  planTotal: number;
};

const need = (amount: number, perOrder: number): number | null => (perOrder > 0 ? Math.max(0, Math.ceil(amount / perOrder - 1e-9)) : null);

/** Aplica los cambios del simulador a un costeo. */
export function tweakCosting(c: ActiveCosting, t: Tweaks): ActiveCosting {
  const ad = sumGroup(c.lines, 'publicidad');
  const delta = Math.max(t.adDelta, -ad);
  const lines: CostLine[] = delta ? [...c.lines, { name: 'Ajuste del simulador', group: 'publicidad', value: delta }] : c.lines;
  return {
    ...c,
    price: c.price * (1 + t.priceDeltaPct / 100),
    lines,
    rates: { ...c.rates, dev_cod_pct: Math.min(100, Math.max(0, c.rates.dev_cod_pct + t.returnsDelta)) },
  };
}

export function equilibrium(costings: ActiveCosting[], orders: Record<string, number>, fixedBudget: number, goal: number, t: Tweaks = NO_TWEAKS): Equilibrium {
  const fixed = Math.max(0, t.fixed ?? fixedBudget);
  const base = costings.map((c) => {
    const tc = tweakCosting(c, t);
    const x = costing(tc.price, tc.lines, tc.rates);
    return { c, tc, x, n: Math.max(0, orders[c.product_key] || 0) };
  });
  const plannedOrders = base.reduce((s, b) => s + b.n, 0);
  // Sin plan de pedidos, cada producto pesa lo mismo.
  const weight = (n: number) => (plannedOrders > 0 ? n : 1);
  const totalWeight = base.reduce((s, b) => s + weight(b.n), 0);
  const avg = (pick: (b: (typeof base)[number]) => number) => (totalWeight > 0 ? base.reduce((s, b) => s + pick(b) * weight(b.n), 0) / totalWeight : 0);
  const perOrder = avg((b) => b.x.promedio);
  const products: EqProduct[] = base.map((b) => ({
    key: b.c.product_key,
    name: b.c.product_name,
    price: b.tc.price,
    perOrder: b.x.promedio,
    publicidad: b.x.ant.publicidad,
    adMax: b.x.publicidadMaxima,
    orders: b.n,
    total: b.n * b.x.promedio,
    alone: need(fixed, b.x.promedio),
  }));
  return {
    products,
    plannedOrders,
    perOrder,
    publicidad: avg((b) => b.x.ant.publicidad),
    fixed,
    goal,
    breakEven: need(fixed, perOrder),
    goalOrders: need(fixed + goal, perOrder),
    planTotal: products.reduce((s, p) => s + p.total, 0),
  };
}

export type Pace = {
  /** Pedidos despachados por día en los días medidos. */
  perDay: number;
  /** Pedidos con los que cerraría el mes al mismo ritmo. */
  projected: number;
  /** Día del mes en el que se cruza el equilibrio. null si no llega este mes o no hay ritmo. */
  breakEvenDay: number | null;
  /** Ganancia (EBITDA) esperada al cierre del mes. */
  ebitda: number;
  /** Pedidos por día que hacen falta desde mañana para la meta. null si ya no se puede o no hay meta. */
  neededPerDay: number | null;
};

/** Ritmo del mes: lo hecho en `days` días, proyectado a `daysInMonth`. */
export function pace(done: number, days: number, daysInMonth: number, perOrder: number, fixed: number, breakEven: number | null, goalOrders: number | null): Pace {
  const perDay = days > 0 ? done / days : 0;
  const projected = perDay * daysInMonth;
  const breakEvenDay = breakEven !== null && perDay > 0 && breakEven / perDay <= daysInMonth ? Math.max(1, Math.ceil(breakEven / perDay - 1e-9)) : null;
  const left = daysInMonth - days;
  const neededPerDay = goalOrders !== null && left > 0 ? Math.max(0, goalOrders - done) / left : null;
  return { perDay, projected, breakEvenDay, ebitda: projected * perOrder - fixed, neededPerDay };
}

export type Lever = { label: string; tweak: Tweaks; delta: number | null };

/** Cuánto baja (o sube) el equilibrio al mover cada palanca. Pasos relativos para servir en cualquier moneda. */
export function levers(costings: ActiveCosting[], orders: Record<string, number>, fixedBudget: number, goal: number, current: Tweaks): Lever[] {
  const base = equilibrium(costings, orders, fixedBudget, goal, current);
  const fixedNow = base.fixed;
  const adStep = base.publicidad * 0.1;
  const defs: [string, Tweaks][] = [
    ['Devoluciones −5 puntos', { ...current, returnsDelta: current.returnsDelta - 5 }],
    ['Publicidad por pedido −10 %', { ...current, adDelta: current.adDelta - adStep }],
    ['Gastos fijos −10 %', { ...current, fixed: fixedNow * 0.9 }],
    ['Precio de venta +5 %', { ...current, priceDeltaPct: current.priceDeltaPct + 5 }],
  ];
  return defs
    .map(([label, tweak]) => {
      const r = equilibrium(costings, orders, fixedBudget, goal, tweak);
      return { label, tweak, delta: r.breakEven !== null && base.breakEven !== null ? r.breakEven - base.breakEven : null };
    })
    .sort((a, b) => (a.delta ?? 0) - (b.delta ?? 0));
}
