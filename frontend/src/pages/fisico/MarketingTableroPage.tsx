import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ComparePicker } from '../../components/ComparePicker';
import { DateRangePicker } from '../../components/DateRangePicker';
import { FilterMenu, type FilterDef } from '../../components/FilterMenu';
import { ds } from '../../design-system/ds';
import '../../design-system/hoverCard.css';
import { IconCart, IconFunnel, IconMegaphone, IconPackage, IconRefresh, IconTrendingUp } from '../../design-system/icons';
import { loadEmbudosRange, type EmbudosData, type Funnel } from '../../fisico/data';
import { td, th, useFmt } from '../../fisico/format';
import { Notice, Pill } from '../../fisico/ui';
import { compareRange, presetValue, type CompareMode, type DateRangeValue } from '../../utils/dateRange';
import { Delta, IconDot, MetricStrip, SummaryCard, Tabs, TrendChart, type MetricDef } from '../../whop/WhopDashboardUi';
import { money, panel, small, toolbarBtn, type Range } from '../../whop/whopShared';

/* ---------- Cifras ---------- */

type Totals = { spend: number; revenue: number; pedidos: number; leads: number; entregados: number };
type MetricId = 'inversion' | 'ventas' | 'roas' | 'pedidos' | 'costo' | 'conversaciones' | 'entregados';

const ZERO: Totals = { spend: 0, revenue: 0, pedidos: 0, leads: 0, entregados: 0 };

function funnelTotals(f: Funnel, which: 'value' | 'prev'): Totals {
  const at = (i: number | null) => (i != null && f.stages[i] ? f.stages[i][which] || 0 : 0);
  return {
    spend: (which === 'value' ? f.spend.cur : f.spend.prev) || 0,
    revenue: (which === 'value' ? f.revenue.cur : f.revenue.prev) || 0,
    pedidos: at(f.orderIndex),
    leads: f.leadIndex != null && f.leadIndex !== f.orderIndex ? at(f.leadIndex) : 0,
    entregados: at(f.stages.length - 1),
  };
}

function add(a: Totals, b: Totals): Totals {
  return { spend: a.spend + b.spend, revenue: a.revenue + b.revenue, pedidos: a.pedidos + b.pedidos, leads: a.leads + b.leads, entregados: a.entregados + b.entregados };
}

function metricsOf(t: Totals): Record<MetricId, number> {
  return {
    inversion: t.spend,
    ventas: t.revenue,
    roas: t.spend > 0 ? Math.round((t.revenue / t.spend) * 100) / 100 : 0,
    pedidos: t.pedidos,
    costo: t.spend > 0 && t.pedidos > 0 ? t.spend / t.pedidos : 0,
    conversaciones: t.leads,
    entregados: t.entregados,
  };
}

/** Totales por día (sumando los ciclos), para el gráfico. */
function dailyTotals(funnels: Funnel[]) {
  const map = new Map<string, Totals>();
  for (const f of funnels) {
    const last = f.stages.length - 1;
    for (const d of f.daily || []) {
      const v = (i: number | null) => (i != null ? d.values[i] || 0 : 0);
      const t: Totals = {
        spend: d.spend || 0,
        revenue: d.revenue || 0,
        pedidos: v(f.orderIndex),
        leads: f.leadIndex != null && f.leadIndex !== f.orderIndex ? v(f.leadIndex) : 0,
        entregados: v(last),
      };
      map.set(d.date, add(map.get(d.date) || ZERO, t));
    }
  }
  return map;
}

const CHANNELS: Array<{ id: string; title: string; icon: ReactNode; empty: string }> = [
  { id: 'web', title: 'Sitio web', icon: <IconCart />, empty: 'Conecta tu tienda y tu canal de marketing para ver este ciclo.' },
  { id: 'whatsapp', title: 'WhatsApp', icon: <IconMegaphone />, empty: 'Conecta tu WhatsApp API para medir los mensajes y pedidos de este ciclo.' },
];

const SHORTCUTS = [
  { to: '/ciclo-venta', title: 'Ciclo de venta', text: 'Del anuncio a la entrega y la recompra.', icon: <IconFunnel /> },
  { to: '/meta-ads', title: 'Análisis de anuncios', text: 'Qué anuncio vende más y cuánto cuesta cada venta.', icon: <IconMegaphone /> },
  { to: '/analisis-producto', title: 'Análisis de productos', text: 'Qué producto deja más utilidad.', icon: <IconPackage /> },
  { to: '/gasto-publicitario', title: 'Gasto publicitario', text: 'Cuánto inviertes cada día.', icon: <IconTrendingUp /> },
];

