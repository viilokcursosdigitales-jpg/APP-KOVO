import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../../design-system/PageHeader';
import { ds } from '../../design-system/ds';
import { loadComparativo, loadSeries, quickPeriods, type ComparativoResult, type SeriesDay } from '../../fisico/data';
import { card, td, th, useFmt } from '../../fisico/format';
import { Notice, PeriodSelect, Pill, SectionTitle } from '../../fisico/ui';

type PeriodKey = 'mes' | 'mes-anterior' | '30d';
type Key = 'shopify' | 'poscake' | 'dropi';

/** Cascada de una fuente. null = la fuente no informa ese dato. */
type Source = {
  key: Key;
  name: string;
  sub: string;
  color: string;
  pedidos: number;
  ventas: number;
  cancelados: number | null;
  devueltos: number | null;
  devueltosEst: boolean;
  enCamino: number | null;
  ingresos: number;
  ingresosEst: boolean;
  costo: number | null;
  envio: number | null;
  devolucion: number | null;
  inter: number;
  margen: number | null;
  daily: Record<string, number>;
  estados: { entregado: number | null; devuelto: number | null; cancelado: number | null; en_camino: number | null; sin_dato: number | null } | null;
  pago: { cod: number; ant: number; sin_dato: number } | null;
};

const COLORS: Record<Key, string> = { shopify: '#1d5bd8', poscake: '#0f9b8e', dropi: '#d97706' };
const numHead: CSSProperties = { ...th, textAlign: 'right' };

function buildShopify(days: SeriesDay[], taxPct: number): Source {
  const daily: Record<string, number> = {};
  let pedidos = 0, ventas = 0, entregadas = 0, costo = 0, flete = 0;
  for (const d of days) {
    pedidos += d.ventas_despachadas_pedidos || 0;
    ventas += d.ventas_despachadas_total || 0;
    entregadas += d.ventas_entregadas_total || 0;
    costo += d.costo_producto_entregado_total ?? d.costo_producto_total ?? 0;
    flete += d.costo_flete_promedio_total || 0;
    if (d.ventas_despachadas_total) daily[d.date] = d.ventas_despachadas_total;
  }
  const inter = (entregadas * taxPct) / 100;
  return {
    key: 'shopify', name: 'Shopify', sub: 'Tienda web', color: COLORS.shopify,
    pedidos, ventas, cancelados: null, devueltos: Math.max(0, ventas - entregadas), devueltosEst: true, enCamino: null,
    ingresos: entregadas, ingresosEst: true, costo, envio: flete, devolucion: null, inter,
    margen: entregadas - costo - flete - inter, daily,
    estados: pedidos ? { entregado: null, devuelto: null, cancelado: null, en_camino: null, sin_dato: pedidos } : null,
    pago: null,
  };
}

function buildExtra(key: 'poscake' | 'dropi', x: ComparativoResult['dropi'], name: string, sub: string, withCosts: boolean): Source | null {
  if (!x.connected || !x.total) return null;
  const t = x.total;
  const costo = withCosts ? t.costo_producto : null;
  return {
    key, name, sub, color: COLORS[key],
    pedidos: t.pedidos, ventas: t.ventas_tienda, cancelados: t.cancelados_monto, devueltos: t.devueltos_monto, devueltosEst: false,
    enCamino: t.en_transito_monto, ingresos: t.ingresos_reales, ingresosEst: false,
    costo, envio: withCosts ? t.envio : null, devolucion: withCosts ? t.devolucion : null, inter: t.recaudo + t.pasarela + t.impuesto,
    margen: withCosts ? t.margen_antes_publicidad : null, daily: x.daily || {},
    estados: x.estados ? { ...x.estados, sin_dato: null } : null, pago: x.pago || null,
  };
}

