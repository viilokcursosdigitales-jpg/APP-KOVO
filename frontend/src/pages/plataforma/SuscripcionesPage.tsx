import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import {
  ArcElement,
  CategoryScale,
  Chart as ChartJS,
  Filler,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
  type ChartData,
  type ChartOptions,
} from 'chart.js';
import { Doughnut, Line } from 'react-chartjs-2';
import { Link } from 'react-router-dom';
import { apiFetch, clearApiGetCache } from '../../auth/api';
import { useAuth } from '../../auth/AuthContext';
import { UsuariosActivosPanel } from './UsuariosActivosPanel';
import { DiscountPill, discountEnds, type Discount } from './discount';
import { ComparePicker } from '../../components/ComparePicker';
import { CurrencyPicker } from '../../components/CurrencyPicker';
import { DateRangePicker } from '../../components/DateRangePicker';
import { FilterMenu, type FilterDef } from '../../components/FilterMenu';
import { ds } from '../../design-system/ds';
import { IconRefresh, IconTrendingUp, IconUsers } from '../../design-system/icons';
import { inputSt, td, th } from '../../fisico/format';
import { Notice, Pill } from '../../fisico/ui';
import { CURRENCY_NAMES, getOrgCurrency, getOrgLocale } from '../../utils/orgCurrency';
import {
  addDays,
  compareRange,
  dateKey,
  parseKey,
  presetValue,
  rangeDays,
  type CompareMode,
  type DateRangeValue,
} from '../../utils/dateRange';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, ArcElement, Tooltip, Filler);

type Connection = { connected: boolean; status?: string; account_title?: string | null; last_error?: string | null };

type Membership = {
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
  offer?: string;
  discount?: Discount;
};

type Payment = {
  id: string;
  membership_id: string | null;
  status: string;
  amount: number | null;
  currency: string;
  created_at: string | null;
  failure_message: string | null;
};

type Payload = { memberships: Membership[]; payments: Payment[]; summary: { currency: string }; synced_at: string };
type Range = { from: string; to: string };

/** Estados de Whop en español, con su color. */
const STATUS: Record<string, { label: string; tone: 'good' | 'warn' | 'bad' | 'info' | 'neutral'; color: string }> = {
  active: { label: 'Activa', tone: 'good', color: '#2f8a12' },
  trialing: { label: 'En prueba', tone: 'info', color: '#1d5bd8' },
  past_due: { label: 'Pago fallido', tone: 'bad', color: '#d93838' },
  canceling: { label: 'Se cancela', tone: 'warn', color: '#f59e0b' },
  canceled: { label: 'Cancelada', tone: 'neutral', color: '#9ca3af' },
  expired: { label: 'Vencida', tone: 'neutral', color: '#cbd5e1' },
  completed: { label: 'Terminada', tone: 'neutral', color: '#64748b' },
  unresolved: { label: 'En disputa', tone: 'bad', color: '#b91c1c' },
  scheduled: { label: 'Programada', tone: 'info', color: '#60a5fa' },
  paused: { label: 'Pausada', tone: 'warn', color: '#fbbf24' },
};
const statusOf = (s: string) => STATUS[s] || { label: s || '—', tone: 'neutral' as const, color: '#9ca3af' };
const ENDED = ['canceled', 'expired', 'completed'];

const STATUS_FILTER: FilterDef = {
  id: 'estado',
  label: 'Estado',
  options: [
    { value: 'active', label: 'Activas' },
    { value: 'trialing', label: 'En prueba' },
    { value: 'past_due', label: 'Pago fallido' },
    { value: 'canceling', label: 'Se cancelan' },
    { value: 'ended', label: 'Canceladas' },
  ],
};
const matchStatus = (filter: string | undefined, s: string) =>
  !filter || (filter === 'ended' ? ENDED.includes(s) : s === filter);

function periodLabel(days: number | null) {
  if (!days) return '';
  if (days <= 8) return '/semana';
  if (days <= 31) return '/mes';
  if (days <= 95) return '/3 meses';
  if (days <= 190) return '/6 meses';
  if (days <= 370) return '/año';
  return ` cada ${days} días`;
}

const moneyFormats = new Map<string, Intl.NumberFormat>();
/** Monedas que se leen sin centavos. */
const NO_DECIMALS = ['COP', 'CLP', 'PYG', 'ARS', 'CRC', 'VES', 'JPY'];
const CURRENCY_KEY = 'kovo-subs-currency';

