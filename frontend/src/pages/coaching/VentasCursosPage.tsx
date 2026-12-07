import { useMemo, useState } from 'react';
import type { FilterDef } from '../../components/FilterMenu';
import { ds } from '../../design-system/ds';
import { IconTrendingUp, IconUsers } from '../../design-system/icons';
import { inputSt, td, th } from '../../fisico/format';
import { Pill } from '../../fisico/ui';
import { compareRange, dateKey, presetValue, type CompareMode, type DateRangeValue } from '../../utils/dateRange';
import { BarList, IconDot, MetricStrip, SummaryCard, Tabs, TrendChart, WhopToolbar, type MetricDef } from '../../whop/WhopDashboardUi';
import { courseTotals, enrichPayments, firstPurchaseByCustomer, isPaid, type CourseMetric } from '../../whop/whopModels';
import { fmtDate, inRange, money, panel, round2, small, soft, useDisplayCurrency, useWhopData } from '../../whop/whopShared';

const METRICS: MetricDef<CourseMetric>[] = [
  { id: 'ingresos', label: 'Ingresos', money: true },
  { id: 'ventas', label: 'Ventas' },
  { id: 'alumnos', label: 'Alumnos nuevos' },
  { id: 'ticket', label: 'Valor medio', money: true },
  { id: 'reembolsos', label: 'Reembolsos', inverse: true },
  { id: 'fallidos', label: 'Pagos fallidos', inverse: true },
];

const SALE_STATUS: Record<string, { label: string; tone: 'good' | 'warn' | 'bad' | 'neutral' }> = {
  paid: { label: 'Pagado', tone: 'good' },
  refunded: { label: 'Reembolsado', tone: 'warn' },
  failed: { label: 'Fallido', tone: 'bad' },
};

const TYPE_FILTER: FilterDef = {
  id: 'tipo',
  label: 'Tipo de venta',
  options: [
    { value: 'unico', label: 'Pago único' },
    { value: 'recurrente', label: 'Membresía / mensualidad' },
  ],
};