/* ---------- Métricas clave de la venta por WhatsApp ---------- */

type WaTotals = {
  adSpend: number;
  adRevenue: number;
  adConvs: number;
  adPedidos: number;
  adEntregados: number;
  convs: number;
  pedidos: number;
  orderValue: number;
  confirmados: number;
  despachados: number;
  entregados: number;
};

const WA_ZERO: WaTotals = { adSpend: 0, adRevenue: 0, adConvs: 0, adPedidos: 0, adEntregados: 0, convs: 0, pedidos: 0, orderValue: 0, confirmados: 0, despachados: 0, entregados: 0 };

function waTotals(list: Funnel[], which: 'value' | 'prev'): WaTotals {
  const t = { ...WA_ZERO };
  for (const f of list) {
    const st = (key: string) => f.stages.find((s) => s.key === key)?.[which] || 0;
    const ads = f.kind === 'ads';
    const spend = (which === 'value' ? f.spend.cur : f.spend.prev) || 0;
    const revenue = (which === 'value' ? f.revenue.cur : f.revenue.prev) || 0;
    const ov = (which === 'value' ? f.orderValue?.cur : f.orderValue?.prev) || 0;
    t.convs += st('conversaciones');
    t.pedidos += st('pedidos');
    t.confirmados += st('confirmados');
    t.despachados += st('despachados');
    t.entregados += st('entregados');
    t.orderValue += ov;
    if (ads) {
      t.adSpend += spend;
      t.adRevenue += revenue;
      t.adConvs += st('conversaciones');
      t.adPedidos += st('pedidos');
      t.adEntregados += st('entregados');
    }
  }
  return t;
}

const div = (a: number, b: number) => (b > 0 ? a / b : null);
const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);

function waMetrics(t: WaTotals) {
  return {
    costoConv: div(t.adSpend, t.adConvs),
    convAPedido: pct(t.pedidos, t.convs),
    costoPedido: div(t.adSpend, t.adPedidos),
    ticket: div(t.orderValue, t.pedidos),
    confirmacion: pct(t.confirmados, t.pedidos),
    entrega: pct(t.entregados, t.despachados),
    costoEntregado: div(t.adSpend, t.adEntregados),
    roasReal: div(t.adRevenue, t.adSpend),
  };
}

/* ---------- Página ---------- */

