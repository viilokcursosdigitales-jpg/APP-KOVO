import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../../design-system/PageHeader';
import { ds } from '../../design-system/ds';
import {
  fixedExpensesInRange,
  loadFixedExpenses,
  loadLogisticsSummary,
  loadSeries,
  previousPeriod,
  quickPeriods,
  sumSeries,
  type FixedExpense,
  type LogisticsSummary,
  type SeriesResult,
} from '../../fisico/data';
import { card, useFmt } from '../../fisico/format';
import { Grid, Notice, PeriodSelect, SectionTitle, Stat } from '../../fisico/ui';

type PeriodKey = '7d' | '30d' | 'mes' | 'mes-anterior';
type Alert = { tone: 'bad' | 'warn' | 'info'; text: string; to?: string; cta?: string };

/** Panel de resumen: las métricas principales del negocio (en cero si aún no hay datos). */
export default function PanelCeoPage() {
  const periods = useMemo(() => quickPeriods(), []);
  const [key, setKey] = useState<PeriodKey>('30d');
  const cur = periods[key];
  const prev = useMemo(() => previousPeriod(cur), [cur]);

  const [series, setSeries] = useState<SeriesResult | null>(null);
  const [expenses, setExpenses] = useState<FixedExpense[] | null>(null);
  const [logistics, setLogistics] = useState<LogisticsSummary | null>(null);
  const [logError, setLogError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      loadSeries(prev.since, cur.until),
      loadFixedExpenses().catch(() => [] as FixedExpense[]),
      loadLogisticsSummary({ since: cur.since, until: cur.until }).catch((e: Error) => {
        if (!cancelled) setLogError(e.message);
        return null;
      }),
    ]).then(([s, ex, lg]) => {
      if (cancelled) return;
      setSeries(s);
      setExpenses(ex);
      setLogistics(lg);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [cur, prev]);

  const fmt = useFmt(series && series.ok ? series.currency : null);
  // Sin datos (o sin Shopify conectado) las cifras se muestran en cero.
  const tc = sumSeries(series && series.ok ? series.days : [], cur.since, cur.until);
  const tp = sumSeries(series && series.ok ? series.days : [], prev.since, prev.until);
  const fixedCur = expenses ? fixedExpensesInRange(expenses, cur.since, cur.until) : 0;
  const fixedPrev = expenses ? fixedExpensesInRange(expenses, prev.since, prev.until) : 0;
  const netCur = tc.ganancia - fixedCur;
  const netPrev = tp.ganancia - fixedPrev;
  const margin = tc.ventas ? (netCur / tc.ventas) * 100 : 0;
  const roas = tc.publicidad ? tc.ventas / tc.publicidad : 0;
  const roasPrev = tp.publicidad ? tp.ventas / tp.publicidad : 0;
  const cpp = tc.pedidos && tc.publicidad ? tc.publicidad / tc.pedidos : 0;
  const cppPrev = tp.pedidos && tp.publicidad ? tp.publicidad / tp.pedidos : 0;

  // Logística: Dropi si está conectado; si no, lo anotado a mano.
  const dropi = logistics && logistics.dropi.connected ? logistics.dropi : null;
  const manual = logistics && logistics.manual.registros > 0 ? logistics.manual : null;
  const log: { fuente: string | null; pedidos: number; entregados: number; devoluciones: number; transito: number | null; tasa: number | null } = dropi
    ? { fuente: 'Dropi', pedidos: dropi.pedidos, entregados: dropi.entregados, devoluciones: dropi.devoluciones, transito: dropi.en_transito, tasa: dropi.tasa_entrega }
    : manual
      ? { fuente: 'registro manual', pedidos: manual.despachados, entregados: manual.entregados, devoluciones: manual.devueltos, transito: null, tasa: manual.tasa_entrega }
      : { fuente: null, pedidos: 0, entregados: 0, devoluciones: 0, transito: 0, tasa: 0 };
  const hasLog = log.fuente != null;

  const alerts: Alert[] = [];
  if (series && !series.ok) {
    alerts.push(
      series.notConnected
        ? { tone: 'warn', text: 'Conecta tu tienda Shopify para ver ventas, costos y ganancia.', to: '/integraciones', cta: 'Ir a Integraciones' }
        : { tone: 'bad', text: series.error },
    );
  }
  if (netCur < 0) alerts.push({ tone: 'bad', text: `En este periodo pierdes ${fmt.money(Math.abs(netCur))} después de gastos fijos.`, to: '/finanzas/estado-resultados', cta: 'Ver estado de resultado' });
  if (tc.publicidad > 0 && tc.publicidad > tc.ventas - tc.costoProducto - tc.flete) {
    alerts.push({ tone: 'bad', text: 'La publicidad cuesta más que lo que dejan las ventas después de producto y flete.', to: '/marketing/tablero', cta: 'Ver Marketing' });
  }
  if (hasLog && log.tasa != null && log.tasa < 70) alerts.push({ tone: 'warn', text: `Solo se entrega el ${fmt.pct(log.tasa)} de los pedidos cerrados (${log.fuente}).`, to: '/logistica/tablero', cta: 'Ver Logística' });
  if (dropi && dropi.status !== 'connected') alerts.push({ tone: 'warn', text: dropi.last_error || 'La conexión con Dropi necesita atención.', to: '/integraciones', cta: 'Revisar conexión' });
  if (dropi && dropi.productos_sin_costo > 0) {
    alerts.push({ tone: 'warn', text: `${dropi.productos_sin_costo} productos de Dropi no tienen costo o flete: la utilidad de Dropi queda incompleta.`, to: '/logistica/complementario', cta: 'Completar costos' });
  }
  if (expenses && expenses.length === 0) alerts.push({ tone: 'info', text: 'Aún no registras gastos fijos: la utilidad neta es igual a la ganancia.', to: '/finanzas/gastos-fijos', cta: 'Añadir gastos fijos' });
  if (fixedCur > 0 && tc.ganancia > 0 && fixedCur > tc.ganancia) alerts.push({ tone: 'warn', text: 'Los gastos fijos son mayores que la ganancia del periodo.', to: '/finanzas/gastos-fijos', cta: 'Ver gastos fijos' });

  return (
    <div>
      <PageHeader
        title="Panel de resumen"
        subtitle={`${fmt.date(cur.since)} – ${fmt.date(cur.until)}. Comparado con los ${Math.round((Date.parse(cur.until) - Date.parse(cur.since)) / 86400000) + 1} días anteriores.`}
        right={
          <PeriodSelect<PeriodKey>
            value={key}
            onChange={(k) => {
              setKey(k);
              setLoading(true);
              setLogError('');
            }}
            options={(Object.keys(periods) as PeriodKey[]).map((k) => ({ value: k, label: periods[k].label }))}
          />
        }
      />

      {loading ? <p style={{ color: ds.textSecondary, fontSize: 14 }}>Calculando con tus datos de Shopify, Meta y logística…</p> : null}

      {!loading && alerts.length > 0 ? (
        <section style={{ ...card, marginBottom: 4 }}>
          <h2 style={{ margin: '0 0 10px', fontSize: 15, fontWeight: 600, color: ds.textPrimary }}>Qué atender hoy</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {alerts.map((a, i) => (
              <div
                key={i}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: a.tone === 'bad' ? ds.dangerBg : a.tone === 'warn' ? ds.warningBg : ds.infoBg,
                  color: a.tone === 'bad' ? ds.dangerText : a.tone === 'warn' ? ds.warningText : ds.infoText,
                  fontSize: 13,
                }}
              >
                <span>{a.text}</span>
                {a.to ? (
                  <Link to={a.to} style={{ color: 'inherit', fontWeight: 600 }}>
                    {a.cta || 'Ver'} →
                  </Link>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {!loading ? (
        <>
          <SectionTitle>¿Estoy ganando dinero?</SectionTitle>
          <Grid>
            <Stat label="Ventas despachadas" value={fmt.money(tc.ventas)} cur={tc.ventas} prev={tp?.ventas} hint={`${fmt.n(tc.pedidos)} pedidos`} />
            <Stat
              label="Ganancia"
              value={fmt.money(tc.ganancia)}
              cur={tc.ganancia}
              prev={tp?.ganancia}
              hint="Ventas − producto − flete − publicidad"
            />
            <Stat label="Gastos fijos" value={fmt.money(fixedCur)} cur={fixedCur} prev={fixedPrev} inverse hint={<Link to="/finanzas/gastos-fijos">Ver y editar</Link>} />
            <Stat
              label="Utilidad neta"
              value={fmt.money(netCur)}
              cur={netCur}
              prev={netPrev}
              tone={netCur < 0 ? 'bad' : netCur > 0 ? 'good' : null}
              hint={`Margen neto ${fmt.pct(margin)}`}
            />
          </Grid>

          <SectionTitle right={<Link to="/marketing/tablero" style={{ fontSize: 13, color: ds.brand }}>Ver tablero de Marketing →</Link>}>
            Marketing
          </SectionTitle>
          <Grid>
            <Stat label="Gasto publicitario" value={fmt.money(tc.publicidad)} cur={tc.publicidad} prev={tp?.publicidad} inverse />
            <Stat label="ROAS" value={fmt.ratio(roas)} cur={roas} prev={roasPrev} hint="Ventas despachadas ÷ publicidad" />
            <Stat label="Costo publicitario por pedido" value={fmt.money(cpp)} cur={cpp} prev={cppPrev} inverse />
            <Stat
              label="Producto y flete"
              value={fmt.money(tc.costoProducto + tc.flete)}
              hint={`Producto ${fmt.money(tc.costoProducto)} · flete ${fmt.money(tc.flete)}`}
            />
          </Grid>
        </>
      ) : null}

      {!loading ? (
        <>
          <SectionTitle right={<Link to="/logistica/tablero" style={{ fontSize: 13, color: ds.brand }}>Ver tablero de Logística →</Link>}>
            Logística{log.fuente ? ` · ${log.fuente}` : ''}
          </SectionTitle>
          {logError ? <Notice tone="bad">{logError}</Notice> : null}
          <Grid>
              <Stat label="Pedidos" value={fmt.n(log.pedidos)} />
              <Stat label="Entregados" value={fmt.n(log.entregados)} tone={log.entregados > 0 ? 'good' : null} />
              <Stat label="Devoluciones" value={fmt.n(log.devoluciones)} tone={log.devoluciones > 0 ? 'bad' : null} />
              {log.transito != null ? <Stat label="En tránsito" value={fmt.n(log.transito)} /> : null}
              <Stat label="Tasa de entrega" value={fmt.pct(log.tasa ?? 0)} hint="Entregados ÷ (entregados + devoluciones)" tone={hasLog && log.tasa != null && log.tasa < 70 ? 'bad' : null} />
          </Grid>
          {!hasLog && !logError ? (
            <p style={{ fontSize: 12, color: ds.textMuted, marginTop: 8 }}>
              Sin datos de logística en el periodo. Conecta Dropi o anota tus envíos en{' '}
              <Link to="/logistica/manual" style={{ color: ds.brand, fontWeight: 600 }}>
                Logística manual
              </Link>
              .
            </p>
          ) : null}
          <p style={{ fontSize: 12, color: ds.textMuted, marginTop: 16, lineHeight: 1.5 }}>
            Ventas, costos y publicidad salen de Utilidad diaria estimada (Shopify + Meta, con los costos y fletes de Inventario). Las comisiones no se restan
            aquí: míralas en Finanzas → Comisiones.
          </p>
        </>
      ) : null}
    </div>
  );
}
