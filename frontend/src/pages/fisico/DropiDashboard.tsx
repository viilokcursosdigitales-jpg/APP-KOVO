import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiFetch, clearApiGetCache } from '../../auth/api';
import { ComparePicker } from '../../components/ComparePicker';
import { DateRangePicker } from '../../components/DateRangePicker';
import { FilterMenu, type FilterDef } from '../../components/FilterMenu';
import { ds } from '../../design-system/ds';
import '../../design-system/hoverCard.css';
import { card, useFmt } from '../../fisico/format';
import { Notice } from '../../fisico/ui';
import { MapaCiudades } from './MapaCiudades';
import { addDays, compareRange, dateKey, parseKey, presetValue, type CompareMode, type DateRangeValue } from '../../utils/dateRange';

type Group = 'entregado' | 'transito' | 'pendiente' | 'devolucion' | 'cancelado';
type Order = { day: string; group: Group; total: number; city: string; carrier: string; customer: string; phone: string; products: string[] };
type Data = { connected: boolean; last_sync_at?: string | null; last_error?: string | null; orders: Order[] };

const GROUPS: Array<{ id: Group; label: string; color: string }> = [
  { id: 'entregado', label: 'Entregados', color: '#16a34a' },
  { id: 'transito', label: 'En tránsito', color: '#1d5bd8' },
  { id: 'pendiente', label: 'Pendientes', color: '#d97706' },
  { id: 'devolucion', label: 'Devoluciones', color: '#dc2626' },
  { id: 'cancelado', label: 'Cancelados', color: '#94a3b8' },
];

function summarize(orders: Order[]) {
  const count: Record<Group, number> = { entregado: 0, transito: 0, pendiente: 0, devolucion: 0, cancelado: 0 };
  let ventas = 0;
  let vendido = 0;
  for (const o of orders) {
    count[o.group] += 1;
    // Como el «Total vendido» de Dropi: todo menos lo cancelado
    if (o.group !== 'cancelado') vendido += o.total;
    if (o.group === 'entregado') ventas += o.total;
  }
  const cerrados = count.entregado + count.devolucion;
  return {
    pedidos: orders.length,
    count,
    ventas,
    vendido,
    tasa: cerrados ? (count.entregado / cerrados) * 100 : null,
  };
}

type Row = { name: string; id?: string; sub?: string; pedidos: number; entregados: number; devoluciones: number; ventas: number };

function breakdown(orders: Order[], keys: (o: Order) => string[]): Row[] {
  const map = new Map<string, Row>();
  for (const o of orders) {
    for (const name of keys(o)) {
      const r = map.get(name) || { name, pedidos: 0, entregados: 0, devoluciones: 0, ventas: 0 };
      r.pedidos += 1;
      if (o.group === 'entregado') {
        r.entregados += 1;
        r.ventas += o.total;
      }
      if (o.group === 'devolucion') r.devoluciones += 1;
      map.set(name, r);
    }
  }
  return [...map.values()].sort((a, b) => b.pedidos - a.pedidos || a.name.localeCompare(b.name, 'es'));
}

/** Un renglón por comprador; se reconoce por el teléfono (el nombre puede escribirse distinto). */
function allCustomers(orders: Order[]): Row[] {
  const idOf = (o: Order) => o.phone.replace(/\D/g, '').slice(-10) || o.customer.trim().toLowerCase() || 'sin-datos';
  const first = new Map<string, Order>();
  for (const o of orders) if (!first.has(idOf(o))) first.set(idOf(o), o);
  return breakdown(orders, (o) => [idOf(o)]).map((r) => {
    const o = first.get(r.name)!;
    return { ...r, id: r.name, name: o.customer.trim() || 'Sin nombre', sub: o.phone };
  });
}

const byCustomer = (orders: Order[]) => allCustomers(orders).filter((r) => r.devoluciones > 0);

/** Primero quien más devuelve; si empatan, quien menos recibe de lo que se le envía. */
const worstRows = (rows: Row[]) =>
  rows
    .filter((r) => r.devoluciones > 0)
    .sort((a, b) => b.devoluciones - a.devoluciones || efectividad(a)! - efectividad(b)! || b.pedidos - a.pedidos)
    .slice(0, 10);

/** Quien más recibe sin haber devuelto nunca. */
const bestRows = (rows: Row[]) =>
  rows
    .filter((r) => r.entregados > 0 && r.devoluciones === 0)
    .sort((a, b) => b.entregados - a.entregados || b.ventas - a.ventas)
    .slice(0, 10);

const CARRIER_LOGOS: Array<[RegExp, string]> = [
  [/env[ií]a/i, 'envia.png'],
  [/inter\s*r[aá]pid/i, 'interrapidisimo.jpg'],
  [/coordinadora/i, 'coordinadora.png'],
  [/\btcc\b/i, 'tcc.jpg'],
];

/** El nombre de la transportadora con su logo; si no hay logo, solo el nombre. */
function Carrier({ name }: { name: string }) {
  const logo = CARRIER_LOGOS.find(([match]) => match.test(name))?.[1];
  if (!logo) return <>{name}</>;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, verticalAlign: 'middle' }}>
      <span style={{ position: 'relative', width: 34, height: 24, overflow: 'hidden', borderRadius: 5, border: `1px solid ${ds.borderCard}`, background: '#fff', flexShrink: 0 }}>
        <img
          src={`/transportadoras/${logo}`}
          alt=""
          style={
            // El de Coordinadora es una palabra muy alargada: se acerca a su símbolo, el nombre ya va al lado
            logo === 'coordinadora.png'
              ? { position: 'absolute', width: 142, maxWidth: 'none', left: -4, top: -36 }
              : { display: 'block', width: '100%', height: '100%', objectFit: 'cover' }
          }
        />
      </span>
      <span>{name}</span>
    </span>
  );
}

const productsOf = (o: Order) => (o.products.length ? o.products : ['Sin producto']);
const carrierOf = (o: Order) => [o.carrier || 'Sin transportadora'];
const cityOf = (o: Order) => [o.city || 'Sin ciudad'];

const options = (rows: Row[]) => rows.map((r) => ({ value: r.name, label: `${r.name} (${r.pedidos})` }));

