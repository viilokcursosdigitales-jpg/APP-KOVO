/**
 * Datos de los tableros de productos físicos (Marketing, Logística y Finanzas).
 * Todo sale de la API: Shopify + Meta (serie de ganancia diaria), Dropi, embudos y lo que el usuario anota.
 */
import { apiFetch } from '../auth/api';

/* ---------- Fechas ---------- */

export const DAY_MS = 86400000;

export function ymd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseYmd(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function addDays(s: string, n: number): string {
  const d = parseYmd(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parseYmd(b).getTime() - parseYmd(a).getTime()) / DAY_MS) + 1;
}

export type Period = { since: string; until: string; label: string };

/** Periodos rápidos: últimos 7 y 30 días, este mes y mes anterior. */
export function quickPeriods(today = new Date()): Record<string, Period> {
  const t = ymd(today);
  const firstThis = ymd(new Date(today.getFullYear(), today.getMonth(), 1));
  const firstPrev = ymd(new Date(today.getFullYear(), today.getMonth() - 1, 1));
  const lastPrev = ymd(new Date(today.getFullYear(), today.getMonth(), 0));
  return {
    '7d': { since: addDays(t, -6), until: t, label: 'Últimos 7 días' },
    '30d': { since: addDays(t, -29), until: t, label: 'Últimos 30 días' },
    mes: { since: firstThis, until: t, label: 'Este mes' },
    'mes-anterior': { since: firstPrev, until: lastPrev, label: 'Mes anterior' },
  };
}

/** Mismo número de días justo antes. */
export function previousPeriod(p: Period): Period {
  const span = daysBetween(p.since, p.until);
  return { since: addDays(p.since, -span), until: addDays(p.since, -1), label: 'Periodo anterior' };
}

/* ---------- Serie de ganancia diaria (Shopify + Meta) ---------- */

export type SeriesDay = {
  date: string;
  ventas_despachadas_total: number;
  ventas_entregadas_total: number;
  ventas_despachadas_pedidos: number;
  costo_producto_total: number;
  /** Costo del producto solo de lo que se entrega (ventas despachadas × efectividad de entrega). */
  costo_producto_entregado_total?: number;
  costo_flete_promedio_total: number;
  gasto_publicitario_total: number;
  /** OJO: es «ventas despachadas − publicidad». No descuenta producto ni flete: no es utilidad. */
  ganancia: number | null;
  /** Utilidad real del día: ventas entregadas − publicidad − costo del producto entregado − flete. */
  utilidad?: number | null;
};

export type SeriesResult = { ok: true; days: SeriesDay[]; currency: string | null } | { ok: false; error: string; notConnected: boolean };

export async function loadSeries(since: string, until: string): Promise<SeriesResult> {
  try {
    const r = await apiFetch(`/api/ganancia-diaria/series?since=${since}&until=${until}`);
    const j = (await r.json().catch(() => ({}))) as { days?: SeriesDay[]; ventas_currency?: string | null; error?: string; code?: string };
    if (!r.ok) return { ok: false, error: j.error || 'No se pudo leer la ganancia', notConnected: j.code === 'not_connected' };
    return { ok: true, days: Array.isArray(j.days) ? j.days : [], currency: j.ventas_currency || null };
  } catch {
    return { ok: false, error: 'Error de red al leer la ganancia', notConnected: false };
  }
}

export type SeriesTotals = {
  ventas: number;
  entregadas: number;
  pedidos: number;
  /** Costo del producto de todo lo despachado. */
  costoProducto: number;
  /** Costo del producto solo de lo entregado (el que entra en la utilidad). */
  costoProductoEntregado: number;
  flete: number;
  publicidad: number;
  /**
   * Utilidad antes de gastos fijos = ventas entregadas − costo del producto entregado − flete − publicidad.
   * (Antes era «despachadas − publicidad», que no descontaba producto ni flete y inflaba la utilidad.)
   */
  ganancia: number;
};

export function sumSeries(days: SeriesDay[], since: string, until: string): SeriesTotals {
  const t: SeriesTotals = { ventas: 0, entregadas: 0, pedidos: 0, costoProducto: 0, costoProductoEntregado: 0, flete: 0, publicidad: 0, ganancia: 0 };
  for (const d of days) {
    if (d.date < since || d.date > until) continue;
    const costoEnt = d.costo_producto_entregado_total ?? d.costo_producto_total ?? 0;
    t.ventas += d.ventas_despachadas_total || 0;
    t.entregadas += d.ventas_entregadas_total || 0;
    t.pedidos += d.ventas_despachadas_pedidos || 0;
    t.costoProducto += d.costo_producto_total || 0;
    t.costoProductoEntregado += costoEnt;
    t.flete += d.costo_flete_promedio_total || 0;
    t.publicidad += d.gasto_publicitario_total || 0;
    // Misma utilidad que calcula el servidor para Ganancia diaria; si un día no la trae, se calcula igual.
    t.ganancia +=
      d.utilidad != null
        ? d.utilidad
        : (d.ventas_entregadas_total || 0) - costoEnt - (d.costo_flete_promedio_total || 0) - (d.gasto_publicitario_total || 0);
  }
  return t;
}