/** Coaching y cursos: ventas de cursos, programas y mentorías, y alumnos, leídos de Whop. */
export default function VentasCursosPage() {
  const { conn, data, error, loading, loadData, notConnected } = useWhopData();
  const [range, setRange] = useState<DateRangeValue>(() => presetValue('Desde inicio de mes hasta ahora'));
  const [compareMode, setCompareMode] = useState<CompareMode>('previous');
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [metric, setMetric] = useState<CourseMetric>('ingresos');
  const [tab, setTab] = useState<'resumen' | 'productos'>('resumen');
  const [query, setQuery] = useState('');

  const cur = data?.summary.currency || 'USD';
  const fx = useDisplayCurrency(cur);
  const cmp = useMemo(() => compareRange(range, compareMode), [range, compareMode]);

  const allSales = useMemo(() => enrichPayments(data?.payments ?? [], data?.memberships ?? []), [data]);
  const products = useMemo(() => [...new Set(allSales.map((s) => s.productName))].sort(), [allSales]);
  const filterDefs: FilterDef[] = useMemo(
    () => [{ id: 'producto', label: 'Curso o programa', options: products.map((p) => ({ value: p, label: p })) }, TYPE_FILTER],
    [products],
  );
  const sales = useMemo(
    () =>
      allSales.filter(
        (s) =>
          (!filters.producto || s.productName === filters.producto) &&
          (!filters.tipo || (filters.tipo === 'recurrente') === s.recurring),
      ),
    [allSales, filters],
  );
  const first = useMemo(() => firstPurchaseByCustomer(sales), [sales]);

  const now = courseTotals(sales, first, range);
  const before = cmp ? courseTotals(sales, first, cmp) : null;
  const pick = (t: typeof now): Record<CourseMetric, number> => ({
    ingresos: t.ingresos,
    ventas: t.ventas,
    alumnos: t.alumnos,
    ticket: t.ticket,
    reembolsos: t.reembolsos,
    fallidos: t.fallidos,
  });
  const metricDef = METRICS.find((m) => m.id === metric) || METRICS[0];
  const totalStudents = first.size;

  // Ranking de productos en el rango
  const byProduct = useMemo(() => {
    const map = new Map<string, { ingresos: number; ventas: number; alumnos: Set<string> }>();
    for (const s of sales) {
      if (!isPaid(s) || !inRange(s.created_at, range)) continue;
      const e = map.get(s.productName) || { ingresos: 0, ventas: 0, alumnos: new Set<string>() };
      e.ingresos += s.amount || 0;
      e.ventas += 1;
      e.alumnos.add(s.customerKey);
      map.set(s.productName, e);
    }
    return [...map.entries()].map(([name, e]) => ({ name, ...e, ingresos: round2(e.ingresos) })).sort((a, b) => b.ingresos - a.ingresos);
  }, [sales, range]);

  // Hoy
  const todayKey = dateKey(new Date());
  const hoy = courseTotals(sales, first, { from: todayKey, to: todayKey });

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sales
      .filter((s) => ['paid', 'refunded', 'failed'].includes(s.status) && (s.status !== 'paid' || isPaid(s)) && inRange(s.created_at, range))
      .filter((s) => !q || [s.customer, s.customerEmail, s.productName].some((v) => v && v.toLowerCase().includes(q)))
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  }, [sales, range, query]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <WhopToolbar
        range={range}
        onRange={setRange}
        compareMode={compareMode}
        onCompare={setCompareMode}
        filters={filterDefs}
        filterValue={filters}
        onFilter={setFilters}
        currency={fx}
        cur={cur}
        conn={conn}
        notConnected={notConnected}
        loading={loading}
        onReload={() => void loadData(true)}
        error={error}
      />

      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
        <SummaryCard
          icon={
            <IconDot bg="#2f8a12">
              <IconTrendingUp />
            </IconDot>
          }
          title="Ventas"
          cols={[
            { label: 'Ingresos', value: fx.cash(now.ingresos), color: ds.successText },
            { label: 'Ventas', value: now.ventas },
          ]}
        />
        <SummaryCard
          icon={
            <IconDot bg={ds.brand}>
              <IconUsers />
            </IconDot>
          }
          title="Alumnos"
          right={totalStudents}
          cols={[
            { label: 'Nuevos en el rango', value: now.alumnos },
            { label: 'Valor medio por venta', value: fx.cash(now.ticket) },
          ]}
        />
        <SummaryCard
          icon={<IconDot bg="#f59e0b">↺</IconDot>}
          title="Reembolsos"
          cols={[
            { label: 'Importe', value: fx.cash(now.reembolsado), color: '#d97706' },
            { label: 'Cantidad', value: now.reembolsos },
          ]}
        />
      </div>

      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'stretch' }}>
        <div style={{ ...panel, flex: '2 1 560px', minWidth: 0 }}>
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'resumen', label: 'Resumen' },
              { id: 'productos', label: 'Por curso o programa' },
            ]}
          />
          {tab === 'resumen' ? (
            <>
              <MetricStrip metrics={METRICS} value={metric} onChange={setMetric} now={pick(now)} before={before ? pick(before) : null} compare={cmp != null} fmt={(v) => fx.cash(v)} />
              <TrendChart
                range={range}
                cmp={cmp}
                valueOf={(r) => pick(courseTotals(sales, first, r))[metric]}
                isMoney={Boolean(metricDef.money)}
                k={fx.k}
                shownCur={fx.shownCur}
                fmtMoney={money}
              />
            </>
          ) : (
            <div style={{ minHeight: 300, paddingTop: 6 }}>
              <BarList
                empty="Todavía no hay ventas en este rango."
                rows={byProduct.map((p) => ({
                  key: p.name,
                  label: p.name,
                  value: p.ingresos,
                  display: fx.cash(p.ingresos),
                  hint: `${p.ventas} ${p.ventas === 1 ? 'venta' : 'ventas'} · ${p.alumnos.size} ${p.alumnos.size === 1 ? 'alumno' : 'alumnos'}`,
                }))}
              />
            </div>
          )}
        </div>

        <div style={{ ...panel, flex: '1 1 300px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: ds.textPrimary }}>Estadísticas de hoy</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div style={soft}>
              <div style={small}>Ingresos</div>
              <div style={{ fontSize: 17, fontWeight: 700, color: ds.textPrimary, marginTop: 6 }}>{fx.cash(hoy.ingresos)}</div>
            </div>
            <div style={soft}>
              <div style={small}>Ventas</div>
              <div style={{ fontSize: 17, fontWeight: 700, color: ds.textPrimary, marginTop: 6 }}>{hoy.ventas}</div>
            </div>
            <div style={soft}>
              <div style={small}>Alumnos nuevos</div>
              <div style={{ fontSize: 17, fontWeight: 700, color: ds.textPrimary, marginTop: 6 }}>{hoy.alumnos}</div>
            </div>
            <div style={soft}>
              <div style={small}>Pagos fallidos</div>
              <div style={{ fontSize: 17, fontWeight: 700, color: hoy.fallidos ? ds.dangerText : ds.textPrimary, marginTop: 6 }}>{hoy.fallidos}</div>
            </div>
          </div>
          <div style={{ fontSize: 14, fontWeight: 700, color: ds.textPrimary, marginTop: 4 }}>Lo más vendido</div>
          <BarList
            empty="Sin ventas en este rango."
            rows={[...byProduct].sort((a, b) => b.ventas - a.ventas).slice(0, 5).map((p) => ({ key: p.name, label: p.name, value: p.ventas, display: `${p.ventas}` }))}
          />
        </div>
      </div>

      <div style={panel}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
          <span style={{ fontSize: 15, fontWeight: 700, color: ds.textPrimary }}>Ventas</span>
          <span style={{ fontSize: 13, color: ds.textMuted }}>{rows.length}</span>
          <input
            style={{ ...inputSt, width: 260, marginLeft: 'auto' }}
            placeholder="Buscar alumno, correo o curso"
            aria-label="Buscar venta"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr>
                <th style={th}>Alumno</th>
                <th style={th}>Curso o programa</th>
                <th style={th}>Tipo</th>
                <th style={th}>Importe</th>
                <th style={th}>Fecha</th>
                <th style={th}>Estado</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => {
                const st = SALE_STATUS[s.status] || { label: s.status, tone: 'neutral' as const };
                return (
                  <tr key={s.id}>
                    <td style={td}>
                      <div style={{ fontWeight: 600, color: ds.textPrimary }}>{s.customer}</div>
                      <div style={{ fontSize: 12, color: ds.textMuted }}>{s.customerEmail || '—'}</div>
                    </td>
                    <td style={td}>{s.productName}</td>
                    <td style={td}>{s.recurring ? 'Membresía' : 'Pago único'}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap', fontWeight: 600 }}>{fx.cash(s.amount)}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(s.created_at)}</td>
                    <td style={td}>
                      <Pill tone={st.tone}>{st.label}</Pill>
                      {s.status === 'failed' && s.failure_message ? <div style={{ fontSize: 12, color: ds.textMuted, marginTop: 4 }}>{s.failure_message}</div> : null}
                    </td>
                  </tr>
                );
              })}
              {!rows.length ? (
                <tr>
                  <td style={{ ...td, color: ds.textMuted, textAlign: 'center', padding: '28px 10px' }} colSpan={6}>
                    {loading ? 'Cargando…' : 'Sin ventas en este rango.'}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
