import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import { DateRangePicker } from '../../components/DateRangePicker';
import { loadBudget, loadPlan } from '../../control/api';
import { decide, findCosting, planRow, projectEbitda, target, totals, type Channel, type Decision } from '../../control/avance';
import { monthTotal } from '../../control/meses';
import { dropiStatusTone } from '../../control/status';
import { smallInput } from '../../control/styles';
import { Bar, Card, Page, Table, Tabs } from '../../control/ui';
import { useActuals } from '../../control/useActuals';
import { buttonSt, useFmt } from '../../fisico/format';
import { Grid, Notice, Pill, Stat } from '../../fisico/ui';
import { dateKey, today, type DateRangeValue } from '../../utils/dateRange';

type Tab = Channel | 'dropi';
const NAMES: Record<Channel, string> = { shopify: 'Shopify', poscake: 'POSCake' };
const DECISIONS: Record<Decision, [string, 'good' | 'info' | 'warn' | 'bad' | 'neutral']> = {
  escalar: ['Escalar', 'good'],
  mantener: ['Mantener', 'info'],
  corregir: ['Corregir', 'warn'],
  apagar: ['Apagar', 'bad'],
  faltan: ['Faltan pedidos', 'neutral'],
};

const monthRange = (): DateRangeValue => {
  const now = today();
  return { from: dateKey(new Date(now.getFullYear(), now.getMonth(), 1)), to: dateKey(now), label: 'Este mes' };
};
const dayCount = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;

/** Plan y gastos fijos del mes en el que termina el rango. */
function useMonthPlan(month: string) {
  const [state, setState] = useState<{ month: string; goal: number; orders: Record<string, number>; fixed: number; error: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    Promise.all([loadPlan(month), loadBudget(Number(month.slice(0, 4)))])
      .then(([plan, lines]) => {
        if (cancelled) return;
        setState({
          month,
          goal: plan.ebitda_goal,
          orders: Object.fromEntries(plan.items.map((i) => [i.product_key, i.orders])),
          fixed: monthTotal(lines, Number(month.slice(5)) - 1, 'budget'),
          error: '',
        });
      })
      .catch((e: Error) => {
        if (!cancelled) setState({ month, goal: 0, orders: {}, fixed: 0, error: e.message });
      });
    return () => {
      cancelled = true;
    };
  }, [month]);
  return state?.month === month ? state : null;
}

