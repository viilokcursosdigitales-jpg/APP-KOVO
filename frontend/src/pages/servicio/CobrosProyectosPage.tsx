import { useEffect, useMemo, useState } from 'react';
import { Doughnut } from 'react-chartjs-2';
import type { FilterDef } from '../../components/FilterMenu';
import { ds } from '../../design-system/ds';
import { IconTrendingUp, IconUsers } from '../../design-system/icons';
import { inputSt, td, th } from '../../fisico/format';
import { Pill } from '../../fisico/ui';
import { compareRange, presetValue, type CompareMode, type DateRangeValue } from '../../utils/dateRange';
import { BarList, IconDot, MetricStrip, SummaryCard, Tabs, TrendChart, WhopToolbar, type MetricDef } from '../../whop/WhopDashboardUi';
import {
  PAY_KIND_LABEL,
  buildProjects,
  enrichPayments,
  serviceTotals,
  type PayRules,
  type Project,
  type ServiceMetric,
} from '../../whop/whopModels';
import { dayOf, daysSince, fmtDate, money, panel, small, useDisplayCurrency, useWhopData } from '../../whop/whopShared';

import { loadPayRules } from './payRules';
import TipoPagoCard from './TipoPagoCard';

const METRICS: MetricDef<ServiceMetric>[] = [
  { id: 'cobrado', label: 'Cobrado', money: true },
  { id: 'anticipos', label: 'Anticipos', money: true },
  { id: 'finales', label: 'Pagos finales', money: true },
  { id: 'nuevos', label: 'Proyectos nuevos' },
  { id: 'cerrados', label: 'Proyectos pagados' },
  { id: 'fallidos', label: 'Pagos fallidos', inverse: true },
];

const STATUS: Record<Project['status'], { label: string; tone: 'good' | 'warn' | 'bad'; color: string }> = {
  pagado: { label: 'Pagado', tone: 'good', color: '#2f8a12' },
  esperando: { label: 'Falta pago final', tone: 'warn', color: '#f59e0b' },
  fallido: { label: 'Pago fallido', tone: 'bad', color: '#d93838' },
};

const STATUS_FILTER: FilterDef = {
  id: 'estado',
  label: 'Estado',
  options: (Object.keys(STATUS) as Project['status'][]).map((k) => ({ value: k, label: STATUS[k].label })),
};

