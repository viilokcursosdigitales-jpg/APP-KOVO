import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { loadBudget, loadCostings, loadPlan, savePlan, type BudgetLine, type Plan } from '../../control/api';
import { planRow, type ActiveCosting } from '../../control/avance';
import { monthTotal } from '../../control/meses';
import { smallInput } from '../../control/styles';
import { Bar, Card, Page, Table } from '../../control/ui';
import { parseAmount } from '../../fisico/data';
import { buttonSt, useFmt } from '../../fisico/format';
import { Grid, Notice, Pill, Stat } from '../../fisico/ui';

const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const previousMonth = (m: string) => {
  const [y, n] = m.split('-').map(Number);
  return n === 1 ? `${y - 1}-12` : `${y}-${String(n - 1).padStart(2, '0')}`;
};
const toNum = (s: string) => {
  const v = parseAmount(s || '0');
  return Number.isFinite(v) && v > 0 ? v : 0;
};

type Form = { month: string; goal: string; orders: Record<string, string>; approved: string | null; fixed: number };

const formOf = (month: string, plan: Plan, lines: BudgetLine[]): Form => ({
  month,
  goal: plan.ebitda_goal ? String(plan.ebitda_goal) : '',
  orders: Object.fromEntries(plan.items.map((i) => [i.product_key, String(i.orders)])),
  approved: plan.approved_at,
  fixed: monthTotal(lines, Number(month.slice(5)) - 1, 'budget'),
});

