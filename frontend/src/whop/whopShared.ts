import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { apiFetch, clearApiGetCache } from '../auth/api';
import { ds } from '../design-system/ds';
import { CURRENCY_NAMES, getOrgCurrency, getOrgLocale } from '../utils/orgCurrency';
import { addDays, dateKey, parseKey, rangeDays } from '../utils/dateRange';

/** Datos de Whop compartidos por los tableros de Servicios, Plataformas y Coaching y cursos. */

export type WhopConnection = { connected: boolean; status?: string; account_title?: string | null; last_error?: string | null };

export type WhopMembership = {
  id: string;
  status: string;
  product: string | null;
  plan_id: string | null;
  price: number | null;
  currency: string;
  period_days: number | null;
  created_at: string | null;
  current_period_end: string | null;
  canceled_at: string | null;
  cancel_at_period_end: boolean;
  cancellation_reason: string | null;
  customer_name: string | null;
  customer_email: string | null;
};

export type WhopPayment = {
  id: string;
  membership_id: string | null;
  status: string;
  amount: number | null;
  currency: string;
  created_at: string | null;
  failure_message: string | null;
  name?: string | null;
  email?: string | null;
  product?: string | null;
  plan_id?: string | null;
  plan_title?: string | null;
  user_id?: string | null;
  billing_reason?: string | null;
  refunded_amount?: number | null;
};

export type WhopPayload = { memberships: WhopMembership[]; payments: WhopPayment[]; summary: { currency: string }; synced_at: string };
export type Range = { from: string; to: string };

/* ---------- Formatos ---------- */

const moneyFormats = new Map<string, Intl.NumberFormat>();
/** Monedas que se leen sin centavos. */
const NO_DECIMALS = ['COP', 'CLP', 'PYG', 'ARS', 'CRC', 'VES', 'JPY'];
const CURRENCY_KEY = 'kovo-subs-currency';

/** Importe con su moneda (los formatos se guardan para no crearlos en cada fila). */
export function money(v: number | null | undefined, currency = 'USD', compact = false) {
  if (v == null || !Number.isFinite(v)) return '—';
  const key = `${currency}|${compact}`;
  let f = moneyFormats.get(key);
  if (!f) {
    const extra: Intl.NumberFormatOptions = compact
      ? { notation: 'compact', maximumFractionDigits: 1 }
      : NO_DECIMALS.includes(currency)
        ? { minimumFractionDigits: 0, maximumFractionDigits: 0 }
        : { maximumFractionDigits: 2 };
    try {
      f = new Intl.NumberFormat(getOrgLocale(), { style: 'currency', currency, ...extra });
    } catch {
      f = new Intl.NumberFormat(getOrgLocale(), extra);
    }
    moneyFormats.set(key, f);
  }
  return f.format(v);
}

