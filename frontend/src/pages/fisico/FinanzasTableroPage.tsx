import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../../design-system/PageHeader';
import { ds } from '../../design-system/ds';
import { loadMonthExpenses, loadSeries, loadTablero, quickPeriods, type MonthData, type PygBlock, type TableroResult } from '../../fisico/data';
import { card, td, th, useFmt } from '../../fisico/format';
import { Notice, PeriodSelect, SectionTitle } from '../../fisico/ui';

type PeriodKey = 'mes' | 'mes-anterior';
type Canal = 'all' | 'cod' | 'ant';

const CANALES: { value: Canal; label: string }[] = [
  { value: 'all', label: 'Todo' },
  { value: 'cod', label: 'Contra entrega' },
  { value: 'ant', label: 'Pago anticipado' },
];

const pc = (n: number) => `${(n * 100).toLocaleString('es-CO', { maximumFractionDigits: 1 })} %`;
const monthOf = (ymd: string) => ymd.slice(0, 7);
const daysInMonth = (m: string) => new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0).getDate();

type Data = { t: Extract<TableroResult, { connected: true }>; ads: number | null; adsErr: string; month: MonthData | null };

/** Tablero de operación y rentabilidad: de las ventas al EBITDA con pedidos reales de Dropi. */
export default function FinanzasTableroPage() {
  const periods = useMemo(() => quickPeriods(), []);
  const [pk, setPk] = useState<PeriodKey>('mes');
  const [canal, setCanal] = useState<Canal>('all');
  const cur = periods[pk];
  const [data, setData] = useState<Data | null>(null);
  const [off, setOff] = useState(false);
  const [err, setErr] = useState('');
  const fmt = useFmt();

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setOff(false);
    setErr('');
    // La serie de publicidad a veces falla un momento (Meta o Shopify): se reintenta una vez antes de rendirse.
    const seriesWithRetry = async () => {
      const first = await loadSeries(cur.since, cur.until);
      if (first.ok || first.notConnected) return first;
      await new Promise((r) => setTimeout(r, 1500));
      return loadSeries(cur.since, cur.until);
    };
    Promise.all([loadTablero(cur.since, cur.until), seriesWithRetry(), loadMonthExpenses(monthOf(cur.since)).catch(() => null)])
      .then(([t, series, month]) => {
        if (cancelled) return;
        if (!t.connected) {
          setOff(true);
          return;
        }
        const ads = series.ok ? series.days.reduce((a, d) => a + (d.gasto_publicitario_total || 0), 0) : null;
        setData({ t, ads, adsErr: series.ok ? '' : series.error, month });
      })
      .catch((e: Error) => {
        if (!cancelled) setErr(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [cur]);

  const view = useMemo(() => {
    if (!data) return null;
    const { t, ads, month } = data;
    const b: PygBlock = canal === 'all' ? t.total : t[canal];
    const all = canal === 'all';
    const adsKnown = ads != null;
    const publicidad = all ? ads ?? 0 : 0;
    const profitBruto = b.margen_antes_publicidad - publicidad;
    const adm = month ? month.items.filter((i) => i.kind === 'admin') : [];
    const admBudget = adm.reduce((a, i) => a + i.budget, 0);
    const admActual = adm.reduce((a, i) => a + i.actual, 0);
    const goal = month?.sales_goal || 0;
    // Mes abierto con meta: el gasto administrativo es un % de las ventas. Mes cerrado o sin meta: el real cargado.
    const rate = goal > 0 ? admBudget / goal : 0;
    const useRate = Boolean(month && !month.closed && goal > 0);
    const gastoAdm = all ? (useRate ? rate * b.ingresos_reales : admActual) : 0;
    const ebitda = profitBruto - gastoAdm;
    const fin = month ? month.items.filter((i) => i.kind === 'fin').reduce((a, i) => a + i.actual, 0) : 0;
    const utilNeta = ebitda - (all ? fin : 0);
    return { b, all, adsKnown, publicidad, profitBruto, gastoAdm, ebitda, fin: all ? fin : 0, utilNeta, useRate, rate, goal, admActual };
  }, [data, canal]);

  const rows: { label: string; v: number; minus?: boolean; total?: boolean; hide?: boolean }[] = view
    ? [
        { label: 'Ventas en tienda (todos los pedidos)', v: view.b.ventas_tienda },
        { label: 'Cancelados y rechazados', v: view.b.cancelados_monto, minus: true },
        { label: 'Devueltos', v: view.b.devueltos_monto, minus: true },
        { label: 'Aún en camino o pendientes', v: view.b.en_transito_monto, minus: true },
        { label: 'Ingresos reales (entregados)', v: view.b.ingresos_reales, total: true },
        { label: 'Costo del producto entregado', v: view.b.costo_producto, minus: true },
        { label: 'Costo de envío', v: view.b.envio, minus: true },
        { label: 'Costo de devoluciones', v: view.b.devolucion, minus: true },
        { label: 'Recaudo contra entrega', v: view.b.recaudo, minus: true },
        { label: 'Comisión de pasarela', v: view.b.pasarela, minus: true },
        { label: 'Impuesto 4x1000', v: view.b.impuesto, minus: true },
        { label: 'Margen antes de publicidad', v: view.b.margen_antes_publicidad, total: true },
        { label: 'Publicidad (Meta)', v: view.publicidad, minus: true, hide: !view.all || !view.adsKnown },
        { label: 'Profit bruto', v: view.profitBruto, total: true, hide: !view.all || !view.adsKnown },
        { label: view.useRate ? `Gastos administrativos (${(view.rate * 100).toFixed(1).replace('.', ',')} % de los ingresos)` : 'Gastos administrativos (real cargado)', v: view.gastoAdm, minus: true, hide: !view.all || !view.adsKnown },
        { label: 'EBITDA', v: view.ebitda, total: true, hide: !view.all || !view.adsKnown },
        { label: 'Gastos financieros', v: view.fin, minus: true, hide: !view.all || !view.adsKnown },
        { label: 'Utilidad neta', v: view.utilNeta, total: true, hide: !view.all || !view.adsKnown },
      ]
    : [];

  // Alertas solo con hechos de los datos.
  const alerts: { tone: 'bad' | 'warn' | 'info'; text: ReactNodeLike }[] = [];
  if (data && view) {
    const { t, month } = data;
    const rate = (b: PygBlock) => (b.entregados + b.devueltos > 0 ? b.devueltos / (b.entregados + b.devueltos) : null);
    const rc = rate(t.cod);
    const ra = rate(t.ant);
    if (rc != null && rc >= 0.2) alerts.push({ tone: 'warn', text: `Devoluciones altas en contra entrega: ${pc(rc)} de los pedidos cerrados${ra != null ? ` (en pago anticipado, ${pc(ra)})` : ''}.` });
    if (t.cobertura.productos_sin_costo > 0)
      alerts.push({ tone: 'warn', text: `${t.cobertura.productos_sin_costo} de ${t.cobertura.productos} productos no tienen costo o flete: el margen se ve más alto de lo real. Complétalos en Complementario.` });
    if (view.all && data.ads == null) alerts.push({ tone: 'bad', text: `No se pudo leer la publicidad (${data.adsErr || 'sin datos de Meta'}). Sin ella no se calcula el EBITDA ni la utilidad neta: recarga la página en un momento.` });
    if (view.all && month && !(month.sales_goal > 0)) alerts.push({ tone: 'info', text: 'Sin meta de ventas del mes: el gasto administrativo usa el valor real cargado. Escríbela en Gastos del mes.' });
    if (view.all && month && month.sales_goal === 0 && view.admActual === 0 && month.items.every((i) => i.budget === 0 && i.actual === 0))
      alerts.push({ tone: 'info', text: 'Aún no cargas gastos del mes: el EBITDA no descuenta gastos administrativos.' });
  }

  const goalBar = (() => {
    if (!view || !data || !view.all || view.goal <= 0) return null;
    const isCurrent = pk === 'mes';
    const dm = daysInMonth(monthOf(cur.since));
    const day = isCurrent ? Math.min(dm, Number(cur.until.slice(8))) : dm;
    const proy = (view.b.ingresos_reales / day) * dm;
    return { pct: view.b.ingresos_reales / view.goal, expected: day / dm, proy, isCurrent };
  })();

  const days = data ? data.t.daily : [];
  const chart = useMemo(() => {
    if (!days.length) return null;
    const pick = (d: (typeof days)[number]) => (canal === 'all' ? d.total : d[canal]);
    const W = 640, H = 210, pl = 56, pb = 22, pt = 10, iw = W - pl - 8, ih = H - pb - pt;
    const bw = iw / days.length;
    const vals = days.map(pick);
    const top = Math.max(1, ...vals.map((v) => v.ingresos_reales), ...vals.map((v) => v.margen));
    const low = Math.min(0, ...vals.map((v) => v.margen));
    const y = (v: number) => pt + ih - ((v - low) / (top - low)) * ih;
    return { W, H, pl, pb, bw, y, vals, top, low, ih, pt };
  }, [days, canal]);
  const [tip, setTip] = useState<{ x: number; y: number; i: number } | null>(null);

  const th2: CSSProperties = { ...th, textAlign: 'right' };
  const td2: CSSProperties = { ...td, textAlign: 'right' };
  const kpis: [string, string, string][] = view
    ? [
        ['Ingresos reales', fmt.money(view.b.ingresos_reales), `de ${fmt.money(view.b.ventas_tienda)} vendidos en tienda`],
        ['Pedidos', fmt.n(view.b.pedidos), `ticket ${fmt.money(view.b.pedidos ? view.b.ventas_tienda / view.b.pedidos : 0)}`],
        [
          'Entrega efectiva',
          view.b.entregados + view.b.devueltos > 0 ? pc(view.b.entregados / (view.b.entregados + view.b.devueltos)) : '—',
          `${fmt.n(view.b.devueltos)} devueltos · ${fmt.n(view.b.en_transito + view.b.pendientes)} aún abiertos`,
        ],
        view.all
          ? ['ROAS real', view.adsKnown && view.publicidad > 0 ? (view.b.ingresos_reales / view.publicidad).toFixed(2) : '—', `publicidad ${fmt.money(view.publicidad)}`]
          : ['Publicidad', 'compartida', 'solo se reparte en «Todo»'],
        view.all && !view.adsKnown
          ? ['EBITDA', '—', 'sin dato de publicidad']
          : view.all
          ? ['EBITDA', fmt.money(view.ebitda), view.b.ingresos_reales > 0 ? `${pc(view.ebitda / view.b.ingresos_reales)} de los ingresos` : '']
          : ['Margen antes de publicidad', fmt.money(view.b.margen_antes_publicidad), view.b.ingresos_reales > 0 ? `${pc(view.b.margen_antes_publicidad / view.b.ingresos_reales)} de los ingresos` : ''],
      ]
    : [];

  return (
    <div>
      <PageHeader
        title="Operación y rentabilidad"
        subtitle="De las ventas al EBITDA con pedidos reales de Dropi. La publicidad es compartida: por tipo de pago el tablero termina en el margen antes de publicidad."
        right={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <PeriodSelect<Canal> value={canal} onChange={setCanal} options={CANALES} />
            <PeriodSelect<PeriodKey> value={pk} onChange={setPk} options={(['mes', 'mes-anterior'] as PeriodKey[]).map((k) => ({ value: k, label: periods[k].label }))} />
          </div>
        }
      />
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {off ? (
        <Notice tone="warn">
          Dropi no está conectado. <Link to="/integraciones">Ir a Integraciones</Link>
        </Notice>
      ) : null}
      {!data && !err && !off ? <p style={{ color: ds.textSecondary, fontSize: 14 }}>Calculando…</p> : null}
      {data && view ? (
        <>
          <SectionTitle>Qué necesita tu atención</SectionTitle>
          {alerts.length === 0 ? <Notice tone="info">Sin alertas en este periodo.</Notice> : null}
          {alerts.map((a, i) => (
            <Notice key={i} tone={a.tone}>{a.text}</Notice>
          ))}

          <SectionTitle>Resumen <span style={{ fontSize: 12, fontWeight: 400, color: ds.textMuted }}>{cur.label}</span></SectionTitle>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
            {kpis.map(([t, v, d]) => (
              <div key={t} style={card}>
                <div style={{ fontSize: 12.5, color: ds.textMuted, fontWeight: 600 }}>{t}</div>
                <div style={{ fontSize: 21, fontWeight: 800, color: t === 'EBITDA' && view.ebitda < 0 ? ds.dangerText : undefined }}>{v}</div>
                <div style={{ fontSize: 12, color: ds.textMuted }}>{d}</div>
              </div>
            ))}
          </div>
          {goalBar ? (
            <div style={{ ...card, marginTop: 12 }}>
              <div style={{ fontSize: 12.5, color: ds.textMuted, fontWeight: 600 }}>Meta de ventas del mes</div>
              <div style={{ position: 'relative', height: 10, borderRadius: 5, background: ds.bgSubtle, margin: '8px 0' }}>
                <div style={{ height: '100%', width: `${Math.min(100, goalBar.pct * 100)}%`, borderRadius: 5, background: '#1d5bd8' }} />
                {goalBar.isCurrent ? <div style={{ position: 'absolute', top: -3, left: `${goalBar.expected * 100}%`, width: 2, height: 16, background: '#14213d' }} /> : null}
              </div>
              <div style={{ fontSize: 13, color: ds.textSecondary }}>
                Llevas <b>{fmt.money(view.b.ingresos_reales)}</b> de <b>{fmt.money(view.goal)}</b> ({pc(goalBar.pct)}).
                {goalBar.isCurrent ? ` La marca negra es dónde deberías ir hoy (${pc(goalBar.expected)}). Al ritmo actual cierras en ${fmt.money(goalBar.proy)}.` : ''}
              </div>
            </div>
          ) : null}

          <SectionTitle>Pedidos por estado</SectionTitle>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12 }}>
            {(canal === 'all' ? (['cod', 'ant'] as const) : [canal]).map((k) => {
              const b = data.t[k];
              const items: [string, number][] = [
                ['Pedidos', b.pedidos],
                ['Cancelados', b.cancelados],
                ['En camino', b.en_transito + b.pendientes],
                ['Entregados', b.entregados],
                ['Devueltos', b.devueltos],
              ];
              return (
                <div key={k} style={card}>
                  <div style={{ fontSize: 12.5, color: ds.textMuted, fontWeight: 600, marginBottom: 6 }}>{k === 'cod' ? 'Contra entrega' : 'Pago anticipado'}</div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {items.map(([l, v]) => (
                      <div key={l} style={{ flex: 1, background: l === 'Devueltos' || l === 'Cancelados' ? '#fee2e2' : '#e8effd', borderRadius: 8, padding: '8px 4px', textAlign: 'center' }}>
                        <b style={{ display: 'block', fontSize: 16 }}>{fmt.n(v)}</b>
                        <span style={{ fontSize: 10.5, color: ds.textMuted }}>{l}</span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          <SectionTitle>Cascada de resultados <span style={{ fontSize: 12, fontWeight: 400, color: ds.textMuted }}>estructura de costos P&amp;G</span></SectionTitle>
          <section style={{ ...card, padding: 0, overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 520 }}>
              <thead>
                <tr>
                  <th style={th}>Concepto</th>
                  <th style={th2}>Valor</th>
                  <th style={th2}>% de ingresos reales</th>
                </tr>
              </thead>
              <tbody>
                {rows.filter((r) => !r.hide).map((r) => (
                  <tr key={r.label}>
                    <td style={{ ...td, fontWeight: r.total ? 700 : 400, paddingLeft: r.total ? 10 : 26, background: r.total ? ds.bgSubtle : undefined }}>{r.label}</td>
                    <td style={{ ...td2, fontWeight: r.total ? 700 : 400, background: r.total ? ds.bgSubtle : undefined, color: r.total && r.v < 0 ? ds.dangerText : undefined }}>
                      {r.minus && r.v !== 0 ? '− ' : ''}
                      {fmt.money(Math.abs(r.v))}
                    </td>
                    <td style={{ ...td2, color: ds.textMuted, background: r.total ? ds.bgSubtle : undefined }}>
                      {view.b.ingresos_reales > 0 ? pc(r.v / view.b.ingresos_reales) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          {!view.all ? (
            <p style={{ fontSize: 12.5, color: ds.textMuted }}>La publicidad es la misma para los dos tipos de pago, por eso aquí no se reparte. Elige «Todo» para ver publicidad, EBITDA y utilidad neta.</p>
          ) : null}

          {chart ? (
            <>
              <SectionTitle>Ingresos reales y margen por día <span style={{ fontSize: 12, fontWeight: 400, color: ds.textMuted }}>por fecha del pedido</span></SectionTitle>
              <div style={{ ...card, position: 'relative' }}>
                <svg viewBox={`0 0 ${chart.W} ${chart.H}`} style={{ width: '100%', height: 220, display: 'block' }} preserveAspectRatio="none" onMouseLeave={() => setTip(null)}>
                  {[0, 1, 2, 3, 4].map((i) => {
                    const v = chart.low + ((chart.top - chart.low) * i) / 4;
                    return (
                      <g key={i}>
                        <line x1={chart.pl} x2={chart.W - 8} y1={chart.y(v)} y2={chart.y(v)} stroke="#eef0f4" />
                        <text x={chart.pl - 6} y={chart.y(v) + 4} fontSize="10" fill="#6b7280" textAnchor="end">{fmt.money(v)}</text>
                      </g>
                    );
                  })}
                  {chart.vals.map((v, i) => {
                    const x = chart.pl + i * chart.bw;
                    return (
                      <g key={days[i].d}>
                        <rect x={x + chart.bw * 0.18} y={chart.y(v.ingresos_reales)} width={chart.bw * 0.64} height={Math.max(0, chart.y(chart.low) - chart.y(v.ingresos_reales))} rx={3} fill="#93b4f0" />
                        <text x={x + chart.bw / 2} y={chart.H - 6} fontSize="10" fill="#6b7280" textAnchor="middle">{days[i].d.slice(8)}</text>
                        <rect x={x} y={chart.pt} width={chart.bw} height={chart.ih} fill="transparent" onMouseMove={(e) => setTip({ x: e.clientX, y: e.clientY, i })} />
                      </g>
                    );
                  })}
                  <polyline fill="none" stroke="#15803d" strokeWidth="2" points={chart.vals.map((v, i) => `${chart.pl + i * chart.bw + chart.bw / 2},${chart.y(v.margen)}`).join(' ')} />
                </svg>
                <div style={{ display: 'flex', gap: 14, fontSize: 12, color: ds.textMuted }}>
                  <span><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: '#93b4f0', marginRight: 5 }} />Ingresos reales</span>
                  <span><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: '#15803d', marginRight: 5 }} />Margen antes de publicidad</span>
                </div>
                {tip ? (
                  <div style={{ position: 'fixed', left: tip.x + 14, top: tip.y + 14, background: '#14213d', color: '#fff', padding: '7px 10px', borderRadius: 8, fontSize: 12, lineHeight: 1.5, pointerEvents: 'none', zIndex: 20 }}>
                    <b>{days[tip.i].d.slice(8)}/{days[tip.i].d.slice(5, 7)}</b>
                    <br />
                    Pedidos: {chart.vals[tip.i].pedidos}
                    <br />
                    Ingresos reales: {fmt.money(chart.vals[tip.i].ingresos_reales)}
                    <br />
                    Margen: {fmt.money(chart.vals[tip.i].margen)}
                  </div>
                ) : null}
              </div>
              <p style={{ fontSize: 12.5, color: ds.textMuted }}>
                Cada día cuenta los pedidos hechos ese día y cómo terminaron: los más recientes todavía pueden estar en camino, por eso los últimos días se ven bajos.
              </p>
            </>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

type ReactNodeLike = string;
