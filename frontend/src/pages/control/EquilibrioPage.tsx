import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { loadBudget, loadCostings, loadPlan } from '../../control/api';
import type { ActiveCosting } from '../../control/avance';
import { equilibrium, levers, pace, type Equilibrium } from '../../control/equilibrio';
import { monthTotal } from '../../control/meses';
import { smallInput } from '../../control/styles';
import { Bar, Card, Page, Table } from '../../control/ui';
import { useActuals } from '../../control/useActuals';
import { ds } from '../../design-system/ds';
import { buttonSt, useFmt, type Fmt } from '../../fisico/format';
import { Grid, Notice, Pill, Stat } from '../../fisico/ui';
import { dateKey, today } from '../../utils/dateRange';

const thisMonth = () => {
  const d = today();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const daysOf = (month: string) => new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate();
const compact = (v: number) => new Intl.NumberFormat('es', { notation: 'compact', maximumFractionDigits: 1 }).format(v);
const dec = (v: number) => v.toLocaleString('es', { maximumFractionDigits: 1 });

type MonthData = { month: string; costings: ActiveCosting[]; orders: Record<string, number>; goal: number; fixed: number };

/** Costeos activos, plan de pedidos, meta y gastos fijos del mes. */
function useMonthData(month: string) {
  const [state, setState] = useState<{ data: MonthData | null; error: string; month: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    Promise.all([loadCostings(), loadPlan(month), loadBudget(Number(month.slice(0, 4)))])
      .then(([all, plan, lines]) => {
        if (cancelled) return;
        setState({
          month,
          error: '',
          data: {
            month,
            costings: all.filter((c) => c.active),
            orders: Object.fromEntries(plan.items.map((i) => [i.product_key, i.orders])),
            goal: plan.ebitda_goal,
            fixed: monthTotal(lines, Number(month.slice(5)) - 1, 'budget'),
          },
        });
      })
      .catch((e: Error) => {
        if (!cancelled) setState({ month, error: e.message, data: null });
      });
    return () => {
      cancelled = true;
    };
  }, [month]);
  return state?.month === month ? state : null;
}

function BreakEvenChart({ eq, done, fmt }: { eq: Equilibrium; done: number | null; fmt: Fmt }) {
  const W = 640;
  const H = 230;
  const L = 52;
  const R = 14;
  const T = 14;
  const B = 30;
  const be = eq.breakEven ?? 0;
  const maxX = Math.max(10, Math.ceil(Math.max(eq.goalOrders ?? 0, be * 1.6, (done ?? 0) * 1.15) / 10) * 10);
  const maxY = Math.max(eq.perOrder * maxX, eq.fixed * 1.25, 1);
  const x = (v: number) => L + (v / maxX) * (W - L - R);
  const y = (v: number) => H - B - (Math.min(v, maxY) / maxY) * (H - B - T);
  const line = eq.perOrder > 0 ? [x(0), y(0), x(maxX), y(eq.perOrder * maxX)] : null;
  const crossX = x(be);
  const crossY = y(eq.fixed);
  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(maxX * f));
  const yTicks = [0, 0.33, 0.66, 1].map((f) => maxY * f);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Gráfico de punto de equilibrio" style={{ display: 'block' }}>
      {yTicks.map((v) => (
        <g key={v}>
          <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={ds.borderRow} />
          <text x={L - 6} y={y(v) + 3} textAnchor="end" fontSize="10" fill={ds.textSecondary}>
            {compact(v)}
          </text>
        </g>
      ))}
      {xTicks.map((v) => (
        <text key={v} x={x(v)} y={H - 10} textAnchor="middle" fontSize="10" fill={ds.textSecondary}>
          {v}
        </text>
      ))}
      <text x={W - R} y={H - 1} textAnchor="end" fontSize="10" fill={ds.textSecondary}>
        pedidos
      </text>
      {line && eq.breakEven !== null ? (
        <>
          <polygon points={`${x(0)},${y(0)} ${crossX},${crossY} ${crossX},${y(0)}`} fill={ds.dangerBg} opacity="0.7" />
          <polygon points={`${crossX},${crossY} ${line[2]},${line[3]} ${line[2]},${crossY}`} fill={ds.successBg} opacity="0.8" />
        </>
      ) : null}
      <line x1={L} x2={W - R} y1={y(eq.fixed)} y2={y(eq.fixed)} stroke={ds.dangerText} strokeWidth="2" strokeDasharray="5 4" />
      <text x={W - R - 4} y={y(eq.fixed) - 6} textAnchor="end" fontSize="10" fontWeight="700" fill={ds.dangerText}>
        Gastos fijos {fmt.money(eq.fixed)}
      </text>
      {line ? <line x1={line[0]} y1={line[1]} x2={line[2]} y2={line[3]} stroke={ds.brand} strokeWidth="2.5" /> : null}
      {line ? (
        <text x={x(maxX * 0.55)} y={y(eq.perOrder * maxX * 0.55) - 12} fontSize="10" fontWeight="700" fill={ds.brand}>
          Lo que dejan los pedidos
        </text>
      ) : null}
      {eq.breakEven !== null && eq.fixed > 0 ? (
        <g>
          <circle cx={crossX} cy={crossY} r="6" fill={ds.textPrimary} />
          <text x={Math.min(crossX + 10, W - 150)} y={crossY + 18} fontSize="10.5" fontWeight="800" fill={ds.textPrimary}>
            Equilibrio · {eq.breakEven} pedidos
          </text>
        </g>
      ) : null}
      {done !== null && line ? (
        <g>
          <circle cx={x(done)} cy={y(eq.perOrder * done)} r="5" fill="#f2a900" />
          <text x={x(done) + 8} y={y(eq.perOrder * done) + 14} fontSize="10" fontWeight="700" fill={ds.warningText}>
            Hoy · {done}
          </text>
        </g>
      ) : null}
    </svg>
  );
}