/* ---------- Gastos fijos ---------- */

export type FixedExpense = {
  id: number;
  name: string;
  category: string | null;
  amount: number;
  frequency: 'mensual' | 'unico';
  start_date: string;
  end_date: string | null;
};

export async function loadFixedExpenses(): Promise<FixedExpense[]> {
  const r = await apiFetch('/api/fisico/gastos-fijos');
  const j = (await r.json().catch(() => ({}))) as { expenses?: FixedExpense[]; error?: string };
  if (!r.ok) throw new Error(j.error || 'No se pudieron leer los gastos fijos');
  return j.expenses || [];
}

/**
 * Gasto fijo que corresponde a un rango de fechas.
 * Mensual: se reparte por días (cada día cuenta 1/días del mes). Único: cuenta entero el día de su fecha.
 */
export function fixedExpensesInRange(list: FixedExpense[], since: string, until: string): number {
  let total = 0;
  for (const e of list) {
    if (e.frequency === 'unico') {
      if (e.start_date >= since && e.start_date <= until) total += e.amount;
      continue;
    }
    const from = e.start_date > since ? e.start_date : since;
    const to = e.end_date && e.end_date < until ? e.end_date : until;
    if (from > to) continue;
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const dt = parseYmd(d);
      const daysInMonth = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate();
      total += e.amount / daysInMonth;
    }
  }
  return total;
}

/* ---------- Logística ---------- */

export type DropiSummary =
  | { connected: false }
  | {
      connected: true;
      status: string;
      last_error: string | null;
      last_sync_at: string | null;
      pedidos: number;
      entregados: number;
      devoluciones: number;
      cancelados: number;
      en_transito: number;
      pendientes: number;
      ventas_entregadas: number;
      costo_producto: number;
      flete: number;
      tasa_entrega: number | null;
      productos: number;
      productos_sin_costo: number;
      entregados_con_costo: number;
      utilidad_estimada: number | null;
    };

export type LogisticsSummary = {
  days: number;
  since: string;
  dropi: DropiSummary;
  manual: {
    registros: number;
    despachados: number;
    entregados: number;
    devueltos: number;
    flete: number;
    recaudo: number;
    ultimo: string | null;
    tasa_entrega: number | null;
  };
  complementario: { guardados: number; completos: number; productos_sin_costo: number | null };
};

export async function loadLogisticsSummary(range: { since: string; until: string } | number): Promise<LogisticsSummary> {
  const qs = typeof range === 'number' ? `days=${range}` : `since=${range.since}&until=${range.until}`;
  const r = await apiFetch(`/api/fisico/logistica/resumen?${qs}`);
  const j = (await r.json().catch(() => ({}))) as LogisticsSummary & { error?: string };
  if (!r.ok) throw new Error(j.error || 'No se pudo leer la logística');
  return j;
}

/* ---------- Ciclos de venta (Marketing; la API sigue llamándose /api/embudos) ---------- */

export type FunnelStage = { key: string; label: string; value: number | null; prev: number | null };
export type Funnel = {
  id: string;
  kind: 'ads' | 'organic';
  channel: string;
  title: string;
  orderIndex: number;
  leadIndex: number | null;
  stages: FunnelStage[];
  spend: { cur: number; prev: number };
  revenue: { cur: number; prev: number };
  /** Valor de todos los pedidos creados (no solo entregados). */
  orderValue?: { cur: number; prev: number };
  post: {
    pedidos: number;
    sinConfirmar: number;
    porDespachar?: number;
    cancelados: number;
    devueltos: number;
    enCamino: number;
    entregados: number;
    /** Clientes distintos (por teléfono) y pedidos de clientes que ya habían comprado. */
    clientes?: number;
    recompras?: number;
  };
  /** Por día del rango: inversión, ventas entregadas y valor de cada etapa. */
  daily?: Array<{ date: string; spend: number; revenue?: number; values: Array<number | null> }>;
};
export type EmbudosData = {
  range: { days: number; since: string; until: string };
  currency: string | null;
  sources: {
    meta: { connected: boolean; ok: boolean; error: string | null };
    pancake: { connected: boolean; error: string | null };
    shopify: { connected: boolean; ok: boolean; error: string | null };
    dropi?: { connected: boolean; error: string | null; matched: number };
  };
  funnels: Funnel[];
};