/** La cifra del período comparado; el color dice si se mejoró («inverse» = subir es malo). */
function Delta({ cur, prev, show, inverse }: { cur: number | null; prev: number | null | undefined; show: (n: number) => string; inverse?: boolean }) {
  if (prev === undefined) return null;
  if (cur === null || prev === null) return <span style={{ fontSize: 11.5, color: ds.textMuted }}>sin dato anterior</span>;
  const d = cur - prev;
  const good = d === 0 ? null : d > 0 !== Boolean(inverse);
  return (
    <span style={{ fontSize: 12, fontWeight: 600, color: good === null ? ds.textMuted : good ? ds.successText : ds.dangerText }}>
      {d > 0 ? '▲' : d < 0 ? '▼' : '='} antes: {show(prev)}
    </span>
  );
}

/** Con «to», la tarjeta lleva a la pestaña con el detalle. */
function Stat({ label, value, delta, to, hint, note }: { label: string; value: ReactNode; delta: ReactNode; to?: string; hint?: string; note?: string }) {
  const body = (
    <>
      <div style={{ fontSize: 12, color: ds.textSecondary }}>{label}</div>
      <div style={{ fontSize: 'clamp(16px, 1.25vw, 22px)', fontWeight: 800, color: ds.textPrimary, margin: '6px 0 2px', whiteSpace: 'nowrap' }}>{value}</div>
      <div style={{ minHeight: 18 }}>{delta}</div>
      {note ? <div style={{ marginTop: 6, fontSize: 11.5, color: ds.textMuted }}>{note}</div> : null}
      {hint ? <div style={{ marginTop: 6, fontSize: 11.5, color: ds.brand, fontWeight: 600 }}>Ver {hint.toLowerCase()} →</div> : null}
    </>
  );
  const style: CSSProperties = { ...card, padding: '14px 14px', minWidth: 0 };
  return to ? (
    <Link to={to} className="kv-hover-card" style={{ ...style, display: 'block', textDecoration: 'none' }}>
      {body}
    </Link>
  ) : (
    <div style={style}>{body}</div>
  );
}

const title: CSSProperties = { margin: '0 0 12px', fontSize: 14, fontWeight: 700, color: ds.textPrimary };

/** Pedidos por día (o por semana si el rango es largo). */
function Daily({ orders, from, to, fmtN }: { orders: Order[]; from: string; to: string; fmtN: (n: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const bars = useMemo(() => {
    const days: string[] = [];
    for (let d = parseKey(from); dateKey(d) <= to && days.length < 800; d = addDays(d, 1)) days.push(dateKey(d));
    const size = days.length > 45 ? 7 : 1;
    const out: Array<{ from: string; to: string; total: number; entregados: number }> = [];
    const at = new Map<string, number>();
    days.forEach((day, i) => {
      if (i % size === 0) out.push({ from: day, to: day, total: 0, entregados: 0 });
      out[out.length - 1].to = day;
      at.set(day, out.length - 1);
    });
    for (const o of orders) {
      const b = out[at.get(o.day) ?? -1];
      if (!b) continue;
      b.total += 1;
      if (o.group === 'entregado') b.entregados += 1;
    }
    return out;
  }, [orders, from, to]);
  const max = Math.max(1, ...bars.map((b) => b.total));
  const short = (k: string) => `${k.slice(8)}/${k.slice(5, 7)}`;
  const label = (b: (typeof bars)[number]) => (b.from === b.to ? short(b.from) : `${short(b.from)} – ${short(b.to)}`);
  const active = hover === null ? null : bars[hover];
  return (
    <section style={card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'baseline' }}>
        <h2 style={title}>{bars.length && bars[0].from !== bars[0].to ? 'Pedidos por semana' : 'Pedidos por día'}</h2>
        <span style={{ fontSize: 12, color: ds.textSecondary }}>
          {active ? `${label(active)}: ${fmtN(active.total)} pedidos · ${fmtN(active.entregados)} entregados` : `Máximo: ${fmtN(max)}`}
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: 160, borderBottom: `1px solid ${ds.borderCard}` }} onMouseLeave={() => setHover(null)}>
        {bars.map((b, i) => (
          <div key={b.from} onMouseEnter={() => setHover(i)} title={`${label(b)}: ${b.total}`} style={{ flex: 1, height: '100%', display: 'flex', alignItems: 'flex-end', minWidth: 0 }}>
            <div
              style={{ width: '100%', height: `${(b.total / max) * 100}%`, background: ds.brand, opacity: hover === null || hover === i ? 1 : 0.45, borderRadius: '4px 4px 0 0' }}
            />
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: ds.textMuted, marginTop: 6 }}>
        <span>{short(from)}</span>
        <span>{short(to)}</span>
      </div>
    </section>
  );
}

const efectividad = (r: Row) => (r.entregados + r.devoluciones ? (r.entregados / (r.entregados + r.devoluciones)) * 100 : null);

/** Con menos envíos cerrados que esto, el porcentaje todavía no dice nada. */
const MIN_CLOSED = 5;
const fewData = (r: Row, min: number) => r.entregados + r.devoluciones > 0 && r.entregados + r.devoluciones < min;

type SortKey = 'name' | 'pedidos' | 'entregados' | 'devoluciones' | 'efectividad' | 'ventas';
type Sort = { key: SortKey; desc: boolean };
const COLUMNS: Array<{ key: SortKey; label: string }> = [
  { key: 'name', label: '' },
  { key: 'pedidos', label: 'Pedidos' },
  { key: 'entregados', label: 'Entregados' },
  { key: 'devoluciones', label: 'Devoluciones' },
  { key: 'efectividad', label: 'Efectividad' },
  { key: 'ventas', label: 'Ventas entregadas' },
];
const DEFAULT_SORT: Sort = { key: 'pedidos', desc: true };

function sortRows(rows: Row[], { key, desc }: Sort, min = 0): Row[] {
  const dir = desc ? -1 : 1;
  return [...rows].sort((a, b) => {
    if (key === 'name') return dir * a.name.localeCompare(b.name, 'es');
    const x = key === 'efectividad' ? efectividad(a) : a[key];
    const y = key === 'efectividad' ? efectividad(b) : b[key];
    // Al ordenar por efectividad, lo que tiene pocos datos va al final
    if (key === 'efectividad' && fewData(a, min) !== fewData(b, min)) return fewData(a, min) ? 1 : -1;
    // Sin envíos cerrados no hay efectividad: siempre al final
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return dir * (x - y) || b.pedidos - a.pedidos;
  });
}

