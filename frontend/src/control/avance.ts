/**
 * Plan, lo real y decisiones por producto. Sin dependencias de la interfaz para poder probarlo.
 * Lo real se mide por pedido despachado, con el porcentaje de devolución del costeo (todavía no se sabe qué devolverán).
 */
import { costing, sumGroup, type CostLine, type Rates } from './costeo';
import type { OrderRow } from './pedidos';

export type Channel = 'shopify' | 'poscake';
export type ActiveCosting = { product_key: string; product_name: string; price: number; lines: CostLine[]; rates: Rates };
export type Decision = 'escalar' | 'mantener' | 'corregir' | 'apagar' | 'faltan';

export const norm = (s: string) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** Costeo de un producto vendido: por nombre exacto y, si no, el nombre costeado más largo que contenga. */
export function findCosting(name: string, costings: ActiveCosting[]): ActiveCosting | null {
  const n = norm(name);
  if (!n) return null;
  const exact = costings.find((c) => norm(c.product_name) === n);
  if (exact) return exact;
  const inside = costings.filter((c) => ` ${n} `.includes(` ${norm(c.product_name)} `));
  return inside.sort((a, b) => b.product_name.length - a.product_name.length)[0] || null;
}

export type OrderMargin = {
  /** Producto principal del pedido (el primero con costeo). */
  product: string;
  units: number;
  venta: number;
  producto: number;
  envio: number;
  comision: number;
  /** Lo que queda antes de publicidad. */
  antes: number;
};

/** Venta esperada y costos de un pedido. null si ninguno de sus productos tiene costeo. */
export function orderMargin(order: OrderRow, costings: ActiveCosting[]): OrderMargin | null {
  const found = order.items.map((i) => ({ c: findCosting(i.name, costings), qty: i.qty })).filter((x) => x.c) as {
    c: ActiveCosting;
    qty: number;
  }[];
  if (!found.length) return null;
  const main = found[0].c;
  const r = main.rates;
  const unit = found.reduce((s, x) => s + sumGroup(x.c.lines, 'producto') * x.qty, 0);
  const flete = Math.max(...found.map((x) => sumGroup(x.c.lines, 'envio')));
  const vuelta = Math.max(...found.map((x) => sumGroup(x.c.lines, 'devolucion')));
  const total = order.total;
  let venta: number;
  let producto: number;
  let envio: number;
  let comision: number;
  if (order.payment === 'ant') {
    venta = total * (1 - r.reemb_ant_pct / 100);
    producto = unit;
    envio = flete;
    comision = total * (r.fee_ant_pct / 100);
  } else {
    // Sin dato de pago se toma como contra entrega, que es lo prudente.
    const d = r.dev_cod_pct / 100;
    venta = total * (1 - d);
    producto = unit * (1 - d);
    envio = flete * (1 - d) + vuelta * d;
    comision = total * (1 - d) * (r.fee_cod_pct / 100);
  }
  return { product: main.product_name, units: found.reduce((s, x) => s + x.qty, 0), venta, producto, envio, comision, antes: venta - producto - envio - comision };
}

/** Gasto de un día de una campaña, ya con su canal y producto (null = sin asignar). */
export type Spend = { date: string; channel: Channel | null; product: string | null; spend: number };

export type CampaignSpend = { campaign_id: string; date: string; spend: number };

/** Reparte el gasto de cada campaña entre sus productos (por partes iguales). */
export function assignSpend(
  rows: CampaignSpend[],
  channels: Record<string, Channel>,
  productsOf: (campaignId: string) => string[],
): Spend[] {
  return rows.flatMap((r): Spend[] => {
    const channel = channels[r.campaign_id] || null;
    const products = productsOf(r.campaign_id);
    if (!products.length) return [{ date: r.date, channel, product: null, spend: r.spend }];
    return products.map((product) => ({ date: r.date, channel, product, spend: r.spend / products.length }));
  });
}

export type Totals = {
  orders: number;
  venta: number;
  producto: number;
  envio: number;
  comision: number;
  publicidad: number;
  margen: number;
  /** Margen sobre la venta esperada, en %. null sin ventas. */
  pct: number | null;
};

export function totals(orders: OrderMargin[], publicidad: number): Totals {
  const sum = (k: 'venta' | 'producto' | 'envio' | 'comision' | 'antes') => orders.reduce((s, o) => s + o[k], 0);
  const venta = sum('venta');
  const margen = sum('antes') - publicidad;
  return {
    orders: orders.length,
    venta,
    producto: sum('producto'),
    envio: sum('envio'),
    comision: sum('comision'),
    publicidad,
    margen,
    pct: venta > 0 ? (margen / venta) * 100 : null,
  };
}

/** Tope de publicidad por pedido y margen planeado, según el costeo. */
export function target(c: ActiveCosting) {
  const x = costing(c.price, c.lines, c.rates);
  const share = c.rates.share_ant_pct / 100;
  const venta = share * x.ant.venta + (1 - share) * x.cod.venta;
  return { tope: x.publicidadMaxima, planPct: venta > 0 ? (x.promedio / venta) * 100 : 0, minPct: c.rates.min_margin_pct };
}

export function decide(t: Totals, c: ActiveCosting, minOrders: number): Decision {
  if (t.orders < minOrders || t.pct === null) return 'faltan';
  const { tope, planPct, minPct } = target(c);
  if (t.margen <= 0) return 'apagar';
  if (t.publicidad / t.orders > tope || t.pct < minPct) return 'corregir';
  return t.pct >= planPct ? 'escalar' : 'mantener';
}

/** Lo que aporta el plan de un producto: entregas, ventas, publicidad y lo que deja. */
export function planRow(c: ActiveCosting, orders: number) {
  const x = costing(c.price, c.lines, c.rates);
  const share = c.rates.share_ant_pct / 100;
  const entregas = orders * (share + (1 - share) * (1 - c.rates.dev_cod_pct / 100));
  return { orders, entregas, ventas: entregas * c.price, publicidad: orders * x.ant.publicidad, deja: orders * x.promedio };
}

/** EBITDA al cierre del mes si se mantiene el ritmo de los días medidos. */
export const projectEbitda = (margen: number, days: number, daysInMonth: number, fixed: number) =>
  days > 0 ? (margen / days) * daysInMonth - fixed : -fixed;
