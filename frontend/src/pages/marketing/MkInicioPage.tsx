import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, Page } from '../../control/ui';
import { ds } from '../../design-system/ds';
import { useFmt } from '../../fisico/format';
import { Grid, Notice, Stat } from '../../fisico/ui';
import { loadResults, loadStrategy, useRows, type Lead, type Piece, type Results, type StrategyStep } from '../../marketing/api';
import { todos } from '../../marketing/calc';
import { Header } from '../../marketing/ui';
import { monthNow } from '../../marketing/shared';

const BASE = '/marketing/servicios';
const CYCLE: [string, string][] = [
  ['Estrategia', 'estrategia'],
  ['Mercado', 'inteligencia'],
  ['Producción creativa', 'produccion'],
  ['Resultados', 'resultados'],
  ['Pruebas', 'pruebas'],
  ['Venta', 'traspaso'],
];
const toneColor = { bad: ds.dangerText, warn: ds.warningText, info: ds.infoText };

export default function MkInicioPage() {
  const fmt = useFmt();
  const pieces = useRows<Piece>('pieces');
  const leads = useRows<Lead>('leads');
  const [strategy, setStrategy] = useState<StrategyStep[] | null>(null);
  const [results, setResults] = useState<Results | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let off = false;
    Promise.all([loadStrategy(), loadResults(monthNow())])
      .then(([s, r]) => {
        if (off) return;
        setStrategy(s);
        setResults(r);
      })
      .catch((e: Error) => !off && setError(e.message));
    return () => {
      off = true;
    };
  }, []);

  const ready = strategy !== null && pieces.rows !== null && leads.rows !== null;
  const list = ready ? todos(strategy, pieces.rows!, leads.rows!, results) : [];
  const t = results?.totals;
  const cpl = t && t.leads > 0 && t.spend > 0 ? t.spend / t.leads : null;
  const all = pieces.rows || [];
  const published = all.filter((p) => p.stage === 'publicada').length;

  return (
    <Page>
      <Header title="Marketing" sub="El ciclo de cada mes y qué toca hacer hoy." />
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <Card title="El ciclo">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
          {CYCLE.map(([label, to], i) => (
            <span key={to} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Link to={`${BASE}/${to}`} style={{ border: `1px solid ${ds.borderCard}`, borderRadius: 10, padding: '6px 11px', fontSize: 13, fontWeight: 600, color: ds.brand, textDecoration: 'none' }}>
                {label}
              </Link>
              {i < CYCLE.length - 1 ? <span style={{ color: ds.textMuted }}>→</span> : <span style={{ color: ds.textMuted }}>↺</span>}
            </span>
          ))}
        </div>
      </Card>
      <Grid min={170}>
        <Stat label="Leads del mes" value={fmt.n(t?.leads)} cur={t?.leads} prev={results?.previous.leads} />
        <Stat label="Costo por lead" value={fmt.money(cpl)} />
        <Stat label="Calificados" value={t && t.leads > 0 ? fmt.pct((t.qualified / t.leads) * 100, 0) : '—'} />
        <Stat label="Piezas publicadas" value={`${published} / ${all.length}`} />
      </Grid>
      <Card title="Qué hacer hoy">
        {!ready ? (
          <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary }}>Cargando…</p>
        ) : list.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary }}>Todo al día. Agrega ideas en Producción creativa o registra leads para ver recomendaciones.</p>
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
    </Page>
  );
}
