/**
 * Estado de resultados hasta EBITDA y margen por producto, con lo entregado en Dropi. Sin React para poder probarlo.
 * «Real» cuenta los pedidos creados en el periodo que ya se entregaron o se devolvieron; lo que va en camino se muestra aparte.
 */
import { findCosting, type ActiveCosting } from './avance';
import { sumGroup } from './costeo';
import type { OrderRow } from './pedidos';
import { dropiStatusTone } from './status';

export type View = 'mensual' | 'trimestral' | 'anual';

/** Meses («YYYY-MM») del periodo que contiene al mes dado. */
export function periodMonths(view: View, month: string): string[] {
  const [year, m] = month.split('-').map(Number);
  const from = view === 'mensual' ? m : view === 'trimestral' ? Math.floor((m - 1) / 3) * 3 + 1 : 1;
  const count = view === 'mensual' ? 1 : view === 'trimestral' ? 3 : 12;
  return Array.from({ length: count }, (_, i) => `${year}-${String(from + i).padStart(2, '0')}`);
}

export type Lines = {
  ventas: number;
  reembolsos: number;
  producto: number;
  fletes: number;
  publicidad: number;
  comisiones: number;
};

export const emptyResult = (): Lines => ({ ventas: 0, reembolsos: 0, producto: 0, fletes: 0, publicidad: 0, comisiones: 0 });
export const contribution = (l: Lines) => l.ventas - l.reembolsos - l.producto - l.fletes - l.publicidad - l.comisiones;

export type ProductResult = Lines & { delivered: number; returned: number };

export type RealResult = {
  total: Lines;
  products: Map<string, ProductResult>;
  onTheWay: number;
  /** Entregados sin costeo: quedan fuera para no contar ventas sin su costo. */
  uncosted: { orders: number; sales: number; names: string[] };
  /** Publicidad que no está vinculada a ningún producto costeado. */
  adsWithoutProduct: number;
};

export function realResult(shipments: OrderRow[], costings: ActiveCosting[], spend: { product: string | null; spend: number }[]): RealResult {
  const products = new Map<string, ProductResult>();
  const uncosted = { orders: 0, sales: 0, names: new Set<string>() };
  let onTheWay = 0;
  const of = (name: string) => {
    let p = products.get(name);
    if (!p) products.set(name, (p = { ...emptyResult(), delivered: 0, returned: 0 }));
    return p;
  };
  for (const o of shipments) {
    const tone = dropiStatusTone(o.status);
    if (tone === 'cancelado') continue;
    if (tone !== 'entregado' && tone !== 'devuelto') {
      onTheWay += 1;
      continue;
    }
    const found = o.items.map((i) => ({ c: findCosting(i.name, costings), qty: i.qty })).filter((x) => x.c) as { c: ActiveCosting; qty: number }[];
    if (!found.length) {
      if (tone === 'entregado') {
        uncosted.orders += 1;
        uncosted.sales += o.total;
        uncosted.names.add(o.products || 'Sin producto');
      }
      continue;
    }
    const p = of(found[0].c.product_name);
    const r = found[0].c.rates;
    const flete = Math.max(...found.map((x) => sumGroup(x.c.lines, 'envio')));
    const vuelta = Math.max(...found.map((x) => sumGroup(x.c.lines, 'devolucion')));
    if (tone === 'devuelto') {
      p.returned += 1;
      p.fletes += vuelta || flete;
      continue;
    }
    p.delivered += 1;
    p.ventas += o.total;
    p.producto += found.reduce((s, x) => s + sumGroup(x.c.lines, 'producto') * x.qty, 0);
    p.fletes += flete;
    if (o.payment === 'ant') {
      // Todavía no se registran los reembolsos reales: se usa el porcentaje del costeo.
      p.reembolsos += o.total * (r.reemb_ant_pct / 100);
      p.comisiones += o.total * (r.fee_ant_pct / 100);
    } else {
      p.comisiones += o.total * (r.fee_cod_pct / 100);
    }
  }
  let adsWithoutProduct = 0;
  const costed = new Set(costings.map((c) => c.product_name));
  for (const s of spend) {
    if (s.product && costed.has(s.product)) of(s.product).publicidad += s.spend;
    else adsWithoutProduct += s.spend;
  }
  const total = emptyResult();
  const keys = Object.keys(total) as (keyof Lines)[];
  for (const p of products.values()) for (const k of keys) total[k] += p[k];
  total.publicidad += adsWithoutProduct;
  return { total, products, onTheWay, uncosted: { ...uncosted, names: [...uncosted.names] }, adsWithoutProduct };
}

/** Lo planeado: pedidos de cada producto por su costeo. */
export function planResult(items: { product_key: string; orders: number }[], costings: ActiveCosting[]): Lines {
  const out = emptyResult();
  for (const it of items) {
    const c = costings.find((x) => x.product_key === it.product_key);
    if (!c) continue;
    const r = c.rates;
    const share = r.share_ant_pct / 100;
    const d = r.dev_cod_pct / 100;
    const flete = sumGroup(c.lines, 'envio');
    const vuelta = sumGroup(c.lines, 'devolucion');
    const delivered = share + (1 - share) * (1 - d);
    out.ventas += it.orders * delivered * c.price;
    out.reembolsos += it.orders * share * c.price * (r.reemb_ant_pct / 100);
    out.producto += it.orders * delivered * sumGroup(c.lines, 'producto');
    out.fletes += it.orders * (share * flete + (1 - share) * (flete * (1 - d) + vuelta * d));
    out.publicidad += it.orders * sumGroup(c.lines, 'publicidad');
    out.comisiones += it.orders * c.price * (share * (r.fee_ant_pct / 100) + (1 - share) * (1 - d) * (r.fee_cod_pct / 100));
  }
  return out;
}
