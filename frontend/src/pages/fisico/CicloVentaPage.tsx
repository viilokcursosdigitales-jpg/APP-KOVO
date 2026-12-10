import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ComparePicker } from '../../components/ComparePicker';
import { DateRangePicker } from '../../components/DateRangePicker';
import { FilterMenu, type FilterDef } from '../../components/FilterMenu';
import { ds } from '../../design-system/ds';
import '../../design-system/hoverCard.css';
import { IconCart, IconMegaphone, IconRefresh, IconTrendingUp, IconUsers } from '../../design-system/icons';
import { EmbudoEtapasPanel, type ConfigSection } from './EmbudoEtapasPanel';
import { loadEmbudosRange, type EmbudosData, type Funnel } from '../../fisico/data';
import { td, th, useFmt, type Fmt } from '../../fisico/format';
import { Notice, Pill } from '../../fisico/ui';
import { compareRange, presetValue, type CompareMode, type DateRangeValue } from '../../utils/dateRange';
import { BarList, Delta, IconDot, MetricStrip, SummaryCard, Tabs, TrendChart, type MetricDef } from '../../whop/WhopDashboardUi';
import { money, panel, small, toolbarBtn, type Range } from '../../whop/whopShared';

/* ---------- Etapas del ciclo de venta, del anuncio a la recompra ---------- */

type Phase = 'Anuncio' | 'Interés' | 'Venta' | 'Entrega' | 'Fidelización';
type StageDef = { key: string; label: string; phase: Phase };
type Channel = 'web' | 'whatsapp';

const CYCLE: Record<Channel, StageDef[]> = {
  web: [
    { key: 'impresiones', label: 'Impresiones', phase: 'Anuncio' },
    { key: 'clics', label: 'Clics', phase: 'Anuncio' },
    { key: 'visitas', label: 'Visitas a la página', phase: 'Interés' },
    { key: 'carrito', label: 'Agregar al carrito', phase: 'Interés' },
    { key: 'pago_iniciado', label: 'Pago iniciado', phase: 'Interés' },
    { key: 'compras', label: 'Compras', phase: 'Venta' },
    { key: 'confirmadas', label: 'Confirmadas', phase: 'Venta' },
    { key: 'entregadas', label: 'Entregadas', phase: 'Entrega' },
    { key: 'recompra', label: 'Recompras', phase: 'Fidelización' },
  ],
  whatsapp: [
    { key: 'impresiones', label: 'Impresiones', phase: 'Anuncio' },
    { key: 'clics', label: 'Clics', phase: 'Anuncio' },
    { key: 'conversaciones', label: 'Conversaciones', phase: 'Interés' },
    { key: 'con_datos', label: 'Con datos del cliente', phase: 'Interés' },
    { key: 'pedidos', label: 'Pedidos', phase: 'Venta' },
    { key: 'confirmados', label: 'Confirmados', phase: 'Venta' },
    { key: 'entregados', label: 'Entregados', phase: 'Entrega' },
    { key: 'recompra', label: 'Recompras', phase: 'Fidelización' },
  ],
};

/** Índices fijos dentro del ciclo: dónde empieza el interés, el pedido y la entrega. */
const IDX: Record<Channel, { lead: number; order: number; delivered: number }> = {
  web: { lead: 2, order: 5, delivered: 7 },
  whatsapp: { lead: 2, order: 4, delivered: 6 },
};

const CHANNELS: Array<{ id: Channel; title: string; icon: ReactNode; color: string; connect: string; empty: string }> = [
  { id: 'web', title: 'Sitio web', icon: <IconCart />, color: ds.brand, connect: 'Conectar tienda', empty: 'Conecta tu tienda y tu canal de marketing para llenar este ciclo.' },
  { id: 'whatsapp', title: 'WhatsApp', icon: <IconMegaphone />, color: '#25a244', connect: 'Conectar WhatsApp API', empty: 'Conecta tu WhatsApp API para llenar este ciclo.' },
];

type CycleRow = StageDef & { value: number; prev: number | null };
type Cycle = { rows: CycleRow[]; spend: number; prevSpend: number; revenue: number; prevRevenue: number; clientes: number; post: typeof EMPTY_POST };

