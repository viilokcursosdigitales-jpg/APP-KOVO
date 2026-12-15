import { ds } from '../../design-system/ds';
import { cop, currentMonth, monthLabel, num2 } from './personalApi';
import { Card } from './personalShared';

export type ChartGroup = { name: string; budget: number; spent: number; prev: number };
type Props = {
  month: string;
  groups: ChartGroup[];
  totalBudget: number;
  totalSpent: number;
  prevTotal: number;
  prevMonth: string;
  daily: { day: number; amount: number }[];
};

const PALETTE = ['#1d5bd8', '#1d9e75', '#e08a1e', '#8a5cd6', '#d64b6b', '#2aa7c9', '#b5a21c', '#6b7a8f'];
const tone = (pct: number) => (pct > 100 ? ds.dangerText : pct >= 85 ? ds.warningText : ds.successText);
const short = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2).replace('.', ',')} M` : n >= 1000 ? `${Math.round(n / 1000)} mil` : num2(n));

/** Cuánto del mes ya pasó: 1 si el mes terminó, 0 si no ha empezado. */
function monthProgress(month: string) {
  const now = currentMonth();
  if (month < now) return { frac: 1, day: 0, days: 0 };
  if (month > now) return { frac: 0, day: 0, days: 0 };
  const [y, m] = month.split('-').map(Number);
  const days = new Date(y, m, 0).getDate();
  const day = new Date().getDate();
  return { frac: day / days, day, days };
}

/** Gráficos del mes: reparto del gasto, ritmo, uso por categoría, gasto acumulado y comparación con el mes anterior. */
export function BudgetCharts({ month, groups, totalBudget, totalSpent, prevTotal, prevMonth, daily }: Props) {
  const prog = monthProgress(month);
  const used = totalBudget > 0 ? (totalSpent / totalBudget) * 100 : 0;
  const ideal = prog.frac * 100;

  // Dona: las 6 categorías con más gasto y el resto junto.
  const withSpend = groups.filter((g) => g.spent > 0).sort((a, b) => b.spent - a.spent);
  const top = withSpend.slice(0, 6);
  const rest = withSpend.slice(6).reduce((a, g) => a + g.spent, 0);
  const slices = rest > 0 ? [...top.map((g) => ({ name: g.name, v: g.spent })), { name: 'Otras', v: rest }] : top.map((g) => ({ name: g.name, v: g.spent }));
  const R = 56;
  const C = 2 * Math.PI * R;

  // Línea: gasto acumulado por día contra el ritmo para no pasarte.
  const days = prog.days || (() => { const [y, m] = month.split('-').map(Number); return new Date(y, m, 0).getDate(); })();
  const lastDay = prog.frac === 1 ? days : prog.day;
  const byDay = new Map(daily.map((d) => [d.day, d.amount]));
  let run = 0;
  const pts: [number, number][] = [];
  for (let d = 1; d <= lastDay; d += 1) { run += byDay.get(d) || 0; pts.push([d, run]); }
  const maxY = Math.max(totalBudget, run, 1);
  const X = (d: number) => 24 + ((d - 1) / Math.max(days - 1, 1)) * 340;
  const Y = (v: number) => 108 - (v / maxY) * 92;

  // Comparación con el mes anterior.
  const delta = prevTotal > 0 ? ((totalSpent - prevTotal) / prevTotal) * 100 : null;
  const movers = groups.filter((g) => g.prev > 0 && g.spent > 0).map((g) => ({ ...g, d: ((g.spent - g.prev) / g.prev) * 100 })).sort((a, b) => b.d - a.d);

  const empty = totalSpent === 0 && totalBudget === 0;

  return (
    <div style={{ flex: '2 1 420px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
      {empty ? <Card><p style={{ margin: 0, fontSize: 13, color: ds.textMuted }}>Cuando haya gastos o presupuesto en {monthLabel(month)}, aquí verás los gráficos.</p></Card> : null}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 280px', minWidth: 0 }}>
          <Card title="¿En qué se va tu gasto?">
            {slices.length === 0 ? <p style={{ margin: 0, fontSize: 13, color: ds.textMuted }}>Sin gastos este mes.</p> : (
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                <svg width="150" height="150" viewBox="0 0 150 150" role="img" aria-label="Reparto del gasto por categoría">
                  {slices.map((s, i) => {
                    const len = (s.v / totalSpent) * C;
                    const start = (slices.slice(0, i).reduce((acc, x) => acc + x.v, 0) / totalSpent) * C;
                    return <circle key={s.name} cx="75" cy="75" r={R} fill="none" stroke={PALETTE[i % PALETTE.length]} strokeWidth="24" strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-start} transform="rotate(-90 75 75)" />;
                  })}
                  <text x="75" y="71" textAnchor="middle" fontSize="11" fill={ds.textMuted}>Total</text>
                  <text x="75" y="89" textAnchor="middle" fontSize="14" fontWeight="700" fill={ds.textPrimary}>{short(totalSpent)}</text>
                </svg>
                <div style={{ flex: 1, minWidth: 130 }}>
                  {slices.map((s, i) => (
                    <div key={s.name} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, margin: '3px 0' }}>
                      <i style={{ width: 10, height: 10, borderRadius: 3, background: PALETTE[i % PALETTE.length], flexShrink: 0 }} />
                      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name}</span>
                      <b>{Math.round((s.v / totalSpent) * 100)} %</b>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>
        </div>
        <div style={{ flex: '1 1 240px', minWidth: 0 }}>
          <Card title="Cuánto llevas del presupuesto">
            {totalBudget > 0 ? (
              <>
                <div style={{ fontSize: 28, fontWeight: 700, color: tone(used) }}>{Math.round(used)} %</div>
                <div style={{ position: 'relative', height: 14, background: ds.bgSubtle, borderRadius: 8, margin: '8px 0 6px', overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${Math.min(100, used)}%`, background: tone(used) }} />
                  {prog.frac > 0 && prog.frac < 1 ? <div title="Ritmo ideal" style={{ position: 'absolute', top: 0, bottom: 0, left: `${ideal}%`, width: 2, background: ds.textPrimary }} /> : null}
                </div>
                <div style={{ fontSize: 12, color: ds.textMuted }}>
                  {prog.frac > 0 && prog.frac < 1
                    ? <>Vas por el día {prog.day} de {prog.days}: el ritmo ideal sería {Math.round(ideal)} %. <b style={{ color: used > ideal + 5 ? ds.dangerText : ds.successText }}>{used > ideal + 5 ? 'Vas más rápido de lo previsto.' : 'Vas al ritmo previsto.'}</b></>
                    : <>Te {totalBudget - totalSpent >= 0 ? 'queda' : 'pasaste en'} <b>{cop(Math.abs(totalBudget - totalSpent))}</b>.</>}
                </div>
              </>
            ) : <p style={{ margin: 0, fontSize: 13, color: ds.textMuted }}>Escribe presupuestos en la tabla para ver cuánto llevas.</p>}
          </Card>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 280px', minWidth: 0 }}>
          <Card title="Uso del presupuesto por categoría">
            {groups.filter((g) => g.budget > 0 || g.spent > 0).map((g) => {
              const p = g.budget > 0 ? (g.spent / g.budget) * 100 : null;
              return (
                <div key={g.name} style={{ marginBottom: 9 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
                    <span>{g.name}</span>
                    <b style={{ color: p === null ? ds.textMuted : tone(p) }}>{p === null ? 'sin límite' : `${Math.round(p)} %`}</b>
                  </div>
                  <div style={{ height: 9, background: ds.bgSubtle, borderRadius: 5, overflow: 'hidden', margin: '3px 0' }}>
                    <div style={{ height: '100%', width: `${p === null ? 0 : Math.min(100, p)}%`, background: p === null ? ds.textMuted : tone(p) }} />
                  </div>
                  <div style={{ fontSize: 11, color: ds.textMuted }}>{cop(g.spent)}{g.budget > 0 ? ` de ${cop(g.budget)}` : ''}</div>
                </div>
              );
            })}
          </Card>
        </div>
        <div style={{ flex: '1 1 280px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Card title="Gasto acumulado del mes">
            <svg width="100%" viewBox="0 0 380 125" role="img" aria-label="Gasto acumulado por día">
              <line x1="24" y1="108" x2="368" y2="108" stroke={ds.borderCard} />
              {totalBudget > 0 ? <line x1={X(1)} y1={Y(0)} x2={X(days)} y2={Y(totalBudget)} stroke={ds.textMuted} strokeWidth="2" strokeDasharray="5 4" /> : null}
              {pts.length > 1 ? <polyline points={pts.map(([d, v]) => `${X(d).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')} fill="none" stroke={ds.brand} strokeWidth="2.5" /> : null}
              <text x="24" y="121" fontSize="10" fill={ds.textMuted}>1</text>
              <text x={X(Math.ceil(days / 2))} y="121" fontSize="10" fill={ds.textMuted}>{Math.ceil(days / 2)}</text>
              <text x="356" y="121" fontSize="10" fill={ds.textMuted}>{days}</text>
            </svg>
            <div style={{ fontSize: 12, color: ds.textMuted }}><span style={{ color: ds.brand }}>■</span> Lo que llevas &nbsp; {totalBudget > 0 ? <><span>┅</span> Ritmo para no pasarte</> : null}</div>
          </Card>
          <Card title={`Este mes vs ${monthLabel(prevMonth)}`}>
            {prevTotal > 0 && delta !== null ? (
              <>
                <div style={{ fontSize: 20, fontWeight: 700, color: delta > 0 ? ds.dangerText : ds.successText }}>{delta > 0 ? '+' : ''}{Math.round(delta)} %</div>
                <div style={{ fontSize: 12, color: ds.textMuted, margin: '2px 0 6px' }}>{prog.frac > 0 && prog.frac < 1 ? `Llevas ${cop(totalSpent)} de los ${cop(prevTotal)} que gastaste en ${monthLabel(prevMonth)}.` : `${cop(totalSpent)} frente a ${cop(prevTotal)}.`}</div>
                {movers.length > 1 ? (
                  <div style={{ fontSize: 12, color: ds.textMuted }}>
                    Más: <b style={{ color: ds.textPrimary }}>{movers[0].name} ({movers[0].d > 0 ? '+' : ''}{Math.round(movers[0].d)} %)</b><br />
                    Menos: <b style={{ color: ds.textPrimary }}>{movers[movers.length - 1].name} ({Math.round(movers[movers.length - 1].d)} %)</b>
                  </div>
                ) : null}
              </>
            ) : <p style={{ margin: 0, fontSize: 13, color: ds.textMuted }}>No hay gastos en {monthLabel(prevMonth)} para comparar.</p>}
          </Card>
        </div>
      </div>
    </div>
  );
}