function Cards({ sources }: { sources: Source[] }) {
  const fmt = useFmt();
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
      {sources.map((s) => (
        <div key={s.key} style={{ ...card, borderTop: `4px solid ${s.color}` }}>
          <div style={{ fontWeight: 700 }}>{s.name}</div>
          <div style={{ fontSize: 12, color: ds.textMuted, marginBottom: 6 }}>{s.sub}</div>
          <div style={{ fontSize: 22, fontWeight: 800 }}>{fmt.money(s.ventas)}</div>
          <div style={{ fontSize: 12, color: ds.textMuted }}>
            {fmt.n(s.pedidos)} pedidos · ticket {fmt.money(s.pedidos ? s.ventas / s.pedidos : 0)}
          </div>
          <div style={{ fontSize: 12, color: ds.textSecondary, marginTop: 8 }}>
            Margen antes de publicidad: <b>{s.margen == null ? 'no informa' : fmt.money(s.margen)}</b>
            {s.margen != null && s.ventas > 0 ? ` (${Math.round((s.margen / s.ventas) * 100)} % de la venta)` : ''}
          </div>
        </div>
      ))}
    </div>
  );
}

type Row = { label: string; pick: (s: Source) => number | null; total?: boolean; indent?: boolean; count?: boolean; est?: 'dev' | 'ing'; sign?: -1 | 1 };

const ROWS: Row[] = [
  { label: 'Pedidos', pick: (s) => s.pedidos, count: true },
  { label: 'Ticket promedio', pick: (s) => (s.pedidos ? s.ventas / s.pedidos : 0) },
  { label: 'Ventas en tienda', pick: (s) => s.ventas, total: true },
  { label: 'Cancelados', pick: (s) => s.cancelados, indent: true, sign: -1 },
  { label: 'Devueltos / no entregados', pick: (s) => s.devueltos, indent: true, sign: -1, est: 'dev' },
  { label: 'Aún en camino o pendientes', pick: (s) => s.enCamino, indent: true, sign: -1 },
  { label: 'Ingresos reales (entregados)', pick: (s) => s.ingresos, total: true, est: 'ing' },
  { label: 'Costo del producto', pick: (s) => s.costo, indent: true, sign: -1 },
  { label: 'Costo de envío', pick: (s) => s.envio, indent: true, sign: -1 },
  { label: 'Costo de devoluciones', pick: (s) => s.devolucion, indent: true, sign: -1 },
  { label: 'Recaudo, pasarela e impuesto', pick: (s) => s.inter, indent: true, sign: -1 },
  { label: 'Margen antes de publicidad', pick: (s) => s.margen, total: true },
];