/** Importe con su moneda (los formatos se guardan para no crearlos en cada fila). */
function money(v: number | null | undefined, currency = 'USD', compact = false) {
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

const fmtDate = (s: string | null) =>
  s ? new Date(s).toLocaleDateString(getOrgLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

/** Día local (YYYY-MM-DD) de una fecha ISO. */
const dayOf = (s: string | null) => (s ? dateKey(new Date(s)) : null);
const inRange = (s: string | null, r: Range) => {
  const d = dayOf(s);
  return d != null && d >= r.from && d <= r.to;
};
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Ingreso mensual recurrente: precio llevado a 30 días, solo de las que siguen cobrándose. */
function monthlyValue(m: Membership) {
  if (m.price == null || !['active', 'past_due'].includes(m.status)) return 0;
  const days = m.period_days && m.period_days > 0 ? m.period_days : 30;
  return (m.price * 30) / days;
}

/* ---------- Métricas del rango ---------- */

type MetricId = 'cobrado' | 'pagos' | 'nuevas' | 'cancelaciones' | 'fallidos' | 'ticket';
const METRICS: Array<{ id: MetricId; label: string; money?: boolean; inverse?: boolean }> = [
  { id: 'cobrado', label: 'Cobrado', money: true },
  { id: 'pagos', label: 'Pagos' },
  { id: 'nuevas', label: 'Nuevas' },
  { id: 'cancelaciones', label: 'Cancelaciones', inverse: true },
  { id: 'fallidos', label: 'Pagos fallidos', inverse: true },
  { id: 'ticket', label: 'Valor medio', money: true },
];

function totals(memberships: Membership[], payments: Payment[], r: Range): Record<MetricId, number> & { fallidoImporte: number } {
  const paid = payments.filter((x) => x.status === 'paid' && (x.amount || 0) > 0 && inRange(x.created_at, r));
  const failed = payments.filter((x) => x.status === 'failed' && inRange(x.created_at, r));
  const cobrado = round2(paid.reduce((s, x) => s + (x.amount || 0), 0));
  return {
    cobrado,
    pagos: paid.length,
    nuevas: memberships.filter((m) => inRange(m.created_at, r)).length,
    cancelaciones: memberships.filter((m) => inRange(m.canceled_at, r)).length,
    fallidos: failed.length,
    fallidoImporte: round2(failed.reduce((s, x) => s + (x.amount || 0), 0)),
    ticket: paid.length ? round2(cobrado / paid.length) : 0,
  };
}

/** Tramos del gráfico: días hasta 62 días, si no, meses. */
function buckets(r: Range): Array<Range & { label: string }> {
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

/** Variación en %: null si no hay con qué comparar. */
function change(cur: number, prev: number | undefined): number | null {
  if (prev == null || prev === 0) return null;
  return ((cur - prev) / Math.abs(prev)) * 100;
}

function cssColor(name: string, fallback: string) {
  if (typeof window === 'undefined') return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

/* ---------- Piezas visuales ---------- */

const panel: CSSProperties = { background: ds.bgCard, borderRadius: 12, padding: '16px 18px', border: `1px solid ${ds.borderCard}` };
const soft: CSSProperties = { background: ds.bgSubtle, borderRadius: 10, padding: '12px 14px' };
const small: CSSProperties = { fontSize: 13, color: ds.textSecondary };

function Delta({ cur, prev, inverse, compare }: { cur: number; prev: number | undefined; inverse?: boolean; compare: boolean }) {
  if (!compare) return null;
  const c = change(cur, prev);
  if (c == null) return <div style={{ fontSize: 12, color: ds.textMuted, marginTop: 4 }}>-</div>;
  const up = c >= 0;
  const good = inverse ? !up : up;
  return (
    <div style={{ fontSize: 12, marginTop: 4, color: c === 0 ? ds.textMuted : good ? ds.successText : ds.dangerText }}>
      {up ? '↑' : '↓'} {Math.abs(c).toLocaleString(getOrgLocale(), { maximumFractionDigits: 2 })}%
    </div>
  );
}

function IconDot({ children, bg }: { children: ReactNode; bg: string }) {
  return (
    <span
      style={{
        width: 32,
        height: 32,
        borderRadius: 999,
        background: bg,
        color: '#fff',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontWeight: 700,
        fontSize: 15,
        flexShrink: 0,
      }}
    >
      {children}
    </span>
  );
}

function SummaryCard({
  icon,
  title,
  right,
  cols,
}: {
  icon: ReactNode;
  title: string;
  right?: ReactNode;
  cols: Array<{ label: string; value: ReactNode; color?: string; delta?: ReactNode }>;
}) {
  return (
    <div style={{ ...panel, flex: '1 1 280px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
        {icon}
        <span style={{ fontSize: 14, fontWeight: 600, color: ds.textPrimary }}>{title}</span>
        {right ? <span style={{ marginLeft: 'auto', fontSize: 16, fontWeight: 700, color: ds.textPrimary }}>{right}</span> : null}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        {cols.map((c) => (
          <div key={c.label}>
            <div style={small}>{c.label}</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: c.color || ds.textPrimary, marginTop: 4 }}>{c.value}</div>
            {c.delta}
          </div>
        ))}
      </div>
    </div>
  );
}

const toolbarBtn: CSSProperties = {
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

/* ---------- Página ---------- */

/** Suscripciones e ingresos (modelo Plataformas): tablero con lo que llega de Whop. En cero si aún no hay datos. */
export default function SuscripcionesPage() {
  const { user, organization } = useAuth();
  const isKovoOrg =
    String(user?.email || '').trim().toLowerCase() === 'cavimo25@gmail.com' && Number(organization?.id) === 14;
  const [conn, setConn] = useState<Connection | null>(null);
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [range, setRange] = useState<DateRangeValue>(() => presetValue('Desde inicio de mes hasta ahora'));
  const [compareMode, setCompareMode] = useState<CompareMode>('previous');
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [metric, setMetric] = useState<MetricId>('cobrado');
  const [tab, setTab] = useState<'resumen' | 'estado'>('resumen');
  const [query, setQuery] = useState('');

  const loadData = useCallback(async (refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const r = await apiFetch(`/api/whop-data/subscriptions${refresh ? '?refresh=1' : ''}`);
      const j = (await r.json().catch(() => ({}))) as Payload & { error?: string };
      if (!r.ok) throw new Error(j.error || 'No se pudieron leer las suscripciones de Whop');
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
      .then((j: Connection) => {
        if (!alive) return;
        setConn(j);
        if (j.connected && j.status !== 'reauth') void loadData();
      })
      .catch(() => alive && setConn({ connected: false }));
    return () => {
      alive = false;
    };
  }, [loadData]);

  const memberships = useMemo(() => data?.memberships ?? [], [data]);
  const payments = useMemo(() => data?.payments ?? [], [data]);
  const cur = data?.summary.currency || 'USD';

  // Moneda en que se ven las cifras (Whop cobra en USD; se convierte con la tasa del día).
  const [currency, setCurrencyState] = useState(() => localStorage.getItem(CURRENCY_KEY) || getOrgCurrency());
  const setCurrency = (c: string) => {
    localStorage.setItem(CURRENCY_KEY, c);
    setCurrencyState(c);
  };
  const [fx, setFx] = useState<{ key: string; rate: number; updated: string | null } | null>(null);
  const [fxError, setFxError] = useState<string | null>(null);
  useEffect(() => {
    if (currency === cur) return undefined;
    let alive = true;
    apiFetch(`/api/whop-data/fx?from=${cur}&to=${currency}`)
      .then(async (r) => {
        const j = (await r.json().catch(() => ({}))) as { rate?: number; updated?: string | null; error?: string };
        if (!alive) return;
        if (!r.ok || !j.rate) throw new Error(j.error || 'No se pudo leer la tasa de cambio.');
        setFx({ key: `${cur}>${currency}`, rate: j.rate, updated: j.updated ?? null });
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
  const cashFrom = (v: number | null, from: string) => (from === cur ? cash(v) : money(v, from));
  const currencyOptions = [...new Set([getOrgCurrency(), cur, 'USD'])].map((code) => ({
    code,
    label: CURRENCY_NAMES[code] || code,
  }));
  const cmp = useMemo(() => compareRange(range, compareMode), [range, compareMode]);
  const comparing = cmp != null;

  const products = useMemo(
    () => [...new Set(memberships.map((m) => m.product).filter(Boolean) as string[])].sort(),
    [memberships],
  );
  const filterDefs: FilterDef[] = useMemo(
    () => [{ id: 'producto', label: 'Producto', options: products.map((p) => ({ value: p, label: p })) }, STATUS_FILTER],
    [products],
  );

  // Las suscripciones que cumplen los filtros, y sus pagos.
  const subs = useMemo(
    () =>
      memberships.filter(
        (m) => (!filters.producto || m.product === filters.producto) && matchStatus(filters.estado, m.status),
      ),
    [memberships, filters],
  );
  const subsPayments = useMemo(() => {
    if (!filters.producto && !filters.estado) return payments;
    const ids = new Set(subs.map((m) => m.id));
    return payments.filter((x) => x.membership_id && ids.has(x.membership_id));
  }, [payments, subs, filters]);

  const now = totals(subs, subsPayments, range);
  const before = cmp ? totals(subs, subsPayments, cmp) : null;
  const count = (s: string) => subs.filter((m) => m.status === s).length;
  const mrr = round2(subs.reduce((s, m) => s + monthlyValue(m), 0));

  // Hoy
  const todayKey = dateKey(new Date());
  const todayRange = { from: todayKey, to: todayKey };
  const hoy = totals(subs, subsPayments, todayRange);
  const hourly = useMemo(() => {
    const h = Array.from({ length: 24 }, () => 0);
    for (const x of subsPayments) {
      if (x.status !== 'paid' || dayOf(x.created_at) !== todayKey) continue;
      h[new Date(x.created_at as string).getHours()] += x.amount || 0;
    }
    return h.map((v) => round2(v * k));
  }, [subsPayments, todayKey, k]);

  // Suscripciones vigentes en algún momento del rango (tabla y gráfico de estados)
  const inPeriod = useMemo(
    () =>
      subs.filter((m) => {
        const start = dayOf(m.created_at);
        const end = ENDED.includes(m.status) ? dayOf(m.canceled_at || m.current_period_end) : null;
        return (!start || start <= range.to) && (!end || end >= range.from);
      }),
    [subs, range.from, range.to],
  );
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q
      ? inPeriod.filter((m) => [m.customer_name, m.customer_email, m.product, m.id].some((v) => v && v.toLowerCase().includes(q)))
      : inPeriod;
  }, [inPeriod, query]);

  // Gráfico principal
  const brand = cssColor('--color-brand', '#1d5bd8');
  const muted = cssColor('--color-text-muted', '#6b7280');
  const grid = cssColor('--color-border-row', '#f0f1f3');
  const metricDef = METRICS.find((m) => m.id === metric) || METRICS[0];
  const lineData: ChartData<'line'> = useMemo(() => {
    const cb = buckets(range);
    const pb = cmp ? buckets(cmp) : [];
    const valueOf = (r: Range) => {
      const v = totals(subs, subsPayments, r)[metric];
      return METRICS.find((m) => m.id === metric)?.money ? round2(v * k) : v;
    };
    const datasets: ChartData<'line'>['datasets'] = [
      {
        label: 'Rango elegido',
        data: cb.map(valueOf),
        borderColor: brand,
        backgroundColor: 'rgba(29, 91, 216, 0.08)',
        fill: true,
        cubicInterpolationMode: 'monotone',
        pointRadius: cb.length > 31 ? 0 : 3,
        pointHoverRadius: 5,
        borderWidth: 2,
      },
    ];
    if (cmp) {
      datasets.push({
        label: 'Comparación',
        data: cb.map((_, i) => (pb[i] ? valueOf(pb[i]) : null)),
        borderColor: muted,
        borderDash: [5, 5],
        fill: false,
        cubicInterpolationMode: 'monotone',
        pointRadius: 0,
        borderWidth: 1.5,
      });
    }
    return { labels: cb.map((b) => b.label), datasets };
  }, [range, cmp, subs, subsPayments, metric, brand, muted, k]);

  const axisFmt = (v: number | string) => (metricDef.money ? money(Number(v), shownCur, true) : Number(v).toLocaleString(getOrgLocale()));
  const lineOptions: ChartOptions<'line'> = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          label: (c) => `${c.dataset.label}: ${metricDef.money ? money(c.parsed.y, shownCur) : c.parsed.y}`,
        },
      },
    },
    scales: {
      x: { grid: { display: false }, ticks: { color: muted, maxRotation: 0, autoSkipPadding: 14 } },
      y: {
        beginAtZero: true,
        suggestedMax: metricDef.money ? 10 : 4,
        grid: { color: grid },
        border: { dash: [4, 4], display: false },
        ticks: { color: muted, maxTicksLimit: 6, precision: metricDef.money ? undefined : 0, callback: axisFmt },
      },
    },
  };

  const hourData: ChartData<'line'> = {
    labels: hourly.map((_, i) => `${i}h`),
    datasets: [{ label: 'Cobrado', data: hourly, borderColor: brand, backgroundColor: 'rgba(29, 91, 216, 0.08)', fill: true, cubicInterpolationMode: 'monotone', pointRadius: 0, borderWidth: 2 }],
  };
  const hourOptions: ChartOptions<'line'> = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => money(c.parsed.y, shownCur) } } },
    scales: {
      x: { grid: { display: false }, ticks: { color: muted, maxRotation: 0, callback: (_v, i) => (i % 2 === 0 ? `${i}h` : '') } },
      y: { beginAtZero: true, suggestedMax: 10, grid: { color: grid }, ticks: { color: muted, maxTicksLimit: 4, callback: (v) => money(Number(v), shownCur, true) } },
    },
  };

  const statusCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of inPeriod) map.set(m.status, (map.get(m.status) || 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [inPeriod]);
  const doughnutData: ChartData<'doughnut'> = {
    labels: statusCounts.length ? statusCounts.map(([s]) => statusOf(s).label) : ['Sin suscripciones'],
    datasets: [
      {
        data: statusCounts.length ? statusCounts.map(([, n]) => n) : [1],
        backgroundColor: statusCounts.length ? statusCounts.map(([s]) => statusOf(s).color) : [grid],
        borderWidth: 0,
      },
    ],
  };

  const notConnected = conn != null && (!conn.connected || conn.status === 'reauth');
  const tabBtn = (active: boolean): CSSProperties => ({
    padding: '6px 12px',
    borderRadius: 6,
    border: 'none',
    background: active ? ds.bgCard : 'transparent',
    boxShadow: active ? '0 1px 2px rgba(15,23,42,0.12)' : 'none',
    color: active ? ds.brand : ds.textMuted,
    fontWeight: active ? 600 : 400,
    fontSize: 13,
    cursor: 'pointer',
    fontFamily: ds.font,
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Barra de filtros (como Pancake) */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
        <DateRangePicker value={range} onChange={setRange} align="left" />
        <ComparePicker range={range} value={compareMode} onChange={setCompareMode} />
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <FilterMenu filters={filterDefs} value={filters} onChange={setFilters} />
          <CurrencyPicker
            value={currency}
            options={currencyOptions}
            onChange={setCurrency}
            note={
              currency === cur ? (
                `Las cifras se ven tal cual las cobra Whop (${cur}).`
              ) : fxError ? (
                `${fxError} Se muestran en ${cur}.`
              ) : rate ? (
                <>
                  1 {cur} = {rate.toLocaleString(getOrgLocale(), { maximumFractionDigits: 2 })} {currency}, tasa del día.{' '}
                  <a href="https://www.exchangerate-api.com" target="_blank" rel="noreferrer" style={{ color: ds.textMuted }}>
                    Tasas de ExchangeRate-API
                  </a>
                </>
              ) : (
                'Leyendo la tasa de cambio…'
              )
            }
          />
          {notConnected ? (
            <Link
              to="/conexion-whop"
              style={{
                ...toolbarBtn,
                ...(conn?.status === 'reauth'
                  ? { borderColor: ds.dangerText, color: ds.dangerText }
                  : { background: ds.brand, borderColor: ds.brand, color: ds.textOnBrand, fontWeight: 600 }),
              }}
            >
              {conn?.status === 'reauth' ? 'Volver a conectar Whop' : 'Conectar Whop'}
            </Link>
          ) : (
            <button type="button" style={toolbarBtn} onClick={() => void loadData(true)} disabled={loading || !conn}>
              <IconRefresh />
              {loading ? 'Recargando…' : 'Recargar'}
            </button>
          )}
        </div>
      </div>

      {error ? <Notice tone="bad">{error}</Notice> : null}

      {/* Tarjetas de resumen */}
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
        <SummaryCard
          icon={
            <IconDot bg="#2f8a12">
              <IconTrendingUp />
            </IconDot>
          }
          title="Total cobrado"
          cols={[
            { label: 'Importe total', value: cash(now.cobrado,), color: ds.successText, delta: <Delta cur={now.cobrado} prev={before?.cobrado} compare={comparing} /> },
            { label: 'Pagos', value: now.pagos, delta: <Delta cur={now.pagos} prev={before?.pagos} compare={comparing} /> },
          ]}
        />
        <SummaryCard
          icon={<IconDot bg="#f59e0b">!</IconDot>}
          title="Pagos fallidos"
          cols={[
            { label: 'Importe total', value: cash(now.fallidoImporte,), color: '#d97706', delta: <Delta cur={now.fallidoImporte} prev={before?.fallidoImporte} compare={comparing} inverse /> },
            { label: 'Cantidad', value: now.fallidos, delta: <Delta cur={now.fallidos} prev={before?.fallidos} compare={comparing} inverse /> },
          ]}
        />
        <SummaryCard
          icon={
            <IconDot bg={ds.brand}>
              <IconUsers />
            </IconDot>
          }
          title="Suscripciones activas"
          right={count('active')}
          cols={[
            { label: 'Ingreso mensual recurrente', value: cash(mrr,) },
            { label: 'En prueba · Pago fallido', value: `${count('trialing')} · ${count('past_due')}` },
          ]}
        />
      </div>

      {/* Gráficos */}
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'stretch' }}>
        <div style={{ ...panel, flex: '2 1 560px', minWidth: 0 }}>
          <div style={{ display: 'inline-flex', gap: 2, padding: 3, borderRadius: 8, background: ds.bgSubtle, marginBottom: 12 }}>
            <button type="button" style={tabBtn(tab === 'resumen')} onClick={() => setTab('resumen')}>
              Resumen
            </button>
            <button type="button" style={tabBtn(tab === 'estado')} onClick={() => setTab('estado')}>
              Estado
            </button>
          </div>

          {tab === 'resumen' ? (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', borderBottom: `1px solid ${ds.borderRow}` }}>
                {METRICS.map((m) => {
                  const active = m.id === metric;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setMetric(m.id)}
                      style={{
                        flex: '1 1 110px',
                        minWidth: 0,
                        textAlign: 'right',
                        padding: '8px 14px 12px',
                        border: 'none',
                        borderRight: `1px solid ${ds.borderRow}`,
                        borderBottom: `2px solid ${active ? ds.brand : 'transparent'}`,
                        background: 'transparent',
                        cursor: 'pointer',
                        fontFamily: ds.font,
                      }}
                    >
                      <div style={{ ...small, color: active ? ds.brand : ds.textSecondary, whiteSpace: 'nowrap' }}>{m.label}</div>
                      <div style={{ fontSize: 16, fontWeight: 700, color: ds.textPrimary, marginTop: 6 }}>
                        {m.money ? cash(now[m.id],) : now[m.id]}
                      </div>
                      <Delta cur={now[m.id]} prev={before?.[m.id]} inverse={m.inverse} compare={comparing} />
                    </button>
                  );
                })}
              </div>
              <div style={{ height: 300, marginTop: 14 }}>
                <Line data={lineData} options={lineOptions} />
              </div>
              {comparing ? (
                <div style={{ display: 'flex', gap: 16, justifyContent: 'center', marginTop: 8, fontSize: 12, color: ds.textMuted }}>
                  <span>
                    <span style={{ display: 'inline-block', width: 16, height: 2, background: brand, verticalAlign: 'middle', marginRight: 6 }} />
                    Rango elegido
                  </span>
                  <span>
                    <span style={{ display: 'inline-block', width: 16, borderTop: `2px dashed ${muted}`, verticalAlign: 'middle', marginRight: 6 }} />
                    Comparación
                  </span>
                </div>
              ) : null}
            </>
          ) : (
            <div style={{ display: 'flex', gap: 24, alignItems: 'center', flexWrap: 'wrap', minHeight: 300 }}>
              <div style={{ width: 240, height: 240, position: 'relative' }}>
                <Doughnut
                  data={doughnutData}
                  options={{ responsive: true, maintainAspectRatio: false, cutout: '68%', plugins: { legend: { display: false }, tooltip: { enabled: statusCounts.length > 0 } } }}
                />
                <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
                  <span style={{ fontSize: 26, fontWeight: 700, color: ds.textPrimary }}>{inPeriod.length}</span>
                  <span style={small}>suscripciones</span>
                </div>
              </div>
              <div style={{ flex: 1, minWidth: 220, display: 'flex', flexDirection: 'column', gap: 10 }}>
                {(statusCounts.length ? statusCounts : [['active', 0] as [string, number]]).map(([s, n]) => (
                  <div key={s} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14 }}>
                    <span style={{ width: 10, height: 10, borderRadius: 999, background: statusOf(s).color }} />
                    <span style={{ color: ds.textPrimary }}>{statusOf(s).label}</span>
                    <span style={{ marginLeft: 'auto', fontWeight: 700, color: ds.textPrimary }}>{n}</span>
                    <span style={{ width: 52, textAlign: 'right', color: ds.textMuted, fontSize: 12 }}>
                      {inPeriod.length ? `${Math.round((n / inPeriod.length) * 100)}%` : '0%'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div style={{ ...panel, flex: '1 1 300px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: ds.textPrimary }}>Estadísticas de hoy</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div style={soft}>
              <div style={small}>Cobrado</div>
              <div style={{ fontSize: 17, fontWeight: 700, color: ds.textPrimary, marginTop: 6 }}>{cash(hoy.cobrado,)}</div>
            </div>
            <div style={soft}>
              <div style={small}>Pagos</div>
              <div style={{ fontSize: 17, fontWeight: 700, color: ds.textPrimary, marginTop: 6 }}>{hoy.pagos}</div>
            </div>
          </div>
          <div style={{ flex: 1, minHeight: 200 }}>
            <Line data={hourData} options={hourOptions} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div style={soft}>
              <div style={small}>Nuevas</div>
              <div style={{ fontSize: 17, fontWeight: 700, color: ds.textPrimary, marginTop: 6 }}>{hoy.nuevas}</div>
            </div>
            <div style={soft}>
              <div style={small}>Pagos fallidos</div>
              <div style={{ fontSize: 17, fontWeight: 700, color: hoy.fallidos ? ds.dangerText : ds.textPrimary, marginTop: 6 }}>{hoy.fallidos}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Tabla */}
      <div style={panel}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
          <span style={{ fontSize: 15, fontWeight: 700, color: ds.textPrimary }}>Suscripciones</span>
          <span style={{ fontSize: 13, color: ds.textMuted }}>{rows.length}</span>
          <input
            style={{ ...inputSt, width: 260, marginLeft: 'auto' }}
            placeholder="Buscar cliente, correo o producto"
            aria-label="Buscar suscripción"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr>
                <th style={th}>Cliente</th>
                <th style={th}>Producto</th>
                <th style={th}>Precio</th>
                <th style={th}>Oferta</th>
                <th style={th}>Descuento</th>
                <th style={th}>Descuento vence</th>
                <th style={th}>Estado</th>
                <th style={th}>Desde</th>
                <th style={th}>Próximo cobro / fin</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => {
                const st = statusOf(m.status);
                const ended = ENDED.includes(m.status);
                return (
                  <tr key={m.id}>
                    <td style={td}>
                      <div style={{ fontWeight: 600, color: ds.textPrimary }}>{m.customer_name || 'Cliente de Whop'}</div>
                      <div style={{ fontSize: 12, color: ds.textMuted }}>{m.customer_email || m.id}</div>
                    </td>
                    <td style={td}>{m.product || '—'}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>
                      {m.price != null ? `${cashFrom(m.price, m.currency)}${periodLabel(m.period_days)}` : '—'}
                    </td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>{m.offer || '—'}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>
                      <DiscountPill discount={m.discount} />
                    </td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>{discountEnds(m.discount)}</td>
                    <td style={td}>
                      <Pill tone={st.tone}>{st.label}</Pill>
                    </td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(m.created_at)}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>
                      {ended ? `Terminó ${fmtDate(m.canceled_at || m.current_period_end)}` : fmtDate(m.current_period_end)}
                    </td>
                  </tr>
                );
              })}
              {!rows.length ? (
                <tr>
                  <td style={{ ...td, color: ds.textMuted, textAlign: 'center', padding: '28px 10px' }} colSpan={9}>
                    {loading ? 'Cargando…' : 'Sin suscripciones en este rango.'}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>

      {isKovoOrg ? <UsuariosActivosPanel panel={panel} /> : null}
    </div>
  );
}
