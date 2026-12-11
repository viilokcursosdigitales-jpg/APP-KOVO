import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { ds } from '../../design-system/ds';
import { card } from '../../fisico/format';

/** [x, y, departamento]; x e y nulos = fuera del encuadre del mapa (San Andrés). */
type Spot = [number | null, number | null, string];
type MapData = { width: number; height: number; departments: string[]; cities: Record<string, Spot[]> };

export type MapCity = { name: string; pedidos: number; color: string; faded: boolean; summary: string };

const norm = (v: string) =>
  v.normalize('NFD').replace(/\p{Diacritic}/gu, '').toUpperCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();

/** Nombres que Dropi escribe distinto de la lista oficial de municipios. */
const ALIAS: Record<string, string> = {
  BOGOTA: 'BOGOTA D C',
  CALI: 'SANTIAGO DE CALI',
  CARTAGENA: 'CARTAGENA DE INDIAS',
  CUCUTA: 'SAN JOSE DE CUCUTA',
  TUMACO: 'SAN ANDRES DE TUMACO',
  UBATE: 'VILLA DE SAN DIEGO DE UBATE',
  BUGA: 'GUADALAJARA DE BUGA',
  PIENDAMO: 'PIENDAMO - TUNIA',
  CODAZZI: 'AGUSTIN CODAZZI',
  'EL DIFICIL': 'ARIGUANI',
  'MARIA LA BAJA B': 'MARIA LA BAJA',
};

/** Ubica una ciudad solo si hay una única posibilidad; «GRANADA (M)» usa la inicial del departamento. */
function locate(data: MapData, raw: string): { x: number; y: number; dept: string } | null {
  const m = norm(raw).match(/^(.*?)\s*(?:\(([^)]*)\))?$/);
  if (!m) return null;
  const name = ALIAS[m[1]] || m[1];
  const dept = m[2]?.trim();
  const found = (data.cities[name] || []).filter((s) => !dept || s[2].startsWith(dept));
  if (found.length !== 1 || found[0][0] === null) return null;
  return { x: found[0][0], y: found[0][1]!, dept: found[0][2] };
}

const button: CSSProperties = { width: 30, height: 30, border: `1px solid ${ds.borderCard}`, borderRadius: 8, background: ds.bgCard, color: ds.textPrimary, fontSize: 15, fontWeight: 700, cursor: 'pointer' };

