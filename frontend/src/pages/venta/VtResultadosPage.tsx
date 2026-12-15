import { useEffect, useState } from 'react';
import { Card, Page, Table } from '../../control/ui';
import { smallInput } from '../../control/styles';
import { ds } from '../../design-system/ds';
import { useFmt } from '../../fisico/format';
import { Grid, Notice, Stat } from '../../fisico/ui';
import { TYPE_LABEL } from '../../marketing/api';
import { monthNow } from '../../marketing/shared';
import { Header } from '../../marketing/ui';
import { loadResults, type VentaResults } from '../../venta/api';

const pctOf = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);

export default function VtResultadosPage() {
  const fmt = useFmt();
  const [month, setMonth] = useState(monthNow());
  const [res, setRes] = useState<{ month: string; data: VentaResults | null; error: string } | null>(null);
  useEffect(() => {
    let off = false;
    loadResults(month)
      .then((data) => !off && setRes({ month, data, error: '' }))
      .catch((e: Error) => !off && setRes({ month, data: null, error: e.message }));
    return () => {
      off = true;
    };
  }, [month]);
  const r = res && res.month === month ? res : null;
  const d = r?.data || null;
  const closed = d ? d.won + d.lost : 0;
  const steps = d
    ? [
        ['Leads de Marketing', d.leads],
        ['Conversación', d.funnel.conversation],
        ['Diagnóstico', d.funnel.diagnosis],
        ['Propuesta', d.funnel.proposal],
        ['Ganadas', d.funnel.won],
      ]
    : [];
  const max = Math.max(1, ...steps.map((s) => Number(s[1])));

  return (
    <Page>
      <Header
        title="Resultados de venta"
        sub="Dónde se pierden los clientes y qué origen de Marketing vende mejor."
        right={<input style={smallInput} type="month" value={month} aria-label="Mes" onChange={(e) => e.target.value && setMonth(e.target.value)} />}
      />
      {r?.error ? <Notice tone="bad">{r.error}</Notice> : null}
      {!r ? <p style={{ fontSize: 13, color: ds.textSecondary }}>Calculando…</p> : null}
      {d ? (
        <>
          <Grid min={170}>
            <Stat label="Ventas del mes" value={fmt.money(d.sales)} hint={`${d.won} ${d.won === 1 ? 'venta ganada' : 'ventas ganadas'}`} />
            <Stat label="Tasa de cierre" value={fmt.pct(pctOf(d.won, closed), 0)} hint={`${d.won} ganadas de ${closed} cerradas`} />
            <Stat label="Ticket promedio" value={fmt.money(d.won > 0 ? d.sales / d.won : null)} />
            <Stat label="Costo por cliente" value={fmt.money(d.won > 0 && d.spend > 0 ? d.spend / d.won : null)} hint={`Inversión de Marketing ${fmt.money(d.spend)}`} />
            <Stat label="Días para cerrar" value={d.won > 0 ? fmt.n(d.avg_days) : '—'} />
          </Grid>
          {!d.meta_connected ? <Notice>Meta Ads no está conectado: el costo por cliente solo suma el gasto que anotaste en Resultados de Marketing.</Notice> : null}
          <Card title="Embudo del mes">
            <p style={{ margin: '0 0 10px', fontSize: 12, color: ds.textSecondary }}>Cuenta las oportunidades creadas este mes y hasta qué etapa llegaron. Las oportunidades pueden venir de leads o crearse a mano, por eso la primera etapa no se compara con los leads.</p>
            {steps.map(([label, n], i) => (
              <div key={label as string} style={{ marginBottom: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: ds.textPrimary }}>
                  <span>{label}</span>
                  <span>
                    <b>{n}</b>
                    {i > 1 && Number(steps[i - 1][1]) > 0 ? <span style={{ color: ds.textMuted }}> · {fmt.pct(pctOf(Number(n), Number(steps[i - 1][1])), 0)} de la etapa anterior</span> : null}
                  </span>
                </div>
                <div style={{ height: 9, borderRadius: 5, background: ds.bgSubtle, marginTop: 3 }}>
                  <div style={{ width: `${(Number(n) / max) * 100}%`, height: '100%', borderRadius: 5, background: ds.brand }} />
                </div>
              </div>
            ))}
          </Card>
          <Card title="Ventas por origen y ángulo">
            <Table
              head={['Origen', 'Ángulo', 'Oportunidades', 'Ganadas', 'Cierre', 'Ventas']}
              rows={d.by_origin.map((o) => [TYPE_LABEL[o.mk_type], o.angle || '—', fmt.n(o.deals), fmt.n(o.won), fmt.pct(pctOf(o.won, o.deals), 0), fmt.money(o.sales)])}
              empty="Aún no hay oportunidades este mes."
            />
          </Card>
        </>
      ) : null}
    </Page>
  );
}