export default function AvancePage() {
  const fmt = useFmt();
  const [range, setRange] = useState<DateRangeValue>(monthRange);
  const [tab, setTab] = useState<Tab>('shopify');
  const [product, setProduct] = useState('');
  const { data, error } = useActuals(range.from, range.to);
  const month = range.to.slice(0, 7);
  const plan = useMonthPlan(month);
  const pct = (v: number | null) => (v === null ? '—' : `${v.toFixed(1).replace('.', ',')} %`);
  const short = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

  const sold = (data?.sold || []).filter((s) => !product || s.product === product);
  const spend = (data?.spend || []).filter((s) => !product || s.product === product);
  const sumSpend = (rows: typeof spend) => rows.reduce((s, x) => s + x.spend, 0);
  const all = totals(sold, sumSpend(spend));
  const noChannel = sumSpend(spend.filter((s) => !s.channel));
  const noProduct = sumSpend(spend.filter((s) => !s.product));

  const planned = plan && data ? data.costings.reduce((s, c) => s + planRow(c, plan.orders[c.product_key] || 0).orders, 0) : 0;
  const sameMonth = range.from.slice(0, 7) === month;
  const daysInMonth = new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate();
  const ebitda = plan && sameMonth ? projectEbitda(all.margen, dayCount(range.from, range.to), daysInMonth, plan.fixed) : null;

  const channel: Channel = tab === 'dropi' ? 'shopify' : tab;
  const chSold = sold.filter((s) => s.channel === channel);
  const chSpend = spend.filter((s) => s.channel === channel);
  const names = [...new Set([...chSold.map((s) => s.product), ...chSpend.map((s) => s.product || '')])].filter(Boolean);
  const products = names
    .map((name) => {
      const c = data ? findCosting(name, data.costings) : null;
      const t = totals(chSold.filter((s) => s.product === name), sumSpend(chSpend.filter((s) => s.product === name)));
      return { name, c, t, decision: c && data ? decide(t, c, data.rules.min_orders) : ('faltan' as Decision) };
    })
    .sort((a, b) => b.t.orders - a.t.orders);
  const days = [...new Set([...chSold.map((s) => s.date), ...chSpend.map((s) => s.date)])].sort().reverse();
  const daily = days.map((d) => ({ d, t: totals(chSold.filter((s) => s.date === d), sumSpend(chSpend.filter((s) => s.date === d))) }));
  const chTotal = totals(chSold, sumSpend(chSpend));

  const dropiRows = (() => {
    if (!data) return [];
    const map = new Map<string, { sent: number; delivered: number; returned: number; way: number; est: number }>();
    for (const r of data.dropi) {
      const tone = dropiStatusTone(r.status);
      if (tone === 'cancelado' || tone === 'pendiente') continue;
      const c = findCosting(r.items[0]?.name || '', data.costings);
      const name = c?.product_name || r.products || 'Sin producto';
      if (product && name !== product) continue;
      const rates = c?.rates || data.rules;
      const row = map.get(name) || { sent: 0, delivered: 0, returned: 0, way: 0, est: (1 - rates.share_ant_pct / 100) * rates.dev_cod_pct };
      row.sent += 1;
      if (tone === 'entregado') row.delivered += 1;
      else if (tone === 'devuelto') row.returned += 1;
      else row.way += 1;
      map.set(name, row);
    }
    return [...map.entries()].sort((a, b) => b[1].sent - a[1].sent);
  })();
  const realReturn = (delivered: number, returned: number) => (delivered + returned ? (returned / (delivered + returned)) * 100 : null);

  const options = data ? [...new Set([...data.sold.map((s) => s.product), ...data.spend.map((s) => s.product || '')])].filter(Boolean).sort() : [];

  const download = () => {
    const out =
      tab === 'dropi'
        ? dropiRows.map(([name, r]) => ({ Producto: name, Enviados: r.sent, Entregados: r.delivered, Devueltos: r.returned, 'En camino': r.way }))
        : products.map((p) => ({
            Producto: p.name,
            Pedidos: p.t.orders,
            'Venta esperada': Math.round(p.t.venta),
            Publicidad: Math.round(p.t.publicidad),
            'Margen de contribución': Math.round(p.t.margen),
            'Margen %': p.t.pct === null ? '' : Number(p.t.pct.toFixed(1)),
            Decisión: DECISIONS[p.decision][0],
          }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(out), tab === 'dropi' ? 'Dropi' : NAMES[tab]);
    XLSX.writeFile(wb, `rentabilidad-${tab}-${range.from}_${range.to}.xlsx`);
  };

  const uncosted = data?.uncosted || [];

  return (
    <Page>
      <Bar
        right={
          <button type="button" style={buttonSt(true)} disabled={!(tab === 'dropi' ? dropiRows.length : products.length)} onClick={download}>
            Descargar Excel
          </button>
        }
      >
        <DateRangePicker value={range} onChange={setRange} align="left" />
        <span style={{ ...smallInput, display: 'inline-block' }}>En comparación con: plan</span>
        <select style={{ ...smallInput, maxWidth: 300 }} value={product} onChange={(e) => setProduct(e.target.value)} aria-label="Producto">
          <option value="">Producto: todos</option>
          {options.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </Bar>

      {error ? <Notice tone="bad">{error}</Notice> : null}
      {plan?.error ? <Notice tone="bad">{plan.error}</Notice> : null}
      {data?.warnings.map((w) => (
        <Notice key={w} tone="warn">
          {w}
        </Notice>
      ))}
      {!data && !error ? <p>Calculando…</p> : null}

      {data ? (
        <>
          {data.costings.length === 0 ? <Notice tone="warn">Todavía no hay costeos guardados. Sin ellos no se puede calcular el margen.</Notice> : null}
          {uncosted.length ? (
            <Notice tone="warn">{`${uncosted.length === 1 ? '1 pedido despachado no tiene costeo y no entra' : `${uncosted.length} pedidos despachados no tienen costeo y no entran`} en el margen: ${[...new Set(uncosted.map((u) => u.products))].slice(0, 5).join(', ')}.`}</Notice>
          ) : null}
          {noProduct > 0 || noChannel > 0 ? (
            <Notice tone="warn">{`Publicidad sin producto: ${fmt.money(noProduct)}. Sin canal: ${fmt.money(noChannel)}. `}<Link to="/control/campanas" style={{ color: 'inherit', fontWeight: 600 }}>Asígnalos aquí</Link>.</Notice>
          ) : null}

          <Grid>
            <Stat
              label="Pedidos despachados"
              value={fmt.n(sold.length + (product ? 0 : uncosted.length))}
              hint={!product && planned ? `de ${fmt.n(planned)} del plan (${pct(((sold.length + uncosted.length) / planned) * 100)})` : undefined}
            />
            <Stat label="Margen de contribución" value={fmt.money(all.margen)} hint="Shopify + POSCake, estimado" tone={all.margen < 0 ? 'bad' : null} />
            <Stat
              label="EBITDA proyectado al cierre"
              value={product || ebitda === null ? '—' : fmt.money(ebitda)}
              tone={!product && ebitda !== null && plan?.goal ? (ebitda < plan.goal ? 'bad' : null) : null}
              hint={product ? 'Quita el filtro de producto' : !sameMonth ? 'Elige un rango dentro de un solo mes' : plan?.goal ? (ebitda !== null && ebitda >= plan.goal ? 'Cumple la meta' : 'Bajo la meta') : `menos ${fmt.money(plan?.fixed || 0)} de gastos fijos`}
            />
            <Stat
              label="Meta de EBITDA"
              value={plan?.goal ? fmt.money(plan.goal) : '—'}
              hint={!plan?.goal ? 'Aprueba el plan del mes' : ebitda !== null && !product && ebitda < plan.goal ? `faltan ${fmt.money(plan.goal - ebitda)}` : undefined}
            />
          </Grid>

          <Tabs<Tab>
            items={[
              ['shopify', 'Shopify'],
              ['poscake', 'POSCake'],
              ['dropi', 'Dropi'],
            ]}
            value={tab}
            onChange={setTab}
          />

          {tab === 'dropi' ? (
            <Card title="Dropi: cómo van los envíos del periodo">
              <Table
                empty="No hay envíos en este rango."
                head={['Producto', 'Enviados', 'Entregados', 'Devueltos', 'En camino', 'Devolución real', 'La estimada']}
                rows={dropiRows.map(([name, r]) => {
                  const real = realReturn(r.delivered, r.returned);
                  return [
                    name,
                    fmt.n(r.sent),
                    fmt.n(r.delivered),
                    fmt.n(r.returned),
                    fmt.n(r.way),
                    real === null ? '—' : <Pill tone={real > r.est ? 'bad' : 'good'}>{pct(real)}</Pill>,
                    pct(r.est),
                  ];
                })}
              />
              <p style={{ fontSize: 12, margin: '10px 0 0' }}>Los envíos en camino todavía pueden devolverse.</p>
            </Card>
          ) : (
            <>
              <Card title={`${NAMES[tab]}: rentabilidad y decisión por producto`}>
                <Table
                  empty="No hay pedidos despachados ni publicidad en este rango."
                  head={['Producto', 'Pedidos', 'Margen de contribución', 'Margen', 'Publicidad / tope', 'Plan', 'Decisión']}
                  rows={products.map((p) => [
                    p.name,
                    fmt.n(p.t.orders),
                    fmt.money(p.t.margen),
                    pct(p.t.pct),
                    `${p.t.orders ? fmt.money(p.t.publicidad / p.t.orders) : fmt.money(p.t.publicidad)} / ${p.c ? fmt.money(target(p.c).tope) : '—'}`,
                    p.c ? pct(target(p.c).planPct) : '—',
                    p.c ? <Pill tone={DECISIONS[p.decision][1]}>{DECISIONS[p.decision][0]}</Pill> : <Pill>Sin costeo</Pill>,
                  ])}
                />
                <p style={{ fontSize: 12, margin: '10px 0 0' }}>{`Con menos de ${data.rules.min_orders} pedidos todavía no se decide (se cambia en «Reglas de cálculo»).`}</p>
              </Card>
              <Card title={`${NAMES[tab]}: rentabilidad diaria`}>
                <Table
                  empty="Sin datos en este rango."
                  head={['Fecha', 'Pedidos', 'Venta esperada', 'Publicidad', 'Margen de contribución', 'Margen']}
                  rows={
                    daily.length
                      ? [
                          ...daily.map(({ d, t }) => [short(d), fmt.n(t.orders), fmt.money(t.venta), fmt.money(t.publicidad), fmt.money(t.margen), pct(t.pct)]),
                          [
                            <strong>Total</strong>,
                            <strong>{fmt.n(chTotal.orders)}</strong>,
                            <strong>{fmt.money(chTotal.venta)}</strong>,
                            <strong>{fmt.money(chTotal.publicidad)}</strong>,
                            <strong>{fmt.money(chTotal.margen)}</strong>,
                            <strong>{pct(chTotal.pct)}</strong>,
                          ],
                        ]
                      : []
                  }
                />
              </Card>
            </>
          )}
        </>
      ) : null}
    </Page>
  );
}