export function MapaCiudades({
  cities,
  selected,
  onSelect,
  detail,
}: {
  cities: MapCity[];
  selected: string | null;
  onSelect: (name: string) => void;
  detail: ReactNode;
}) {
  const [data, setData] = useState<MapData | null>(null);
  const [view, setView] = useState({ zoom: 1, cx: 0, cy: 0 });
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null);

  useEffect(() => {
    let alive = true;
    void import('./colombiaMapa.json').then((m) => {
      if (!alive) return;
      const d = m.default as unknown as MapData;
      setData(d);
      setView({ zoom: 1, cx: d.width / 2, cy: d.height / 2 });
    });
    return () => {
      alive = false;
    };
  }, []);

  if (!data) return null;
  const placed = cities.flatMap((c) => {
    const at = locate(data, c.name);
    return at ? [{ ...c, ...at }] : [];
  });
  // Sin ciudades de Colombia (otro país) el mapa no tiene sentido
  if (!placed.length) return null;
  const missing = cities.filter((c) => !placed.some((p) => p.name === c.name));
  const max = Math.max(1, ...placed.map((c) => c.pedidos));
  const w = data.width / view.zoom;
  const h = data.height / view.zoom;
  const scale = view.zoom ** 0.7;

  const zoomBy = (factor: number) => {
    const zoom = Math.min(8, Math.max(1, view.zoom * factor));
    const target = placed.find((c) => c.name === selected);
    setView(zoom === 1 ? { zoom, cx: data.width / 2, cy: data.height / 2 } : { zoom, cx: target?.x ?? view.cx, cy: target?.y ?? view.cy });
  };
  const down = (e: ReactPointerEvent<SVGSVGElement>) => {
    drag.current = { x: e.clientX, y: e.clientY, cx: view.cx, cy: view.cy, moved: false };
  };
  const move = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d || view.zoom === 1 || e.buttons === 0) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    const k = w / e.currentTarget.clientWidth;
    setView((v) => ({ ...v, cx: d.cx - dx * k, cy: d.cy - dy * k }));
  };

  return (
    <section style={{ ...card, minWidth: 0 }}>
      <h2 style={{ margin: '0 0 4px', fontSize: 14, fontWeight: 700, color: ds.textPrimary }}>Mapa de ciudades</h2>
      <p style={{ margin: '0 0 12px', fontSize: 11.5, color: ds.textMuted }}>
        Haz clic en una ciudad. Círculo más grande: más pedidos. Efectividad: verde desde 80 %, naranja de 70 a 79 %, rojo menos de 70 %; claro, pocos datos; gris, sin envíos cerrados.
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'flex-start' }}>
        <div style={{ position: 'relative', flex: '1 1 380px', minWidth: 0, display: 'flex', justifyContent: 'center' }}>
          <svg
            viewBox={`${view.cx - w / 2} ${view.cy - h / 2} ${w} ${h}`}
            role="group"
            aria-label="Mapa de Colombia con las ciudades que tienen pedidos"
            onPointerDown={down}
            onPointerMove={move}
            style={{ width: '100%', maxWidth: 500, aspectRatio: `${data.width} / ${data.height}`, cursor: view.zoom > 1 ? 'grab' : 'default', touchAction: view.zoom > 1 ? 'none' : 'auto' }}
          >
            {data.departments.map((d) => (
              <path key={d.slice(0, 40)} d={d} fill={ds.bgSubtle} stroke="#c3cad6" strokeWidth={1 / view.zoom} />
            ))}
            {[...placed]
              .sort((a, b) => b.pedidos - a.pedidos)
              .map((c) => {
                const r = (4 + Math.sqrt(c.pedidos / max) * 15) / scale;
                const active = c.name === selected;
                return (
                  <circle
                    key={c.name}
                    cx={c.x}
                    cy={c.y}
                    r={r}
                    fill={c.color}
                    fillOpacity={c.faded ? 0.4 : 0.85}
                    stroke={active ? '#0f172a' : '#fff'}
                    strokeWidth={(active ? 3 : 1.2) / view.zoom}
                    role="button"
                    tabIndex={0}
                    aria-label={c.summary}
                    aria-pressed={active}
                    style={{ cursor: 'pointer' }}
                    onClick={() => {
                      if (!drag.current?.moved) onSelect(c.name);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelect(c.name);
                      }
                    }}
                  >
                    <title>{c.summary}</title>
                  </circle>
                );
              })}
          </svg>
          <div style={{ position: 'absolute', top: 0, right: 0, display: 'grid', gap: 6 }}>
            <button type="button" style={button} aria-label="Acercar" onClick={() => zoomBy(1.8)}>
              +
            </button>
            <button type="button" style={button} aria-label="Alejar" onClick={() => zoomBy(1 / 1.8)}>
              −
            </button>
            <button type="button" style={button} aria-label="Ver todo el país" onClick={() => setView({ zoom: 1, cx: data.width / 2, cy: data.height / 2 })}>
              ⤢
            </button>
          </div>
        </div>
        <div style={{ flex: '1 1 340px', minWidth: 0 }}>{detail}</div>
      </div>
      {missing.length ? (
        <details style={{ marginTop: 12 }}>
          <summary style={{ fontSize: 12.5, fontWeight: 600, color: ds.brand, cursor: 'pointer' }}>
            {missing.length} {missing.length === 1 ? 'ciudad sin ubicar' : 'ciudades sin ubicar'} en el mapa (nombre repetido o que no está en la lista oficial)
          </summary>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
            {missing.map((c) => (
              <button
                key={c.name}
                type="button"
                onClick={() => onSelect(c.name)}
                style={{ border: `1px solid ${c.name === selected ? ds.brand : ds.borderCard}`, borderRadius: 8, background: 'transparent', padding: '6px 10px', fontSize: 12, color: ds.textPrimary, cursor: 'pointer' }}
              >
                {c.name} · {c.pedidos}
              </button>
            ))}
          </div>
        </details>
      ) : null}
    </section>
  );
}