export default function PlanPage() {
  const { roleTier } = useAuth();
  const canEdit = roleTier === 'owner' || roleTier === 'admin';
  const fmt = useFmt();
  const [month, setMonth] = useState(thisMonth);
  const [costings, setCostings] = useState<ActiveCosting[] | null>(null);
  const [loaded, setLoaded] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const form = loaded?.month === month ? loaded : null;

  useEffect(() => {
    loadCostings()
      .then((all) => setCostings(all.filter((c) => c.active)))
      .catch((e: Error) => setErr(e.message));
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadPlan(month), loadBudget(Number(month.slice(0, 4)))])
      .then(([plan, lines]) => {
        if (!cancelled) setLoaded(formOf(month, plan, lines));
      })
      .catch((e: Error) => {
        if (!cancelled) setErr(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [month]);

  const edit = (patch: Partial<Form>) => {
    if (!form) return;
    setLoaded({ ...form, ...patch, approved: null });
    setMsg('');
  };

  const copyPrevious = async () => {
    setErr('');
    setMsg('');
    try {
      const prev = await loadPlan(previousMonth(month));
      if (!prev.saved) return setErr('El mes anterior no tiene un plan guardado.');
      edit({
        goal: String(prev.ebitda_goal || ''),
        orders: Object.fromEntries(prev.items.map((i) => [i.product_key, String(i.orders)])),
      });
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const approve = async () => {
    if (!form || !costings) return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const saved = await savePlan({
        month,
        ebitda_goal: toNum(form.goal),
        items: costings.map((c) => ({ product_key: c.product_key, product_name: c.product_name, orders: toNum(form.orders[c.product_key] || '') })),
      });
      setLoaded({ ...form, approved: saved.approved_at });
      setMsg('Plan aprobado. «Avance y rentabilidad» ya compara contra este plan.');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const rows = form && costings ? costings.map((c) => ({ c, ...planRow(c, toNum(form.orders[c.product_key] || '')) })) : [];
  const total = (k: 'orders' | 'entregas' | 'ventas' | 'publicidad' | 'deja') => rows.reduce((s, r) => s + r[k], 0);
  const goal = form ? toNum(form.goal) : 0;
  const fixed = form?.fixed || 0;
  const ebitda = total('deja') - fixed;

  return (
    <Page>
      <Bar
        right={
          canEdit ? (
            <button type="button" style={buttonSt(true)} disabled={busy || !form || !costings?.length || !goal} onClick={() => void approve()}>
              {busy ? 'Guardando…' : 'Aprobar plan'}
            </button>
          ) : null
        }
      >
        <input
          style={smallInput}
          type="month"
          value={month}
          aria-label="Periodo"
          onChange={(e) => {
            if (!e.target.value) return;
            setErr('');
            setMsg('');
            setMonth(e.target.value);
          }}
        />
        {canEdit ? (
          <button type="button" style={buttonSt(false)} disabled={!form} onClick={() => void copyPrevious()}>
            Partir del mes anterior
          </button>
        ) : null}
        {form?.approved ? <Pill tone="good">Aprobado</Pill> : <Pill tone="warn">Sin aprobar</Pill>}
      </Bar>

      {err ? <Notice tone="bad">{err}</Notice> : null}
      {msg ? <Notice tone="info">{msg}</Notice> : null}
      {(!form || !costings) && !err ? <p>Cargando…</p> : null}

      {form && costings ? (
        <>
          <Grid>
            <Stat
              label="Meta de EBITDA del mes"
              value={
                <input
                  style={{ ...smallInput, width: '100%', fontSize: 18 }}
                  inputMode="numeric"
                  value={form.goal}
                  disabled={!canEdit}
                  aria-label="Meta de EBITDA del mes"
                  onChange={(e) => edit({ goal: e.target.value })}
                />
              }
              hint={goal ? fmt.money(goal) : 'la escribes tú'}
            />
            <Stat label="Gastos fijos del mes" value={fmt.money(fixed)} hint={fixed ? 'de «Gastos fijos y administración»' : 'Todavía no están presupuestados'} />
            <Stat label="Margen de contribución necesario" value={fmt.money(goal + fixed)} hint="meta + gastos fijos" />
          </Grid>

          <Card title="Cómo se logra (tú decides los pedidos de cada producto)">
            <Table
              empty="Guarda primero el costeo de tus productos en «Costeo de productos»."
              head={['Producto', 'Pedidos', 'Entregas', 'Ventas', 'Publicidad', 'Deja']}
              rows={
                rows.length
                  ? [
                      ...rows.map((r) => [
                        r.c.product_name,
                        <input
                          style={{ ...smallInput, width: 90 }}
                          inputMode="numeric"
                          value={form.orders[r.c.product_key] || ''}
                          placeholder="0"
                          disabled={!canEdit}
                          aria-label={`Pedidos de ${r.c.product_name}`}
                          onChange={(e) => edit({ orders: { ...form.orders, [r.c.product_key]: e.target.value } })}
                        />,
                        fmt.n(r.entregas),
                        fmt.money(r.ventas),
                        fmt.money(r.publicidad),
                        fmt.money(r.deja),
                      ]),
                      [
                        <strong>Total</strong>,
                        <strong>{fmt.n(total('orders'))}</strong>,
                        <strong>{fmt.n(total('entregas'))}</strong>,
                        <strong>{fmt.money(total('ventas'))}</strong>,
                        <strong>{fmt.money(total('publicidad'))}</strong>,
                        <strong>{fmt.money(total('deja'))}</strong>,
                      ],
                    ]
                  : []
              }
            />
          </Card>

          <Card title="Resultado del plan">
            <Table
              head={['Concepto', 'Valor']}
              rows={[
                ['Margen de contribución', fmt.money(total('deja'))],
                ['− Gastos fijos', fmt.money(fixed)],
                [
                  <strong>EBITDA esperado</strong>,
                  <span>
                    <strong>{fmt.money(ebitda)}</strong>{' '}
                    {goal ? <Pill tone={ebitda >= goal ? 'good' : 'bad'}>{ebitda >= goal ? 'Cumple la meta' : `Faltan ${fmt.money(goal - ebitda)}`}</Pill> : null}
                  </span>,
                ],
              ]}
            />
          </Card>
        </>
      ) : null}
    </Page>
  );
}