const EMPTY_POST = { pedidos: 0, sinConfirmar: 0, porDespachar: 0, cancelados: 0, devueltos: 0, enCamino: 0, entregados: 0, clientes: 0, recompras: 0 };

/** Suma los embudos del canal por clave de etapa (anuncios + orgánico). */
function buildCycle(funnels: Funnel[], channel: Channel): Cycle {
  const post = { ...EMPTY_POST };
  let spend = 0;
  let prevSpend = 0;
  let revenue = 0;
  let prevRevenue = 0;
  const sum = new Map<string, { v: number; p: number; hasPrev: boolean }>();
  for (const f of funnels) {
    spend += f.spend.cur || 0;
    prevSpend += f.spend.prev || 0;
    revenue += f.revenue.cur || 0;
    prevRevenue += f.revenue.prev || 0;
    for (const s of f.stages) {
      const cur = sum.get(s.key) || { v: 0, p: 0, hasPrev: false };
      cur.v += s.value || 0;
      if (s.prev != null) {
        cur.p += s.prev;
        cur.hasPrev = true;
      }
      sum.set(s.key, cur);
    }
    const p = f.post || {};
    for (const k of Object.keys(post) as Array<keyof typeof post>) post[k] += Number(p[k]) || 0;
  }
  const rows = CYCLE[channel].map((d) => {
    if (d.key === 'recompra') return { ...d, value: post.recompras, prev: null };
    const s = sum.get(d.key);
    return { ...d, value: s ? s.v : 0, prev: s && s.hasPrev ? s.p : null };
  });
  return { rows, spend, prevSpend, revenue, prevRevenue, clientes: post.clientes, post };
}

const rate = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);
const per = (a: number, b: number) => (b > 0 ? a / b : null);

/** KPI clave de cada etapa (lo que mira un trafficker en ese punto del ciclo). */
function stageKpis(c: Cycle, ch: Channel, i: number, fmt: Fmt): Array<{ label: string; value: string }> {
  const r = c.rows;
  const v = r[i].value;
  const { lead, order, delivered } = IDX[ch];
  switch (r[i].key) {
    case 'impresiones':
      return [
        { label: 'Inversión', value: fmt.money(c.spend) },
        { label: 'CPM', value: fmt.money(per(c.spend * 1000, v)) },
      ];
    case 'clics':
      return [
        { label: 'CTR', value: fmt.pct(rate(v, r[0].value), 2) },
        { label: 'CPC', value: fmt.money(per(c.spend, v)) },
      ];
    default:
      break;
  }
  if (i === lead) return [{ label: ch === 'web' ? 'Costo por visita' : 'Costo por conversación', value: fmt.money(per(c.spend, v)) }];
  if (i === order)
    return [
      { label: 'Conversión', value: fmt.pct(rate(v, r[lead].value)) },
      { label: 'CPA', value: fmt.money(per(c.spend, v)) },
    ];
  if (i === delivered)
    return [
      { label: 'Tasa de entrega', value: fmt.pct(rate(v, r[order].value), 0) },
      { label: 'ROAS', value: fmt.ratio(per(c.revenue, c.spend)) },
    ];
  if (r[i].key === 'recompra')
    return [
      { label: 'Tasa de recompra', value: fmt.pct(rate(v, r[order].value)) },
      { label: 'Clientes', value: fmt.n(c.clientes) },
    ];
  return [];
}

/* ---------- Gráfico en forma de embudo ---------- */