export const fmtDate = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleDateString(getOrgLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

/** Día local (YYYY-MM-DD) de una fecha ISO. */
export const dayOf = (s: string | null | undefined) => (s ? dateKey(new Date(s)) : null);
export const inRange = (s: string | null | undefined, r: Range) => {
  const d = dayOf(s);
  return d != null && d >= r.from && d <= r.to;
};
export const round2 = (n: number) => Math.round(n * 100) / 100;
export const daysSince = (s: string | null | undefined) => (s ? Math.max(0, Math.floor((Date.now() - Date.parse(s)) / 86400000)) : 0);

/** Variación en %: null si no hay con qué comparar. */
export function change(cur: number, prev: number | undefined): number | null {
  if (prev == null || prev === 0) return null;
  return ((cur - prev) / Math.abs(prev)) * 100;
}

export function cssColor(name: string, fallback: string) {
  if (typeof window === 'undefined') return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

/** Tramos del gráfico: días hasta 62 días, si no, meses. */
export function buckets(r: Range): Array<Range & { label: string }> {
  const out: Array<Range & { label: string }> = [];
  const loc = getOrgLocale();
  if (rangeDays(r) <= 62) {
    for (let d = parseKey(r.from); dateKey(d) <= r.to; d = addDays(d, 1)) {
      const k = dateKey(d);
      out.push({ from: k, to: k, label: d.toLocaleDateString(loc, { day: 'numeric', month: 'short' }) });
    }
    return out;
  }
  let d = parseKey(r.from);
  d = new Date(d.getFullYear(), d.getMonth(), 1);
  while (dateKey(d) <= r.to) {
    const end = new Date(d.getFullYear(), d.getMonth() + 1, 0);
    out.push({
      from: dateKey(d) < r.from ? r.from : dateKey(d),
      to: dateKey(end) > r.to ? r.to : dateKey(end),
      label: d.toLocaleDateString(loc, { month: 'short', year: '2-digit' }),
    });
    d = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  }
  return out;
}

/* ---------- Estilos comunes ---------- */

export const panel: CSSProperties = { background: ds.bgCard, borderRadius: 12, padding: '16px 18px', border: `1px solid ${ds.borderCard}` };
export const soft: CSSProperties = { background: ds.bgSubtle, borderRadius: 10, padding: '12px 14px' };
export const small: CSSProperties = { fontSize: 13, color: ds.textSecondary };
export const toolbarBtn: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  padding: '8px 14px',
  borderRadius: 8,
  border: `1px solid ${ds.borderCard}`,
  background: ds.bgCard,
  color: ds.textPrimary,
  fontSize: 13,
  cursor: 'pointer',
  fontFamily: ds.font,
  whiteSpace: 'nowrap',
  textDecoration: 'none',
};

/* ---------- Datos de Whop ---------- */

/** Conexión y datos de Whop de la empresa (los lee al abrir la página). */
export function useWhopData() {
  const [conn, setConn] = useState<WhopConnection | null>(null);
  const [data, setData] = useState<WhopPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const loadData = useCallback(async (refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const r = await apiFetch(`/api/whop-data/subscriptions${refresh ? '?refresh=1' : ''}`);
      const j = (await r.json().catch(() => ({}))) as WhopPayload & { error?: string };
      if (!r.ok) throw new Error(j.error || 'No se pudieron leer los datos de Whop');
      setData(j);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    clearApiGetCache('/api/whop-data');
    apiFetch(`/api/whop-data/connection?_=${Date.now()}`)
      .then((r) => r.json().catch(() => ({ connected: false })))
      .then((j: WhopConnection) => {
        if (!alive) return;
        setConn(j);
        if (j.connected && j.status !== 'reauth') void loadData();
      })
      .catch(() => alive && setConn({ connected: false }));
    return () => {
      alive = false;
    };
  }, [loadData]);

  const notConnected = conn != null && (!conn.connected || conn.status === 'reauth');
  return { conn, data, error, loading, loadData, notConnected };
}

/** Moneda en que se ven las cifras: Whop cobra en USD y se convierte con la tasa del día. */
export function useDisplayCurrency(cur: string) {
  const [currency, setCurrencyState] = useState(() => localStorage.getItem(CURRENCY_KEY) || getOrgCurrency());
  const setCurrency = (c: string) => {
    localStorage.setItem(CURRENCY_KEY, c);
    setCurrencyState(c);
  };
  const [fx, setFx] = useState<{ key: string; rate: number } | null>(null);
  const [fxError, setFxError] = useState<string | null>(null);
  useEffect(() => {
    if (currency === cur) return undefined;
    let alive = true;
    apiFetch(`/api/whop-data/fx?from=${cur}&to=${currency}`)
      .then(async (r) => {
        const j = (await r.json().catch(() => ({}))) as { rate?: number; error?: string };
        if (!alive) return;
        if (!r.ok || !j.rate) throw new Error(j.error || 'No se pudo leer la tasa de cambio.');
        setFx({ key: `${cur}>${currency}`, rate: j.rate });
        setFxError(null);
      })
      .catch((e: Error) => alive && setFxError(e.message));
    return () => {
      alive = false;
    };
  }, [cur, currency]);
  const rate = currency === cur ? 1 : fx?.key === `${cur}>${currency}` ? fx.rate : null;
  // Si aún no hay tasa (o falló), se enseña en la moneda original.
  const shownCur = rate == null ? cur : currency;
  const k = rate ?? 1;
  const cash = (v: number | null | undefined, compact = false) => money(v == null ? v : v * k, shownCur, compact);
  const options = [...new Set([getOrgCurrency(), cur, 'USD'])].map((code) => ({ code, label: CURRENCY_NAMES[code] || code }));
  return { currency, setCurrency, rate, fxError, shownCur, k, cash, options };
}

/** Tablero al que llegan los datos de Whop según el modelo de negocio de la empresa. */
export function whopTarget(model: string | null | undefined) {
  if (model === 'servicio') return { to: '/cobros-proyectos', label: 'Cobros de proyectos', cta: 'Ver cobros', what: 'anticipos y pagos finales' };
  if (model === 'coaching') return { to: '/ventas-cursos', label: 'Ventas de cursos', cta: 'Ver ventas', what: 'ventas y alumnos' };
  return { to: '/suscripciones', label: 'Suscripciones e ingresos', cta: 'Ver suscripciones', what: 'suscripciones y pagos' };
}
