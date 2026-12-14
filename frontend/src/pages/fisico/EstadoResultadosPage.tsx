import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../../design-system/PageHeader';
import { ds } from '../../design-system/ds';
import {
  fixedExpensesInRange,
  loadFixedExpenses,
  loadSeries,
  previousPeriod,
  quickPeriods,
  sumSeries,
  type FixedExpense,
  type SeriesResult,
} from '../../fisico/data';
import { card, td, th, useFmt } from '../../fisico/format';
import { Notice, PeriodSelect } from '../../fisico/ui';

type PeriodKey = '7d' | '30d' | 'mes' | 'mes-anterior';

/** Estado de resultado: ventas − costos − publicidad − gastos fijos = utilidad neta. */
export default function EstadoResultadosPage() {
  const periods = useMemo(() => quickPeriods(), []);
  const [key, setKey] = useState<PeriodKey>('mes');
  const cur = periods[key];
  const prev = useMemo(() => previousPeriod(cur), [cur]);
  const [series, setSeries] = useState<SeriesResult | null>(null);
  const [expenses, setExpenses] = useState<FixedExpense[]>([]);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([loadSeries(prev.since, cur.until), loadFixedExpenses().catch(() => [] as FixedExpense[])]).then(([s, ex]) => {
      if (cancelled) return;
      setSeries(s);
      setExpenses(ex);
    });
    return () => {
      cancelled = true;
    };
  }, [cur, prev]);

  const fmt = useFmt(series && series.ok ? series.currency : null);
  const a = series && series.ok ? sumSeries(series.days, cur.since, cur.until) : null;
  const b = series && series.ok ? sumSeries(series.days, prev.since, prev.until) : null;

  const perExpense = expenses
    .map((e) => ({ e, cur: fixedExpensesInRange([e], cur.since, cur.until), prev: fixedExpensesInRange([e], prev.since, prev.until) }))
    .filter((x) => x.cur > 0 || x.prev > 0);
  const fixedA = perExpense.reduce((s, x) => s + x.cur, 0);
  const fixedB = perExpense.reduce((s, x) => s + x.prev, 0);

  const row = (label: ReactNode, va: number | null, vb: number | null, opts: { minus?: boolean; total?: boolean; indent?: boolean; k?: string | number } = {}) => {
    const show = (v: number | null) => (v == null ? '—' : `${opts.minus && v !== 0 ? '− ' : ''}${fmt.money(Math.abs(v))}`);
    const style = { ...td, fontWeight: opts.total ? 700 : 400, paddingLeft: opts.indent ? 26 : 10, background: opts.total ? ds.bgSubtle : undefined };
    const neg = (v: number | null) => opts.total && v != null && v < 0;
    return (
      <tr key={opts.k}>
        <td style={{ ...style, color: opts.indent ? ds.textSecondary : ds.textPrimary }}>{label}</td>
        <td style={{ ...style, textAlign: 'right', color: neg(va) ? ds.dangerText : style.color }}>{neg(va) ? `− ${fmt.money(Math.abs(va as number))}` : show(va)}</td>
        <td style={{ ...style, textAlign: 'right', color: neg(vb) ? ds.dangerText : ds.textSecondary }}>{neg(vb) ? `− ${fmt.money(Math.abs(vb as number))}` : show(vb)}</td>
        <td style={{ ...style, textAlign: 'right', color: ds.textSecondary }}>{a && a.ventas && va != null ? fmt.pct((va / a.ventas) * 100) : '—'}</td>
      </tr>
    );
  };

  return (
    <div>
      <PageHeader
        title="Estado de resultado"
        subtitle="Lo que vendiste, lo que costó y lo que te queda."
        right={
          <PeriodSelect<PeriodKey>
            value={key}
            onChange={(k) => {
              setKey(k);
              setSeries(null);
            }}
            options={(Object.keys(periods) as PeriodKey[]).map((k) => ({ value: k, label: periods[k].label }))}
          />
        }
      />
      {!series ? <p style={{ color: ds.textSecondary, fontSize: 14 }}>Calculando…</p> : null}
      {series && !series.ok ? (
        <Notice tone={series.notConnected ? 'warn' : 'bad'}>
          {series.notConnected ? (
            <>
              Conecta tu tienda Shopify para ver el estado de resultado. <Link to="/integraciones">Ir a Integraciones</Link>
            </>
          ) : (
            series.error
          )}
        </Notice>
      ) : null}
      {a && b ? (
        <section style={{ ...card, padding: 0, overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 560 }}>
            <thead>
              <tr>
                <th style={th}>Concepto</th>
                <th style={{ ...th, textAlign: 'right' }}>
                  {fmt.date(cur.since)} – {fmt.date(cur.until)}
                </th>
                <th style={{ ...th, textAlign: 'right' }}>Periodo anterior</th>
                <th style={{ ...th, textAlign: 'right' }}>% de ventas</th>
              </tr>
            </thead>
            <tbody>
              {row('Ventas despachadas', a.ventas, b.ventas)}
              {row('Pedidos que no se entregan (estimado)', a.ventas - a.entregadas, b.ventas - b.entregadas, { minus: true, indent: true })}
              {row('Ventas entregadas', a.entregadas, b.entregadas, { total: true })}
              {row('Costo del producto entregado', a.costoProductoEntregado, b.costoProductoEntregado, { minus: true, indent: true })}
              {row('Flete', a.flete, b.flete, { minus: true, indent: true })}
              {row(
                'Utilidad bruta',
                a.entregadas - a.costoProductoEntregado - a.flete,
                b.entregadas - b.costoProductoEntregado - b.flete,
                { total: true },
              )}
              {row('Publicidad', a.publicidad, b.publicidad, { minus: true, indent: true })}
              {row('Ganancia', a.ganancia, b.ganancia, { total: true })}
              {perExpense.length
                ? perExpense.map((x) =>
                    row(`${x.e.name}${x.e.frequency === 'unico' ? ' (único)' : ''}`, x.cur, x.prev, { minus: true, indent: true, k: x.e.id }),
                  )
                : row(
                    <>
                      Gastos fijos · <Link to="/finanzas/gastos-fijos">añadir</Link>
                    </>,
                    0,
                    0,
                    { indent: true },
                  )}
              {row('Utilidad neta', a.ganancia - fixedA, b.ganancia - fixedB, { total: true })}
            </tbody>
          </table>
        </section>
      ) : null}
      <p style={{ fontSize: 12, color: ds.textMuted, marginTop: 14, lineHeight: 1.5 }}>
        Ventas, costo del producto, flete y publicidad salen de Utilidad diaria estimada (Shopify + Meta, con los costos y fletes de Inventario). Las ventas
        entregadas se estiman con el porcentaje de entrega que configuraste en cada producto. Los gastos mensuales se reparten por días. Pedidos de mensajería propia: <Link to="/estado-resultado-motico">Estado de resultado Motico</Link>.
      </p>
    </div>
  );
}