function CycleFunnel({ cycle, channel, fmt, compare }: { cycle: Cycle; channel: Channel; fmt: Fmt; compare: boolean }) {
  const rows = cycle.rows;
  // Barras alineadas a la izquierda, proporcionales al valor más alto del ciclo (mínimo visible del 3 %).
  const max = Math.max(1, ...rows.map((r) => r.value || 0));
  const widthOf = (v: number) => (v > 0 ? Math.max(3, (v / max) * 100) : 0);
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      {rows.map((r, i) => {
        const prev = i > 0 ? rows[i - 1].value : null;
        const step = i > 0 ? rate(r.value, prev || 0) : null;
        const kpis = stageKpis(cycle, channel, i, fmt);
        const newPhase = i === 0 || rows[i - 1].phase !== r.phase;
        const w = widthOf(r.value);
        const delta = compare && r.prev != null && r.prev > 0 ? ((r.value - r.prev) / r.prev) * 100 : null;
        return (
          <div key={r.key}>
            {newPhase ? (
              <div
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  color: ds.textMuted,
                  textTransform: 'uppercase',
                  letterSpacing: 0.6,
                  padding: i === 0 ? '0 8px 4px' : '10px 8px 4px',
                  borderTop: i === 0 ? 'none' : `1px solid ${ds.borderRow}`,
                }}
              >
                {r.phase}
              </div>
            ) : null}
            <div
              className="kv-cycle-row"
              style={{ display: 'grid', gridTemplateColumns: '170px minmax(0, 1fr) 96px 190px', alignItems: 'center', gap: 14, padding: '5px 8px', borderRadius: 8 }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13, color: ds.textPrimary, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.label}</div>
                {step != null ? <div style={{ fontSize: 11.5, color: ds.textMuted }}>{fmt.pct(step, step < 10 ? 2 : 1)} del paso anterior</div> : null}
              </div>
              <div style={{ position: 'relative', height: 20, borderRadius: 5, background: ds.bgSubtle }} title={`${r.label}: ${fmt.n(r.value)}`}>
                <div
                  className="kv-cycle-band"
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: 0,
                    width: `${w}%`,
                    borderRadius: 5,
                    background: r.key === 'recompra' ? ds.successText : ds.brand,
                    opacity: r.phase === 'Anuncio' ? 0.55 : 1,
                    transition: 'width .3s ease, filter .15s ease',
                  }}
                />
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: ds.textPrimary, fontVariantNumeric: 'tabular-nums' }}>{fmt.n(r.value)}</div>
                {delta != null ? (
                  <div style={{ fontSize: 11, fontWeight: 600, color: delta >= 0 ? ds.successText : ds.dangerText }}>
                    {delta >= 0 ? '↑' : '↓'} {fmt.pct(Math.abs(delta), 1)}
                  </div>
                ) : null}
              </div>
              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                {kpis.map((k) => (
                  <div key={k.label}>
                    <div style={{ fontSize: 11, color: ds.textMuted, whiteSpace: 'nowrap' }}>{k.label}</div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: ds.textPrimary, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{k.value}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })}
      <div style={{ fontSize: 12, color: ds.textMuted, padding: '10px 8px 0' }}>↻ El cliente que recompra vuelve a empezar el ciclo.</div>
    </div>
  );
}

/* ---------- Totales por día (gráfico de tendencia) ---------- */

type DayT = { spend: number; revenue: number; leads: number; pedidos: number; entregados: number };
type MetricId = 'ventas' | 'inversion' | 'roas' | 'leads' | 'pedidos' | 'cpa';
const DZ: DayT = { spend: 0, revenue: 0, leads: 0, pedidos: 0, entregados: 0 };
const addD = (a: DayT, b: DayT): DayT => ({ spend: a.spend + b.spend, revenue: a.revenue + b.revenue, leads: a.leads + b.leads, pedidos: a.pedidos + b.pedidos, entregados: a.entregados + b.entregados });

function dailyOf(funnels: Funnel[], ch: Channel) {
  const keys = CYCLE[ch];
  const { lead, order, delivered } = IDX[ch];
  const map = new Map<string, DayT>();
  for (const f of funnels) {
    const at = (key: string) => f.stages.findIndex((s) => s.key === key);
    const li = at(keys[lead].key);
    const oi = at(keys[order].key);
    const di = at(keys[delivered].key);
    for (const d of f.daily || []) {
      const v = (i: number) => (i >= 0 ? d.values[i] || 0 : 0);
      map.set(d.date, addD(map.get(d.date) || DZ, { spend: d.spend || 0, revenue: d.revenue || 0, leads: v(li), pedidos: v(oi), entregados: v(di) }));
    }
  }
  return map;
}

function metricsOf(t: DayT): Record<MetricId, number> {
  return {
    ventas: t.revenue,
    inversion: t.spend,
    roas: t.spend > 0 ? Math.round((t.revenue / t.spend) * 100) / 100 : 0,
    leads: t.leads,
    pedidos: t.pedidos,
    cpa: t.spend > 0 && t.pedidos > 0 ? t.spend / t.pedidos : 0,
  };
}