function Table({
  heading,
  first,
  rows,
  fmt,
  sort,
  onSort,
  min = 0,
  label = (r) => r.name,
  tools,
  style,
}: {
  min?: number;
  label?: (r: Row) => ReactNode;
  tools?: ReactNode;
  sort: Sort;
  onSort: (key: SortKey) => void;
  heading: string;
  first: string;
  rows: Row[];
  fmt: ReturnType<typeof useFmt>;
  style?: CSSProperties;
}) {
  // width 1 %: cada columna de cifras ocupa solo lo que mide
  const th: CSSProperties = { textAlign: 'right', fontSize: 11, fontWeight: 600, color: ds.textMuted, padding: '0 0 8px 12px', width: '1%', lineHeight: 1.2 };
  const td: CSSProperties = { textAlign: 'right', fontSize: 13, color: ds.textPrimary, padding: '8px 0 8px 12px', borderTop: `1px solid ${ds.borderCard}`, whiteSpace: 'nowrap' };
  return (
    <section style={{ ...card, minWidth: 0, ...style }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 12 }}>
        <h2 style={{ ...title, margin: 0 }}>{heading}</h2>
        {tools}
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              {COLUMNS.map((c) => {
                const active = sort.key === c.key;
                const isName = c.key === 'name';
                return (
                  <th
                    key={c.key}
                    aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : 'none'}
                    style={isName ? { ...th, textAlign: 'left', width: 'auto', paddingLeft: 0 } : th}
                  >
                    <button
                      type="button"
                      onClick={() => onSort(c.key)}
                      title="Ordenar por esta columna"
                      style={{ position: 'relative', border: 'none', background: 'transparent', padding: 0, font: 'inherit', cursor: 'pointer', textAlign: 'inherit', color: active ? ds.brand : 'inherit' }}
                    >
                      {isName ? first : c.label}
                      <span aria-hidden="true" style={{ position: 'absolute', bottom: 0, opacity: active ? 1 : 0, ...(isName ? { left: '100%', paddingLeft: 3 } : { right: '100%', paddingRight: 1 }) }}>
                        {active ? (sort.desc ? '↓' : '↑') : '↕'}
                      </span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const rate = efectividad(r);
              return (
                <tr key={r.id ?? r.name}>
                  <td style={{ ...td, textAlign: 'left', whiteSpace: 'normal', paddingLeft: 0, overflowWrap: 'anywhere' }}>
                    {label(r)}
                    {r.sub ? <span style={{ display: 'block', fontSize: 11.5, color: ds.textMuted }}>{r.sub}</span> : null}
                  </td>
                  <td style={td}>{fmt.n(r.pedidos)}</td>
                  <td style={td}>{fmt.n(r.entregados)}</td>
                  <td style={td}>{fmt.n(r.devoluciones)}</td>
                  {fewData(r, min) ? (
                    <td style={{ ...td, color: ds.textMuted }} title={`Solo ${r.entregados + r.devoluciones} envíos cerrados`}>
                      {fmt.pct(rate!, 0)}
                      <span style={{ display: 'block', fontSize: 10.5 }}>pocos datos</span>
                    </td>
                  ) : (
                    <td style={td}>{rate === null ? '—' : fmt.pct(rate, 0)}</td>
                  )}
                  <td style={td}>{fmt.money(r.ventas)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const effColor = (r: Row) => {
  const rate = efectividad(r);
  if (rate === null || fewData(r, MIN_CLOSED)) return '#94a3b8';
  return rate >= 80 ? '#16a34a' : rate >= 70 ? '#d97706' : '#dc2626';
};

/** Un anillo por producto: de los envíos ya cerrados, cuántos se entregaron. */
function Rings({ rows, fmt, style }: { rows: Row[]; fmt: ReturnType<typeof useFmt>; style?: CSSProperties }) {
  const R = 30;
  const C = 2 * Math.PI * R;
  return (
    <section style={{ ...card, minWidth: 0, ...style }}>
      <h2 style={{ ...title, marginBottom: 4 }}>Efectividad por producto</h2>
      <p style={{ margin: '0 0 14px', fontSize: 11.5, color: ds.textMuted }}>Entregados frente a entregados + devoluciones</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))', gap: 14 }}>
        {rows.map((r) => {
          const rate = efectividad(r);
          const few = fewData(r, MIN_CLOSED);
          const color = effColor(r);
          const detail = `${r.name}: ${fmt.n(r.entregados)} entregados, ${fmt.n(r.devoluciones)} devoluciones`;
          return (
            <figure key={r.name} title={detail} style={{ margin: 0, textAlign: 'center', minWidth: 0 }}>
              <svg width={76} height={76} viewBox="0 0 76 76" role="img" aria-label={`${detail}, ${rate === null ? 'sin envíos cerrados' : fmt.pct(rate, 0)}`}>
                <circle cx={38} cy={38} r={R} fill="none" stroke={ds.bgSubtle} strokeWidth={9} />
                {rate ? (
                  <circle cx={38} cy={38} r={R} fill="none" stroke={color} strokeWidth={9} strokeDasharray={`${(rate / 100) * C} ${C}`} transform="rotate(-90 38 38)" />
                ) : null}
                <text x={38} y={43} textAnchor="middle" fontSize={14} fontWeight={800} fill={ds.textPrimary}>
                  {rate === null ? '—' : fmt.pct(rate, 0)}
                </text>
              </svg>
              <figcaption style={{ fontSize: 11.5, color: ds.textSecondary, lineHeight: 1.25, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                {r.name}
              </figcaption>
              {few ? <div style={{ fontSize: 10.5, color: ds.textMuted }}>pocos datos</div> : null}
            </figure>
          );
        })}
      </div>
    </section>
  );
}

type Tab = 'resumen' | 'productos' | 'transportadoras' | 'ciudades' | 'usuarios';
type ListTab = Exclude<Tab, 'resumen'>;
const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'resumen', label: 'Resumen' },
  { id: 'productos', label: 'Productos' },
  { id: 'transportadoras', label: 'Transportadoras' },
  { id: 'ciudades', label: 'Ciudades' },
  { id: 'usuarios', label: 'Usuarios' },
];

const LISTS: Record<ListTab, { heading: string; first: string; build: (orders: Order[]) => Row[]; search?: string }> = {
  productos: { heading: 'Por producto', first: 'Producto', build: (o) => breakdown(o, productsOf) },
  transportadoras: { heading: 'Por transportadora', first: 'Transportadora', build: (o) => breakdown(o, carrierOf) },
  ciudades: { heading: 'Por ciudad', first: 'Ciudad', build: (o) => breakdown(o, cityOf), search: 'Buscar ciudad' },
  usuarios: { heading: 'Devoluciones por usuario', first: 'Usuario', build: byCustomer, search: 'Buscar nombre o teléfono' },
};

/** Sin tildes ni mayúsculas, para buscar «bogota» y encontrar «Bogotá». */
const plain = (v: string) => v.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

async function downloadExcel(file: string, first: string, rows: Row[]) {
  const XLSX = await import('xlsx');
  const sheet = XLSX.utils.json_to_sheet(
    rows.map((r) => {
      const rate = efectividad(r);
      return {
        [first]: r.name,
        ...(r.sub !== undefined ? { Teléfono: r.sub } : {}),
        Pedidos: r.pedidos,
        Entregados: r.entregados,
        Devoluciones: r.devoluciones,
        'Efectividad %': rate === null ? '' : Math.round(rate),
        'Ventas entregadas': r.ventas,
      };
    }),
  );
  sheet['!cols'] = [{ wch: 36 }, { wch: 16 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 18 }];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, first);
  XLSX.writeFile(book, file);
}

type Fmt = ReturnType<typeof useFmt>;

const GOOD = ds.successText;
const BAD = ds.dangerText;

function bestWorst(tab: ListTab, orders: Order[]): { best?: Row; worst?: Row } {
  if (tab === 'usuarios') {
    const people = allCustomers(orders);
    return { best: bestRows(people)[0], worst: worstRows(people)[0] };
  }
  const rows = LISTS[tab].build(orders);
  const ranked = sortRows(rows.filter((r) => r.entregados + r.devoluciones >= MIN_CLOSED), { key: 'efectividad', desc: true });
  // En ciudades la peor es la que más devuelve, como en la lista de las 10 peores
  return { best: ranked[0], worst: tab === 'ciudades' ? worstRows(rows)[0] : ranked.length > 1 ? ranked[ranked.length - 1] : undefined };
}

const rateText = (r: Row, fmt: Fmt) => {
  const v = efectividad(r);
  return v === null ? 'sin envíos cerrados' : `${fmt.pct(v, 0)} de efectividad`;
};

const returnsText = (r: Row, fmt: Fmt) => `${fmt.n(r.devoluciones)} ${r.devoluciones === 1 ? 'devolución' : 'devoluciones'} · ${rateText(r, fmt)}`;

/** Cifra clave de una pestaña. */
function Fact({ label, value, detail, color }: { label: string; value: ReactNode; detail?: string; color?: string }) {
  return (
    <div style={{ ...card, padding: '14px 16px', minWidth: 0 }}>
      <div style={{ fontSize: 12, color: ds.textSecondary }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 800, color: color || ds.textPrimary, margin: '6px 0 2px', overflowWrap: 'anywhere' }}>{value}</div>
      <div style={{ fontSize: 12, color: ds.textMuted, minHeight: 18 }}>{detail}</div>
    </div>
  );
}

function Facts({ tab, rows, orders, fmt }: { tab: ListTab; rows: Row[]; orders: Order[]; fmt: Fmt }) {
  let facts: Array<{ label: string; value: ReactNode; detail?: string; color?: string }> = [];

  if (tab === 'transportadoras' || tab === 'ciudades') {
    const { best, worst } = bestWorst(tab, orders);
    const top = sortRows(rows, DEFAULT_SORT)[0];
    const city = tab === 'ciudades';
    const show = (r?: Row) => (r ? city ? r.name : <Carrier name={r.name} /> : '—');
    facts = [
      { label: 'Mejor efectividad', value: show(best), detail: best ? rateText(best, fmt) : 'Faltan envíos cerrados', color: best && GOOD },
      {
        label: city ? 'Peor ciudad' : 'Peor efectividad',
        value: show(worst),
        detail: worst ? (city ? returnsText(worst, fmt) : rateText(worst, fmt)) : city ? 'No hay devoluciones' : 'Faltan envíos cerrados',
        color: worst && BAD,
      },
      { label: city ? 'La de más pedidos' : 'La más usada', value: show(top), detail: top ? `${fmt.n(top.pedidos)} de ${fmt.n(orders.length)} pedidos` : undefined },
    ];
  } else if (tab === 'usuarios') {
    const returned = orders.filter((o) => o.group === 'devolucion');
    const repeat = rows.filter((r) => r.devoluciones > 1).length;
    facts = [
      { label: 'Usuarios con devoluciones', value: fmt.n(rows.length) },
      { label: 'Repiten devolución', value: fmt.n(repeat), detail: 'con 2 o más devoluciones' },
      { label: 'Valor devuelto', value: fmt.money(returned.reduce((t, o) => t + o.total, 0)), detail: `${fmt.n(returned.length)} pedidos devueltos` },
    ];
  }

  return (
    <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))' }}>
      {facts.map((f) => (
        <Fact key={f.label} {...f} />
      ))}
    </div>
  );
}

