import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { apiFetch, clearApiGetCache } from '../../auth/api';
import { ds } from '../../design-system/ds';

/** Llamada a /api/personal: sin caché en lecturas y con el mensaje de error del servidor. */
export async function pf<T = unknown>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const method = init?.method || 'GET';
  const url = method === 'GET' ? `/api/personal${path}${path.includes('?') ? '&' : '?'}_=${Date.now()}` : `/api/personal${path}`;
  const r = await apiFetch(url, { method, ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}) });
  const j = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok) throw new Error(j.error || 'No se pudo completar la acción');
  if (method !== 'GET') clearApiGetCache();
  return j as T;
}

/** Carga datos y los vuelve a pedir cuando cambia `key` o se llama a `reload`. */
export function useLoad<T>(loader: () => Promise<T>, key: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const loaderRef = useRef(loader);
  useEffect(() => {
    loaderRef.current = loader;
  });
  useEffect(() => {
    let alive = true;
    loaderRef
      .current()
      .then((d) => {
        if (alive) {
          setData(d);
          setError(null);
        }
      })
      .catch((e: Error) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [key, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, reload };
}

// Pesos colombianos: punto para los miles, coma para los decimales y siempre dos decimales ($ 1.100.000,00).
const copOpts = { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' } as const;
const copFmt = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', ...copOpts });
const numFmt = new Intl.NumberFormat('es-CO', copOpts);
export const cop = (n: number) => copFmt.format(n);
/** Solo el número, sin el signo $ (para tablas anchas y casillas de texto). */
export const num2 = (n: number) => numFmt.format(n);
export const copSigned = (n: number) => `${n > 0 ? '+' : n < 0 ? '-' : ''}${copFmt.format(Math.abs(n))}`;

export function currentMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
export function shiftMonth(ym: string, delta: number) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
const MONTH_NAMES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export function monthLabel(ym: string, short = false) {
  const [y, m] = ym.split('-').map(Number);
  const name = MONTH_NAMES[m - 1] || ym;
  return short ? name.slice(0, 3) : `${name} ${y}`;
}
export const todayYmd = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const BANK_LABEL: Record<string, string> = { nequi: 'Nequi', nu: 'Nu', bancolombia: 'Bancolombia', otro: 'Otra cuenta' };

export const card: CSSProperties = {
  background: ds.bgCard,
  border: `1px solid ${ds.borderCard}`,
  borderRadius: 14,
  padding: '16px 18px',
};
export const input: CSSProperties = {
  padding: '8px 10px',
  borderRadius: 8,
  border: `1px solid ${ds.borderCard}`,
  background: ds.bgCard,
  color: ds.textPrimary,
  fontSize: 13,
  fontFamily: ds.font,
  boxSizing: 'border-box',
};
export const btn: CSSProperties = {
  padding: '8px 14px',
  borderRadius: 8,
  border: `1px solid ${ds.borderCard}`,
  background: ds.bgCard,
  color: ds.textPrimary,
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
  fontFamily: ds.font,
};
export const btnPrimary: CSSProperties = { ...btn, border: 'none', background: ds.brand, color: ds.textOnBrand };
export const th: CSSProperties = { textAlign: 'left', fontWeight: 600, fontSize: 12, color: ds.textMuted, padding: '6px 8px' };
export const td: CSSProperties = { padding: '9px 8px', borderTop: `1px solid ${ds.borderRow}`, fontSize: 13, color: ds.textPrimary, verticalAlign: 'middle' };

export type Account = { id: number; name: string; bank: string; movements?: number; last_date?: string | null };
export type Tx = {
  id: number;
  occurred_on: string;
  description: string;
  amount: number;
  category: string;
  source: string;
  account_id: number | null;
  account_name: string | null;
  bank: string | null;
};
export type Analytics = {
  month: string;
  series: { month: string; income: number; expense: number; cumulative: number }[];
  by_category: { category: string; amount: number }[];
  budget_vs_real: { category: string; budget: number; spent: number }[];
  prev_by_category?: { category: string; amount: number }[];
  daily?: { day: number; amount: number }[];
  recurring: { name: string; category: string; monthly: number; months_seen: number; last_month: string }[];
};


/** Fila de una tabla agrupada: una categoría (suma de sus gastos) o un gasto. */
export type Entry = { kind: 'group' | 'item'; name: string; items: string[]; indent: boolean };
/**
 * Ordena los gastos por categoría. Una categoría con un solo gasto del mismo nombre se muestra como una fila simple
 * (así quedan las categorías de siempre).
 */
export function buildEntries(items: string[], parents: Record<string, string>): Entry[] {
  const order: string[] = [];
  const by = new Map<string, string[]>();
  for (const i of items) {
    const g = parents[i] || i;
    if (!by.has(g)) { by.set(g, []); order.push(g); }
    by.get(g)!.push(i);
  }
  return order.flatMap((g): Entry[] => {
    const list = by.get(g)!;
    if (list.length === 1 && list[0] === g) return [{ kind: 'item', name: g, items: list, indent: false }];
    return [{ kind: 'group', name: g, items: list, indent: false }, ...list.map((n): Entry => ({ kind: 'item', name: n, items: [n], indent: true }))];
  });
}
/** Cómo se ve un gasto en una lista: «Alimentación › Mercado», o solo el nombre si la categoría se llama igual. */
export const itemLabel = (name: string, parents?: Record<string, string>) => (parents && parents[name] && parents[name] !== name ? `${parents[name]} › ${name}` : name);
