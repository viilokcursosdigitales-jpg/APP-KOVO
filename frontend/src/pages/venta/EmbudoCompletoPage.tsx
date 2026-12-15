import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, Page, Table } from '../../control/ui';
import { smallInput } from '../../control/styles';
import { ds } from '../../design-system/ds';
import { buttonSt, useFmt } from '../../fisico/format';
import { Grid, Notice, Pill, Stat } from '../../fisico/ui';
import { TYPE_LABEL } from '../../marketing/api';
import { monthNow } from '../../marketing/shared';
import { Header } from '../../marketing/ui';
import { loadFunnel, type FunnelData } from '../../venta/api';
import { biggestLeak, findings, levers, pieceVerdict, projection, steps, type Verdict } from '../../venta/embudo';

const TABS = ['Resumen', 'Por origen', 'Por pieza', 'Fugas', 'Meta y ritmo'] as const;
type Tab = (typeof TABS)[number];
const pctOf = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);
const VERDICT: Record<Verdict, [string, 'good' | 'warn' | 'neutral' | 'bad']> = {
  vende: ['Vende', 'good'],
  curiosos: ['Trae curiosos', 'warn'],
  pocos: ['Pocos datos', 'neutral'],
  sin_ventas: ['Aún sin ventas', 'neutral'],
};
const toneColor = { bad: ds.dangerText, warn: ds.warningText, info: ds.infoText };
const dec = (v: number) => v.toLocaleString('es', { maximumFractionDigits: 1 });

function Resumen({ d }: { d: FunnelData }) {
  const fmt = useFmt();
  const list = steps(d);
  const leak = biggestLeak(list);
  const max = Math.max(1, ...list.map((s) => s.n));
  const cpc = d.funnel.won > 0 && d.spend.total > 0 ? d.spend.total / d.funnel.won : null;
  const roi = d.spend.total > 0 ? d.sales / d.spend.total : null;
  return (
    <>
      <Grid min={170}>
        <Stat label="Invertido" value={fmt.money(d.spend.total)} />
        <Stat label="Cobrado" value={fmt.money(d.sales)} hint="Ventas ganadas del mes" />
        <Stat label="Costo por cliente" value={fmt.money(cpc)} />
        <Stat label="Retorno" value={roi == null ? '—' : fmt.ratio(roi)} hint="Ventas ÷ inversión" />
      </Grid>
      <Card title="Camino de una persona">
        {list.map((s) => (
          <div key={s.key} style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '6px 0', fontSize: 13, flexWrap: 'wrap' }}>
            <span style={{ width: 110, fontWeight: 600, color: ds.textPrimary }}>{s.label}</span>
            <div style={{ flex: '1 1 160px', height: 18, borderRadius: 5, background: ds.bgSubtle, position: 'relative' }}>
              <div style={{ width: `${(s.n / max) * 100}%`, minWidth: s.n > 0 ? 3 : 0, height: '100%', borderRadius: 5, background: leak?.key === s.key ? ds.dangerText : ds.brand }} />
            </div>
            <b style={{ width: 44, textAlign: 'right' }}>{fmt.n(s.n)}</b>
            <span style={{ width: 190, fontSize: 12, color: ds.textSecondary }}>
              {s.pct != null ? `${fmt.pct(s.pct, 0)} de la etapa anterior` : s.key === 'leads' && d.leads.total > 0 && d.spend.total > 0 ? `${fmt.money(d.spend.total / d.leads.total)} por lead` : ''}
              {leak?.key === s.key ? <b style={{ color: ds.dangerText }}> · mayor fuga</b> : null}
            </span>
          </div>
        ))}
        <p style={{ margin: '10px 0 0', fontSize: 12, color: ds.textMuted }}>
          «Cobradas» es igual a «Ganadas» por ahora: aún no se lee Cobros de proyectos. Las oportunidades creadas a mano no vienen de un lead, por eso «Conversación» no se compara con los calificados.
        </p>
      </Card>
      <Card title="Lectura rápida">
        <p style={{ margin: 0, fontSize: 13, color: ds.textPrimary }}>
          {leak && leak.pct != null ? (
            <>
              La mayor caída está en <b>{leak.label}</b>: solo {fmt.pct(leak.pct, 0)} de la etapa anterior llega hasta ahí.
            </>
          ) : (
            'Todavía hay pocos datos este mes para señalar una fuga.'
          )}
        </p>
      </Card>
    </>
  );
}