const barLabel: CSSProperties = { display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 12.5, color: ds.textPrimary, marginBottom: 4 };

function Bar({ width, color }: { width: number; color: string }) {
  return (
    <div style={{ height: 10, background: ds.bgSubtle, borderRadius: 4 }}>
      <div style={{ height: '100%', width: `${width}%`, background: color, borderRadius: '0 4px 4px 0' }} />
    </div>
  );
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** Lista numerada de los 10 primeros. */
function Top({ heading, note, empty, items }: { heading: string; note: string; empty: string; items: Array<{ id: string; name: string; detail: string; value: string; color: string }> }) {
  return (
    <section style={{ ...card, minWidth: 0 }}>
      <h2 style={{ ...title, marginBottom: 4 }}>{heading}</h2>
      <p style={{ margin: '0 0 8px', fontSize: 11.5, color: ds.textMuted }}>{note}</p>
      {items.length ? null : <p style={{ margin: 0, fontSize: 12.5, color: ds.textSecondary }}>{empty}</p>}
      <ol style={{ margin: 0, padding: 0, listStyle: 'none' }}>
        {items.map((it, i) => (
          <li key={it.id} style={{ display: 'grid', gridTemplateColumns: '22px minmax(0, 1fr) auto', gap: 8, alignItems: 'center', padding: '8px 0', borderTop: `1px solid ${ds.borderCard}` }}>
            <span style={{ fontSize: 12, color: ds.textMuted }}>{i + 1}</span>
            <span style={{ minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: 13, color: ds.textPrimary, overflowWrap: 'anywhere' }}>{it.name}</span>
              <span style={{ display: 'block', fontSize: 11.5, color: ds.textMuted }}>{it.detail}</span>
            </span>
            <strong style={{ fontSize: 12.5, color: ds.textPrimary, whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 6 }}>
              <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 4, background: it.color }} />
              {it.value}
            </strong>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** El gráfico que acompaña a cada tabla. */
function SideChart({ tab, rows, orders, fmt, style }: { tab: ListTab; rows: Row[]; orders: Order[]; fmt: Fmt; style?: CSSProperties }) {
  let heading = '';
  let note = '';
  let items: ReactNode[] = [];

  if (tab === 'transportadoras') {
    heading = 'Entregas frente a devoluciones';
    note = 'Verde: entregados · Rojo: devoluciones';
    items = sortRows(rows, DEFAULT_SORT).map((r) => {
      const closed = r.entregados + r.devoluciones;
      const detail = closed ? `${fmt.n(r.entregados)} entregados · ${fmt.n(r.devoluciones)} devoluciones` : 'Sin envíos cerrados';
      return (
        <div key={r.name} title={detail}>
          <div style={{ ...barLabel, alignItems: 'center' }}>
            <span>
              <Carrier name={r.name} />
            </span>
            <strong>{closed ? fmt.pct((r.entregados / closed) * 100, 0) : '—'}</strong>
          </div>
          <div style={{ display: 'flex', gap: 2, height: 12, background: ds.bgSubtle, borderRadius: 4, overflow: 'hidden' }}>
            {r.entregados ? <span style={{ flex: r.entregados, background: '#16a34a' }} /> : null}
            {r.devoluciones ? <span style={{ flex: r.devoluciones, background: '#dc2626' }} /> : null}
          </div>
          <div style={{ fontSize: 11.5, color: ds.textMuted, marginTop: 3 }}>{detail}</div>
        </div>
      );
    });
  } else if (tab === 'ciudades') {
    heading = 'Las 10 ciudades con más pedidos';
    note = 'La barra es la efectividad; en gris, pocos datos';
    items = sortRows(rows, DEFAULT_SORT)
      .slice(0, 10)
      .map((r) => {
        const v = efectividad(r);
        return (
          <div key={r.name}>
            <div style={barLabel}>
              <span>
                {r.name} <span style={{ color: ds.textMuted }}>· {fmt.n(r.pedidos)} pedidos</span>
              </span>
              <strong>{v === null ? '—' : fmt.pct(v, 0)}</strong>
            </div>
            <Bar width={v ?? 0} color={effColor(r)} />
          </div>
        );
      });
  } else {
    heading = 'Productos más devueltos';
    note = 'Pedidos devueltos por producto';
    const products = breakdown(orders.filter((o) => o.group === 'devolucion'), productsOf).slice(0, 10);
    const max = Math.max(1, ...products.map((r) => r.pedidos));
    items = products.map((r) => (
      <div key={r.name}>
        <div style={barLabel}>
          <span>{r.name}</span>
          <strong>{fmt.n(r.pedidos)}</strong>
        </div>
        <Bar width={(r.pedidos / max) * 100} color="#dc2626" />
      </div>
    ));
  }

  return (
    <section style={{ ...card, minWidth: 0, ...style }}>
      <h2 style={{ ...title, marginBottom: 4 }}>{heading}</h2>
      <p style={{ margin: '0 0 14px', fontSize: 11.5, color: ds.textMuted }}>{note}</p>
      <div style={{ display: 'grid', gap: 12 }}>{items}</div>
    </section>
  );
}

type Line = { id: string; name: ReactNode; value: string };

function Overview({ orders, fmt, link }: { orders: Order[]; fmt: Fmt; link: (tab: ListTab) => string }) {
  const top = (tab: ListTab) =>
    sortRows(LISTS[tab].build(orders), DEFAULT_SORT)
      .slice(0, 5)
      .map((r): Line => {
        const v = efectividad(r);
        return { id: r.name, name: tab === 'transportadoras' ? <Carrier name={r.name} /> : r.name, value: `${fmt.n(r.pedidos)} pedidos · ${v === null ? '—' : fmt.pct(v, 0)}` };
      });
  const returned = orders.filter((o) => o.group === 'devolucion');
  const people = byCustomer(orders);
  const blocks: Array<{ tab: ListTab; title: string; listTitle: string; lines: Line[] }> = [
    { tab: 'productos', title: 'Productos', listTitle: 'Más pedidos · efectividad', lines: top('productos') },
    { tab: 'transportadoras', title: 'Transportadoras', listTitle: 'Más usadas · efectividad', lines: top('transportadoras') },
    { tab: 'ciudades', title: 'Ciudades', listTitle: 'Más pedidos · efectividad', lines: top('ciudades') },
    {
      tab: 'usuarios',
      title: 'Usuarios',
      listTitle: 'Devoluciones',
      lines: [
        { id: 'con', name: 'Usuarios con devoluciones', value: fmt.n(people.length) },
        { id: 'rep', name: 'Repiten devolución', value: fmt.n(people.filter((r) => r.devoluciones > 1).length) },
        { id: 'val', name: 'Valor devuelto', value: fmt.money(returned.reduce((t, o) => t + o.total, 0)) },
      ],
    },
  ];
  return (
    <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, max(340px, calc(50% - 6px))), 1fr))' }}>
      {blocks.map((b) => {
        const { best, worst } = bestWorst(b.tab, orders);
        const pick = (label: string, r: Row | undefined, color: string, detail: (r: Row) => string) => (
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 11.5, color: ds.textMuted }}>{label}</div>
            <div style={{ fontSize: 14, fontWeight: 800, color: r ? color : ds.textPrimary, overflowWrap: 'anywhere' }}>{r ? b.tab === 'transportadoras' ? <Carrier name={r.name} /> : r.name : '—'}</div>
            <div style={{ fontSize: 11.5, color: ds.textMuted }}>{r ? detail(r) : 'Sin datos suficientes'}</div>
          </div>
        );
        const people = b.tab === 'usuarios';
        return (
          <section key={b.tab} style={{ ...card, minWidth: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline', marginBottom: 12 }}>
              <h2 style={{ ...title, margin: 0 }}>{b.title}</h2>
              <Link to={link(b.tab)} style={{ fontSize: 12, fontWeight: 600, color: ds.brand, textDecoration: 'none', whiteSpace: 'nowrap' }}>
                Ver todo →
              </Link>
            </div>
            <div style={{ display: 'grid', gap: 12, gridTemplateColumns: '1fr 1fr', marginBottom: 14 }}>
              {pick('Mejor', best, GOOD, people ? (r) => `${fmt.n(r.entregados)} entregados · ${fmt.money(r.ventas)}` : (r) => rateText(r, fmt))}
              {pick('Peor', worst, BAD, people || b.tab === 'ciudades' ? (r) => returnsText(r, fmt) : (r) => rateText(r, fmt))}
            </div>
            <div style={{ fontSize: 11, fontWeight: 600, color: ds.textMuted, paddingBottom: 4 }}>{b.listTitle}</div>
            {b.lines.map((l) => (
              <div key={l.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '7px 0', borderTop: `1px solid ${ds.borderCard}`, fontSize: 12.5, color: ds.textPrimary, alignItems: 'center' }}>
                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{l.name}</span>
                <span style={{ whiteSpace: 'nowrap', color: ds.textSecondary }}>{l.value}</span>
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}

/** Todo lo de una ciudad: lo que se ve al hacer clic en el mapa. */
function CityDetail({ name, orders, fmt }: { name: string; orders: Order[]; fmt: Fmt }) {
  const mine = orders.filter((o) => cityOf(o)[0] === name);
  const sum = summarize(mine);
  const figures: Array<[string, string, string?]> = [
    ['Pedidos', fmt.n(sum.pedidos)],
    ['Entregados', fmt.n(sum.count.entregado), GOOD],
    ['Devoluciones', fmt.n(sum.count.devolucion), sum.count.devolucion ? BAD : undefined],
    ['Efectividad', sum.tasa === null ? '—' : fmt.pct(sum.tasa, 0)],
    ['En tránsito', fmt.n(sum.count.transito)],
    ['Pendientes', fmt.n(sum.count.pendiente)],
    ['Cancelados', fmt.n(sum.count.cancelado)],
    ['Ventas entregadas', fmt.money(sum.ventas)],
  ];
  const lists: Array<{ title: string; rows: Row[]; label: (r: Row) => ReactNode }> = [
    { title: 'Transportadoras', rows: breakdown(mine, carrierOf), label: (r) => <Carrier name={r.name} /> },
    { title: 'Productos más pedidos', rows: breakdown(mine, productsOf).slice(0, 5), label: (r) => r.name },
  ];
  return (
    <div aria-live="polite">
      <h3 style={{ margin: '0 0 10px', fontSize: 18, fontWeight: 800, color: ds.textPrimary }}>{name}</h3>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10, marginBottom: 14 }}>
        {figures.map(([label, value, color]) => (
          <div key={label} style={{ border: `1px solid ${ds.borderCard}`, borderRadius: 10, padding: '8px 10px' }}>
            <div style={{ fontSize: 11.5, color: ds.textMuted }}>{label}</div>
            <div style={{ fontSize: 15, fontWeight: 800, color: color || ds.textPrimary, whiteSpace: 'nowrap' }}>{value}</div>
          </div>
        ))}
      </div>
      {lists.map((list) => (
        <div key={list.title} style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: ds.textMuted, paddingBottom: 4 }}>{list.title}</div>
          {list.rows.map((r) => {
            const v = efectividad(r);
            return (
              <div key={r.name} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '6px 0', borderTop: `1px solid ${ds.borderCard}`, fontSize: 12.5, color: ds.textPrimary }}>
                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{list.label(r)}</span>
                <span style={{ whiteSpace: 'nowrap', color: ds.textSecondary }}>
                  {fmt.n(r.pedidos)} {r.pedidos === 1 ? 'pedido' : 'pedidos'} · {v === null ? '—' : fmt.pct(v, 0)}
                </span>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function CityMap({ rows, orders, fmt }: { rows: Row[]; orders: Order[]; fmt: Fmt }) {
  const [picked, setPicked] = useState<string | null>(null);
  // Si los filtros dejan fuera la elegida, se muestra la de más pedidos
  const selected = rows.find((r) => r.name === picked)?.name ?? sortRows(rows, DEFAULT_SORT)[0]?.name ?? null;
  const cities = rows.map((r) => {
    const v = efectividad(r);
    return {
      name: r.name,
      pedidos: r.pedidos,
      color: v === null ? '#94a3b8' : v >= 80 ? '#16a34a' : v >= 70 ? '#d97706' : '#dc2626',
      faded: fewData(r, MIN_CLOSED),
      summary: `${r.name}: ${fmt.n(r.pedidos)} pedidos, ${fmt.n(r.entregados)} entregados, ${fmt.n(r.devoluciones)} devoluciones`,
    };
  });
  // El selector sirve para las ciudades que en el mapa quedan muy juntas
  const detail = selected ? (
    <>
      <select
        value={selected}
        onChange={(e) => setPicked(e.target.value)}
        aria-label="Elegir ciudad"
        style={{ width: '100%', marginBottom: 12, border: `1px solid ${ds.borderCard}`, borderRadius: 8, padding: '7px 10px', fontSize: 13, color: ds.textPrimary, background: 'transparent' }}
      >
        {[...rows]
          .sort((x, y) => x.name.localeCompare(y.name, 'es'))
          .map((r) => (
            <option key={r.name} value={r.name}>
              {r.name}
            </option>
          ))}
      </select>
      <CityDetail name={selected} orders={orders} fmt={fmt} />
    </>
  ) : null;
  return <MapaCiudades cities={cities} selected={selected} onSelect={setPicked} detail={detail} />;
}

function Detail({ tab, orders, fmt, suffix }: { tab: ListTab; orders: Order[]; fmt: ReturnType<typeof useFmt>; suffix: string }) {
  const [sorts, setSorts] = useState<Partial<Record<ListTab, Sort>>>({});
  const [queries, setQueries] = useState<Partial<Record<ListTab, string>>>({});
  const defaultOf = (id: ListTab): Sort => (id === 'usuarios' ? { key: 'devoluciones', desc: true } : DEFAULT_SORT);
  const sort = sorts[tab] || defaultOf(tab);
  // Otro clic en la misma columna invierte el orden; los nombres empiezan por la A y las cifras por la mayor
  const onSort = (key: SortKey) =>
    setSorts((all) => {
      const cur = all[tab] || defaultOf(tab);
      return { ...all, [tab]: { key, desc: cur.key === key ? !cur.desc : key !== 'name' } };
    });

  const list = LISTS[tab];
  // Cada usuario tiene pocos pedidos: ahí el aviso de pocos datos solo sería ruido
  const min = tab === 'usuarios' ? 0 : MIN_CLOSED;
  const query = queries[tab] || '';
  const every = list.build(orders);
  const found = every.filter((r) => !query || plain(`${r.name} ${r.sub || ''}`).includes(plain(query.trim())));
  const rows = sortRows(found, sort, min);

  const tools = (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {list.search ? (
        <input
          type="search"
          value={query}
          onChange={(e) => setQueries((q) => ({ ...q, [tab]: e.target.value }))}
          placeholder={list.search}
          aria-label={list.search}
          style={{ border: `1px solid ${ds.borderCard}`, borderRadius: 8, padding: '7px 10px', fontSize: 13, color: ds.textPrimary, background: 'transparent', minWidth: 200 }}
        />
      ) : null}
      <button
        type="button"
        disabled={!rows.length}
        onClick={() => void downloadExcel(`dropi-${tab}-${suffix}.xlsx`, list.first, rows)}
        style={{ border: `1px solid ${ds.borderCard}`, borderRadius: 8, padding: '7px 12px', fontSize: 13, fontWeight: 600, color: ds.brand, background: 'transparent', cursor: rows.length ? 'pointer' : 'default' }}
      >
        Descargar Excel
      </button>
    </div>
  );
  const table = (style: CSSProperties) => (
    <Table heading={`${list.heading} (${fmt.n(rows.length)})`} first={list.first} rows={rows} fmt={fmt} sort={sort} onSort={onSort} min={min} tools={tools} style={style} label={tab === 'transportadoras' ? (r) => <Carrier name={r.name} /> : undefined} />
  );

  const side: CSSProperties = { flex: '2 1 320px' };
  const columns = (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start' }}>
      {table({ flex: '3 1 520px' })}
      {tab === 'productos' ? <Rings rows={rows} fmt={fmt} style={side} /> : null}
      {tab === 'transportadoras' ? <SideChart tab={tab} rows={every} orders={orders} fmt={fmt} style={side} /> : null}
      {tab === 'ciudades' || tab === 'usuarios' ? (
        <div style={{ ...side, display: 'grid', gap: 12, gridTemplateColumns: 'minmax(0, 1fr)', minWidth: 0 }}>
          {tab === 'ciudades' ? (
            <Top
              heading="Las 10 peores ciudades"
              note="Las que más devoluciones tienen"
              empty="Ninguna ciudad tiene devoluciones en este período."
              items={worstRows(every).map((r) => ({
                id: r.name,
                name: r.name,
                detail: `${fmt.pct(efectividad(r)!, 0)} de efectividad · ${fmt.n(r.pedidos)} ${plural(r.pedidos, 'pedido', 'pedidos')}`,
                value: `${fmt.n(r.devoluciones)} ${plural(r.devoluciones, 'devolución', 'devoluciones')}`,
                color: '#dc2626',
              }))}
            />
          ) : (
            <>
              <Top
                heading="Los 10 peores usuarios"
                note="Los que más devuelven y menos reciben"
                empty="Ningún usuario tiene devoluciones en este período."
                items={worstRows(every).map((r) => ({
                  id: r.id!,
                  name: r.name,
                  detail: `${r.sub} · recibió ${fmt.n(r.entregados)} de ${fmt.n(r.pedidos)} ${plural(r.pedidos, 'pedido', 'pedidos')}`,
                  value: `${fmt.n(r.devoluciones)} ${plural(r.devoluciones, 'devolución', 'devoluciones')}`,
                  color: '#dc2626',
                }))}
              />
              <Top
                heading="Los 10 mejores usuarios"
                note="Los que más reciben sin haber devuelto"
                empty="Todavía no hay entregas en este período."
                items={bestRows(allCustomers(orders)).map((r) => ({
                  id: r.id!,
                  name: r.name,
                  detail: `${r.sub} · ${fmt.money(r.ventas)}`,
                  value: `${fmt.n(r.entregados)} ${plural(r.entregados, 'entregado', 'entregados')}`,
                  color: '#16a34a',
                }))}
              />
            </>
          )}
          <SideChart tab={tab} rows={every} orders={orders} fmt={fmt} />
        </div>
      ) : null}
    </div>
  );

  // Misma estructura en todas: cifras clave, tabla y su gráfico al lado
  return tab === 'productos' ? (
    columns
  ) : (
    <>
      <Facts tab={tab} rows={every} orders={orders} fmt={fmt} />
      {tab === 'ciudades' ? <CityMap rows={every} orders={orders} fmt={fmt} /> : null}
      {columns}
    </>
  );
}

const isDay = (v: string | null): v is string => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v));

export default function DropiDashboard() {
  const [params, setParams] = useSearchParams();
  const tab: Tab = TABS.find((t) => t.id === params.get('tab'))?.id ?? 'resumen';
  const [range, setRange] = useState<DateRangeValue>(() => {
    const from = params.get('desde');
    const to = params.get('hasta');
    return isDay(from) && isDay(to) && from <= to ? { from, to, label: null } : presetValue('Últimos 30 días');
  });
  const [compare, setCompare] = useState<CompareMode>('previous');
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [result, setResult] = useState<{ key: string; data?: Data; error?: string } | null>(null);
  const fmt = useFmt();

  const before = compareRange(range, compare);
  // Una sola consulta trae el período y el comparado
  const since = before && before.from < range.from ? before.from : range.from;
  const key = `${since}|${range.to}`;
  useEffect(() => {
    let alive = true;
    clearApiGetCache('/api/fisico/logistica/dropi');
    void (async () => {
      try {
        const r = await apiFetch(`/api/fisico/logistica/dropi?since=${since}&until=${range.to}`);
        const j = (await r.json().catch(() => ({}))) as Data & { error?: string };
        if (!r.ok) throw new Error(j.error || 'No se pudo leer Dropi');
        if (alive) setResult({ key, data: j });
      } catch (e) {
        if (alive) setResult({ key, error: (e as Error).message });
      }
    })();
    return () => {
      alive = false;
    };
  }, [since, range.to, key]);

  const data = result?.key === key ? result.data : undefined;
  const error = result?.key === key ? result.error : undefined;

  const match = (o: Order) =>
    (!filters.estado || o.group === filters.estado) &&
    (!filters.producto || productsOf(o).includes(filters.producto)) &&
    (!filters.transportadora || carrierOf(o)[0] === filters.transportadora) &&
    (!filters.ciudad || cityOf(o)[0] === filters.ciudad);
  const within = (o: Order, r: { from: string; to: string }) => o.day >= r.from && o.day <= r.to;

  const inRange = (data?.orders || []).filter((o) => within(o, range));
  const orders = inRange.filter(match);
  const now = summarize(orders);
  const prev = data && before ? summarize(data.orders.filter((o) => within(o, before) && match(o))) : undefined;

  const filterDefs: FilterDef[] = [
    { id: 'estado', label: 'Estado', options: GROUPS.map((g) => ({ value: g.id, label: g.label })) },
    { id: 'producto', label: 'Producto', options: options(breakdown(inRange, productsOf)) },
    { id: 'transportadora', label: 'Transportadora', options: options(breakdown(inRange, carrierOf)) },
    { id: 'ciudad', label: 'Ciudad', options: options(breakdown(inRange, cityOf)) },
  ];
  const tabLink = (id: Tab) => `?${new URLSearchParams({ tab: id, desde: range.from, hasta: range.to })}`;
  const changeRange = (next: DateRangeValue) => {
    setRange(next);
    setParams({ tab, desde: next.from, hasta: next.to }, { replace: true });
  };
  const share = (n: number) => (now.pedidos ? `${fmt.pct((n / now.pedidos) * 100, 0)} de los pedidos` : undefined);

  return (
    <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 14 }}>
        <Link
          to="/logistica/tablero"
          aria-label="Volver al tablero de logística"
          style={{ ...card, padding: '7px 12px', borderRadius: 8, textDecoration: 'none', color: ds.textPrimary }}
        >
          ←
        </Link>
        <DateRangePicker value={range} onChange={changeRange} align="left" />
        <ComparePicker range={range} value={compare} onChange={setCompare} />
        <div style={{ marginLeft: 'auto' }}>
          <FilterMenu filters={filterDefs} value={filters} onChange={setFilters} />
        </div>
      </div>

      <nav aria-label="Vistas del reporte" style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        {TABS.map((t) => (
          <Link
            key={t.id}
            to={tabLink(t.id)}
            className="kv-hover-card"
            aria-current={tab === t.id ? 'page' : undefined}
            style={{
              ...card,
              padding: '9px 16px',
              borderRadius: 10,
              fontSize: 13.5,
              fontWeight: 600,
              textDecoration: 'none',
              whiteSpace: 'nowrap',
              ...(tab === t.id ? { background: ds.brand, border: `1px solid ${ds.brand}`, color: '#fff' } : { color: ds.textSecondary }),
            }}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {error ? <Notice tone="bad">{error}</Notice> : null}
      {data?.last_error ? <Notice tone="bad">Dropi: {data.last_error}</Notice> : null}
      {!data && !error ? <p style={{ color: ds.textSecondary, fontSize: 14 }}>Cargando pedidos…</p> : null}

      {data ? (
        <>
          {tab === 'resumen' ? (
            <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))' }}>
              <Stat label="Pedidos" value={fmt.n(now.pedidos)} to={tabLink('ciudades')} hint="Ciudades" delta={<Delta cur={now.pedidos} prev={prev?.pedidos} show={fmt.n} />} />
              <Stat label="Entregados" value={fmt.n(now.count.entregado)} to={tabLink('productos')} hint="Productos" delta={<Delta cur={now.count.entregado} prev={prev?.count.entregado} show={fmt.n} />} />
              <Stat label="Tasa de entrega" value={now.tasa === null ? '—' : fmt.pct(now.tasa, 0)} to={tabLink('transportadoras')} hint="Transportadoras" delta={<Delta cur={now.tasa} prev={prev ? prev.tasa : undefined} show={(n) => fmt.pct(n, 0)} />} />
              <Stat label="Devoluciones" value={fmt.n(now.count.devolucion)} to={tabLink('usuarios')} hint="Usuarios" delta={<Delta cur={now.count.devolucion} prev={prev?.count.devolucion} show={fmt.n} inverse />} />
              <Stat label="En tránsito" value={fmt.n(now.count.transito)} delta={<Delta cur={now.count.transito} prev={prev?.count.transito} show={fmt.n} />} />
              <Stat label="Cancelados" value={fmt.n(now.count.cancelado)} delta={<Delta cur={now.count.cancelado} prev={prev?.count.cancelado} show={fmt.n} inverse />} />
              <Stat label="Total vendido" value={fmt.money(now.vendido)} note="Sin cancelados" delta={<Delta cur={now.vendido} prev={prev?.vendido} show={fmt.money} />} />
              <Stat label="Ventas entregadas" value={fmt.money(now.ventas)} to={tabLink('productos')} hint="Productos" delta={<Delta cur={now.ventas} prev={prev?.ventas} show={fmt.money} />} />
            </div>
          ) : null}

          {now.pedidos === 0 ? (
            <Notice tone="info">No hay pedidos de Dropi con estos filtros.</Notice>
          ) : tab === 'resumen' ? (
            <>
              <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(min(340px, 100%), 1fr))' }}>
                <Daily orders={orders} from={range.from} to={range.to} fmtN={fmt.n} />
                <section style={card}>
                  <h2 style={title}>Estado de los pedidos</h2>
                  {GROUPS.map((g) => (
                    <div key={g.id} title={share(now.count[g.id])} style={{ display: 'grid', gridTemplateColumns: '110px minmax(0, 1fr) 52px 44px', gap: 10, alignItems: 'center', padding: '6px 0' }}>
                      <span style={{ fontSize: 12.5, color: ds.textPrimary }}>{g.label}</span>
                      <span style={{ height: 14, background: ds.bgSubtle, borderRadius: 4 }}>
                        <span style={{ display: 'block', height: '100%', width: `${(now.count[g.id] / now.pedidos) * 100}%`, background: g.color, borderRadius: '0 4px 4px 0' }} />
                      </span>
                      <span style={{ textAlign: 'right', fontSize: 13, fontWeight: 700, color: ds.textPrimary }}>{fmt.n(now.count[g.id])}</span>
                      <span style={{ textAlign: 'right', fontSize: 11.5, color: ds.textMuted }}>{fmt.pct((now.count[g.id] / now.pedidos) * 100, 0)}</span>
                    </div>
                  ))}
                </section>
              </div>
              <Overview orders={orders} fmt={fmt} link={tabLink} />
            </>
          ) : (
            <Detail tab={tab} orders={orders} fmt={fmt} suffix={`${range.from}-a-${range.to}`} />
          )}
        </>
      ) : null}
    </div>
  );
}
