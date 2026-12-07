import type { ReactNode } from 'react';
import {
  ArcElement,
  BarElement,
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
import { Line } from 'react-chartjs-2';
import { Link } from 'react-router-dom';
import { ComparePicker } from '../components/ComparePicker';
import { CurrencyPicker } from '../components/CurrencyPicker';
import { DateRangePicker } from '../components/DateRangePicker';
import { FilterMenu, type FilterDef } from '../components/FilterMenu';
import { ds } from '../design-system/ds';
import '../design-system/hoverCard.css';
import { IconRefresh } from '../design-system/icons';
import { Notice } from '../fisico/ui';
import { getOrgLocale } from '../utils/orgCurrency';
import type { CompareMode, DateRangeValue } from '../utils/dateRange';
import { buckets, change, cssColor, panel, round2, small, toolbarBtn, type Range, type WhopConnection } from './whopShared';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, BarElement, ArcElement, Tooltip, Filler);

/** Variación frente al período comparado (verde si mejora, rojo si empeora). */
export function Delta({ cur, prev, inverse, compare }: { cur: number; prev: number | undefined; inverse?: boolean; compare: boolean }) {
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

export function IconDot({ children, bg }: { children: ReactNode; bg: string }) {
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

export function SummaryCard({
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
    <div className="kv-hover-card" style={{ ...panel, flex: '1 1 280px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
        {icon}
        <span style={{ fontSize: 14, fontWeight: 600, color: ds.textPrimary }}>{title}</span>
        {right != null ? <span style={{ marginLeft: 'auto', fontSize: 16, fontWeight: 700, color: ds.textPrimary }}>{right}</span> : null}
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

/** Barra de filtros estilo Pancake: rango, comparación, filtros, moneda y recargar / conectar. */
export function WhopToolbar({
  range,
  onRange,
  compareMode,
  onCompare,
  filters,
  filterValue,
  onFilter,
  currency,
  conn,
  notConnected,
  loading,
  onReload,
  error,
}: {
  range: DateRangeValue;
  onRange: (v: DateRangeValue) => void;
  compareMode: CompareMode;
  onCompare: (v: CompareMode) => void;
  filters: FilterDef[];
  filterValue: Record<string, string>;
  onFilter: (v: Record<string, string>) => void;
  currency: { currency: string; setCurrency: (c: string) => void; rate: number | null; fxError: string | null; options: Array<{ code: string; label: string }> };
  cur: string;
  conn: WhopConnection | null;
  notConnected: boolean;
  loading: boolean;
  onReload: () => void;
  error: string | null;
}) {
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
        <DateRangePicker value={range} onChange={onRange} align="left" />
        <ComparePicker range={range} value={compareMode} onChange={onCompare} />
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <FilterMenu filters={filters} value={filterValue} onChange={onFilter} />
          <CurrencyNote currency={currency} />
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
            <button type="button" style={toolbarBtn} onClick={onReload} disabled={loading || !conn}>
              <IconRefresh />
              {loading ? 'Recargando…' : 'Recargar'}
            </button>
          )}
        </div>
      </div>
      {error ? <Notice tone="bad">{error}</Notice> : null}
    </>
  );
}

function CurrencyNote({
  currency: c,
}: {
  currency: { currency: string; setCurrency: (c: string) => void; rate: number | null; fxError: string | null; options: Array<{ code: string; label: string }> };
}) {
  const base = 'USD';
  return (
    <CurrencyPicker
      value={c.currency}
      options={c.options}
      onChange={c.setCurrency}
      note={
        c.currency === base ? (
          'Las cifras se ven tal cual las cobra Whop (USD).'
        ) : c.fxError ? (
          `${c.fxError} Se muestran en USD.`
        ) : c.rate ? (
          <>
            1 USD = {c.rate.toLocaleString(getOrgLocale(), { maximumFractionDigits: 2 })} {c.currency}, tasa del día.{' '}
            <a href="https://www.exchangerate-api.com" target="_blank" rel="noreferrer" style={{ color: ds.textMuted }}>
              Tasas de ExchangeRate-API
            </a>
          </>
        ) : (
          'Leyendo la tasa de cambio…'
        )
      }
    />
  );
}

export type MetricDef<T extends string> = { id: T; label: string; money?: boolean; inverse?: boolean; format?: (v: number) => string };

/** Franja de métricas (como Pancake): cada una con su cifra y % ; al pulsarla, el gráfico la muestra. */
export function MetricStrip<T extends string>({
  metrics,
  value,
  onChange,
  now,
  before,
  compare,
  fmt,
}: {
  metrics: MetricDef<T>[];
  value: T;
  onChange: (id: T) => void;
  now: Record<T, number>;
  before: Record<T, number> | null;
  compare: boolean;
  fmt: (v: number) => string;
}) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', borderBottom: `1px solid ${ds.borderRow}` }}>
      {metrics.map((m) => {
        const active = m.id === value;
        return (
          <button
            key={m.id}
            type="button"
            onClick={() => onChange(m.id)}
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
            <div title={m.label} style={{ ...small, color: active ? ds.brand : ds.textSecondary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{m.label}</div>
            <div style={{ fontSize: 16, fontWeight: 700, color: ds.textPrimary, marginTop: 6 }}>{m.format ? m.format(now[m.id]) : m.money ? fmt(now[m.id]) : now[m.id]}</div>
            <Delta cur={now[m.id]} prev={before?.[m.id]} inverse={m.inverse} compare={compare} />
          </button>
        );
      })}
    </div>
  );
}

/** Línea del rango elegido, con la comparación punteada. `valueOf` da el valor de un tramo. */
export function TrendChart({
  range,
  cmp,
  valueOf,
  isMoney,
  k,
  shownCur,
  fmtMoney,
}: {
  range: Range;
  cmp: Range | null;
  valueOf: (r: Range) => number;
  isMoney: boolean;
  k: number;
  shownCur: string;
  fmtMoney: (v: number, cur: string, compact?: boolean) => string;
}) {
  const brand = cssColor('--color-brand', '#7322ec');
  const muted = cssColor('--color-text-muted', '#6b7280');
  const grid = cssColor('--color-border-row', '#f0f1f3');
  const cb = buckets(range);
  const pb = cmp ? buckets(cmp) : [];
  const val = (r: Range) => (isMoney ? round2(valueOf(r) * k) : valueOf(r));
  const data: ChartData<'line'> = {
    labels: cb.map((b) => b.label),
    datasets: [
      {
        label: 'Rango elegido',
        data: cb.map(val),
        borderColor: brand,
        backgroundColor: 'rgba(115, 34, 236, 0.08)',
        fill: true,
        cubicInterpolationMode: 'monotone',
        pointRadius: cb.length > 31 ? 0 : 3,
        pointHoverRadius: 5,
        borderWidth: 2,
      },
      ...(cmp
        ? [
            {
              label: 'Comparación',
              data: cb.map((_, i) => (pb[i] ? val(pb[i]) : null)),
              borderColor: muted,
              borderDash: [5, 5],
              fill: false,
              cubicInterpolationMode: 'monotone' as const,
              pointRadius: 0,
              borderWidth: 1.5,
            },
          ]
        : []),
    ],
  };
  const options: ChartOptions<'line'> = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${isMoney ? fmtMoney(c.parsed.y ?? 0, shownCur) : c.parsed.y}` } },
    },
    scales: {
      x: { grid: { display: false }, ticks: { color: muted, maxRotation: 0, autoSkipPadding: 14 } },
      y: {
        beginAtZero: true,
        suggestedMax: isMoney ? 10 : 4,
        grid: { color: grid },
        border: { display: false },
        ticks: {
          color: muted,
          maxTicksLimit: 6,
          precision: isMoney ? undefined : 0,
          callback: (v) => (isMoney ? fmtMoney(Number(v), shownCur, true) : Number(v).toLocaleString(getOrgLocale())),
        },
      },
    },
  };
  return (
    <>
      <div style={{ height: 300, marginTop: 14 }}>
        <Line data={data} options={options} />
      </div>
      {cmp ? (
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
  );
}

/** Pestañas pequeñas (Resumen / …) como las de Pancake. */
export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: Array<{ id: T; label: string }> }) {
  return (
    <div style={{ display: 'inline-flex', gap: 2, padding: 3, borderRadius: 8, background: ds.bgSubtle, marginBottom: 12 }}>
      {tabs.map((t) => {
        const active = t.id === value;
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onChange(t.id)}
            style={{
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
            }}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

/** Lista con barra proporcional (ranking de productos, por ejemplo). */
export function BarList({ rows, empty }: { rows: Array<{ key: string; label: string; value: number; display: string; hint?: string }>; empty: string }) {
  const max = Math.max(0, ...rows.map((r) => r.value));
  if (!rows.length) return <div style={{ ...small, color: ds.textMuted, padding: '12px 0' }}>{empty}</div>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {rows.map((r) => (
        <div key={r.key}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 13 }}>
            <span style={{ color: ds.textPrimary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}</span>
            <strong style={{ color: ds.textPrimary, whiteSpace: 'nowrap' }}>{r.display}</strong>
          </div>
          <div style={{ height: 6, borderRadius: 999, background: ds.bgSubtle, marginTop: 6, overflow: 'hidden' }}>
            <div style={{ width: `${max ? Math.max(3, (r.value / max) * 100) : 0}%`, height: '100%', background: ds.brand, borderRadius: 999 }} />
          </div>
          {r.hint ? <div style={{ fontSize: 12, color: ds.textMuted, marginTop: 4 }}>{r.hint}</div> : null}
        </div>
      ))}
    </div>
  );
}