/** Marketing por canal de venta (productos físicos): inversión, ventas, ROAS y pedidos. */
export default function MarketingTableroPage() {
  const navigate = useNavigate();
  const [range, setRange] = useState<DateRangeValue>(() => presetValue('Últimos 30 días'));
  const [compareMode, setCompareMode] = useState<CompareMode>('previous');
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [metric, setMetric] = useState<MetricId>('ventas');
  const [tab, setTab] = useState<'resumen' | 'canales'>('resumen');
  const [data, setData] = useState<EmbudosData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const cmp = useMemo(() => compareRange(range, compareMode), [range, compareMode]);
  const comparing = cmp != null;

  const load = useCallback(
    async (refresh = false) => {
      setLoading(true);
      setError('');
      try {
        const d = await loadEmbudosRange(
          { since: range.from, until: range.to, prevSince: cmp?.from, prevUntil: cmp?.to },
          refresh,
        );
        setData(d);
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
  const cur = fmt.currency;
  const ratio = (v: number) => fmt.ratio(v);

  const funnels = useMemo(
    () => (data?.funnels ?? []).filter((f) => (!filters.canal || f.channel === filters.canal) && (!filters.tipo || f.kind === filters.tipo)),
    [data, filters],
  );
  const nowT = funnels.reduce((a, f) => add(a, funnelTotals(f, 'value')), ZERO);
  const prevT = funnels.reduce((a, f) => add(a, funnelTotals(f, 'prev')), ZERO);
  const now = metricsOf(nowT);
  const before = metricsOf(prevT);
  const daily = useMemo(() => dailyTotals(funnels), [funnels]);
  const deliveryRate = nowT.pedidos > 0 ? (nowT.entregados / nowT.pedidos) * 100 : null;

  // Venta por WhatsApp: solo los ciclos del canal WhatsApp (respeta el filtro de tipo de tráfico).
  const waFunnels = useMemo(
    () => (data?.funnels ?? []).filter((f) => f.channel === 'whatsapp' && (!filters.tipo || f.kind === filters.tipo)),
    [data, filters.tipo],
  );
  const waT = waTotals(waFunnels, 'value');
  const waNow = waMetrics(waT);
  const waBefore = waMetrics(waTotals(waFunnels, 'prev'));
  const waPost = waFunnels.reduce(
    (a, f) => ({ devueltos: a.devueltos + (f.post?.devueltos || 0), recompras: a.recompras + (f.post?.recompras || 0), pedidos: a.pedidos + (f.post?.pedidos || 0) }),
    { devueltos: 0, recompras: 0, pedidos: 0 },
  );
  const showWa = !filters.canal || filters.canal === 'whatsapp';

  const METRICS: MetricDef<MetricId>[] = [
    { id: 'ventas', label: 'Ventas', money: true },
    { id: 'inversion', label: 'Inversión', money: true, inverse: true },
    { id: 'roas', label: 'ROAS', format: ratio },
    { id: 'pedidos', label: 'Pedidos' },
    { id: 'costo', label: 'Costo/pedido', money: true, inverse: true },
    { id: 'conversaciones', label: 'Mensajes' },
  ];
  const metricDef = METRICS.find((m) => m.id === metric) || METRICS[0];
  const valueOf = (r: Range) => {
    let t = ZERO;
    for (const [date, d] of daily) if (date >= r.from && date <= r.to) t = add(t, d);
    return metricsOf(t)[metric];
  };

  const filterDefs: FilterDef[] = [
    { id: 'canal', label: 'Canal', options: CHANNELS.map((c) => ({ value: c.id, label: c.title })) },
    {
      id: 'tipo',
      label: 'Tipo de tráfico',
      options: [
        { value: 'ads', label: 'Anuncios' },
        { value: 'organic', label: 'Orgánico' },
      ],
    },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Barra de filtros (como Pancake) */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
        <DateRangePicker value={range} onChange={setRange} align="left" />
        <ComparePicker range={range} value={compareMode} onChange={setCompareMode} modes={['previous', 'prev-month', 'none']} />
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <FilterMenu filters={filterDefs} value={filters} onChange={setFilters} />
          <button type="button" style={toolbarBtn} onClick={() => void load(true)} disabled={loading}>
            <IconRefresh />
            {loading ? 'Recargando…' : 'Recargar'}
          </button>
        </div>
      </div>
      {error ? <Notice tone="bad">{error}</Notice> : null}

      {/* Resumen */}
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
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
            <IconDot bg="#f59e0b">
              <IconMegaphone />
            </IconDot>
          }
          title="Inversión en anuncios"
          cols={[
            { label: 'Importe', value: fmt.money(now.inversion), color: '#d97706', delta: <Delta cur={now.inversion} prev={before.inversion} compare={comparing} inverse /> },
            { label: 'Costo por pedido', value: fmt.money(now.costo || null), delta: <Delta cur={now.costo} prev={before.costo} compare={comparing} inverse /> },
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
            { label: 'Entregados', value: fmt.n(now.entregados) },
            { label: 'Tasa de entrega', value: fmt.pct(deliveryRate, 0) },
          ]}
        />
      </div>

      {/* Métricas clave de la venta por WhatsApp */}
      {showWa ? (
        <div style={panel}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
            <IconDot bg="#25a244">
              <IconMegaphone />
            </IconDot>
            <span style={{ fontSize: 15, fontWeight: 700, color: ds.textPrimary }}>Venta por WhatsApp</span>
            <span style={{ ...small }}>Del anuncio a la conversación, al pedido y a la entrega</span>
            <Link to="/ciclo-venta?canal=whatsapp" style={{ marginLeft: 'auto', fontSize: 13, fontWeight: 600, color: ds.brand }}>
              Ver ciclo →
            </Link>
          </div>
          {waFunnels.length ? (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
                <WaKpi label="Costo por conversación" hint="Inversión ÷ conversaciones de anuncios" value={fmt.money(waNow.costoConv)} cur={waNow.costoConv} prev={waBefore.costoConv} inverse compare={comparing} />
                <WaKpi label="Conversación → pedido" hint="Pedidos ÷ conversaciones: lo bien que vende el agente" value={fmt.pct(waNow.convAPedido)} cur={waNow.convAPedido} prev={waBefore.convAPedido} compare={comparing} />
                <WaKpi label="Costo por pedido" hint="Inversión ÷ pedidos de anuncios" value={fmt.money(waNow.costoPedido)} cur={waNow.costoPedido} prev={waBefore.costoPedido} inverse compare={comparing} />
                <WaKpi label="Ticket promedio" hint="Valor de los pedidos ÷ pedidos" value={fmt.money(waNow.ticket)} cur={waNow.ticket} prev={waBefore.ticket} compare={comparing} />
                <WaKpi label="Tasa de confirmación" hint="Confirmados ÷ pedidos" value={fmt.pct(waNow.confirmacion)} cur={waNow.confirmacion} prev={waBefore.confirmacion} compare={comparing} />
                <WaKpi label="Tasa de entrega" hint="Entregados ÷ despachados" value={fmt.pct(waNow.entrega)} cur={waNow.entrega} prev={waBefore.entrega} compare={comparing} />
                <WaKpi label="Costo por pedido entregado" hint="Inversión ÷ entregados de anuncios: el costo real" value={fmt.money(waNow.costoEntregado)} cur={waNow.costoEntregado} prev={waBefore.costoEntregado} inverse compare={comparing} strong />
                <WaKpi label="ROAS real" hint="Ventas entregadas de anuncios ÷ inversión" value={fmt.ratio(waNow.roasReal)} cur={waNow.roasReal} prev={waBefore.roasReal} compare={comparing} strong />
              </div>
              <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginTop: 12, ...small }}>
                <span>
                  Conversaciones: <b style={{ color: ds.textPrimary }}>{fmt.n(waT.convs)}</b>
                </span>
                <span>
                  Pedidos: <b style={{ color: ds.textPrimary }}>{fmt.n(waT.pedidos)}</b>
                </span>
                <span>
                  Entregados: <b style={{ color: ds.textPrimary }}>{fmt.n(waT.entregados)}</b>
                </span>
                <span>
                  Devoluciones: <b style={{ color: ds.textPrimary }}>{fmt.pct(pct(waPost.devueltos, waT.despachados))}</b>
                </span>
                <span>
                  Recompra: <b style={{ color: ds.textPrimary }}>{fmt.pct(pct(waPost.recompras, waPost.pedidos))}</b>
                </span>
              </div>
            </>
          ) : (
            <div style={{ ...small, lineHeight: 1.5 }}>
              {loading ? 'Cargando…' : (
                <>
                  Sin conversaciones de WhatsApp en este rango. <Link to="/conexion-pancake" style={{ color: ds.brand, fontWeight: 600 }}>Conecta Pancake</Link> para medir conversaciones, pedidos y entregas.
                </>
              )}
            </div>
          )}
        </div>
      ) : null}

      {/* Gráfico + canales */}
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'stretch' }}>
        <div style={{ ...panel, flex: '2 1 560px', minWidth: 0 }}>
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'resumen', label: 'Resumen' },
              { id: 'canales', label: 'Ciclos de venta' },
            ]}
          />
          {tab === 'resumen' ? (
            <>
              <MetricStrip metrics={METRICS} value={metric} onChange={setMetric} now={now} before={before} compare={comparing} fmt={(v) => fmt.money(v)} />
              <TrendChart range={range} cmp={null} valueOf={valueOf} isMoney={Boolean(metricDef.money)} k={1} shownCur={cur} fmtMoney={money} />
            </>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr>
                    <th style={th}>Ciclo</th>
                    <th style={{ ...th, textAlign: 'right' }}>Inversión</th>
                    <th style={{ ...th, textAlign: 'right' }}>Pedidos</th>
                    <th style={{ ...th, textAlign: 'right' }}>Ventas</th>
                    <th style={{ ...th, textAlign: 'right' }}>ROAS</th>
                    <th style={{ ...th, textAlign: 'right' }}>Costo por pedido</th>
                  </tr>
                </thead>
                <tbody>
                  {funnels.map((f) => {
                    const m = metricsOf(funnelTotals(f, 'value'));
                    return (
                      <tr
                        key={f.id}
                        onClick={() => navigate(`/embudos?embudo=${encodeURIComponent(f.id)}`)}
                        style={{ cursor: 'pointer' }}
                        title="Abrir el ciclo"
                      >
                        <td style={td}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <Pill tone={f.kind === 'ads' ? 'info' : 'neutral'}>{f.kind === 'ads' ? 'Anuncios' : 'Orgánico'}</Pill>
                            <span style={{ fontWeight: 600 }}>{f.title}</span>
                          </div>
                        </td>
                        <td style={{ ...td, textAlign: 'right' }}>{fmt.money(m.inversion)}</td>
                        <td style={{ ...td, textAlign: 'right' }}>{fmt.n(m.pedidos)}</td>
                        <td style={{ ...td, textAlign: 'right' }}>{fmt.money(m.ventas)}</td>
                        <td style={{ ...td, textAlign: 'right' }}>{m.roas ? fmt.ratio(m.roas) : '—'}</td>
                        <td style={{ ...td, textAlign: 'right' }}>{m.costo ? fmt.money(m.costo) : '—'}</td>
                      </tr>
                    );
                  })}
                  {!funnels.length ? (
                    <tr>
                      <td style={{ ...td, color: ds.textMuted, textAlign: 'center', padding: '28px 10px' }} colSpan={6}>
                        {loading ? 'Cargando…' : 'Sin ciclos con datos en este rango.'}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div style={{ ...panel, flex: '1 1 300px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: ds.textPrimary }}>Ciclos de venta</div>
          {CHANNELS.map((c) => {
            const list = (data?.funnels ?? []).filter((f) => f.channel === c.id && (!filters.tipo || f.kind === filters.tipo));
            const m = metricsOf(list.reduce((a, f) => add(a, funnelTotals(f, 'value')), ZERO));
            return (
              <Link
                key={c.id}
                to={`/ciclo-venta?canal=${c.id}`}
                className="kv-hover-card"
                style={{ border: `1px solid ${ds.borderCard}`, borderRadius: 12, padding: '14px 16px', background: ds.bgCard }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                  <IconDot bg={c.id === 'web' ? ds.brand : '#25a244'}>{c.icon}</IconDot>
                  <span style={{ fontSize: 14, fontWeight: 700, color: ds.textPrimary, flex: 1 }}>{c.title}</span>
                  {list.length ? <Pill tone="good">Con datos</Pill> : <Pill>Sin datos</Pill>}
                </div>
                {list.length ? (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <Mini label="Ventas" value={fmt.money(m.ventas)} />
                    <Mini label="Inversión" value={fmt.money(m.inversion)} />
                    <Mini label="ROAS" value={m.roas ? fmt.ratio(m.roas) : '—'} />
                    <Mini label="Pedidos" value={fmt.n(m.pedidos)} />
                  </div>
                ) : (
                  <div style={{ ...small, lineHeight: 1.5 }}>{c.empty}</div>
                )}
                <div style={{ marginTop: 10, fontSize: 13, fontWeight: 600, color: ds.brand }}>Ver ciclo de venta →</div>
              </Link>
            );
          })}
        </div>
      </div>

      {/* Atajos */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
        {SHORTCUTS.map((s) => (
          <Link key={s.to} to={s.to} className="kv-hover-card" style={{ ...panel, display: 'flex', gap: 12, alignItems: 'center' }}>
            <IconDot bg={ds.brandBg}>
              <span style={{ color: ds.brand, display: 'inline-flex' }}>{s.icon}</span>
            </IconDot>
            <span style={{ minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: 14, fontWeight: 700, color: ds.textPrimary }}>{s.title}</span>
              <span style={{ display: 'block', ...small, marginTop: 2 }}>{s.text}</span>
            </span>
            <span style={{ marginLeft: 'auto', color: ds.brand, fontWeight: 700 }}>→</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

function Mini({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <div style={{ fontSize: 12, color: ds.textSecondary }}>{label}</div>
      <div style={{ fontSize: 15, fontWeight: 700, color: ds.textPrimary, marginTop: 2 }}>{value}</div>
    </div>
  );
}

function WaKpi({
  label,
  hint,
  value,
  cur,
  prev,
  inverse,
  compare,
  strong,
}: {
  label: string;
  hint: string;
  value: ReactNode;
  cur: number | null;
  prev: number | null;
  inverse?: boolean;
  compare: boolean;
  strong?: boolean;
}) {
  return (
    <div
      title={hint}
      style={{
        border: `1px solid ${strong ? ds.brand : ds.borderCard}`,
        background: strong ? ds.brandBg : ds.bgCard,
        borderRadius: 12,
        padding: '12px 14px',
      }}
    >
      <div style={{ fontSize: 12, color: ds.textSecondary }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 700, color: ds.textPrimary, marginTop: 4 }}>{value}</div>
      {cur != null ? <Delta cur={cur} prev={prev ?? undefined} inverse={inverse} compare={compare} /> : null}
      <div style={{ fontSize: 11, color: ds.textMuted, marginTop: 4, lineHeight: 1.35 }}>{hint}</div>
    </div>
  );
}
