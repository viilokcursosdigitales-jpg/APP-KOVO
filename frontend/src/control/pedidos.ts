/** Une los pedidos de Shopify, Poscake y Dropi en una sola forma. Sin dependencias para poder probarlo. */

export type Source = 'shopify' | 'poscake' | 'dropi';
export type Payment = 'ant' | 'cod' | null;

export type OrderRow = {
  source: Source;
  id: string;
  /** «YYYY-MM-DDTHH:mm» en hora local. */
  created: string;
  products: string;
  payment: Payment;
  total: number;
  phone: string;
  tracking: string;
  carrier: string;
  status: string;
  /** La tienda ya lo marcó como despachado. */
  dispatched: boolean;
  canceled: boolean;
  /** Productos con su cantidad, para costear. */
  items: { name: string; qty: number }[];
};

type Item = { name?: string | null; qty?: number | null };

const cleanItems = (items: Item[] | null | undefined) =>
  (items || []).map((i) => ({ name: String(i.name || ''), qty: Math.max(1, Number(i.qty) || 1) }));

export type ShopifyOrder = {
  id: number | string;
  orderName?: string;
  createdAt?: string;
  total?: string | number;
  financialStatus?: string;
  fulfillmentStatus?: string;
  phoneLocal?: string;
  lineItemsDetail?: { title?: string; quantity?: number }[];
};

export type PancakeRow = {
  order_id: string;
  status_name: string | null;
  total_price: number;
  payment_type: string | null;
  items: Item[] | null;
  phone: string | null;
  tracking_code: string | null;
  created: string | null;
  dispatched?: boolean | null;
  canceled?: boolean | null;
};

export type DropiRowApi = {
  order_id: string;
  status: string | null;
  total: number;
  rate_type: string | null;
  items: Item[] | null;
  carrier: string | null;
  tracking_code: string | null;
  customer_phone: string | null;
  created: string | null;
};

/** Últimos 10 dígitos: así coinciden «+57 300…», «57300…» y «300…». */
export function phoneKey(v: string | null | undefined): string {
  const d = String(v || '').replace(/\D/g, '');
  return d.length >= 7 ? d.slice(-10) : '';
}

function itemsText(items: Item[] | null | undefined): string {
  return (items || [])
    .map((i) => `${i.name || 'Sin producto'}${Number(i.qty) > 1 ? ` x${i.qty}` : ''}`)
    .join(', ');
}

/** Fecha y hora local del navegador a partir de un ISO con zona. */
export function localStamp(iso: string | undefined): string {
  const d = new Date(String(iso || ''));
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function fromShopify(o: ShopifyOrder): OrderRow {
  return {
    source: 'shopify',
    id: o.orderName || String(o.id),
    created: localStamp(o.createdAt),
    products: itemsText((o.lineItemsDetail || []).map((l) => ({ name: l.title, qty: l.quantity }))),
    payment: String(o.financialStatus || '').toLowerCase() === 'paid' ? 'ant' : 'cod',
    total: Number(o.total) || 0,
    phone: phoneKey(o.phoneLocal),
    tracking: '',
    carrier: '',
    status: o.fulfillmentStatus === 'fulfilled' ? 'Preparado' : 'Sin preparar',
    dispatched: o.fulfillmentStatus === 'fulfilled',
    canceled: ['voided', 'refunded'].includes(String(o.financialStatus || '').toLowerCase()),
    items: cleanItems((o.lineItemsDetail || []).map((l) => ({ name: l.title, qty: l.quantity }))),
  };
}

export function fromPancake(o: PancakeRow): OrderRow {
  const pt = String(o.payment_type || '');
  return {
    source: 'poscake',
    id: o.order_id,
    created: o.created || '',
    products: itemsText(o.items),
    payment: pt === 'cod' ? 'cod' : pt === 'prepaid' || pt === 'ant' ? 'ant' : null,
    total: Number(o.total_price) || 0,
    phone: phoneKey(o.phone),
    tracking: String(o.tracking_code || '').trim(),
    carrier: '',
    status: o.status_name || '',
    dispatched: Boolean(o.dispatched),
    canceled: Boolean(o.canceled),
    items: cleanItems(o.items),
  };
}

export function fromDropi(o: DropiRowApi): OrderRow {
  return {
    source: 'dropi',
    id: o.order_id,
    created: o.created || '',
    products: itemsText(o.items),
    payment: /SIN\s*RECAUDO/i.test(String(o.rate_type || '')) ? 'ant' : 'cod',
    total: Number(o.total) || 0,
    phone: phoneKey(o.customer_phone),
    tracking: String(o.tracking_code || '').trim(),
    carrier: o.carrier || '',
    status: o.status || '',
    dispatched: true,
    canceled: /CANCELAD|RECHAZAD|ANULAD/i.test(String(o.status || '')),
    items: cleanItems(o.items),
  };
}

const rowKey = (r: OrderRow) => `${r.source}:${r.id}`;

/**
 * Cruza cada pedido de tienda con su envío en Dropi: primero por guía y, si no, por teléfono y valor.
 * Cada envío se usa una sola vez. Devuelve Map(«origen:id» del pedido → envío).
 */
export function matchDropi(store: OrderRow[], dropi: OrderRow[]): Map<string, OrderRow> {
  const out = new Map<string, OrderRow>();
  const used = new Set<string>();
  const take = (row: OrderRow, test: (d: OrderRow) => boolean) => {
    const hit = dropi.find((d) => !used.has(d.id) && test(d));
    if (!hit) return;
    used.add(hit.id);
    out.set(rowKey(row), hit);
  };
  for (const r of store) if (r.tracking) take(r, (d) => d.tracking === r.tracking);
  for (const r of store) {
    if (out.has(rowKey(r)) || !r.phone) continue;
    take(r, (d) => d.phone === r.phone && Math.abs(d.total - r.total) < 1 && d.created >= r.created.slice(0, 10));
  }
  return out;
}

/** Pedidos de Poscake que ya están en Shopify (mismo teléfono, valor y día): no se suman dos veces al total. */
export function duplicates(shopify: OrderRow[], poscake: OrderRow[]): OrderRow[] {
  const keys = new Map<string, number>();
  const k = (r: OrderRow) => `${r.phone}|${Math.round(r.total)}|${r.created.slice(0, 10)}`;
  for (const s of shopify) if (s.phone) keys.set(k(s), (keys.get(k(s)) || 0) + 1);
  return poscake.filter((p) => {
    const n = p.phone ? keys.get(k(p)) || 0 : 0;
    if (!n) return false;
    keys.set(k(p), n - 1);
    return true;
  });
}

export const sumTotal = (rows: OrderRow[]) => rows.reduce((s, r) => s + r.total, 0);