function Cascade({ sources, base, onBase }: { sources: Source[]; base: Key; onBase: (k: Key) => void }) {
  const fmt = useFmt();
  const b = sources.find((s) => s.key === base) || sources[0];
  const others = sources.filter((s) => s.key !== b.key);
  const show = (r: Row, v: number) => (r.count ? fmt.n(v) : fmt.money(Math.abs(v)));
  return (
    <section style={{ ...card, padding: 0, overflowX: 'auto', marginBottom: 18 }}>
      <div style={{ padding: '16px 16px 0' }}>
        <SectionTitle
          right={
            <PeriodSelect<Key> value={b.key} onChange={onBase} options={sources.map((s) => ({ value: s.key, label: `Comparar contra ${s.name}` }))} />
          }
        >
          Cascada por fuente
        </SectionTitle>
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 640 }}>
        <thead>
          <tr>
            <th style={th}>Concepto</th>
            {sources.map((s) => (
              <th key={s.key} style={{ ...numHead, color: s.color }}>
                {s.name}
              </th>
            ))}
            {others.map((o) => (
              <th key={o.key} style={numHead}>{`${o.name} − ${b.name}`}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ROWS.map((r) => {
            const bv = r.pick(b);
            return (
              <tr key={r.label}>
                <td style={{ ...td, fontWeight: r.total ? 700 : 400, paddingLeft: r.indent ? 26 : 10, background: r.total ? ds.bgSubtle : undefined }}>{r.label}</td>
                {sources.map((s) => {
                  const v = r.pick(s);
                  return (
                    <td key={s.key} style={{ ...td, textAlign: 'right', fontWeight: r.total ? 700 : 400, background: r.total ? ds.bgSubtle : undefined, color: v == null ? ds.textMuted : undefined }}>
                      {v == null ? 'no informa' : (r.sign === -1 && v !== 0 ? '− ' : '') + show(r, v)}
                      {v != null && ((r.est === 'dev' && s.devueltosEst) || (r.est === 'ing' && s.ingresosEst) || (r.label.startsWith('Margen') && s.ingresosEst)) ? (
                        <span style={{ fontSize: 10.5, color: '#b45309', background: '#fef3c7', borderRadius: 6, padding: '1px 5px', marginLeft: 4 }}>est.</span>
                      ) : null}
                    </td>
                  );
                })}
                {others.map((o) => {
                  const ov = r.pick(o);
                  if (ov == null || bv == null) return <td key={o.key} style={{ ...td, textAlign: 'right', color: ds.textMuted }}>—</td>;
                  const d = ov - bv;
                  const pc = bv ? (d / Math.abs(bv)) * 100 : 0;
                  const big = r.total && Math.abs(pc) >= 15;
                  return (
                    <td key={o.key} style={{ ...td, textAlign: 'right', fontWeight: big ? 700 : 400, color: big ? ds.dangerText : undefined }}>
                      {d > 0 ? '+' : d < 0 ? '− ' : ''}
                      {show(r, d)} <span style={{ fontSize: 11, color: ds.textMuted }}>({pc > 0 ? '+' : pc < 0 ? '−' : ''}{Math.abs(pc).toFixed(0)} %)</span>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function Insights({ sources, setDim }: { sources: Source[]; setDim: (d: Dim) => void }) {
  const fmt = useFmt();
  const A = sources.find((s) => s.key === 'shopify');
  const B = sources.find((s) => s.key === 'dropi');
  if (!A || !B || A.ventas <= 0) return null;
  const gap = A.ventas - B.ventas;
  const days = Array.from(new Set([...Object.keys(A.daily), ...Object.keys(B.daily)])).sort();
  const gaps = days.map((d) => ({ d, v: (A.daily[d] || 0) - (B.daily[d] || 0) }));
  const top = [...gaps].sort((x, y) => Math.abs(y.v) - Math.abs(x.v))[0];
  const last = gaps[gaps.length - 1];
  const items: { text: string; why: string; go: Dim; goLabel: string }[] = [];
  const dir = gap >= 0 ? 'supera' : 'queda por debajo de';
  items.push({
    text: `Shopify ${dir} Dropi en ${fmt.money(Math.abs(gap))} (${B.ventas ? Math.abs(Math.round((gap / B.ventas) * 100)) : 0} % sobre Dropi).`,
    why:
      Math.abs(gap) < 1
        ? 'Las dos fuentes coinciden.'
        : top && Math.abs(gap) > 0 && Math.abs(top.v) / Math.abs(gap) >= 0.25
          ? `El día ${top.d.slice(8)}/${top.d.slice(5, 7)} explica ${fmt.money(Math.abs(top.v))} (${Math.round((Math.abs(top.v) / Math.abs(gap)) * 100)} %). Probable: pedidos de un lado que no llegaron al otro ese día, o una falla de sincronización.`
          : 'La diferencia está repartida entre los días; ningún día la concentra. Probable: diferencia normal entre canales de venta.',
    go: 'dia',
    goLabel: 'Ver por día',
  });
  if (last && last !== top && Math.abs(gap) > 0 && Math.abs(last.v) / Math.abs(gap) >= 0.15) {
    items.push({
      text: `El último día con ventas (${last.d.slice(8)}/${last.d.slice(5, 7)}) suma ${fmt.money(Math.abs(last.v))} de diferencia (${Math.round((Math.abs(last.v) / Math.abs(gap)) * 100)} %).`,
      why: 'Probable: pedidos recientes que todavía no llegan a la otra fuente; suele corregirse solo en uno o dos días.',
      go: 'dia',
      goLabel: 'Ver por día',
    });
  }
  const entregaDropi = B.pedidos ? ((B.estados?.entregado ?? 0) / B.pedidos) * 100 : 0;
  const entregaShopify = A.ventas ? (A.ingresos / A.ventas) * 100 : 0;
  if (B.estados && Math.abs(entregaShopify - entregaDropi) >= 5) {
    items.push({
      text: `Shopify estima ingresos reales de ${fmt.money(A.ingresos)}; Dropi mide ${fmt.money(B.ingresos)}.`,
      why: `Shopify no sabe qué se entregó y usa una efectividad estimada de ${Math.round(entregaShopify)} %. En Dropi se entregaron ${B.estados.entregado} de ${B.pedidos} pedidos (${Math.round(entregaDropi)} %). Probable: ${entregaShopify > entregaDropi ? 'la efectividad de Shopify está alta y su margen se ve más alto de lo medido' : 'la efectividad de Shopify está baja'}.`,
      go: 'estado',
      goLabel: 'Ver por estado',
    });
  }
  return (
    <section style={{ marginBottom: 18 }}>
      <SectionTitle>Dónde está la diferencia</SectionTitle>
      <div style={{ fontSize: 12, color: ds.textMuted, margin: '-6px 0 8px' }}>Shopify frente a Dropi en ventas en tienda. Las causas son probables: no se cruzan pedidos.</div>
      {items.map((it, i) => (
        <div key={i} style={{ ...card, padding: '10px 14px', marginBottom: 8, display: 'flex', gap: 12, alignItems: 'center' }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700, fontSize: 14 }}>{it.text}</div>
            <div style={{ fontSize: 13, color: ds.textSecondary, marginTop: 2 }}>
              <Pill tone="warn">Probable</Pill> {it.why}
            </div>
          </div>
          <button type="button" onClick={() => setDim(it.go)} style={{ background: 'none', border: 0, color: ds.brand, textDecoration: 'underline', cursor: 'pointer', fontSize: 12, whiteSpace: 'nowrap' }}>
            {it.goLabel} →
          </button>
        </div>
      ))}
    </section>
  );
}

type Dim = 'dia' | 'estado' | 'pago';

function Detail({ sources, dim, setDim }: { sources: Source[]; dim: Dim; setDim: (d: Dim) => void }) {
  const fmt = useFmt();
  const tabs: { k: Dim; l: string }[] = [
    { k: 'dia', l: 'Por día' },
    { k: 'estado', l: 'Por estado' },
    { k: 'pago', l: 'Por tipo de pago' },
  ];
  const days = Array.from(new Set(sources.flatMap((s) => Object.keys(s.daily)))).sort();
  const maxDay = Math.max(1, ...sources.flatMap((s) => Object.values(s.daily)));
  const a = sources.find((s) => s.key === 'shopify');
  const d = sources.find((s) => s.key === 'dropi');
  const cell: CSSProperties = { ...td, textAlign: 'right' };

  return (
    <section style={{ ...card, padding: 0, overflowX: 'auto' }}>
      <div style={{ padding: '16px 16px 0' }}>
        <SectionTitle
          right={
            <PeriodSelect<Dim> value={dim} onChange={setDim} options={tabs.map((t) => ({ value: t.k, label: t.l }))} />
          }
        >
          Detalle de la diferencia
        </SectionTitle>
      </div>
      {dim === 'dia' ? (
        <>
          <p style={{ margin: '0 16px 8px', fontSize: 13, color: ds.textSecondary }}>
            Ventas por día en cada fuente. En rojo, los días en que Shopify y Dropi difieren en más de un tercio del promedio diario.
          </p>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 560 }}>
            <thead>
              <tr>
                <th style={th}>Día</th>
                {sources.map((s) => (
                  <th key={s.key} style={{ ...numHead, color: s.color }}>{s.name}</th>
                ))}
                {a && d ? <th style={numHead}>Shopify − Dropi</th> : null}
              </tr>
            </thead>
            <tbody>
              {days.map((day) => {
                const diff = a && d ? (a.daily[day] || 0) - (d.daily[day] || 0) : 0;
                const avg = a ? a.ventas / Math.max(1, days.length) : 0;
                const hot = a && d && Math.abs(diff) > avg / 3 && Math.abs(diff) > 0;
                return (
                  <tr key={day} style={{ background: hot ? '#fff1f2' : undefined }}>
                    <td style={td}>{day.slice(8)}/{day.slice(5, 7)}</td>
                    {sources.map((s) => (
                      <td key={s.key} style={cell}>
                        <div>{fmt.money(s.daily[day] || 0)}</div>
                        <div style={{ height: 4, borderRadius: 2, background: s.color, width: `${Math.round(((s.daily[day] || 0) / maxDay) * 100)}%`, marginLeft: 'auto', marginTop: 2 }} />
                      </td>
                    ))}
                    {a && d ? <td style={{ ...cell, fontWeight: hot ? 700 : 400, color: hot ? ds.dangerText : undefined }}>{diff < 0 ? '− ' : diff > 0 ? '+' : ''}{fmt.money(Math.abs(diff))}</td> : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      ) : null}
      {dim === 'estado' ? (
        <>
          <p style={{ margin: '0 16px 8px', fontSize: 13, color: ds.textSecondary }}>
            Pedidos por estado. Shopify no sabe si un pedido llegó: sus pedidos quedan en «sin dato de entrega». Ahí nace la diferencia de ingresos reales.
          </p>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 480 }}>
            <thead>
              <tr>
                <th style={th}>Estado</th>
                {sources.map((s) => (
                  <th key={s.key} style={{ ...numHead, color: s.color }}>{s.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ['Entregado', 'entregado'],
                  ['Devuelto', 'devuelto'],
                  ['Cancelado', 'cancelado'],
                  ['En camino o pendiente', 'en_camino'],
                  ['Despachado, sin dato de entrega', 'sin_dato'],
                ] as const
              ).map(([label, k]) => (
                <tr key={k}>
                  <td style={td}>{label}</td>
                  {sources.map((s) => {
                    const v = s.estados ? s.estados[k] : null;
                    return (
                      <td key={s.key} style={{ ...cell, color: v == null ? ds.textMuted : undefined }}>
                        {v == null ? 'no informa' : fmt.n(v)}
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr>
                <td style={{ ...td, fontWeight: 700, background: ds.bgSubtle }}>Total pedidos</td>
                {sources.map((s) => (
                  <td key={s.key} style={{ ...cell, fontWeight: 700, background: ds.bgSubtle }}>{fmt.n(s.pedidos)}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </>
      ) : null}
      {dim === 'pago' ? (
        <>
          <p style={{ margin: '0 16px 8px', fontSize: 13, color: ds.textSecondary }}>
            Ventas por tipo de pago. Shopify hoy no informa la pasarela, y en Poscake algunos pedidos no traen el tipo de pago: quedan en «sin dato».
          </p>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 480 }}>
            <thead>
              <tr>
                <th style={th}>Tipo de pago</th>
                {sources.map((s) => (
                  <th key={s.key} style={{ ...numHead, color: s.color }}>{s.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ['Contra entrega', 'cod'],
                  ['Pago anticipado', 'ant'],
                  ['Sin dato de pago', 'sin_dato'],
                ] as const
              ).map(([label, k]) => (
                <tr key={k}>
                  <td style={td}>{label}</td>
                  {sources.map((s) => (
                    <td key={s.key} style={{ ...cell, color: s.pago ? undefined : ds.textMuted }}>
                      {s.pago ? fmt.money(s.pago[k]) : 'no informa'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
    </section>
  );
}

/** Comparativo por fuente: Shopify, Poscake y Dropi calculados por separado, con las diferencias y dónde están. */
export default function FinanzasComparativoPage() {
  const periods = useMemo(() => quickPeriods(), []);
  const [pk, setPk] = useState<PeriodKey>('mes');
  const cur = periods[pk];
  const [sources, setSources] = useState<Source[] | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [err, setErr] = useState('');
  const [base, setBase] = useState<Key>('shopify');
  const [dim, setDim] = useState<Dim>('dia');

  useEffect(() => {
    let cancelled = false;
    setSources(null);
    setErr('');
    Promise.all([loadComparativo(cur.since, cur.until), loadSeries(cur.since, cur.until)])
      .then(([c, series]) => {
        if (cancelled) return;
        const list: Source[] = [];
        const n: string[] = [];
        if (series.ok) list.push(buildShopify(series.days, c.settings.bank_tax_pct));
        else if (!series.notConnected) n.push(`Shopify: ${series.error}`);
        const po = buildExtra('poscake', c.poscake, 'Poscake', 'Ventas por chat', false);
        if (po) list.push(po);
        const dr = buildExtra('dropi', c.dropi, 'Dropi', 'Estados logísticos', true);
        if (dr) list.push(dr);
        if (!series.ok && series.notConnected) n.push('Shopify no está conectado.');
        if (!c.poscake.connected) n.push('Poscake no está conectado.');
        if (!c.dropi.connected) n.push('Dropi no está conectado.');
        if (c.dropi.cobertura && c.dropi.cobertura.productos_sin_costo > 0)
          n.push(`En Dropi, ${c.dropi.cobertura.productos_sin_costo} de ${c.dropi.cobertura.productos} productos no tienen costo o flete: su margen se ve más alto de lo real.`);
        if (po) n.push('Poscake no trae los productos de cada pedido, por eso no informa costos ni margen.');
        setSources(list);
        setNotes(n);
        if (!list.some((s) => s.key === base) && list[0]) setBase(list[0].key);
      })
      .catch((e: Error) => {
        if (!cancelled) setErr(e.message);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur]);

  const needsTwo = sources && sources.length < 2;
  return (
    <div>
      <PageHeader
        title="Comparativo por fuente"
        subtitle="Shopify, Poscake y Dropi se calculan por separado. Aquí ves en qué se parecen y dónde se separan."
        right={
          <PeriodSelect<PeriodKey>
            value={pk}
            onChange={setPk}
            options={(['mes', 'mes-anterior', '30d'] as PeriodKey[]).map((k) => ({ value: k, label: periods[k].label }))}
          />
        }
      />
      <Notice tone="info">
        No se cruzan pedidos: la diferencia se explica por día, estado y tipo de pago. Las causas son <b>probables</b>, no confirmadas.
      </Notice>
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {notes.map((m) => (
        <Notice key={m} tone="warn">{m}</Notice>
      ))}
      {!sources && !err ? <p style={{ color: ds.textSecondary, fontSize: 14 }}>Calculando…</p> : null}
      {needsTwo ? (
        <Notice tone="warn">
          Para comparar hacen falta al menos dos fuentes conectadas. <Link to="/integraciones">Ir a Integraciones</Link>
        </Notice>
      ) : null}
      {sources && sources.length > 0 ? (
        <>
          <Cards sources={sources} />
          {sources.length > 1 ? (
            <>
              <div style={{ height: 18 }} />
              <Cascade sources={sources} base={base} onBase={setBase} />
              <Insights sources={sources} setDim={setDim} />
              <Detail sources={sources} dim={dim} setDim={setDim} />
            </>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
