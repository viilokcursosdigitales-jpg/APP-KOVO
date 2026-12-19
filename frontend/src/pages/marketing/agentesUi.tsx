/**
 * Piezas compartidas del Sistema agéntico: personajes, panel de cerebro, tablero, «Te esperan» y la ventana para lanzar trabajo.
 * Las páginas (Inicio, Agentes, Ejecución y el lienzo) las arman. Nada se activa sin cerebro completo, horario y responsable (lo valida el servidor).
 */
import { useState, type ReactNode } from 'react';
import { IconCamera, IconCheck, IconCompass, IconLock, IconPencil, IconX } from '@tabler/icons-react';
import { ds } from '../../design-system/ds';
import { Notice } from '../../fisico/ui';
import { area, input } from '../../marketing/shared';
import { AREAS, AUTONOMIAS, AYUDA_BLOQUE, BLOQUES, COLUMNAS, DIAS, niveles, porArea, porEstado, teEsperan, textoHorario, type Agente, type BloqueId, type Datos, type EstadoTarea, type Horario, type Paso, type Tarea } from '../../marketing/agentes';
import { AREA_ICON, apagadosDe, fila, h2, label, look, muted, pill, primary, quienDe, soft, TIPO_LOOK, type AccionTarea, type Plan } from './agentesEstilos';

export function Interruptor({ on, onClick, nombre }: { on: boolean; onClick: () => void; nombre: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={`Activar ${nombre}`} onClick={onClick} style={{ width: 38, height: 22, borderRadius: 11, border: 0, padding: 0, cursor: 'pointer', background: on ? '#1d5bd8' : '#c3c8d4', position: 'relative', flex: 'none' }}>
      <i style={{ position: 'absolute', top: 3, left: on ? 19 : 3, width: 16, height: 16, borderRadius: '50%', background: '#fff', transition: 'left .15s' }} />
    </button>
  );
}

type Persona = { fondo: string; piel: string; pelo: string; ropa: string; estilo: 'corto' | 'largo' | 'rizado' | 'moño' | 'barba' | 'gorro' };
const PERSONAS: Record<string, Persona> = {
  estratega: { fondo: '#dbe7fb', piel: '#e8b890', pelo: '#2b2118', ropa: '#2f6fe4', estilo: 'largo' },
  contenido: { fondo: '#e9e0f8', piel: '#c98f62', pelo: '#1b1512', ropa: '#7c4ddb', estilo: 'rizado' },
  whatsapp: { fondo: '#d9f0e3', piel: '#f1c9a5', pelo: '#7a4a21', ropa: '#1f9d55', estilo: 'moño' },
  anuncios: { fondo: '#fbebd2', piel: '#8d5a3a', pelo: '#15110e', ropa: '#e08a14', estilo: 'barba' },
  analista: { fondo: '#d6eef5', piel: '#f0c7a0', pelo: '#a8a29a', ropa: '#0696be', estilo: 'corto' },
  auditor: { fondo: '#f9dde7', piel: '#d9a47a', pelo: '#3a2a20', ropa: '#e0457b', estilo: 'gorro' },
};