/** Embudos de un rango libre (YYYY-MM-DD), con su rango de comparación. */
export async function loadEmbudosRange(r: { since: string; until: string; prevSince?: string; prevUntil?: string }, refresh = false): Promise<EmbudosData> {
  const qs = new URLSearchParams({ since: r.since, until: r.until });
  if (r.prevSince && r.prevUntil) {
    qs.set('prevSince', r.prevSince);
    qs.set('prevUntil', r.prevUntil);
  }
  if (refresh) qs.set('refresh', '1');
  const res = await apiFetch(`/api/embudos?${qs.toString()}`);
  const j = (await res.json().catch(() => ({}))) as EmbudosData & { error?: string };
  if (!res.ok) throw new Error(j.error || 'No se pudieron leer los datos de marketing');
  return j;
}

export async function loadEmbudos(days: number): Promise<EmbudosData> {
  const r = await apiFetch(`/api/embudos?days=${days}`);
  const j = (await r.json().catch(() => ({}))) as EmbudosData & { error?: string };
  if (!r.ok) throw new Error(j.error || 'No se pudieron leer los ciclos de venta');
  return j;
}

/* ---------- Escritura ---------- */

/** POST/PUT/DELETE con JSON; lanza Error con el mensaje del servidor. */
export async function sendJson<T = unknown>(path: string, method: 'POST' | 'PUT' | 'DELETE', body?: unknown): Promise<T> {
  const r = await apiFetch(path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(j.error || 'No se pudo guardar');
  return j;
}

/* ---------- Logística manual y complementario ---------- */

export type ManualEntry = {
  id: number;
  entry_date: string;
  carrier: string | null;
  despachados: number;
  entregados: number;
  devueltos: number;
  flete_total: number;
  recaudo_total: number;
  notes: string | null;
};

export async function loadManualEntries(since?: string, until?: string): Promise<ManualEntry[]> {
  const qs = since && until ? `?since=${since}&until=${until}` : '';
  const r = await apiFetch(`/api/fisico/logistica/manual${qs}`);
  const j = (await r.json().catch(() => ({}))) as { entries?: ManualEntry[]; error?: string };
  if (!r.ok) throw new Error(j.error || 'No se pudieron leer los registros');
  return j.entries || [];
}

export type ComplementProduct = {
  key: string;
  name: string;
  orders: number;
  units: number;
  delivered_units: number;
  unit_cost: number | null;
  avg_freight: number | null;
  updated_at: string | null;
};

export async function loadComplement(days = 180): Promise<{ connected: boolean; days: number; products: ComplementProduct[] }> {
  const r = await apiFetch(`/api/fisico/logistica/complementario?days=${days}`);
  const j = (await r.json().catch(() => ({}))) as { connected?: boolean; days?: number; products?: ComplementProduct[]; error?: string };
  if (!r.ok) throw new Error(j.error || 'No se pudieron leer los productos');
  return { connected: Boolean(j.connected), days: j.days || days, products: j.products || [] };
}

/** Lee un valor escrito a mano: «1.500.000», «1,500,000», «99,90» o «99.90». */
export function parseAmount(raw: string): number {
  const s = raw.replace(/[^\d.,-]/g, '');
  if (!s) return NaN;
  const m = s.match(/^(-?[\d.,]*?)[.,](\d{1,2})$/);
  if (m) return Number(`${m[1].replace(/[.,]/g, '') || '0'}.${m[2]}`);
  return Number(s.replace(/[.,]/g, ''));
}

/* ---------- Finanzas de ecommerce: ajustes, cascada P&G con Dropi y emparejado de productos ---------- */

export type FinanceSettings = {
  cod_collection_pct: number;
  gateway_pct: number;
  gateway_fixed: number;
  bank_tax_pct: number;
  return_freight_pct: number;
  saved?: boolean;
};

export async function loadFinanceConfig(): Promise<{ settings: FinanceSettings; defaults: FinanceSettings }> {
  const r = await apiFetch('/api/fisico/finanzas/config');
  const j = (await r.json().catch(() => ({}))) as { settings?: FinanceSettings; defaults?: FinanceSettings; error?: string };
  if (!r.ok || !j.settings || !j.defaults) throw new Error(j.error || 'No se pudieron leer los ajustes');
  return { settings: j.settings, defaults: j.defaults };
}

export type PygBlock = {
  pedidos: number;
  cancelados: number;
  devueltos: number;
  entregados: number;
  en_transito: number;
  pendientes: number;
  ventas_tienda: number;
  cancelados_monto: number;
  devueltos_monto: number;
  en_transito_monto: number;
  ingresos_reales: number;
  costo_producto: number;
  envio: number;
  devolucion: number;
  recaudo: number;
  pasarela: number;
  impuesto: number;
  margen_antes_publicidad: number;
};

export type PygDropi =
  | { connected: false }
  | {
      connected: true;
      since: string;
      until: string;
      cod: PygBlock;
      ant: PygBlock;
      total: PygBlock;
      cobertura: { productos: number; productos_sin_costo: number; entregados_sin_costo: number };
    };

export async function loadPygDropi(since: string, until: string): Promise<PygDropi> {
  const r = await apiFetch(`/api/fisico/finanzas/pyg-dropi?since=${since}&until=${until}`);
  const j = (await r.json().catch(() => ({}))) as PygDropi & { error?: string };
  if (!r.ok) throw new Error((j as { error?: string }).error || 'No se pudo calcular el resultado');
  return j;
}

export type ProductLink = { dropi_key: string; shopify_product_id: string };

export async function loadProductLinks(): Promise<ProductLink[]> {
  const r = await apiFetch('/api/fisico/finanzas/product-links');
  const j = (await r.json().catch(() => ({}))) as { links?: ProductLink[]; error?: string };
  if (!r.ok) throw new Error(j.error || 'No se pudieron leer los productos emparejados');
  return j.links || [];
}

/** Quita acentos, símbolos y mayúsculas para comparar nombres de producto. */
export function normalizeName(s: string): string[] {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1);
}