/** Servicios: cada proyecto se cobra con anticipo y pago final. Lee los pagos de Whop. */
export default function CobrosProyectosPage() {
  const { conn, data, error, loading, loadData, notConnected } = useWhopData();
  const [range, setRange] = useState<DateRangeValue>(() => presetValue('Desde inicio de mes hasta ahora'));
  const [compareMode, setCompareMode] = useState<CompareMode>('previous');
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [metric, setMetric] = useState<ServiceMetric>('cobrado');
  const [tab, setTab] = useState<'resumen' | 'estado'>('resumen');
  const [query, setQuery] = useState('');

  const cur = data?.summary.currency || 'USD';
  const fx = useDisplayCurrency(cur);
  const cmp = useMemo(() => compareRange(range, compareMode), [range, compareMode]);

  const sales = useMemo(() => enrichPayments(data?.payments ?? [], data?.memberships ?? []), [data]);
  const [rules, setRules] = useState<PayRules>({});
  useEffect(() => {
    loadPayRules().then(setRules).catch(() => undefined);
  }, []);
  const allProjects = useMemo(() => buildProjects(sales, rules), [sales, rules]);
  const services = useMemo(() => [...new Set(allProjects.map((p) => p.name))].sort(), [allProjects]);
  const filterDefs: FilterDef[] = useMemo(
    () => [{ id: 'servicio', label: 'Servicio', options: services.map((s) => ({ value: s, label: s })) }, STATUS_FILTER],
    [services],
  );
  const projects = useMemo(
    () => allProjects.filter((p) => (!filters.servicio || p.name === filters.servicio) && (!filters.estado || p.status === filters.estado)),
    [allProjects, filters],
  );
  const projectSales = useMemo(() => {
    if (!filters.servicio && !filters.estado) return sales;
    const ids = new Set(projects.flatMap((p) => [...p.payments, ...p.failed].map((x) => x.id)));
    return sales.filter((s) => ids.has(s.id));
  }, [sales, projects, filters]);

  const now = serviceTotals(projects, projectSales, range);
  const before = cmp ? serviceTotals(projects, projectSales, cmp) : null;
  const pick = (t: typeof now): Record<ServiceMetric, number> => ({
    cobrado: t.cobrado,
    anticipos: t.anticipos,
    finales: t.finales,
    nuevos: t.nuevos,
    cerrados: t.cerrados,
    fallidos: t.fallidos,
  });
  const metricDef = METRICS.find((m) => m.id === metric) || METRICS[0];

  // Proyectos esperando el pago final (foto de hoy, sin importar el rango), los más antiguos primero
  const waiting = useMemo(
    () => projects.filter((p) => p.status !== 'pagado').sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt))),
    [projects],
  );
  const waitingAmount = waiting.reduce((s, p) => s + p.paid, 0);

  // Tabla: proyectos con movimiento en el rango (o abiertos)
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return projects.filter((p) => {
      const touched = [...p.payments, ...p.failed].some((x) => {
        const d = dayOf(x.created_at) || '';
        return d >= range.from && d <= range.to;
      });
      const live = touched || p.status !== 'pagado';
      return live && (!q || [p.customer, p.customerEmail, p.name].some((v) => v && v.toLowerCase().includes(q)));
    });
  }, [projects, range.from, range.to, query]);

  const statusCounts = (Object.keys(STATUS) as Project['status'][])
    .map((s) => [s, rows.filter((p) => p.status === s).length] as const)
    .filter(([, n]) => n > 0);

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
          title="Total cobrado"
          cols={[
            { label: 'Importe total', value: fx.cash(now.cobrado), color: ds.successText },
            { label: 'Pagos', value: now.pagos },
          ]}
        />
        <SummaryCard
          icon={<IconDot bg={ds.brand}>A</IconDot>}
          title="Anticipos"
          cols={[
            { label: 'Importe', value: fx.cash(now.anticipos) },
            { label: 'Proyectos que empiezan', value: now.anticiposN },
          ]}
        />
        <SummaryCard
          icon={<IconDot bg="#7c3aed">F</IconDot>}
          title="Pagos finales"
          cols={[
            { label: 'Importe', value: fx.cash(now.finales) },
            { label: 'Proyectos pagados', value: now.finalesN },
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
              { id: 'estado', label: 'Estado de proyectos' },
            ]}
          />
          {tab === 'resumen' ? (
            <>
              <MetricStrip metrics={METRICS} value={metric} onChange={setMetric} now={pick(now)} before={before ? pick(before) : null} compare={cmp != null} fmt={(v) => fx.cash(v)} />
              <TrendChart
                range={range}
                cmp={cmp}
                valueOf={(r) => pick(serviceTotals(projects, projectSales, r))[metric]}
                isMoney={Boolean(metricDef.money)}
                k={fx.k}
                shownCur={fx.shownCur}
                fmtMoney={money}
              />
            </>
          ) : (
            <div style={{ display: 'flex', gap: 24, alignItems: 'center', flexWrap: 'wrap', minHeight: 300 }}>
              <div style={{ width: 240, height: 240, position: 'relative' }}>
                <Doughnut
                  data={{
                    labels: statusCounts.length ? statusCounts.map(([s]) => STATUS[s].label) : ['Sin proyectos'],
                    datasets: [
                      {
                        data: statusCounts.length ? statusCounts.map(([, n]) => n) : [1],
                        backgroundColor: statusCounts.length ? statusCounts.map(([s]) => STATUS[s].color) : ['#e5e7eb'],
                        borderWidth: 0,
                      },
                    ],
                  }}
                  options={{ responsive: true, maintainAspectRatio: false, cutout: '68%', plugins: { legend: { display: false }, tooltip: { enabled: statusCounts.length > 0 } } }}
                />
                <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
                  <span style={{ fontSize: 26, fontWeight: 700, color: ds.textPrimary }}>{rows.length}</span>
                  <span style={small}>proyectos</span>
                </div>
              </div>
              <div style={{ flex: 1, minWidth: 220, display: 'flex', flexDirection: 'column', gap: 10 }}>
                {(Object.keys(STATUS) as Project['status'][]).map((s) => {
                  const n = rows.filter((p) => p.status === s).length;
                  return (
                    <div key={s} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14 }}>
                      <span style={{ width: 10, height: 10, borderRadius: 999, background: STATUS[s].color }} />
                      <span style={{ color: ds.textPrimary }}>{STATUS[s].label}</span>
                      <span style={{ marginLeft: 'auto', fontWeight: 700, color: ds.textPrimary }}>{n}</span>
                      <span style={{ width: 52, textAlign: 'right', color: ds.textMuted, fontSize: 12 }}>
                        {rows.length ? `${Math.round((n / rows.length) * 100)}%` : '0%'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div style={{ ...panel, flex: '1 1 300px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <IconDot bg="#f59e0b">
              <IconUsers />
            </IconDot>
            <span style={{ fontSize: 15, fontWeight: 700, color: ds.textPrimary }}>Falta pago final</span>
            <span style={{ marginLeft: 'auto', fontSize: 16, fontWeight: 700, color: ds.textPrimary }}>{waiting.length}</span>
          </div>
          <div style={small}>
            Anticipos ya cobrados: <strong style={{ color: ds.textPrimary }}>{fx.cash(waitingAmount)}</strong>
          </div>
          <BarList
            empty="Ningún proyecto espera el pago final."
            rows={waiting.slice(0, 8).map((p) => ({
              key: p.key,
              label: `${p.customer} · ${p.name}`,
              value: daysSince(p.startedAt || p.failed[0]?.created_at),
              display: `${daysSince(p.startedAt || p.failed[0]?.created_at)} días`,
              hint: p.paid > 0
                ? `Anticipo ${fx.cash(p.paid)} · ${fmtDate(p.startedAt)}${p.status === 'fallido' ? ' · último intento falló' : ''}`
                : `El anticipo no se pudo cobrar · ${fmtDate(p.failed[0]?.created_at)}`,
            }))}
          />
        </div>
      </div>

      <div style={panel}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
          <span style={{ fontSize: 15, fontWeight: 700, color: ds.textPrimary }}>Proyectos</span>
          <span style={{ fontSize: 13, color: ds.textMuted }}>{rows.length}</span>
          <input
            style={{ ...inputSt, width: 260, marginLeft: 'auto' }}
            placeholder="Buscar cliente, correo o servicio"
            aria-label="Buscar proyecto"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr>
                <th style={th}>Cliente</th>
                <th style={th}>Servicio</th>
                <th style={th}>Anticipo</th>
                <th style={th}>Pago final</th>
                <th style={th}>Total cobrado</th>
                <th style={th}>Estado</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const st = STATUS[p.status];
                return (
                  <tr key={p.key}>
                    <td style={td}>
                      <div style={{ fontWeight: 600, color: ds.textPrimary }}>{p.customer}</div>
                      <div style={{ fontSize: 12, color: ds.textMuted }}>{p.customerEmail || '—'}</div>
                    </td>
                    <td style={td}>{p.name}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>
                      {p.anticipo ? (
                        <>
                          <div>{fx.cash(p.anticipo.amount)}</div>
                          <div style={{ fontSize: 12, color: ds.textMuted }}>{fmtDate(p.anticipo.created_at)}</div>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>
                      {p.final ? (
                        <>
                          <div>{fx.cash(p.final.amount)}</div>
                          <div style={{ fontSize: 12, color: ds.textMuted }}>
                            {p.final.kind === 'completo' ? `${PAY_KIND_LABEL.completo} · ` : ''}
                            {fmtDate(p.final.created_at)}
                          </div>
                        </>
                      ) : (
                        <span style={{ color: ds.textMuted }}>Pendiente · {daysSince(p.startedAt)} días</span>
                      )}
                    </td>
                    <td style={{ ...td, whiteSpace: 'nowrap', fontWeight: 600 }}>{fx.cash(p.paid)}</td>
                    <td style={td}>
                      <Pill tone={st.tone}>{st.label}</Pill>
                    </td>
                  </tr>
                );
              })}
              {!rows.length ? (
                <tr>
                  <td style={{ ...td, color: ds.textMuted, textAlign: 'center', padding: '28px 10px' }} colSpan={6}>
                    {loading ? 'Cargando…' : 'Sin proyectos en este rango.'}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>
      <TipoPagoCard sales={sales} rules={rules} onChange={setRules} />
    </div>
  );
}