/** Avatar de persona ilustrado (sin fotos de gente real). Si hay foto subida por el cliente, se muestra esa. */
export function AvatarPersona({ slug, foto, size }: { slug: string; foto: string; size: number }) {
  if (foto) return <img src={foto} alt="" width={size} height={size} style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', display: 'block' }} />;
  const p = PERSONAS[slug] || PERSONAS.estratega;
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden style={{ borderRadius: '50%', display: 'block' }}>
      <rect width="100" height="100" fill={p.fondo} />
      {p.estilo === 'largo' ? <path d="M27 48c0-20 11-30 23-30s23 10 23 30v30H27z" fill={p.pelo} /> : null}
      {p.estilo === 'rizado' ? <circle cx="50" cy="40" r="27" fill={p.pelo} /> : null}
      {p.estilo === 'moño' ? <circle cx="50" cy="15" r="8" fill={p.pelo} /> : null}
      <path d="M14 100c2-22 16-32 36-32s34 10 36 32z" fill={p.ropa} />
      <rect x="43" y="56" width="14" height="14" rx="5" fill={p.piel} />
      <ellipse cx="50" cy="42" rx="17" ry="20" fill={p.piel} />
      {p.estilo === 'corto' || p.estilo === 'barba' ? <path d="M32 40c0-14 8-21 18-21s18 7 18 21c-4-8-10-11-18-11s-14 3-18 11z" fill={p.pelo} /> : null}
      {p.estilo === 'largo' || p.estilo === 'moño' ? <path d="M32 42c2-14 9-19 18-19s16 5 18 19c-6-5-11-8-18-8s-12 3-18 8z" fill={p.pelo} /> : null}
      {p.estilo === 'rizado' ? <path d="M32 40c1-12 8-18 18-18s17 6 18 18c-5-6-10-9-18-9s-13 3-18 9z" fill={p.pelo} /> : null}
      {p.estilo === 'gorro' ? <path d="M31 36c0-12 8-19 19-19s19 7 19 19z" fill={p.ropa} /> : null}
      {p.estilo === 'barba' ? <path d="M34 48c2 14 8 18 16 18s14-4 16-18c-4 5-9 7-16 7s-12-2-16-7z" fill={p.pelo} /> : null}
      <circle cx="43" cy="43" r="1.9" fill="#2b2118" />
      <circle cx="57" cy="43" r="1.9" fill="#2b2118" />
      <path d="M44 52c3 3 9 3 12 0" stroke="#2b2118" strokeWidth="1.8" strokeLinecap="round" fill="none" />
    </svg>
  );
}

/** Reduce la foto a 256 px y la devuelve como data URL (así pesa poco y se guarda en la base). */
function fotoReducida(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return reject(new Error('Elige una imagen JPG, PNG o WebP.'));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const lado = Math.min(img.width, img.height);
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext('2d');
      if (!ctx) return reject(new Error('No pude leer la imagen.'));
      ctx.drawImage(img, (img.width - lado) / 2, (img.height - lado) / 2, lado, lado, 0, 0, 256, 256);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No pude abrir esa imagen.'));
    };
    img.src = url;
  });
}

function estadoPersonaje(a: Agente, tareas: Tarea[], pausado: boolean): { texto: string; punto: string; frase: string } {
  const mias = tareas.filter((t) => t.agente_id === a.id);
  const apr = mias.find((t) => t.estado === 'apr');
  const run = mias.find((t) => t.estado === 'run');
  const sin = mias.find((t) => t.estado === 'sin');
  if (!a.activo) {
    const faltan = a.bloques_total - a.bloques;
    return { texto: 'Apagado', punto: '#878787', frase: faltan > 0 ? `Aún no puedo empezar: me faltan ${faltan} de ${a.bloques_total} bloques de cerebro.` : 'Estoy apagado. Actívame cuando quieras.' };
  }
  if (pausado) return { texto: 'En pausa', punto: '#e08a14', frase: 'Estoy en pausa hasta que me reactives.' };
  if (apr) return { texto: 'Espera tu OK', punto: '#e08a14', frase: `Terminé «${apr.titulo}». Necesito que lo apruebes.` };
  if (run) return { texto: 'Trabajando', punto: '#1f9d55', frase: `Estoy trabajando en «${run.titulo}».` };
  if (sin) return { texto: 'Con pendiente', punto: '#2f6fe4', frase: `Tengo pendiente «${sin.titulo}».` };
  return { texto: 'Libre', punto: '#1f9d55', frase: 'Estoy listo. Pídeme algo.' };
}