/* ---------- Página ---------- */

/** Ciclo de venta de un canal (productos físicos): del anuncio a la entrega y la recompra. */
export default function CicloVentaPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const channel: Channel = params.get('canal') === 'whatsapp' ? 'whatsapp' : 'web';
  const [range, setRange] = useState<DateRangeValue>(() => presetValue('Últimos 30 días'));
  const [compareMode, setCompareMode] = useState<CompareMode>('previous');
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [metric, setMetric] = useState<MetricId>('ventas');
  const [data, setData] = useState<EmbudosData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const cmp = useMemo(() => compareRange(range, compareMode), [range, compareMode]);
  const comparing = cmp != null;

  const load = useCallback(
    async (refresh = false) => {
      setLoading(true);
      setError('');
      try {
        setData(await loadEmbudosRange({ since: range.from, until: range.to, prevSince: cmp?.from, prevUntil: cmp?.to }, refresh));
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setLoading(false);
      }
    },
    [range.from, range.to, cmp?.from, cmp?.to],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const fmt = useFmt(data?.currency);
  const funnels = useMemo(
    () => (data?.funnels ?? []).filter((f) => f.channel === channel && (!filters.tipo || f.kind === filters.tipo)),
    [data, channel, filters],
  );
  const cycle = useMemo(() => buildCycle(funnels, channel), [funnels, channel]);
  const daily = useMemo(() => dailyOf(funnels, channel), [funnels, channel]);
  const info = CHANNELS.find((c) => c.id === channel) || CHANNELS[0];
  const config = channel === 'whatsapp' ? (params.get('config') as ConfigSection | null) : null;
  const setConfig = (v: ConfigSection | null) =>
    setParams((prev) => {
      const n = new URLSearchParams(prev);
      if (v) n.set('config', v);
      else n.delete('config');
      return n;
    });
  const connected = funnels.length > 0;

  const { lead, order, delivered } = IDX[channel];
  const r = cycle.rows;
  const nowT: DayT = { spend: cycle.spend, revenue: cycle.revenue, leads: r[lead].value, pedidos: r[order].value, entregados: r[delivered].value };
  const prevT: DayT = { spend: cycle.prevSpend, revenue: cycle.prevRevenue, leads: r[lead].prev || 0, pedidos: r[order].prev || 0, entregados: r[delivered].prev || 0 };
  const now = metricsOf(nowT);
  const before = metricsOf(prevT);
  const repeatRate = rate(cycle.post.recompras, nowT.pedidos);

  const METRICS: MetricDef<MetricId>[] = [
    { id: 'ventas', label: 'Ventas', money: true },
    { id: 'inversion', label: 'Inversión', money: true, inverse: true },
    { id: 'roas', label: 'ROAS', format: (v) => fmt.ratio(v) },
    { id: 'leads', label: channel === 'web' ? 'Visitas' : 'Mensajes' },
    { id: 'pedidos', label: 'Pedidos' },
    { id: 'cpa', label: 'CPA', money: true, inverse: true },
  ];
  const metricDef = METRICS.find((m) => m.id === metric) || METRICS[0];
  const valueOf = (rg: Range) => {
    let t = DZ;
    for (const [date, d] of daily) if (date >= rg.from && date <= rg.to) t = addD(t, d);
    return metricsOf(t)[metric];
  };

  // Dónde se pierde más gente (sin contar impresiones → clics, que siempre cae mucho)
  const leaks = r
    .map((s, i) => ({ s, i }))
    .filter(({ s, i }) => i >= 2 && s.key !== 'recompra' && r[i - 1].value > 0)
    .map(({ s, i }) => {
      const lost = Math.max(0, r[i - 1].value - s.value);
      const pct = (lost / r[i - 1].value) * 100;
      return { key: s.key, label: `${r[i - 1].label} → ${s.label}`, value: pct, display: fmt.pct(pct, 0), hint: `${fmt.n(lost)} se quedan en el camino` };
    })
    .sort((a, b) => b.value - a.value)
    .slice(0, 4);

  const p = cycle.post;
  const statusRows = [
    { key: 'entregados', label: 'Entregados', value: p.entregados },
    { key: 'enCamino', label: 'En camino', value: p.enCamino },
    { key: 'porDespachar', label: 'Por despachar', value: p.porDespachar },
    { key: 'sinConfirmar', label: 'Sin confirmar', value: p.sinConfirmar },
    { key: 'cancelados', label: 'Cancelados', value: p.cancelados },
    { key: 'devueltos', label: 'Devueltos', value: p.devueltos },
  ].map((x) => ({ ...x, display: `${fmt.n(x.value)}${p.pedidos ? ` · ${fmt.pct((x.value / p.pedidos) * 100, 0)}` : ''}` }));

  const filterDefs: FilterDef[] = [
    {
      id: 'tipo',
      label: 'Tipo de tráfico',
      options: [
        { value: 'ads', label: 'Anuncios' },
        { value: 'organic', label: 'Orgánico' },
      ],
    },
  ];

  const etapas = <EmbudoEtapasPanel since={range.from} until={range.to} reloadKey={reloadKey} fmt={fmt} config={config} onConfig={setConfig} />;
  if (config) return etapas;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <style>{'.kv-cycle-row:hover{background:rgba(15,23,42,.04)}.kv-cycle-row:hover .kv-cycle-band{filter:brightness(1.1)}'}</style>
      {/* Barra de filtros (como Pancake) */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
        <Link to="/marketing/tablero" style={{ ...toolbarBtn, textDecoration: 'none' }}>
          ←
        </Link>
        <Tabs
          value={channel}
          onChange={(v) => setParams((prev) => {
            const n = new URLSearchParams(prev);
            n.set('canal', v);
            return n;
          }, { replace: true })}
          tabs={CHANNELS.map((c) => ({ id: c.id, label: c.title }))}
        />
        <DateRangePicker value={range} onChange={setRange} align="left" />
        <ComparePicker range={range} value={compareMode} onChange={setCompareMode} modes={['previous', 'prev-month', 'none']} />
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {!connected && !loading ? (
            <Link to="/integraciones" title={info.empty} style={{ ...toolbarBtn, textDecoration: 'none', color: ds.brand, fontWeight: 600 }}>
              {info.connect}
            </Link>
          ) : null}
          <FilterMenu filters={filterDefs} value={filters} onChange={setFilters} />
          <button type="button" style={toolbarBtn} onClick={() => {
            void load(true);
            setReloadKey((k) => k + 1);
          }} disabled={loading}>
            <IconRefresh />
            {loading ? 'Recargando…' : 'Recargar'}
          </button>
        </div>
      </div>
      {error ? <Notice tone="bad">{error}</Notice> : null}

      {/* Resumen */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 14 }}>
        <SummaryCard
          icon={
            <IconDot bg="#f59e0b">
              <IconMegaphone />
            </IconDot>
          }
          title="Anuncios"
          cols={[
            { label: 'Inversión', value: fmt.money(now.inversion), color: '#d97706', delta: <Delta cur={now.inversion} prev={before.inversion} compare={comparing} inverse /> },
            { label: 'CTR', value: fmt.pct(rate(r[1].value, r[0].value), 2) },
          ]}
        />
        <SummaryCard
          icon={
            <IconDot bg={ds.brand}>
              <IconCart />
            </IconDot>
          }
          title="Pedidos"
          right={fmt.n(now.pedidos)}
          cols={[
            { label: 'CPA', value: fmt.money(now.cpa || null), delta: <Delta cur={now.cpa} prev={before.cpa} compare={comparing} inverse /> },
            { label: 'Tasa de entrega', value: fmt.pct(rate(nowT.entregados, nowT.pedidos), 0) },
          ]}
        />
        <SummaryCard
          icon={
            <IconDot bg="#2f8a12">
              <IconTrendingUp />
            </IconDot>
          }
          title="Ventas"
          cols={[
            { label: 'Entregadas', value: fmt.money(now.ventas), color: ds.successText, delta: <Delta cur={now.ventas} prev={before.ventas} compare={comparing} /> },
            { label: 'ROAS', value: fmt.ratio(now.roas || null), delta: <Delta cur={now.roas} prev={before.roas} compare={comparing} /> },
          ]}
        />
        <SummaryCard
          icon={
            <IconDot bg="#16a34a">
              <IconUsers />
            </IconDot>
          }
          title="Fidelización"
          cols={[
            { label: 'Clientes', value: fmt.n(cycle.clientes) },
            { label: 'Recompra', value: fmt.pct(repeatRate) },
          ]}
        />
      </div>

      {channel === 'whatsapp' ? etapas : null}

      {/* Ciclo + pérdidas */}
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'stretch' }}>
        <div style={{ ...panel, flex: '2 1 640px', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
            <span style={{ fontSize: 15, fontWeight: 700, color: ds.textPrimary }}>Ciclo de venta · {info.title}</span>
            {connected ? <Pill tone="good">Con datos</Pill> : <Pill>Sin conectar</Pill>}
          </div>
          <div style={{ overflowX: 'auto' }}>
            <div style={{ minWidth: 620 }}>
              <CycleFunnel cycle={cycle} channel={channel} fmt={fmt} compare={comparing} />
            </div>
          </div>
        </div>
        <div style={{ ...panel, flex: '1 1 300px', display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700, color: ds.textPrimary, marginBottom: 12 }}>Dónde se pierden más</div>
            <BarList rows={leaks} empty="Sin datos en este rango." />
          </div>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700, color: ds.textPrimary, marginBottom: 12 }}>Estado de los pedidos</div>
            <BarList rows={statusRows} empty="Sin pedidos en este rango." />
          </div>
        </div>
      </div>

      {/* Tendencia */}
      <div style={{ ...panel }}>
        <MetricStrip metrics={METRICS} value={metric} onChange={setMetric} now={now} before={before} compare={comparing} fmt={(v) => fmt.money(v)} />
        <TrendChart range={range} cmp={null} valueOf={valueOf} isMoney={Boolean(metricDef.money)} k={1} shownCur={fmt.currency} fmtMoney={money} />
      </div>

      {/* Fuentes del ciclo */}
      <div style={{ ...panel, overflowX: 'auto' }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: ds.textPrimary, marginBottom: 10 }}>De dónde llegan</div>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr>
              <th style={th}>Origen</th>
              <th style={{ ...th, textAlign: 'right' }}>Inversión</th>
              <th style={{ ...th, textAlign: 'right' }}>Pedidos</th>
              <th style={{ ...th, textAlign: 'right' }}>Ventas</th>
              <th style={{ ...th, textAlign: 'right' }}>ROAS</th>
              <th style={{ ...th, textAlign: 'right' }}>Recompras</th>
            </tr>
          </thead>
          <tbody>
            {funnels.map((f) => {
              const c = buildCycle([f], channel);
              const ped = c.rows[order].value;
              return (
                <tr key={f.id} onClick={() => navigate(`/embudos?embudo=${encodeURIComponent(f.id)}`)} style={{ cursor: 'pointer' }} title="Ver el detalle de este origen">
                  <td style={td}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Pill tone={f.kind === 'ads' ? 'info' : 'neutral'}>{f.kind === 'ads' ? 'Anuncios' : 'Orgánico'}</Pill>
                      <span style={{ fontWeight: 600 }}>{f.title}</span>
                    </div>
                  </td>
                  <td style={{ ...td, textAlign: 'right' }}>{fmt.money(c.spend)}</td>
                  <td style={{ ...td, textAlign: 'right' }}>{fmt.n(ped)}</td>
                  <td style={{ ...td, textAlign: 'right' }}>{fmt.money(c.revenue)}</td>
                  <td style={{ ...td, textAlign: 'right' }}>{c.spend > 0 ? fmt.ratio(c.revenue / c.spend) : '—'}</td>
                  <td style={{ ...td, textAlign: 'right' }}>{fmt.n(c.post.recompras)}</td>
                </tr>
              );
            })}
            {!funnels.length ? (
              <tr>
                <td style={{ ...td, color: ds.textMuted, textAlign: 'center', padding: '24px 10px' }} colSpan={6}>
                  {loading ? 'Cargando…' : <span style={small}>{info.empty}</span>}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
