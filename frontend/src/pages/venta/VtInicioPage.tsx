import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, Page } from '../../control/ui';
import { ds } from '../../design-system/ds';
import { ymd } from '../../fisico/data';
import { useFmt } from '../../fisico/format';
import { Grid, Notice, Stat } from '../../fisico/ui';
import { monthNow } from '../../marketing/shared';
import { Header } from '../../marketing/ui';
import { loadResults, STAGE_LABEL, useVenta, type Deal, type Task, type VentaResults } from '../../venta/api';
import { byStage, todos } from '../../venta/calc';

const toneColor = { bad: ds.dangerText, warn: ds.warningText, info: ds.infoText };

export default function VtInicioPage() {
  const fmt = useFmt();
  const deals = useVenta<Deal>('deals');
  const tasks = useVenta<Task>('tasks');
  const [res, setRes] = useState<VentaResults | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let off = false;
    loadResults(monthNow())
      .then((r) => !off && setRes(r))
      .catch((e: Error) => !off && setError(e.message));
    return () => {
      off = true;
    };
  }, []);

  const ready = deals.rows !== null && tasks.rows !== null;
  const list = ready ? todos(deals.rows!, tasks.rows!, ymd(new Date())) : [];
  const stages = byStage(deals.rows || []);
  const pipeline = stages.reduce((s, x) => s + x.amount, 0);
  const max = Math.max(1, ...stages.map((s) => s.amount));
  const closed = res ? res.won + res.lost : 0;

  return (
    <Page>
      <Header title="Venta" sub="Qué oportunidades hay, cuáles se enfrían y cuánto dinero está en juego." />
      {error || deals.error ? <Notice tone="bad">{error || deals.error}</Notice> : null}
      <Grid min={170}>
        <Stat label="En el pipeline" value={fmt.money(pipeline)} hint={`${stages.reduce((s, x) => s + x.count, 0)} oportunidades abiertas`} />
        <Stat label="Ventas del mes" value={fmt.money(res?.sales)} hint={res ? `${res.won} ganadas` : undefined} />
        <Stat label="Tasa de cierre" value={res && closed > 0 ? fmt.pct((res.won / closed) * 100, 0) : '—'} />
        <Stat label="Días para cerrar" value={res && res.won > 0 ? fmt.n(res.avg_days) : '—'} />
      </Grid>
      <Card title="Qué hacer hoy">
        {!ready ? (
          <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary }}>Cargando…</p>
        ) : list.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary }}>Todo al día. Crea oportunidades en el Pipeline para ver recomendaciones.</p>
        ) : (
          <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {list.map((x, i) => (
              <li key={i} style={{ display: 'flex', gap: 8, alignItems: 'baseline', fontSize: 13 }}>
                <span aria-hidden style={{ color: toneColor[x.tone], fontWeight: 800 }}>●</span>
                <Link to={x.to} style={{ color: ds.textPrimary, textDecoration: 'none' }}>
                  {x.text}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Dinero por etapa">
        {stages.map((s) => (
          <div key={s.stage} style={{ marginBottom: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: ds.textPrimary }}>
              <span>
                {STAGE_LABEL[s.stage]} · {s.count}
              </span>
              <b>{fmt.money(s.amount)}</b>
            </div>
            <div style={{ height: 9, borderRadius: 5, background: ds.bgSubtle, marginTop: 3 }}>
              <div style={{ width: `${(s.amount / max) * 100}%`, height: '100%', borderRadius: 5, background: ds.brand }} />
            </div>
          </div>
        ))}
      </Card>
    </Page>
  );
}