export function Personaje({ a, tareas, canEdit, pausado, error, onToggle, onAutonomia, onEditar, onFoto }: { a: Agente; tareas: Tarea[]; canEdit: boolean; pausado: boolean; error: string; onToggle: () => void; onAutonomia: (v: string) => void; onEditar: () => void; onFoto: (foto: string) => void }) {
  const [errFoto, setErrFoto] = useState('');
  const { color } = look(a.slug);
  const completo = a.bloques === a.bloques_total;
  const est = estadoPersonaje(a, tareas, pausado);
  return (
    <section style={{ background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 22, boxShadow: '0 6px 22px rgba(8,17,52,.08)', overflow: 'hidden', display: 'flex', flexDirection: 'column', opacity: a.activo ? 1 : 0.88 }}>
      <div style={{ position: 'relative', height: 84, background: `linear-gradient(120deg, ${color}, #081134 130%)`, backgroundImage: `radial-gradient(rgba(255,255,255,.22) 1px, transparent 1px), linear-gradient(120deg, ${color}, #081134 130%)`, backgroundSize: '14px 14px, 100% 100%' }}>
        <span style={{ position: 'absolute', top: 12, right: 12, display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 700, color: '#fff', background: 'rgba(8,17,52,.45)', borderRadius: 999, padding: '4px 10px', backdropFilter: 'blur(4px)' }}>
          <i style={{ width: 8, height: 8, borderRadius: '50%', background: est.punto, boxShadow: '0 0 0 2px rgba(255,255,255,.5)' }} />
          {est.texto}
        </span>
      </div>
      <div style={{ display: 'grid', gap: 10, justifyItems: 'center', textAlign: 'center', padding: '0 18px 16px' }}>
        <span style={{ marginTop: -46, display: 'grid', placeItems: 'center', width: 92, height: 92, borderRadius: '50%', background: ds.bgCard, padding: 4, boxShadow: '0 6px 16px rgba(8,17,52,.22)', filter: a.activo ? 'none' : 'grayscale(.55)' }}>
          <AvatarPersona slug={a.slug} foto={a.avatar} size={84} />
        </span>
        <div>
          <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: ds.textPrimary, overflowWrap: 'anywhere' }}>{a.nombre}</h3>
          <div style={{ ...muted, color: color, fontWeight: 600 }}>{a.descripcion}</div>
        </div>
        <p style={{ ...muted, margin: 0, width: '100%', boxSizing: 'border-box', background: ds.bgSubtle, borderLeft: `3px solid ${color}`, borderRadius: 12, padding: '9px 12px', fontStyle: 'italic', textAlign: 'left' }}>{est.frase}</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 6 }}>
          {[`Cerebro ${a.bloques}/${a.bloques_total}`, textoHorario(a.horario).replace(/:00/g, ''), `Supervisa: ${a.responsable || 'sin asignar'}`].map((t, i) => (
            <span key={t} style={{ fontSize: 12, padding: '4px 11px', borderRadius: 999, background: ds.bgSubtle, border: `1px solid ${ds.borderCard}`, color: i === 0 && !completo ? '#b45309' : ds.textSecondary }}>{t}</span>
          ))}
          <span style={{ ...pill(true), display: 'inline-flex', alignItems: 'center', gap: 4 }}><IconLock size={12} aria-hidden />No inventa datos</span>
        </div>
        {errFoto ? <div style={{ fontSize: 12.5, color: ds.dangerText }}>{errFoto}</div> : null}
        {error ? <div style={{ fontSize: 12.5, color: ds.dangerText }}>{error}</div> : null}
      </div>
      <div style={{ marginTop: 'auto', borderTop: `1px solid ${ds.borderCard}`, background: ds.bgSubtle, padding: '10px 14px', display: 'grid', gap: 8 }}>
        {a.tecnico ? (
          <span style={{ ...muted, textAlign: 'center' }}>Solo nivel 1, en rama aparte</span>
        ) : (
          <select aria-label={`Autonomía de ${a.nombre}`} value={a.autonomia} disabled={!canEdit} onChange={(e) => onAutonomia(e.target.value)} style={{ ...input, height: 32, padding: '0 8px', fontSize: 12.5, width: '100%' }}>
            {AUTONOMIAS.map((x) => (
              <option key={x.id} value={x.id}>{x.label}</option>
            ))}
          </select>
        )}
        {canEdit ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Interruptor on={a.activo} onClick={onToggle} nombre={a.nombre} />
            <span style={{ fontSize: 12.5, fontWeight: 600, color: ds.textPrimary }}>{a.activo ? 'Activo' : 'Apagado'}</span>
            <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
              <label title={a.avatar ? 'Cambiar foto' : 'Subir foto'} style={{ ...soft, cursor: 'pointer', padding: '6px 9px' }}>
                <IconCamera size={15} aria-hidden />
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  aria-label={`Foto de ${a.nombre}`}
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    setErrFoto('');
                    fotoReducida(f).then(onFoto).catch((x: Error) => setErrFoto(x.message));
                  }}
                />
              </label>
              {a.avatar ? (
                <button type="button" onClick={() => onFoto('')} title="Quitar foto" aria-label={`Quitar la foto de ${a.nombre}`} style={{ ...soft, padding: '6px 9px' }}>
                  <IconX size={15} aria-hidden />
                </button>
              ) : null}
              <button type="button" style={soft} onClick={onEditar} aria-label={`Editar ${a.nombre}`}>
                <IconPencil size={15} aria-hidden />
                Editar
              </button>
            </span>
          </div>
        ) : null}
      </div>
    </section>
  );
}