const Slider = ({ label, value, min, max, step, shown, onChange }: { label: string; value: number; min: number; max: number; step: number; shown: string; onChange: (v: number) => void }) => (
  <label style={{ display: 'block', fontSize: 13, margin: '10px 0' }}>
    <span style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
      <span>{label}</span>
      <strong>{shown}</strong>
    </span>
    <input type="range" min={min} max={max} step={step} value={value} aria-label={label} style={{ width: '100%', marginTop: 4 }} onChange={(e) => onChange(Number(e.target.value))} />
  </label>
);

const right = { textAlign: 'right' as const };

export default function EquilibrioPage() {
  const fmt = useFmt();
  const [month, setMonth] = useState(thisMonth);
  const [fixedPct, setFixedPct] = useState(0);
  const [adDelta, setAdDelta] = useState(0);
  const [returnsDelta, setReturnsDelta] = useState(0);
  const [priceDeltaPct, setPriceDeltaPct] = useState(0);
  const state = useMonthData(month);
  const md = state?.data || null;

  const now = today();
  const cur = thisMonth();
  const isFuture = month > cur;
  const isCurrent = month === cur;
  const range = useMemo(() => {
    const from = `${month}-01`;
    if (isFuture) return { from, to: from };
    return { from, to: isCurrent ? dateKey(now) : `${month}-${String(daysOf(month)).padStart(2, '0')}` };
    // `now` cambia de objeto en cada render; el día es lo único que importa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, isFuture, isCurrent, dateKey(now)]);
  const { data: actuals } = useActuals(range.from, range.to);

  const eq = useMemo(() => (md ? equilibrium(md.costings, md.orders, md.fixed, md.goal) : null), [md]);
  const changed = fixedPct !== 0 || adDelta !== 0 || returnsDelta !== 0 || priceDeltaPct !== 0;
  const sim = useMemo(
    () => (md ? equilibrium(md.costings, md.orders, md.fixed, md.goal, { fixed: md.fixed * (1 + fixedPct / 100), adDelta, returnsDelta, priceDeltaPct }) : null),
    [md, fixedPct, adDelta, returnsDelta, priceDeltaPct],
  );
  const moves = useMemo(
    () => (md ? levers(md.costings, md.orders, md.fixed, md.goal, { fixed: md.fixed * (1 + fixedPct / 100), adDelta, returnsDelta, priceDeltaPct }) : []),
    [md, fixedPct, adDelta, returnsDelta, priceDeltaPct],
  );

  const reset = () => {
    setFixedPct(0);
    setAdDelta(0);
    setReturnsDelta(0);
    setPriceDeltaPct(0);
  };

  const done = !isFuture && actuals ? actuals.sold.length : null;
  const daysDone = isCurrent ? now.getDate() : daysOf(month);
  const p = eq && done !== null ? pace(done, daysDone, daysOf(month), eq.perOrder, eq.fixed, eq.breakEven, eq.goalOrders) : null;
  const left = eq && eq.breakEven !== null && done !== null ? Math.max(0, eq.breakEven - done) : null;
  const adNow = eq?.publicidad ?? 0;

  return (
    <Page>
      <Bar>
        <input
          style={smallInput}
          type="month"
          value={month}
          aria-label="Periodo"
          onChange={(e) => {
            if (e.target.value) {
              setMonth(e.target.value);
              reset();
            }
          }}
        />
        {left !== null && isCurrent ? <Pill tone={left === 0 ? 'good' : 'info'}>{left === 0 ? 'Ya pasaste el equilibrio' : `Faltan ${left} pedidos para el equilibrio`}</Pill> : null}
      </Bar>

      {state?.error ? <Notice tone="bad">{state.error}</Notice> : null}
      {!state ? <p>Cargando…</p> : null}

      {md && eq && sim ? (
        <>
          {!md.costings.length ? (
            <Notice tone="warn">
              Todavía no hay productos costeados. Guarda el costeo de tus productos en <Link to="/control/costeo">Costeo de productos</Link> para calcular el equilibrio.
            </Notice>
          ) : null}
          {md.costings.length && !md.fixed ? (
            <Notice tone="warn">
              Este mes no tiene gastos fijos presupuestados, así que el equilibrio sale en cero. Añádelos en <Link to="/control/gastos">Gastos fijos y administración</Link>.
            </Notice>
          ) : null}
          {md.costings.length && eq.perOrder <= 0 ? (
            <Notice tone="bad">Con los costos actuales cada pedido pierde dinero, por eso no existe un punto de equilibrio. Revisa precio, flete y publicidad en «Costeo de productos».</Notice>
          ) : null}

          <Grid>
            <Stat label="Gastos fijos del mes" value={fmt.money(eq.fixed)} hint={eq.fixed ? 'de «Gastos fijos y administración»' : 'Todavía no están presupuestados'} />
            <Stat
              label="Lo que deja cada pedido"
              value={fmt.money(eq.perOrder)}
              hint={eq.plannedOrders ? 'promedio de tu plan, después de producto, envío, devoluciones y publicidad' : 'promedio de tus productos (aún no hay plan de pedidos)'}
            />
            <Stat
              label="Pedidos para el equilibrio"
              value={eq.breakEven === null ? '—' : fmt.n(eq.breakEven)}
              hint={eq.breakEven === null ? 'cada pedido pierde dinero' : `≈ ${dec(eq.breakEven / daysOf(month))} pedidos al día`}
              tone={eq.breakEven === null ? 'bad' : undefined}
            />
            <Stat
              label="Pedidos para tu meta"
              value={eq.goalOrders === null ? '—' : fmt.n(eq.goalOrders)}
              hint={md.goal ? `meta de EBITDA ${fmt.money(md.goal)} + gastos fijos` : 'escribe la meta en «Meta y presupuesto»'}
            />
          </Grid>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 14, alignItems: 'start' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <Card title={isCurrent ? `Dónde vas este mes (día ${daysDone} de ${daysOf(month)})` : 'Lo que pasó ese mes'}>
                {isFuture ? (
                  <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary }}>Este mes todavía no empieza: aquí solo ves el equilibrio que necesitas.</p>
                ) : done === null ? (
                  <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary }}>Cargando tus pedidos…</p>
                ) : eq.breakEven === null || !eq.breakEven ? (
                  <p style={{ margin: 0, fontSize: 13 }}>
                    <strong>{fmt.n(done)}</strong> pedidos despachados {isCurrent ? 'hasta hoy' : 'ese mes'}.
                  </p>
                ) : (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', fontSize: 13, marginBottom: 6 }}>
                      <span>
                        <strong>{fmt.n(done)}</strong> pedidos despachados · {Math.round((done / eq.breakEven) * 100)} % del equilibrio
                      </span>
                      <span style={{ color: ds.textSecondary }}>
                        Equilibrio: {fmt.n(eq.breakEven)}
                        {eq.goalOrders ? ` · Meta: ${fmt.n(eq.goalOrders)}` : ''}
                      </span>
                    </div>
                    <div style={{ position: 'relative', height: 14, borderRadius: 7, background: ds.bgSubtle, overflow: 'visible' }}>
                      <div style={{ height: '100%', width: `${Math.min(100, (done / (eq.goalOrders || eq.breakEven * 2)) * 100)}%`, borderRadius: 7, background: ds.brand }} />
                      <div style={{ position: 'absolute', top: -4, bottom: -4, width: 2, background: ds.textPrimary, left: `${Math.min(100, (eq.breakEven / (eq.goalOrders || eq.breakEven * 2)) * 100)}%` }} />
                    </div>
                    {p && isCurrent ? (
                      <div style={{ marginTop: 12, background: ds.infoBg, color: ds.infoText, borderRadius: 10, padding: '9px 12px', fontSize: 13, lineHeight: 1.5 }}>
                        <strong>Al ritmo actual</strong> ({dec(p.perDay)} pedidos al día)
                        {p.breakEvenDay !== null ? (
                          <>
                            {' '}
                            llegas al equilibrio el <strong>día {p.breakEvenDay}</strong>
                          </>
                        ) : (
                          <> no llegas al equilibrio este mes</>
                        )}{' '}
                        y cierras con <strong>{fmt.n(Math.round(p.projected))} pedidos</strong>: {p.ebitda >= 0 ? 'ganancia' : 'pérdida'} de <strong>{fmt.money(Math.abs(p.ebitda))}</strong>
                        {md.goal ? (p.ebitda >= md.goal ? ', con la meta cumplida' : `, por debajo de tu meta de ${fmt.money(md.goal)}`) : ''}.
                        {p.neededPerDay !== null && md.goal ? (
                          <>
                            {' '}
                            Para la meta necesitas <strong>{dec(p.neededPerDay)} pedidos al día</strong> desde mañana.
                          </>
                        ) : null}
                      </div>
                    ) : (
                      <div style={{ marginTop: 12, fontSize: 13 }}>
                        Ese mes {done >= eq.breakEven ? 'superaste' : 'no llegaste a'} el equilibrio. Resultado estimado: <strong>{fmt.money(done * eq.perOrder - eq.fixed)}</strong>.
                      </div>
                    )}
                  </>
                )}
                {actuals && actuals.uncosted.length ? (
                  <p style={{ margin: '10px 0 0', fontSize: 12, color: ds.textSecondary }}>
                    {actuals.uncosted.length} pedido{actuals.uncosted.length === 1 ? '' : 's'} sin costeo no se cuenta{actuals.uncosted.length === 1 ? '' : 'n'}.
                  </p>
                ) : null}
              </Card>

              <Card title="Gráfico de equilibrio">
                {eq.perOrder > 0 ? <BreakEvenChart eq={eq} done={isFuture ? null : done} fmt={fmt} /> : <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary }}>Sin equilibrio que graficar mientras cada pedido pierda dinero.</p>}
              </Card>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <Card title="¿Y si cambia algo? (simulador)">
                <Slider label="Gastos fijos" value={fixedPct} min={-50} max={50} step={5} shown={fmt.money(eq.fixed * (1 + fixedPct / 100))} onChange={setFixedPct} />
                <Slider
                  label="Publicidad por pedido"
                  value={adDelta}
                  min={-Math.round(adNow)}
                  max={Math.round(adNow)}
                  step={Math.max(1, Math.round(adNow / 20))}
                  shown={fmt.money(Math.max(0, adNow + adDelta))}
                  onChange={setAdDelta}
                />
                <Slider label="Devoluciones (contra entrega)" value={returnsDelta} min={-20} max={20} step={1} shown={`${returnsDelta > 0 ? '+' : ''}${returnsDelta} puntos`} onChange={setReturnsDelta} />
                <Slider label="Precio de venta" value={priceDeltaPct} min={-20} max={20} step={1} shown={`${priceDeltaPct > 0 ? '+' : ''}${priceDeltaPct} %`} onChange={setPriceDeltaPct} />
                <div style={{ marginTop: 10, background: ds.warningBg, color: ds.warningText, borderRadius: 10, padding: '9px 12px', fontSize: 13, lineHeight: 1.5 }}>
                  {!changed ? (
                    <>Mueve una palanca para ver cuánto cambia tu equilibrio.</>
                  ) : sim.breakEven === null ? (
                    <>Con estos cambios cada pedido pierde dinero.</>
                  ) : (
                    <>
                      Equilibrio: <strong>{eq.breakEven === null ? '—' : fmt.n(eq.breakEven)}</strong> → <strong>{fmt.n(sim.breakEven)} pedidos</strong>
                      {eq.breakEven !== null ? ` (${sim.breakEven - eq.breakEven > 0 ? '+' : ''}${sim.breakEven - eq.breakEven})` : ''}. Cada pedido deja <strong>{fmt.money(sim.perOrder)}</strong>
                      {sim.goalOrders !== null ? (
                        <>
                          ; para la meta necesitas <strong>{fmt.n(sim.goalOrders)}</strong>
                        </>
                      ) : null}
                      .
                    </>
                  )}
                </div>
                {changed ? (
                  <div style={{ marginTop: 8 }}>
                    <button type="button" style={buttonSt(false)} onClick={reset}>
                      Volver a mis números
                    </button>
                  </div>
                ) : null}
              </Card>

              <Card title="Lo que más mueve tu equilibrio">
                <Table
                  empty="Sin datos para comparar."
                  head={['Palanca', <span key="p" style={right}>Pedidos de equilibrio</span>]}
                  rows={moves.map((m) => [
                    m.label,
                    <span key={m.label} style={{ ...right, display: 'block', fontWeight: 700, color: m.delta === null ? ds.textSecondary : m.delta < 0 ? ds.successText : m.delta > 0 ? ds.dangerText : ds.textSecondary }}>
                      {m.delta === null ? '—' : `${m.delta > 0 ? '+' : ''}${m.delta}`}
                    </span>,
                  ])}
                />
              </Card>
            </div>
          </div>

          <Card title="Por producto (con el mismo plan de pedidos)">
            <Table
              empty="Guarda primero el costeo de tus productos en «Costeo de productos»."
              head={[
                'Producto',
                <span key="a" style={right}>Precio</span>,
                <span key="b" style={right}>Deja por pedido</span>,
                <span key="c" style={right}>Pedidos del plan</span>,
                <span key="d" style={right}>Aporta al mes</span>,
                <span key="e" style={right}>Equilibrio vendiendo solo este</span>,
                <span key="f" style={right}>Publicidad máxima por pedido</span>,
              ]}
              rows={
                eq.products.length
                  ? [
                      ...eq.products.map((r) => [
                        <span key={r.key}>
                          {r.name} {r.perOrder <= 0 ? <Pill tone="bad">Pierdes</Pill> : r.adMax < r.publicidad ? <Pill tone="warn">Publicidad alta</Pill> : null}
                        </span>,
                        <span key="a" style={right}>{fmt.money(r.price)}</span>,
                        <span key="b" style={{ ...right, color: r.perOrder <= 0 ? ds.dangerText : undefined }}>{fmt.money(r.perOrder)}</span>,
                        <span key="c" style={right}>{fmt.n(r.orders)}</span>,
                        <span key="d" style={right}>{fmt.money(r.total)}</span>,
                        <span key="e" style={right}>{r.alone === null ? '—' : fmt.n(r.alone)}</span>,
                        <span key="f" style={right}>{fmt.money(Math.max(0, r.adMax))}</span>,
                      ]),
                      [
                        <strong key="t">Total del plan</strong>,
                        '',
                        <strong key="b" style={{ ...right, display: 'block' }}>{fmt.money(eq.perOrder)}</strong>,
                        <strong key="c" style={{ ...right, display: 'block' }}>{fmt.n(eq.plannedOrders)}</strong>,
                        <strong key="d" style={{ ...right, display: 'block' }}>{fmt.money(eq.planTotal)}</strong>,
                        <strong key="e" style={{ ...right, display: 'block' }}>{eq.breakEven === null ? '—' : fmt.n(eq.breakEven)}</strong>,
                        '',
                      ],
                    ]
                  : []
              }
            />
            <p style={{ margin: '10px 0 0', fontSize: 12, color: ds.textSecondary, lineHeight: 1.5 }}>
              <strong>Deja por pedido</strong> = precio − producto − envío − comisión − devoluciones − publicidad (el mismo «Deja» de «Meta y presupuesto»). <strong>Pedidos de equilibrio</strong> = gastos fijos ÷ lo que deja cada pedido; para la meta se suma la meta de EBITDA a los gastos fijos. «Hoy» cuenta los pedidos despachados con costeo.
            </p>
          </Card>
        </>
      ) : null}
    </Page>
  );
}