function PorOrigen({ d }: { d: FunnelData }) {
  const fmt = useFmt();
  const rows = d.by_origin;
  const typeWon = (t: string) => rows.filter((r) => r.mk_type === t).reduce((s, r) => s + r.won, 0);
  const topSpend = (Object.entries(d.spend.by_type) as [keyof typeof TYPE_LABEL, number][]).sort((a, b) => b[1] - a[1])[0];
  return (
    <>
      <Card>
        <Table
          head={['Origen', 'Ángulo', 'Leads', 'Ganadas', 'Cierre', 'Costo por cliente', 'Ventas']}
          rows={rows.map((r) => [
            TYPE_LABEL[r.mk_type],
            r.angle || '—',
            fmt.n(r.leads),
            fmt.n(r.won),
            r.deals > 0 ? (r.won === 0 && r.deals >= 5 ? <Pill key="p" tone="bad">0 %</Pill> : fmt.pct(pctOf(r.won, r.deals), 1)) : '—',
            r.won > 0 && d.spend.by_type[r.mk_type] > 0 && typeWon(r.mk_type) > 0 ? fmt.money(d.spend.by_type[r.mk_type] / typeWon(r.mk_type)) : '—',
            fmt.money(r.sales),
          ])}
          empty="Aún no hay leads ni oportunidades este mes."
        />
        <p style={{ margin: '10px 0 0', fontSize: 12, color: ds.textMuted }}>
          El cierre es ganadas ÷ oportunidades. El costo por cliente reparte la inversión de cada tipo de marketing entre sus ventas; la inversión no se separa por ángulo.
        </p>
      </Card>
      {topSpend && topSpend[1] > 0 ? (
        <Card title="Qué dice esto">
          <p style={{ margin: 0, fontSize: 13, color: ds.textPrimary }}>
            Lo que más gastas es <b>{TYPE_LABEL[topSpend[0]]}</b> ({fmt.money(topSpend[1])}) y trajo {typeWon(topSpend[0])} {typeWon(topSpend[0]) === 1 ? 'venta' : 'ventas'}. Antes de cambiarlo, mira la pestaña «Fugas».
          </p>
        </Card>
      ) : null}
    </>
  );
}

function PorPieza({ d }: { d: FunnelData }) {
  const fmt = useFmt();
  const worst = d.by_piece.find((p) => pieceVerdict(p) === 'curiosos');
  const best = d.by_piece.find((p) => pieceVerdict(p) === 'vende');
  return (
    <>
      <Card>
        <Table
          head={['Pieza', 'Ángulo', 'Leads', 'Calificados', 'Ganadas', '']}
          rows={d.by_piece.map((p) => {
            const [label, tone] = VERDICT[pieceVerdict(p)];
            return [p.title, p.angle || '—', fmt.n(p.leads), fmt.pct(pctOf(p.qualified, p.leads), 0), fmt.n(p.won), <Pill key="v" tone={tone}>{label}</Pill>];
          })}
          empty="Aún no hay leads ligados a piezas este mes. Al registrar un lead, elige la pieza que lo trajo."
        />
      </Card>
      {worst || best ? (
        <Card title="Recomendación">
          <p style={{ margin: 0, fontSize: 13, color: ds.textPrimary }}>
            {worst ? (
              <>
                «{worst.title}» trae {worst.leads} leads, pero solo {fmt.pct(pctOf(worst.qualified, worst.leads), 0)} califica y ninguno compra: <b>no la impulses con anuncios</b>.{' '}
              </>
            ) : null}
            {best ? <>Repite el formato de «{best.title}», que ya vendió.</> : null}
          </p>
          <div style={{ marginTop: 10 }}>
            <Link to="/marketing/servicios/produccion" style={{ ...buttonSt(false), textDecoration: 'none', display: 'inline-block' }}>
              Ir a Producción creativa
            </Link>
          </div>
        </Card>
      ) : null}
    </>
  );
}

function Fugas({ d }: { d: FunnelData }) {
  const list = findings(d);
  const total = d.lost_reasons.reduce((s, r) => s + r.count, 0);
  return (
    <>
      <Card title="Dónde se pierde la gente">
        {list.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary }}>No hay hallazgos todavía: hacen falta más leads, propuestas y tiempos de respuesta anotados.</p>
        ) : (
          <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 10 }}>
            {list.map((f, i) => (
              <li key={i} style={{ display: 'flex', gap: 8, fontSize: 13, color: ds.textPrimary }}>
                <span aria-hidden style={{ color: toneColor[f.tone], fontWeight: 800 }}>●</span>
                {f.text}
              </li>
            ))}
          </ul>
        )}
        {d.speed.unknown > 0 ? <p style={{ margin: '10px 0 0', fontSize: 12, color: ds.textMuted }}>{d.speed.unknown} leads no tienen minutos de respuesta anotados y no cuentan para el análisis de velocidad.</p> : null}
      </Card>
      <Card title="Motivos de pérdida">
        {total === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary }}>Aún no hay oportunidades perdidas este mes.</p>
        ) : (
          d.lost_reasons.map((r) => (
            <div key={r.reason} style={{ marginBottom: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: ds.textPrimary }}>
                <span style={{ textTransform: 'capitalize' }}>{r.reason}</span>
                <b>{r.count}</b>
              </div>
              <div style={{ height: 9, borderRadius: 5, background: ds.bgSubtle, marginTop: 3 }}>
                <div style={{ width: `${(r.count / total) * 100}%`, height: '100%', borderRadius: 5, background: ds.brand }} />
              </div>
            </div>
          ))
        )}
      </Card>
    </>
  );
}