export function Panel({ a, datos, onCerrar, onGuardar }: { a: Agente; datos: Datos; onCerrar: () => void; onGuardar: (cambios: Record<string, unknown>) => Promise<void> }) {
  const { color, Icon } = look(a.slug);
  const [cerebro, setCerebro] = useState<Record<BloqueId, string>>(() => Object.fromEntries(BLOQUES.map((b) => [b.id, a.cerebro[b.id] || ''])) as Record<BloqueId, string>);
  const [abierto, setAbierto] = useState<BloqueId | null>(() => BLOQUES.find((b) => !(a.cerebro[b.id] || '').trim())?.id || null);
  const [horario, setHorario] = useState<Horario>(a.horario);
  const [resp, setResp] = useState<number | ''>(a.responsable_id || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const listos = BLOQUES.filter((b) => cerebro[b.id].trim()).length;

  const guardar = async () => {
    setBusy(true);
    setError('');
    try {
      await onGuardar({ cerebro, horario, ...(resp ? { responsable_id: resp } : {}) });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  const dia = (n: number) => setHorario({ ...horario, dias: horario.dias.includes(n) ? horario.dias.filter((x) => x !== n) : [...horario.dias, n].sort() });
  const insertar = (id: BloqueId, t: string) => setCerebro({ ...cerebro, [id]: cerebro[id] ? `${cerebro[id]}\n${t}: ` : `${t}: ` });

  return (
    <div role="dialog" aria-modal="true" aria-label={a.nombre} style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(8,17,52,.45)', display: 'flex', justifyContent: 'flex-end' }}>
      <div style={{ width: 'min(500px, 100%)', background: ds.bgCard, display: 'flex', flexDirection: 'column', height: '100%' }}>
        <div style={{ padding: '18px 20px', background: `linear-gradient(135deg, ${color}, ${color}bb)`, color: '#fff', display: 'flex', alignItems: 'center', gap: 12 }}>
          <Icon size={26} aria-hidden />
          <div style={{ flex: 1 }}>
            <b style={{ fontSize: 16 }}>Cerebro de {a.nombre}</b>
            <div style={{ fontSize: 12.5, opacity: 0.9 }}>{listos} de {BLOQUES.length} bloques listos</div>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" style={{ background: 'rgba(255,255,255,.2)', border: 0, borderRadius: 9, color: '#fff', padding: 6, cursor: 'pointer', display: 'grid' }}>
            <IconX size={19} aria-hidden />
          </button>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ ...muted, background: ds.bgSubtle, borderRadius: 12, padding: '10px 12px' }}>
            <IconLock size={13} style={{ verticalAlign: -2, marginRight: 4 }} aria-hidden />
            Regla fija, no se puede quitar: {datos.regla_fija}
          </div>
          {BLOQUES.map((b, i) => {
            const ayuda = AYUDA_BLOQUE[b.id];
            const lleno = !!cerebro[b.id].trim();
            const open = abierto === b.id;
            return (
              <div key={b.id} style={{ border: `1px solid ${open ? color : ds.borderCard}`, borderRadius: 12, padding: '12px 14px' }}>
                <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                  <span style={{ width: 26, height: 26, borderRadius: '50%', display: 'grid', placeItems: 'center', fontSize: 13, fontWeight: 700, flex: 'none', background: lleno ? ds.successBg : ds.warningBg, color: lleno ? ds.successText : ds.warningText }}>
                    {lleno ? <IconCheck size={15} aria-hidden /> : i + 1}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: ds.textPrimary }}>{ayuda.nombre}</div>
                    {!open ? (
                      <div style={{ ...muted, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{lleno ? cerebro[b.id].slice(0, 140) + (cerebro[b.id].length > 140 ? '…' : '') : 'Falta llenarlo. Sin esto el agente no se puede activar.'}</div>
                    ) : (
                      <div style={muted}>{ayuda.pregunta}</div>
                    )}
                  </div>
                  {!open ? (
                    <button type="button" style={soft} onClick={() => setAbierto(b.id)}>{lleno ? 'Cambiar' : 'Llenar'}</button>
                  ) : null}
                </div>
                {open ? (
                  <div style={{ marginTop: 10, display: 'grid', gap: 8 }}>
                    {ayuda.sugerencias.length ? (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {ayuda.sugerencias.map((t) => (
                          <button key={t} type="button" onClick={() => insertar(b.id, t)} style={{ ...soft, borderRadius: 999, padding: '4px 10px', fontSize: 12 }}>+ {t}</button>
                        ))}
                      </div>
                    ) : null}
                    <textarea style={{ ...area, minHeight: 96 }} value={cerebro[b.id]} placeholder={b.ayuda} onChange={(e) => setCerebro({ ...cerebro, [b.id]: e.target.value })} />
                    <div><button type="button" style={soft} onClick={() => setAbierto(null)}>Listo</button></div>
                  </div>
                ) : null}
              </div>
            );
          })}
          <div style={{ fontSize: 14, fontWeight: 700, color: ds.textPrimary, marginTop: 6 }}>Cuándo trabaja y quién lo supervisa</div>
          <div style={label}>
            Días de trabajo
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {DIAS.map((d, i) => (
                <button key={d} type="button" aria-pressed={horario.dias.includes(i + 1)} onClick={() => dia(i + 1)} style={{ ...soft, padding: '5px 10px', ...(horario.dias.includes(i + 1) ? { background: color, borderColor: color, color: '#fff' } : {}) }}>
                  {d}
                </button>
              ))}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <label style={{ ...label, flex: 1 }}>
              Desde
              <input type="time" style={input} value={horario.desde} onChange={(e) => setHorario({ ...horario, desde: e.target.value })} />
            </label>
            <label style={{ ...label, flex: 1 }}>
              Hasta
              <input type="time" style={input} value={horario.hasta} onChange={(e) => setHorario({ ...horario, hasta: e.target.value })} />
            </label>
          </div>
          <label style={label}>
            Persona responsable
            <select style={input} value={resp} onChange={(e) => setResp(e.target.value ? Number(e.target.value) : '')}>
              <option value="">Sin asignar</option>
              {datos.responsables.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          </label>
          {a.cerebro.lecciones && a.cerebro.lecciones.length ? (
            <div style={label}>
              Lecciones aprendidas
              <ul style={{ margin: 0, paddingLeft: 18, fontWeight: 400, color: ds.textPrimary, lineHeight: 1.5 }}>
                {a.cerebro.lecciones.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {error ? <Notice tone="bad">{error}</Notice> : null}
        </div>
        <div style={{ display: 'flex', gap: 8, padding: 16, borderTop: `1px solid ${ds.borderCard}` }}>
          <button type="button" style={{ ...primary, flex: 1, justifyContent: 'center' }} disabled={busy} onClick={() => void guardar()}>
            Guardar
          </button>
          <button type="button" style={soft} disabled={busy} onClick={onCerrar}>
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
}

export function Bloque({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section style={{ background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 16, padding: '16px 18px' }}>
      <h2 style={h2}>{titulo}</h2>
      {children}
    </section>
  );
}



/** Botones de una tarea según en qué punto está. */
export function AccionesTarea({ t, d, accion }: { t: Tarea; d: Datos; accion: (t: Tarea, a: AccionTarea) => void }) {
  const esperaA = t.espera.map((id) => d.tareas.find((x) => x.id === id)).filter((x): x is Tarea => !!x && x.estado !== 'apr' && x.estado !== 'fin');
  return (
    <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
      {t.estado === 'sin' && !esperaA.length ? <button type="button" style={primary} onClick={() => accion(t, 'empezar')}>Empezar</button> : null}
      {t.estado === 'run' && t.tipo === 'agente' ? <button type="button" style={soft} onClick={() => accion(t, 'enviar')}>Pasar a aprobación</button> : null}
      {t.estado === 'run' && t.tipo !== 'agente' ? <button type="button" style={primary} onClick={() => accion(t, 'terminar')}>{t.tipo === 'tu' ? 'Responder y terminar' : t.tipo === 'entregable' ? 'Revisar y aprobar' : 'Marcar como hecho'}</button> : null}
      {t.estado === 'apr' ? (
        <>
          <button type="button" style={soft} onClick={() => accion(t, 'cambiar')}>Pedir cambios</button>
          <button type="button" style={primary} onClick={() => accion(t, 'aprobar')}>Aprobar</button>
        </>
      ) : null}
    </div>
  );
}

export function Tablero({ d, canEdit, accion, solo }: { d: Datos; canEdit: boolean; accion: (t: Tarea, a: AccionTarea) => void; solo?: EstadoTarea }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: solo ? 'repeat(auto-fill, minmax(260px, 1fr))' : 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
      {COLUMNAS.filter((c) => !solo || c.id === solo).map((c) => {
        const lista = porEstado(d.tareas, c.id);
        return (
          <div key={c.id} style={{ background: ds.bgSubtle, borderRadius: 14, padding: 10, minHeight: 120 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13, fontWeight: 700, color: ds.textPrimary, marginBottom: 8 }}>
              <span><i style={{ display: 'inline-block', width: 9, height: 9, borderRadius: '50%', background: c.color, marginRight: 6 }} />{c.titulo}</span>
              <span style={pill()}>{lista.length}</span>
            </div>
            {lista.length ? null : <div style={{ ...muted, padding: '6px 2px' }}>{c.vacio}</div>}
            {lista.map((t) => {
              const esperaA = t.espera.map((id) => d.tareas.find((x) => x.id === id)).filter((x): x is Tarea => !!x && x.estado !== 'apr' && x.estado !== 'fin');
              return (
                <div key={t.id} style={{ background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 10, padding: 10, marginBottom: 8, fontSize: 13 }}>
                  <div style={{ fontWeight: 600, color: ds.textPrimary, overflowWrap: 'anywhere' }}>{t.titulo}</div>
                  <div style={muted}>{t.tipo === 'agente' ? t.agente : <span style={{ color: TIPO_LOOK[t.tipo].color, fontWeight: 600 }}>{TIPO_LOOK[t.tipo].nombre}</span>}</div>
                  {t.detalle ? <ul style={{ ...muted, margin: '4px 0 0', paddingLeft: 16 }}>{t.detalle.split('\n').map((x) => <li key={x}>{x}</li>)}</ul> : null}
                  {c.id === 'sin' && esperaA.length ? <div style={{ ...muted, marginTop: 4 }}>Espera a: {esperaA.map((x) => x.titulo).join('; ')}</div> : null}
                  {t.nota ? <div style={{ ...muted, marginTop: 4 }}>{t.tipo === 'agente' ? 'Tu cambio' : 'Tu respuesta'}: {t.nota}</div> : null}
                  {canEdit ? <AccionesTarea t={t} d={d} accion={accion} /> : null}
                  {c.id === 'fin' ? <div style={{ ...muted, marginTop: 4 }}><IconCheck size={13} style={{ verticalAlign: -2 }} aria-hidden /> Hecho</div> : null}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

/** Lo que espera una respuesta tuya: aprobaciones y pasos que te tocan. */
export function TeEsperan({ d, accion }: { d: Datos; accion: (t: Tarea, a: AccionTarea) => void }) {
  const lista = teEsperan(d.tareas);
  if (!lista.length) return null;
  return (
    <section aria-label="Te esperan" style={{ border: `1px solid #e8c98a`, background: '#fdf6e6', borderRadius: 14, padding: '12px 14px' }}>
      <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: '.04em', color: '#8a5a0c', marginBottom: 6 }}>TE ESPERAN · {lista.length}</div>
      {lista.map((t, i) => (
        <div key={t.id} style={{ ...fila, borderTop: i ? '1px solid #efdcae' : 'none', paddingTop: i ? 10 : 0 }}>
          <div style={{ minWidth: 0, flex: '1 1 260px' }}>
            <b style={{ color: ds.textPrimary, overflowWrap: 'anywhere' }}>{t.estado === 'apr' ? 'Revisa: ' : t.tipo === 'tu' ? 'Falta algo tuyo: ' : t.tipo === 'entregable' ? 'Tu entrega está lista: ' : 'Marca cuando esté hecho: '}{t.titulo}</b>
            <div style={muted}>{t.estado === 'apr' ? `${t.agente} terminó y espera tu aprobación` : t.tipo === 'tu' ? 'Es un paso que te toca a ti' : t.tipo === 'entregable' ? 'Es lo último del flujo: revísalo y apruébalo' : 'Lo hará el sistema; por ahora lo marcas tú'}</div>
          </div>
          <AccionesTarea t={t} d={d} accion={accion} />
        </div>
      ))}
    </section>
  );
}


/** Cómo se llama quien hace un paso. */

export function DiagramaFlujo({ pasos, quien }: { pasos: Paso[]; quien: (p: Paso) => string }) {
  const filas = niveles(pasos);
  const num = (id: string) => pasos.findIndex((p) => p.id === id) + 1;
  return (
    <div role="img" aria-label="Diagrama del flujo" style={{ display: 'grid', gap: 2 }}>
      {filas.map((fila1, i) => (
        <div key={i}>
          {i ? <div aria-hidden style={{ textAlign: 'center', color: ds.textMuted, fontSize: 16, lineHeight: '18px' }}>↓</div> : null}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
            {fila1.map((p) => {
              const l = TIPO_LOOK[p.tipo];
              return (
                <div key={p.id} style={{ flex: '1 1 100px', maxWidth: 190, border: `1px ${p.tipo === 'auto' ? 'dashed' : 'solid'} ${l.color}`, background: l.fondo, borderRadius: 10, padding: '8px 10px', fontSize: 12.5 }}>
                  <div style={{ fontWeight: 700, color: ds.textPrimary, overflowWrap: 'anywhere' }}>{num(p.id)} · {p.texto}</div>
                  <div style={{ color: l.color, fontWeight: 600, marginTop: 3 }}>{quien(p)}</div>
                  {p.despues.length ? <div style={muted}>Después de {p.despues.map((x) => num(x)).join(', ')}</div> : null}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

export function ListaFlujo({ pasos, quien }: { pasos: Paso[]; quien: (p: Paso) => string }) {
  const num = (id: string) => pasos.findIndex((p) => p.id === id) + 1;
  return (
    <div>
      {pasos.map((p, i) => {
        const l = TIPO_LOOK[p.tipo];
        return (
          <div key={p.id} style={{ ...fila, flexWrap: 'nowrap', borderTop: i ? fila.borderTop : 'none' }}>
            <l.Icon size={20} style={{ color: l.color, flex: 'none' }} aria-hidden />
            <div style={{ flex: 1, minWidth: 0 }}>
              <b style={{ fontWeight: 700, color: ds.textPrimary }}>{i + 1} · {quien(p)}</b>
              <div style={muted}>{p.texto}{p.despues.length ? ` · después de ${p.despues.map((x) => num(x)).join(', ')}` : p.tipo === 'agente' || p.tipo === 'auto' ? ' · empieza de inmediato' : ''}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function VistaFlujo({ pasos, quien }: { pasos: Paso[]; quien: (p: Paso) => string }) {
  const [vista, setVista] = useState<'diagrama' | 'lista'>('diagrama');
  const b = (id: 'diagrama' | 'lista', t: string) => (
    <button type="button" aria-pressed={vista === id} onClick={() => setVista(id)} style={{ ...pill(vista === id), border: 0, cursor: 'pointer' }}>{t}</button>
  );
  return (
    <div>
      <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>{b('diagrama', 'Diagrama')}{b('lista', 'Lista')}</div>
      {vista === 'diagrama' ? <DiagramaFlujo pasos={pasos} quien={quien} /> : <ListaFlujo pasos={pasos} quien={quien} />}
    </div>
  );
}

export function Pedido({ d, inicial, onCerrar, onVer, onPedir }: { d: Datos; inicial?: Plan; onCerrar: () => void; onVer: () => void; onPedir: (plan: Plan) => Promise<void> }) {
  const [paso, setPaso] = useState(inicial ? 1 : 0);
  const [area, setArea] = useState('todas');
  const [plan, setPlan] = useState<Plan | null>(inicial || null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const quien = quienDe(d);

  const empezar = async () => {
    if (!plan) return;
    setBusy(true);
    setError('');
    try {
      await onPedir(plan);
      setPaso(2);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  const fila1 = (key: string, Ic: typeof IconCompass, titulo: string, sub: string, onClick: () => void) => (
    <button key={key} type="button" onClick={onClick} style={{ ...soft, width: '100%', justifyContent: 'flex-start', gap: 12, padding: 12, marginBottom: 8, textAlign: 'left', borderRadius: 12 }}>
      <Ic size={22} aria-hidden />
      <span><b style={{ fontWeight: 700, color: ds.textPrimary }}>{titulo}</b><br /><span style={muted}>{sub}</span></span>
    </button>
  );
  const apagados = plan ? apagadosDe(d, plan.pasos) : [];

  return (
    <div role="dialog" aria-modal="true" aria-label="Lanzar trabajo" style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(8,17,52,.45)', display: 'grid', placeItems: 'center', padding: 16 }}>
      <div style={{ width: 'min(620px, 100%)', maxHeight: '92vh', overflowY: 'auto', background: ds.bgCard, borderRadius: 18, padding: 22 }}>
        <div style={{ display: 'flex', gap: 5, marginBottom: 14 }} aria-hidden>
          {[0, 1, 2].map((i) => (
            <i key={i} style={{ flex: 1, height: 4, borderRadius: 2, background: i <= paso ? '#1d5bd8' : ds.borderCard }} />
          ))}
        </div>
        {paso === 0 ? (
          <>
            <div style={muted}>Paso 1 de 3</div>
            <h2 style={{ ...h2, fontSize: 19, margin: '2px 0 10px' }}>Pedir una tarea rápida</h2>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
              {AREAS.map((a) => (
                <button key={a.id} type="button" onClick={() => setArea(a.id)} style={{ ...pill(area === a.id), border: 0, cursor: 'pointer' }}>{a.label}</button>
              ))}
            </div>
            {porArea(d.objetivos, area).map((o) => fila1(o.id, AREA_ICON[o.area] || IconCompass, o.nombre, o.descripcion, () => { setPlan({ clave: o.id, nombre: o.nombre, descripcion: o.descripcion, pasos: o.pasos.map((p, i) => ({ id: `p${i + 1}`, tipo: 'agente' as const, slug: p.slug, texto: p.texto, tareas: [], despues: [] })) }); setPaso(1); }))}
            {!porArea(d.objetivos, area).length ? <p style={muted}>No hay tareas en esta área todavía.</p> : null}
          </>
        ) : null}
        {paso === 1 && plan ? (
          <>
            <div style={muted}>Paso 2 de 3</div>
            <h2 style={{ ...h2, fontSize: 19, margin: '2px 0 4px' }}>Esto va a hacer tu equipo</h2>
            <div style={{ ...muted, marginBottom: 8 }}>{plan.clave.startsWith('flujo:') ? 'Flujo' : 'Tarea'}: {plan.nombre}</div>
            <VistaFlujo pasos={plan.pasos} quien={quien} />
            {apagados.length ? <Notice tone="warn">Para empezar, activa primero: {apagados.join(', ')}.</Notice> : null}
            <p style={{ ...muted, margin: '10px 0' }}>
              <IconLock size={13} style={{ verticalAlign: -2, marginRight: 4 }} aria-hidden />
              Nada se publica ni se gasta sin que tú lo apruebes.
            </p>
            {error ? <Notice tone="warn">{error}</Notice> : null}
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" style={soft} disabled={busy} onClick={() => { setError(''); if (inicial) onCerrar(); else setPaso(0); }}>{inicial ? 'Cancelar' : 'Cambiar'}</button>
              <button type="button" style={primary} disabled={busy} onClick={() => void empezar()}>Empezar</button>
            </div>
          </>
        ) : null}
        {paso === 2 ? (
          <>
            <div style={muted}>Paso 3 de 3</div>
            <h2 style={{ ...h2, fontSize: 19, margin: '2px 0 10px' }}>Tu equipo ya está trabajando</h2>
            <p style={{ ...muted, margin: '0 0 14px' }}>Sigue el avance en Ejecución. Cuando algo necesite tu respuesta, aparece en «Te esperan» y queda registrado quién lo aprobó.</p>
            <button type="button" style={primary} onClick={onVer}>Ver la ejecución</button>
          </>
        ) : null}
        {paso < 2 && !(paso === 1 && inicial) ? (
          <div style={{ marginTop: 14 }}><button type="button" style={{ ...soft, border: 0, background: 'transparent' }} onClick={onCerrar}>Cancelar</button></div>
        ) : null}
      </div>
    </div>
  );
}

/** Nombres de los agentes del plan que están apagados. */
