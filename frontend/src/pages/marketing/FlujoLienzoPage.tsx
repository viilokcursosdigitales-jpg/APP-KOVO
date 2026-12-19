/**
 * Lienzo de un flujo: tarjetas que se arrastran y se conectan con flechas, de la idea al entregable.
 * Cada tarjeta tiene nombre, quién la hace (tú, un agente, automático o entregable) y sus tareas.
 * Una flecha A → B significa «B empieza cuando A termine». No se permiten vueltas.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { IconArrowLeft, IconMinus, IconPlus, IconTrash, IconX } from '@tabler/icons-react';
import { Page } from '../../control/ui';
import { ds } from '../../design-system/ds';
import { sendJson } from '../../fisico/data';
import { Notice } from '../../fisico/ui';
import { input } from '../../marketing/shared';
import { useCanEdit } from '../../marketing/useCanEdit';
import { AGENTES_API, alcanza, autoPosicion, MAX_PASOS, NODO_H, NODO_W, TIPOS_PASO, idNuevo, type Datos, type Paso, type TipoPaso } from '../../marketing/agentes';
import { useAgentesDatos } from '../../marketing/useAgentesDatos';
import { Pedido } from './agentesUi';
import { apagadosDe, h2, look, muted, primary, soft, TIPO_LOOK, type Plan } from './agentesEstilos';
import { RUTA_AGENTICO } from './AgenticoShell';

const ZOOM_MIN = 0.2;
const ZOOM_MAX = 2;
type Arrastre = { id: string; dx: number; dy: number };
type Conexion = { desde: string; x: number; y: number };

const ancla = (p: Paso, abajo: boolean) => ({ x: (p.x ?? 0) + NODO_W / 2, y: (p.y ?? 0) + (abajo ? NODO_H : 0) });

export default function FlujoLienzoPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const canEdit = useCanEdit();
  const { d, setD, error, setError } = useAgentesDatos();
  const lienzo = useRef<HTMLDivElement>(null);
  const [borrador, setBorrador] = useState<{ clave: string; nombre: string; carpeta: string; pasos: Paso[] } | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [arrastre, setArrastre] = useState<Arrastre | null>(null);
  const [conexion, setConexion] = useState<Conexion | null>(null);
  const [vista, setVista] = useState({ x: 0, y: 0, z: 1 });
  const mano = useRef<{ sx: number; sy: number; vx: number; vy: number; movido: boolean } | null>(null);
  const [paneando, setPaneando] = useState(false);
  const listo = !!borrador;

  // La rueda del ratón acerca y aleja alrededor del cursor, como en Miro (hay que registrarla sin «passive» para frenar el scroll de la página).
  useEffect(() => {
    const el = lienzo.current;
    if (!el) return;
    const alRodar = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const mx = e.clientX - r.left;
      const my = e.clientY - r.top;
      setVista((v) => {
        const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v.z * Math.exp(-e.deltaY * 0.0015)));
        const wx = (mx - v.x) / v.z;
        const wy = (my - v.y) / v.z;
        return { z, x: mx - wx * z, y: my - wy * z };
      });
    };
    el.addEventListener('wheel', alRodar, { passive: false });
    return () => el.removeEventListener('wheel', alRodar);
  }, [listo]);
  const [guardando, setGuardando] = useState(false);
  const [lanzando, setLanzando] = useState<Plan | null>(null);

  const nuevo = id === 'nuevo';
  const existente = d && !nuevo ? d.flujos.find((f) => String(f.id) === id) : undefined;

  // Prepara el borrador una sola vez, cuando llegan los datos.
  const clave = nuevo ? `nuevo:${params.get('carpeta') || ''}:${params.get('receta') || ''}` : `flujo:${id}`;
  if (d && (!borrador || borrador.clave !== clave)) {
    if (nuevo) {
      const receta = d.recetas.find((r) => r.id === params.get('receta'));
      setBorrador({ clave, nombre: receta ? receta.nombre : '', carpeta: params.get('carpeta') || receta?.carpeta || d.carpetas[0].id, pasos: receta ? autoPosicion(receta.pasos.map((p) => ({ ...p, tareas: [...p.tareas], despues: [...p.despues] }))) : [] });
    } else if (existente) {
      setBorrador({ clave, nombre: existente.nombre, carpeta: existente.carpeta, pasos: autoPosicion(existente.pasos.map((p) => ({ ...p, tareas: [...p.tareas], despues: [...p.despues] }))) });
    }
  }

  const pasos = useMemo(() => borrador?.pasos ?? [], [borrador]);
  const poner = (fn: (p: Paso[]) => Paso[]) => setBorrador((b) => (b ? { ...b, pasos: fn(b.pasos) } : b));
  const cambiar = (pid: string, parte: Partial<Paso>) => poner((ps) => ps.map((p) => (p.id === pid ? { ...p, ...parte } : p)));
  const actual = pasos.find((p) => p.id === sel);
  const ancho = Math.max(640, ...pasos.map((p) => (p.x ?? 0) + NODO_W + 40));
  const alto = Math.max(360, ...pasos.map((p) => (p.y ?? 0) + NODO_H + 60));

  const puntoEnLienzo = (e: { clientX: number; clientY: number }) => {
    const r = lienzo.current?.getBoundingClientRect();
    return { x: (e.clientX - (r?.left ?? 0) - vista.x) / vista.z, y: (e.clientY - (r?.top ?? 0) - vista.y) / vista.z };
  };

  const acercar = (factor: number) => {
    const r = lienzo.current?.getBoundingClientRect();
    const mx = (r?.width ?? 0) / 2;
    const my = (r?.height ?? 0) / 2;
    setVista((v) => {
      const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v.z * factor));
      const wx = (mx - v.x) / v.z;
      const wy = (my - v.y) / v.z;
      return { z, x: mx - wx * z, y: my - wy * z };
    });
  };
  const ajustar = () => {
    const r = lienzo.current?.getBoundingClientRect();
    if (!r) return;
    const z = Math.min(1, (r.width - 40) / ancho, (r.height - 40) / alto);
    setVista({ z, x: Math.max(20, (r.width - ancho * z) / 2), y: 20 });
  };
  const empezarMano = (e: ReactPointerEvent) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-ctrl]') || t.closest('[role=button]')) return;
    if (t.closest('[data-tarjeta]') && e.button !== 1) return;
    if (e.button !== 0 && e.button !== 1) return;
    if (e.button === 1) e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    mano.current = { sx: e.clientX, sy: e.clientY, vx: vista.x, vy: vista.y, movido: false };
    setPaneando(true);
  };
  const moverMano = (e: ReactPointerEvent) => {
    const m = mano.current;
    if (!m) return;
    const dx = e.clientX - m.sx;
    const dy = e.clientY - m.sy;
    if (Math.abs(dx) + Math.abs(dy) > 3) m.movido = true;
    setVista((v) => ({ ...v, x: m.vx + dx, y: m.vy + dy }));
  };

  const NOMBRES: Record<TipoPaso, string> = { agente: 'Tarea de un agente', tu: 'Algo que haces tú', auto: 'Paso automático', entregable: 'Entregable' };
  /** Crea una tarjeta en el punto dado o, si no hay, en el centro de lo que se está viendo. */
  const agregar = (tipo: TipoPaso, en?: { x: number; y: number }) => {
    if (pasos.length >= MAX_PASOS) return setError(`Un flujo admite hasta ${MAX_PASOS} tarjetas.`);
    const r = lienzo.current?.getBoundingClientRect();
    let x = en ? en.x - NODO_W / 2 : ((r?.width ?? 600) / 2 - vista.x) / vista.z - NODO_W / 2;
    let y = en ? en.y - NODO_H / 2 : ((r?.height ?? 400) / 2 - vista.y) / vista.z - NODO_H / 2;
    while (pasos.some((p) => Math.abs((p.x ?? 0) - x) < 20 && Math.abs((p.y ?? 0) - y) < 20)) {
      x += 28;
      y += 28;
    }
    const nid = idNuevo(pasos);
    const slug = d?.agentes[0]?.slug;
    poner((ps) => [...ps, { id: nid, tipo, ...(tipo === 'agente' && slug ? { slug } : {}), texto: NOMBRES[tipo], tareas: [], despues: [], x: Math.round(x), y: Math.round(y) }]);
    setSel(nid);
    setError('');
  };

  const quitar = (pid: string) => {
    poner((ps) => ps.filter((p) => p.id !== pid).map((p) => ({ ...p, despues: p.despues.filter((x) => x !== pid) })));
    setSel(null);
  };

  const empezarArrastre = (e: ReactPointerEvent, p: Paso) => {
    if (e.button !== 0) return;
    if (!canEdit) return setSel(p.id);
    const pt = puntoEnLienzo(e);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setArrastre({ id: p.id, dx: pt.x - (p.x ?? 0), dy: pt.y - (p.y ?? 0) });
    setSel(p.id);
  };
  const moverArrastre = (e: ReactPointerEvent) => {
    if (!arrastre) return;
    const pt = puntoEnLienzo(e);
    cambiar(arrastre.id, { x: Math.max(-4000, Math.min(4000, Math.round(pt.x - arrastre.dx))), y: Math.max(-4000, Math.min(4000, Math.round(pt.y - arrastre.dy))) });
  };

  const soltarConexion = (e: ReactPointerEvent) => {
    if (!conexion) return;
    const objetivo = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-tarjeta]')?.getAttribute('data-tarjeta');
    const desde = conexion.desde;
    setConexion(null);
    if (!objetivo || objetivo === desde) return;
    if (pasos.find((p) => p.id === objetivo)?.despues.includes(desde)) return;
    if (alcanza(pasos, objetivo, desde)) return setError('Esa flecha haría una vuelta: un paso acabaría esperándose a sí mismo.');
    setError('');
    cambiar(objetivo, { despues: [...(pasos.find((p) => p.id === objetivo)?.despues || []), desde] });
  };

  const guardar = async (): Promise<number | null> => {
    if (!borrador) return null;
    setGuardando(true);
    setError('');
    try {
      const cuerpo = { nombre: borrador.nombre, carpeta: borrador.carpeta, pasos: borrador.pasos };
      const r = await sendJson<Datos>(existente ? `${AGENTES_API}/flujos/${existente.id}` : `${AGENTES_API}/flujos`, existente ? 'PUT' : 'POST', cuerpo);
      setD(r);
      const guardado = existente ? existente.id : r.flujos.find((f) => f.nombre === borrador.nombre.trim() && f.carpeta === borrador.carpeta)?.id ?? null;
      setGuardando(false);
      return guardado;
    } catch (e) {
      setError((e as Error).message);
      setGuardando(false);
      return null;
    }
  };

  const volver = () => navigate(`${RUTA_AGENTICO}?carpeta=${borrador?.carpeta || ''}`);

  if (!d || !borrador) {
    return (
      <Page>
        {error ? <Notice tone="bad">{error}</Notice> : <p style={muted}>{d && !nuevo ? 'No encontré ese flujo.' : 'Cargando…'}</p>}
        {d && !nuevo ? <button type="button" style={soft} onClick={() => navigate(RUTA_AGENTICO)}>Volver al Inicio</button> : null}
      </Page>
    );
  }
  const quienEs = (p: Paso) => (p.tipo === 'agente' ? d.agentes.find((a) => a.slug === p.slug)?.nombre || 'Agente' : TIPO_LOOK[p.tipo].nombre);
  const apagados = apagadosDe(d, pasos);

  return (
    <Page>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <button type="button" style={soft} onClick={volver}>
          <IconArrowLeft size={15} aria-hidden /> Volver
        </button>
        <input aria-label="Nombre del flujo" disabled={!canEdit} style={{ ...input, flex: '1 1 260px', height: 38, fontSize: 15, fontWeight: 700 }} value={borrador.nombre} placeholder="Nombre del flujo" onChange={(e) => setBorrador({ ...borrador, nombre: e.target.value })} />
        <select aria-label="Carpeta" disabled={!canEdit} style={{ ...input, flex: '0 1 230px', height: 38 }} value={borrador.carpeta} onChange={(e) => setBorrador({ ...borrador, carpeta: e.target.value })}>
          {d.carpetas.map((c) => (
            <option key={c.id} value={c.id}>{c.nombre}</option>
          ))}
        </select>
        {canEdit ? (
          <>
            <button type="button" style={soft} disabled={guardando} onClick={() => void guardar().then((g) => g && nuevo && navigate(`${RUTA_AGENTICO}/flujo/${g}`, { replace: true }))}>Guardar</button>
            <button
              type="button"
              style={primary}
              disabled={guardando}
              onClick={() =>
                void guardar().then((g) => {
                  if (g) setLanzando({ clave: `flujo:${g}`, nombre: borrador.nombre.trim(), descripcion: '', pasos: borrador.pasos });
                })
              }
            >
              Ejecutar flujo
            </button>
            {existente ? (
              <button
                type="button"
                style={soft}
                disabled={guardando}
                onClick={() => {
                  if (!window.confirm(`¿Borrar el flujo «${existente.nombre}»? Las tareas que ya lanzaste se quedan en Ejecución.`)) return;
                  void sendJson<Datos>(`${AGENTES_API}/flujos/${existente.id}`, 'DELETE')
                    .then((r) => {
                      setD(r);
                      navigate(`${RUTA_AGENTICO}?carpeta=${borrador.carpeta}`);
                    })
                    .catch((e: Error) => setError(e.message));
                }}
              >
                Borrar flujo
              </button>
            ) : null}
          </>
        ) : null}
      </div>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {apagados.length ? <Notice tone="warn">Para lanzarlo, activa primero: {apagados.join(', ')}.</Notice> : null}

      <div className="kv-lienzo-grid" style={{ display: 'grid', gridTemplateColumns: canEdit ? '150px minmax(0,1fr) 290px' : 'minmax(0,1fr) 290px', gap: 12, alignItems: 'start' }}>
        <style>{'@media (max-width:1000px){.kv-lienzo-grid{grid-template-columns:minmax(0,1fr)!important}}'}</style>
        {canEdit ? (
          <div style={{ display: 'grid', gap: 8, alignContent: 'start' }}>
            <b style={{ fontSize: 12.5, color: ds.textSecondary }}>Añadir tarjeta</b>
            {TIPOS_PASO.map((t) => {
              const L = TIPO_LOOK[t.id];
              return (
                <button key={t.id} type="button" onClick={() => agregar(t.id)} style={{ display: 'flex', alignItems: 'center', gap: 8, border: `1px solid ${ds.borderCard}`, borderLeft: `4px solid ${L.color}`, background: ds.bgCard, borderRadius: 10, padding: '9px 10px', cursor: 'pointer', fontSize: 12.5, fontWeight: 600, color: ds.textPrimary, textAlign: 'left' }}>
                  <L.Icon size={16} style={{ color: L.color }} aria-hidden />
                  {L.nombre}
                </button>
              );
            })}
            <p style={{ ...muted, fontSize: 11.5 }}>Arrastra una tarjeta para moverla. Para conectar, arrastra el punto de abajo hasta otra tarjeta. Doble clic en el fondo: nueva tarjeta. Rueda del ratón: acercar o alejar. Rueda hundida o fondo: mover.</p>
          </div>
        ) : null}

        <div
          ref={lienzo}
          style={{ position: 'relative', overflow: 'hidden', height: 'min(70vh, 640px)', minHeight: 380, border: `1px solid ${ds.borderCard}`, borderRadius: 16, touchAction: 'none', cursor: paneando ? 'grabbing' : 'grab', background: ds.bgCard, backgroundImage: `radial-gradient(${ds.borderCard} 1px, transparent 1px)`, backgroundSize: `${18 * vista.z}px ${18 * vista.z}px`, backgroundPosition: `${vista.x}px ${vista.y}px` }}
          onPointerDown={empezarMano}
          onPointerMove={(e) => { moverMano(e); if (conexion) setConexion({ ...conexion, ...puntoEnLienzo(e) }); }}
          onPointerUp={(e) => { soltarConexion(e); if (mano.current) { window.setTimeout(() => { mano.current = null; }, 0); setPaneando(false); } }}
          onClick={() => { if (!mano.current?.movido) setSel(null); }}
          onDoubleClick={(e) => { if (canEdit && !(e.target as HTMLElement).closest('[data-tarjeta],[data-ctrl]')) agregar('agente', puntoEnLienzo(e)); }}
        >
          {canEdit ? (
            <div data-ctrl style={{ position: 'absolute', left: 12, top: 12, zIndex: 5, display: 'flex', flexWrap: 'wrap', gap: 6, maxWidth: 'calc(100% - 24px)' }} onClick={(e) => e.stopPropagation()}>
              {TIPOS_PASO.map((t) => {
                const L = TIPO_LOOK[t.id];
                return (
                  <button key={t.id} type="button" onClick={() => agregar(t.id)} style={{ ...soft, padding: '6px 10px', borderLeft: `4px solid ${L.color}`, fontSize: 12.5, boxShadow: '0 2px 8px rgba(8,17,52,.1)' }}>
                    <IconPlus size={13} aria-hidden /> {L.nombre}
                  </button>
                );
              })}
            </div>
          ) : null}
          <div data-ctrl style={{ position: 'absolute', right: 12, bottom: 12, zIndex: 5, display: 'flex', alignItems: 'center', gap: 2, background: '#fff', border: `1px solid ${ds.borderCard}`, borderRadius: 10, padding: 3, boxShadow: '0 2px 8px rgba(8,17,52,.12)' }} onClick={(e) => e.stopPropagation()}>
            <button type="button" aria-label="Alejar" onClick={() => acercar(1 / 1.25)} style={{ ...soft, border: 0, padding: '5px 9px' }}><IconMinus size={15} aria-hidden /></button>
            <button type="button" aria-label="Ajustar a la pantalla" title="Ajustar a la pantalla" onClick={ajustar} style={{ ...soft, border: 0, padding: '5px 4px', minWidth: 46, justifyContent: 'center', fontWeight: 700 }}>{Math.round(vista.z * 100)} %</button>
            <button type="button" aria-label="Acercar" onClick={() => acercar(1.25)} style={{ ...soft, border: 0, padding: '5px 9px' }}><IconPlus size={15} aria-hidden /></button>
          </div>
          <div style={{ position: 'absolute', left: 0, top: 0, width: ancho, height: alto, transform: `translate(${vista.x}px, ${vista.y}px) scale(${vista.z})`, transformOrigin: '0 0' }}>
            <svg width={ancho} height={alto} style={{ position: 'absolute', inset: 0, overflow: 'visible' }} aria-hidden>
              <defs>
                <marker id="punta" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
                  <path d="M0,0 L8,4 L0,8 z" fill="#8a94b3" />
                </marker>
              </defs>
              {pasos.flatMap((p) =>
                p.despues.map((a) => {
                  const o = pasos.find((x) => x.id === a);
                  if (!o) return null;
                  const s = ancla(o, true);
                  const t = ancla(p, false);
                  const m = Math.max(30, Math.abs(t.y - s.y) / 2);
                  return (
                    <g key={`${a}-${p.id}`}>
                      <path d={`M${s.x},${s.y} C${s.x},${s.y + m} ${t.x},${t.y - m} ${t.x},${t.y}`} fill="none" stroke="#8a94b3" strokeWidth={2} markerEnd="url(#punta)" />
                      {canEdit ? (
                        <path d={`M${s.x},${s.y} C${s.x},${s.y + m} ${t.x},${t.y - m} ${t.x},${t.y}`} fill="none" stroke="transparent" strokeWidth={14} data-ctrl="" style={{ cursor: 'pointer', pointerEvents: 'stroke' }} onClick={(e) => { e.stopPropagation(); cambiar(p.id, { despues: p.despues.filter((x) => x !== a) }); }}>
                          <title>Quitar esta flecha</title>
                        </path>
                      ) : null}
                    </g>
                  );
                }),
              )}
              {conexion ? (() => {
                const o = pasos.find((x) => x.id === conexion.desde);
                if (!o) return null;
                const s = ancla(o, true);
                return <path d={`M${s.x},${s.y} L${conexion.x},${conexion.y}`} stroke="#1d5bd8" strokeWidth={2} strokeDasharray="5 4" fill="none" />;
              })() : null}
            </svg>
            {pasos.map((p) => {
              const L = TIPO_LOOK[p.tipo];
              const Ic = p.tipo === 'agente' ? look(p.slug || '').Icon : L.Icon;
              const color = p.tipo === 'agente' ? look(p.slug || '').color : L.color;
              return (
                <div
                  key={p.id}
                  data-tarjeta={p.id}
                  onClick={(e) => { e.stopPropagation(); setSel(p.id); }}
                  style={{ position: 'absolute', left: p.x ?? 0, top: p.y ?? 0, width: NODO_W, minHeight: NODO_H, boxSizing: 'border-box', background: '#fff', borderRadius: 14, border: `${sel === p.id ? 2 : 1}px solid ${sel === p.id ? '#1d5bd8' : ds.borderCard}`, boxShadow: '0 2px 8px rgba(8,17,52,.08)', overflow: 'visible' }}
                >
                  <div onPointerDown={(e) => empezarArrastre(e, p)} onPointerMove={moverArrastre} onPointerUp={() => setArrastre(null)} style={{ cursor: canEdit ? 'grab' : 'pointer', touchAction: 'none', padding: '9px 10px 8px', display: 'grid', gap: 5 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 24, height: 24, borderRadius: 8, background: L.fondo, color, display: 'grid', placeItems: 'center', flex: 'none' }}>
                        <Ic size={15} aria-hidden />
                      </span>
                      <span style={{ fontSize: 11, fontWeight: 700, color }}>{quienEs(p)}</span>
                    </div>
                    <b style={{ fontSize: 12.5, color: ds.textPrimary, lineHeight: 1.25, overflowWrap: 'anywhere' }}>{p.texto || 'Sin nombre'}</b>
                    <span style={{ fontSize: 11, color: ds.textMuted }}>{p.tareas.length ? `${p.tareas.length} ${p.tareas.length === 1 ? 'tarea' : 'tareas'}` : 'Sin tareas'}</span>
                  </div>
                  {canEdit ? (
                    <span
                      role="button"
                      aria-label={`Conectar la tarjeta ${p.texto || p.id} con otra`}
                      onPointerDown={(e) => { e.stopPropagation(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); setConexion({ desde: p.id, ...puntoEnLienzo(e) }); }}
                      style={{ position: 'absolute', left: NODO_W / 2 - 8, bottom: -8, width: 16, height: 16, borderRadius: '50%', background: '#1d5bd8', border: '2px solid #fff', cursor: 'crosshair', touchAction: 'none' }}
                    />
                  ) : null}
                </div>
              );
            })}
            {!pasos.length ? <p style={{ ...muted, position: 'absolute', left: 24, top: 24 }}>El lienzo está vacío. Añade una tarjeta desde la izquierda y conéctalas de arriba hacia abajo, de la idea al entregable.</p> : null}
          </div>
        </div>

        <div style={{ background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 16, padding: 14, display: 'grid', gap: 10, alignContent: 'start' }}>
          {actual ? (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <h2 style={{ ...h2, margin: 0, flex: 1 }}>Tarjeta</h2>
                {canEdit ? (
                  <button type="button" aria-label="Borrar tarjeta" style={{ ...soft, padding: '4px 8px' }} onClick={() => quitar(actual.id)}>
                    <IconTrash size={15} aria-hidden />
                  </button>
                ) : null}
              </div>
              <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 600, color: ds.textSecondary }}>
                Nombre
                <input disabled={!canEdit} style={{ ...input, height: 34 }} value={actual.texto} maxLength={140} onChange={(e) => cambiar(actual.id, { texto: e.target.value })} />
              </label>
              <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 600, color: ds.textSecondary }}>
                Quién la hace
                <select
                  disabled={!canEdit}
                  style={{ ...input, height: 34 }}
                  value={actual.tipo === 'agente' ? `a:${actual.slug}` : actual.tipo}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v.startsWith('a:')) cambiar(actual.id, { tipo: 'agente', slug: v.slice(2) });
                    else cambiar(actual.id, { tipo: v as TipoPaso, slug: undefined });
                  }}
                >
                  <option value="tu">Tú</option>
                  <option value="auto">Automático (por ahora lo marcas tú)</option>
                  <option value="entregable">Entregable (lo recibes tú)</option>
                  {d.agentes.map((a) => (
                    <option key={a.slug} value={`a:${a.slug}`}>{a.nombre}{a.activo ? '' : ' (apagado)'}</option>
                  ))}
                </select>
              </label>
              <div style={{ display: 'grid', gap: 6 }}>
                <b style={{ fontSize: 12, color: ds.textSecondary }}>Tareas de este paso</b>
                {actual.tareas.map((t, i) => (
                  <div key={i} style={{ display: 'flex', gap: 6 }}>
                    <input disabled={!canEdit} aria-label={`Tarea ${i + 1}`} style={{ ...input, height: 32, flex: 1 }} value={t} maxLength={140} onChange={(e) => cambiar(actual.id, { tareas: actual.tareas.map((x, j) => (j === i ? e.target.value : x)) })} />
                    {canEdit ? (
                      <button type="button" aria-label="Quitar tarea" style={{ ...soft, padding: '2px 7px' }} onClick={() => cambiar(actual.id, { tareas: actual.tareas.filter((_, j) => j !== i) })}>
                        <IconX size={14} aria-hidden />
                      </button>
                    ) : null}
                  </div>
                ))}
                {canEdit && actual.tareas.length < 8 ? (
                  <button type="button" style={{ ...soft, justifySelf: 'start' }} onClick={() => cambiar(actual.id, { tareas: [...actual.tareas, ''] })}>
                    <IconPlus size={14} aria-hidden /> Añadir tarea
                  </button>
                ) : null}
              </div>
              <div style={{ display: 'grid', gap: 4 }}>
                <b style={{ fontSize: 12, color: ds.textSecondary }}>Empieza cuando terminen</b>
                {actual.despues.length ? (
                  actual.despues.map((a) => (
                    <div key={a} style={{ display: 'flex', justifyContent: 'space-between', gap: 6, fontSize: 12.5, color: ds.textPrimary }}>
                      <span>{pasos.find((p) => p.id === a)?.texto || a}</span>
                      {canEdit ? (
                        <button type="button" style={{ ...soft, padding: '0 7px', fontSize: 11.5 }} onClick={() => cambiar(actual.id, { despues: actual.despues.filter((x) => x !== a) })}>Quitar</button>
                      ) : null}
                    </div>
                  ))
                ) : (
                  <span style={muted}>Es un inicio: arranca en cuanto lances el flujo.</span>
                )}
              </div>
            </>
          ) : (
            <p style={{ ...muted, margin: 0 }}>Toca una tarjeta para ponerle nombre, elegir quién la hace y escribir sus tareas.</p>
          )}
        </div>
      </div>
      {lanzando ? <Pedido d={d} inicial={lanzando} onCerrar={() => setLanzando(null)} onVer={() => navigate(`${RUTA_AGENTICO}/ejecucion`)} onPedir={async (plan) => { setD(await sendJson<Datos>(`${AGENTES_API}/flujos/${plan.clave.slice(6)}/lanzar`, 'POST', {})); }} /> : null}
    </Page>
  );
}