function MetaRitmo({ d }: { d: FunnelData }) {
  const fmt = useFmt();
  const p = projection(d);
  if (!p) {
    return (
      <Notice>
        Aún no hay meta de clientes. Escríbela en <Link to="/marketing/servicios/estrategia">Estrategia, paso «Meta y presupuesto»</Link> para ver el ritmo.
      </Notice>
    );
  }
  const list = levers(d);
  return (
    <>
      <Grid min={160}>
        <Stat label="Meta" value={`${p.goal} clientes`} />
        <Stat label="Ganados" value={fmt.n(p.won)} />
        <Stat label="Ritmo proyectado" value={dec(p.projected)} hint={p.onTrack ? 'Vas a llegar' : 'Te quedarías corto'} tone={p.onTrack ? 'good' : 'bad'} />
        <Stat label="Días restantes" value={fmt.n(p.daysLeft)} />
      </Grid>
      <Card title={`Para llegar a ${p.goal} clientes con tu cierre real`}>
        <div style={{ height: 9, borderRadius: 5, background: ds.bgSubtle, marginBottom: 8 }}>
          <div style={{ width: `${Math.min(100, (p.won / p.goal) * 100)}%`, height: '100%', borderRadius: 5, background: ds.brand }} />
        </div>
        <p style={{ margin: 0, fontSize: 13, color: ds.textPrimary }}>
          {p.missing === 0 ? (
            'Ya llegaste a la meta del mes.'
          ) : p.leadsNeeded != null && p.closeRate != null ? (
            <>
              Te faltan <b>{p.missing} {p.missing === 1 ? 'cliente' : 'clientes'}</b>. Con tu cierre de este mes ({fmt.pct(p.closeRate * 100, 1)} de los leads) necesitas unos <b>{fmt.n(p.leadsNeeded)} leads más</b>.
            </>
          ) : (
            <>Te faltan <b>{p.missing} clientes</b>. Aún no hay ventas este mes para estimar cuántos leads necesitas.</>
          )}
        </p>
      </Card>
      <Card title="Palancas: qué mueve más la meta">
        <Table head={['Palanca', 'Efecto estimado']} rows={list.map((l) => [l.label, <b key="e">+{dec(l.extra)} clientes</b>])} empty="Hacen falta más datos (propuestas enviadas, tiempos de respuesta o ventas) para estimar palancas." />
        <p style={{ margin: '10px 0 0', fontSize: 12, color: ds.textMuted }}>Son proyecciones con las tasas de este mes: sirven de guía, no de promesa.</p>
      </Card>
    </>
  );
}

export default function EmbudoCompletoPage() {
  const [month, setMonth] = useState(monthNow());
  const [tab, setTab] = useState<Tab>('Resumen');
  const [res, setRes] = useState<{ month: string; data: FunnelData | null; error: string } | null>(null);
  useEffect(() => {
    let off = false;
    loadFunnel(month)
      .then((data) => !off && setRes({ month, data, error: '' }))
      .catch((e: Error) => !off && setRes({ month, data: null, error: e.message }));
    return () => {
      off = true;
    };
  }, [month]);
  const r = res && res.month === month ? res : null;
  const d = r?.data || null;

  return (
    <Page>
      <Header
        title="Embudo completo"
        sub="Del dinero invertido al dinero cobrado. Lee lo que ya registras en Marketing y en Venta."
        right={<input style={smallInput} type="month" value={month} aria-label="Mes" onChange={(e) => e.target.value && setMonth(e.target.value)} />}
      />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {TABS.map((t) => (
          <button key={t} type="button" style={buttonSt(tab === t)} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      {r?.error ? <Notice tone="bad">{r.error}</Notice> : null}
      {!r ? <p style={{ fontSize: 13, color: ds.textSecondary }}>Calculando…</p> : null}
      {d && !d.spend.meta_connected ? <Notice>Meta Ads no está conectado: la inversión solo incluye el gasto que anotaste a mano en Resultados de Marketing.</Notice> : null}
      {d ? (
        tab === 'Resumen' ? <Resumen d={d} /> : tab === 'Por origen' ? <PorOrigen d={d} /> : tab === 'Por pieza' ? <PorPieza d={d} /> : tab === 'Fugas' ? <Fugas d={d} /> : <MetaRitmo d={d} />
      ) : null}
    </Page>
  );
}