/** Parecido entre dos nombres (0 a 1): palabras en común sobre palabras en total. */
export function nameSimilarity(a: string, b: string): number {
  const A = new Set(normalizeName(a));
  const B = new Set(normalizeName(b));
  if (!A.size || !B.size) return 0;
  let common = 0;
  for (const w of A) if (B.has(w)) common += 1;
  return common / (A.size + B.size - common);
}

/* ---------- Comparativo por fuente (Dropi y Poscake desde el servidor; Shopify desde la serie de ganancia) ---------- */

export type SourceExtra = {
  connected: boolean;
  total?: PygBlock;
  daily?: Record<string, number>;
  estados?: { entregado: number; devuelto: number; cancelado: number; en_camino: number };
  pago?: { cod: number; ant: number; sin_dato: number };
  cobertura?: { productos: number; productos_sin_costo: number; entregados_sin_costo: number };
};

export type ComparativoResult = { since: string; until: string; settings: FinanceSettings; dropi: SourceExtra; poscake: SourceExtra };

export async function loadComparativo(since: string, until: string): Promise<ComparativoResult> {
  const r = await apiFetch(`/api/fisico/finanzas/comparativo?since=${since}&until=${until}`);
  const j = (await r.json().catch(() => ({}))) as ComparativoResult & { error?: string };
  if (!r.ok) throw new Error(j.error || 'No se pudo calcular el comparativo');
  return j;
}

/* ---------- Gastos del mes (presupuesto contra real) ---------- */

export type MonthExpense = { kind: 'admin' | 'fin'; category: string; budget: number; actual: number };
export type MonthData = { month: string; sales_goal: number; closed: boolean; items: MonthExpense[] };

export async function loadMonthExpenses(month: string): Promise<MonthData> {
  const r = await apiFetch(`/api/fisico/finanzas/gastos-mes?month=${month}`);
  const j = (await r.json().catch(() => ({}))) as MonthData & { error?: string };
  if (!r.ok) throw new Error(j.error || 'No se pudieron leer los gastos del mes');
  return j;
}

/* ---------- Vigencia de costos ---------- */

export type CostVersion = { valid_from: string; unit_cost: number | null; avg_freight: number | null };

export async function loadCostHistory(key: string): Promise<CostVersion[]> {
  const r = await apiFetch(`/api/fisico/logistica/complementario/historial?key=${encodeURIComponent(key)}`);
  const j = (await r.json().catch(() => ({}))) as { history?: CostVersion[]; error?: string };
  if (!r.ok) throw new Error(j.error || 'No se pudo leer el historial');
  return j.history || [];
}

/* ---------- Tablero de operación y rentabilidad (base Dropi) ---------- */

export type DayPick = { pedidos: number; ventas_tienda: number; ingresos_reales: number; margen: number };
export type TableroResult =
  | { connected: false }
  | {
      connected: true;
      since: string;
      until: string;
      cod: PygBlock;
      ant: PygBlock;
      total: PygBlock;
      cobertura: { productos: number; productos_sin_costo: number; entregados_sin_costo: number };
      daily: { d: string; cod: DayPick; ant: DayPick; total: DayPick }[];
    };

export async function loadTablero(since: string, until: string): Promise<TableroResult> {
  const r = await apiFetch(`/api/fisico/finanzas/tablero?since=${since}&until=${until}`);
  const j = (await r.json().catch(() => ({}))) as TableroResult & { error?: string };
  if (!r.ok) throw new Error((j as { error?: string }).error || 'No se pudo calcular el tablero');
  return j;
}
