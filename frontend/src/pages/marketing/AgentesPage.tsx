/**
 * Sistema agéntico: los agentes de la empresa, cada uno con su cerebro, horario, nivel de autonomía y una persona responsable.
 * Nada se activa sin cerebro completo, horario y responsable (lo valida el servidor). Lo que proponen pasa por aprobación.
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { IconBrandWhatsapp, IconCheck, IconChartLine, IconCompass, IconLock, IconPencil, IconPlayerPause, IconPlayerPlay, IconShieldCheck, IconSpeakerphone, IconX } from '@tabler/icons-react';
import { Page } from '../../control/ui';
import { getJson } from '../../control/api';
import { sendJson } from '../../fisico/data';
import { CreativeHeader, type HeroChip } from '../../design-system/CreativeHeader';
import { ds } from '../../design-system/ds';
import { buttonSt } from '../../fisico/format';
import { Notice } from '../../fisico/ui';
import { useCanEdit } from '../../marketing/useCanEdit';
import { area, input } from '../../marketing/shared';
import { useAuth } from '../../auth/AuthContext';
import { abiertos, AREAS, AUTONOMIAS, AYUDA_BLOQUE, BLOQUES, COLUMNAS, DIAS, porArea, porEstado, textoHorario, type Agente, type BloqueId, type Datos, type Flujo, type Horario, type Tarea } from '../../marketing/agentes';

const API = '/api/agentes';

const LOOK: Record<string, { color: string; Icon: typeof IconCompass }> = {
  estratega: { color: '#2f6fe4', Icon: IconCompass },
  contenido: { color: '#7c4ddb', Icon: IconPencil },
  whatsapp: { color: '#1f9d55', Icon: IconBrandWhatsapp },
  anuncios: { color: '#e08a14', Icon: IconSpeakerphone },
  analista: { color: '#0696be', Icon: IconChartLine },
  auditor: { color: '#e0457b', Icon: IconShieldCheck },
};
const look = (slug: string) => LOOK[slug] || { color: '#2f6fe4', Icon: IconCompass };

const soft: CSSProperties = { ...buttonSt(false), cursor: 'pointer', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 };
const primary: CSSProperties = { ...soft, background: ds.brand, borderColor: ds.brand, color: ds.textOnBrand };
const muted: CSSProperties = { fontSize: 12.5, color: ds.textSecondary, lineHeight: 1.45 };
const label: CSSProperties = { display: 'grid', gap: 6, fontSize: 12, fontWeight: 600, color: ds.textSecondary };
const h2: CSSProperties = { margin: '0 0 10px', fontSize: 15.5, fontWeight: 700, color: ds.textPrimary };
const fila: CSSProperties = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '10px 0', borderTop: `1px solid ${ds.borderCard}`, fontSize: 13, flexWrap: 'wrap' };
const pill = (ok?: boolean): CSSProperties => ({ fontSize: 11.5, fontWeight: 600, padding: '3px 9px', borderRadius: 999, background: ok ? ds.successBg : ds.bgSubtle, color: ok ? ds.successText : ds.textSecondary, whiteSpace: 'nowrap' });

const fecha = (iso: string) => new Date(iso).toLocaleString('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function Interruptor({ on, onClick, nombre }: { on: boolean; onClick: () => void; nombre: string }) {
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
function AvatarPersona({ slug, foto, size }: { slug: string; foto: string; size: number }) {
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

function Personaje({ a, tareas, canEdit, pausado, error, onToggle, onAutonomia, onEditar, onFoto }: { a: Agente; tareas: Tarea[]; canEdit: boolean; pausado: boolean; error: string; onToggle: () => void; onAutonomia: (v: string) => void; onEditar: () => void; onFoto: (foto: string) => void }) {
  const [errFoto, setErrFoto] = useState('');
  const { color } = look(a.slug);
  const completo = a.bloques === a.bloques_total;
  const est = estadoPersonaje(a, tareas, pausado);
  return (
    <section style={{ display: 'grid', gap: 8, justifyItems: 'center', textAlign: 'center', padding: '6px 4px', opacity: a.activo ? 1 : 0.72 }}>
      <span style={{ position: 'relative', display: 'grid', placeItems: 'center', width: 84, height: 84, borderRadius: '50%', boxShadow: a.activo ? `0 0 0 3px ${color}66` : 'none', filter: a.activo ? 'none' : 'grayscale(.6)' }}>
        <AvatarPersona slug={a.slug} foto={a.avatar} size={84} />
        <i style={{ position: 'absolute', right: 2, bottom: 4, width: 14, height: 14, borderRadius: '50%', background: est.punto, border: `2px solid ${ds.bgCard}` }} />
      </span>
      <div>
        <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: ds.textPrimary, overflowWrap: 'anywhere' }}>{a.nombre}</h3>
        <div style={muted}>{a.descripcion}</div>
        <div style={{ fontSize: 12.5, fontWeight: 600, color: ds.textPrimary, marginTop: 4 }}>{est.texto}</div>
      </div>
      <p style={{ ...muted, margin: 0, background: ds.bgSubtle, borderRadius: 12, padding: '8px 10px', fontStyle: 'italic' }}>{est.frase}</p>
      {canEdit ? (
        <div style={{ display: 'flex', gap: 10, fontSize: 12.5 }}>
          <label style={{ color: ds.brand, cursor: 'pointer', fontWeight: 600 }}>
            {a.avatar ? 'Cambiar foto' : 'Subir foto'}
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
            <button type="button" onClick={() => onFoto('')} style={{ background: 'none', border: 0, padding: 0, color: ds.textSecondary, cursor: 'pointer', fontSize: 12.5 }}>
              Quitar
            </button>
          ) : null}
        </div>
      ) : null}
      {errFoto ? <div style={{ fontSize: 12.5, color: ds.dangerText }}>{errFoto}</div> : null}
      {error ? <div style={{ fontSize: 12.5, color: ds.dangerText }}>{error}</div> : null}
      <div style={{ ...muted, display: 'grid', gap: 2 }}>
        <span>Cerebro: <b style={{ color: ds.textPrimary, fontWeight: 600 }}>{completo ? 'completo' : `${a.bloques} de ${a.bloques_total}`}</b></span>
        <span>Horario: <b style={{ color: ds.textPrimary, fontWeight: 600 }}>{textoHorario(a.horario)}</b></span>
        <span>Supervisa: <b style={{ color: ds.textPrimary, fontWeight: 600 }}>{a.responsable || 'Sin asignar'}</b></span>
      </div>
      {a.tecnico ? (
        <span style={pill()}>Solo nivel 1, en rama aparte</span>
      ) : (
        <select aria-label={`Autonomía de ${a.nombre}`} value={a.autonomia} disabled={!canEdit} onChange={(e) => onAutonomia(e.target.value)} style={{ ...input, height: 30, padding: '0 8px', fontSize: 12.5, maxWidth: 190 }}>
          {AUTONOMIAS.map((x) => (
            <option key={x.id} value={x.id}>{x.label}</option>
          ))}
        </select>
      )}
      <span style={pill(true)}><IconLock size={12} style={{ verticalAlign: -1, marginRight: 4 }} aria-hidden />No inventa datos</span>
      {canEdit ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Interruptor on={a.activo} onClick={onToggle} nombre={a.nombre} />
          <button type="button" style={soft} onClick={onEditar} aria-label={`Editar ${a.nombre}`}>
            <IconPencil size={15} aria-hidden />
            Editar
          </button>
        </div>
      ) : null}
    </section>
  );
}

function Panel({ a, datos, onCerrar, onGuardar }: { a: Agente; datos: Datos; onCerrar: () => void; onGuardar: (cambios: Record<string, unknown>) => Promise<void> }) {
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

function Bloque({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section style={{ background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 16, padding: '16px 18px' }}>
      <h2 style={h2}>{titulo}</h2>
      {children}
    </section>
  );
}

function Tablero({ d, canEdit, accion }: { d: Datos; canEdit: boolean; accion: (t: Tarea, a: 'empezar' | 'enviar' | 'aprobar' | 'cambiar') => void }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
      {COLUMNAS.map((c) => {
        const lista = porEstado(d.tareas, c.id);
        return (
          <div key={c.id} style={{ background: ds.bgSubtle, borderRadius: 14, padding: 10, minHeight: 120 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13, fontWeight: 700, color: ds.textPrimary, marginBottom: 8 }}>
              <span><i style={{ display: 'inline-block', width: 9, height: 9, borderRadius: '50%', background: c.color, marginRight: 6 }} />{c.titulo}</span>
              <span style={pill()}>{lista.length}</span>
            </div>
            {lista.length ? null : <div style={{ ...muted, padding: '6px 2px' }}>{c.vacio}</div>}
            {lista.map((t) => (
              <div key={t.id} style={{ background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 10, padding: 10, marginBottom: 8, fontSize: 13 }}>
                <div style={{ fontWeight: 600, color: ds.textPrimary, overflowWrap: 'anywhere' }}>{t.titulo}</div>
                <div style={muted}>{t.agente}</div>
                {t.nota ? <div style={{ ...muted, marginTop: 4 }}>Tu cambio: {t.nota}</div> : null}
                {canEdit ? (
                  <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                    {c.id === 'sin' ? <button type="button" style={primary} onClick={() => accion(t, 'empezar')}>Empezar</button> : null}
                    {c.id === 'run' ? <button type="button" style={soft} onClick={() => accion(t, 'enviar')}>Pasar a aprobación</button> : null}
                    {c.id === 'apr' ? (
                      <>
                        <button type="button" style={soft} onClick={() => accion(t, 'cambiar')}>Pedir cambios</button>
                        <button type="button" style={primary} onClick={() => accion(t, 'aprobar')}>Aprobar</button>
                      </>
                    ) : null}
                  </div>
                ) : null}
                {c.id === 'fin' ? <div style={{ ...muted, marginTop: 4 }}><IconCheck size={13} style={{ verticalAlign: -2 }} aria-hidden /> Hecho</div> : null}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

const AREA_ICON: Record<string, typeof IconCompass> = { whatsapp: IconBrandWhatsapp, contenido: IconPencil, anuncios: IconSpeakerphone, estrategia: IconCompass };
type Plan = { clave: string; nombre: string; descripcion: string; pasos: { slug: string; texto: string }[] };

function EditorFlujo({ d, inicial, onGuardar, onCancelar }: { d: Datos; inicial: Flujo | null; onGuardar: (nombre: string, pasos: { slug: string; texto: string }[]) => Promise<void>; onCancelar: () => void }) {
  const posibles = d.agentes.filter((a) => !a.tecnico);
  const [nombre, setNombre] = useState(inicial?.nombre || '');
  const [pasos, setPasos] = useState<{ slug: string; texto: string }[]>(inicial?.pasos?.length ? inicial.pasos : [{ slug: posibles[0]?.slug || 'estratega', texto: '' }]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const cambiar = (i: number, c: Partial<{ slug: string; texto: string }>) => setPasos((x) => x.map((p, j) => (j === i ? { ...p, ...c } : p)));
  const guardar = async () => {
    setBusy(true);
    setError('');
    try {
      await onGuardar(nombre, pasos);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <h2 style={{ ...h2, fontSize: 19, margin: '2px 0 0' }}>{inicial ? 'Editar flujo' : 'Crear flujo'}</h2>
      <label style={label}>
        Nombre del flujo
        <input style={input} value={nombre} maxLength={80} placeholder="Lanzamiento de una oferta" onChange={(e) => setNombre(e.target.value)} />
      </label>
      <div style={{ ...label, gap: 8 }}>
        Pasos, en orden
        {pasos.map((p, i) => (
          <div key={i} style={{ display: 'grid', gridTemplateColumns: '150px 1fr auto', gap: 6, alignItems: 'center' }}>
            <select aria-label={`Agente del paso ${i + 1}`} style={{ ...input, height: 34, fontSize: 13 }} value={p.slug} onChange={(e) => cambiar(i, { slug: e.target.value })}>
              {posibles.map((a) => (
                <option key={a.slug} value={a.slug}>{a.nombre}</option>
              ))}
            </select>
            <input aria-label={`Qué hace en el paso ${i + 1}`} style={{ ...input, height: 34, fontSize: 13 }} value={p.texto} maxLength={140} placeholder="Qué hace en este paso" onChange={(e) => cambiar(i, { texto: e.target.value })} />
            <button type="button" aria-label={`Quitar el paso ${i + 1}`} disabled={pasos.length === 1} onClick={() => setPasos((x) => x.filter((_, j) => j !== i))} style={{ ...soft, padding: '6px 8px' }}>
              <IconX size={14} aria-hidden />
            </button>
          </div>
        ))}
        {pasos.length < 8 ? (
          <button type="button" style={{ ...soft, justifySelf: 'start' }} onClick={() => setPasos((x) => [...x, { slug: posibles[0]?.slug || 'estratega', texto: '' }])}>+ Añadir paso</button>
        ) : null}
      </div>
      <p style={{ ...muted, margin: 0 }}>
        <IconLock size={13} style={{ verticalAlign: -2, marginRight: 4 }} aria-hidden />
        Cada paso pasa por tu aprobación y ningún agente inventa datos.
      </p>
      {error ? <Notice tone="warn">{error}</Notice> : null}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" style={primary} disabled={busy} onClick={() => void guardar()}>Guardar flujo</button>
        <button type="button" style={soft} disabled={busy} onClick={onCancelar}>Cancelar</button>
      </div>
    </div>
  );
}

function Pedido({ d, onCerrar, onVer, onPedir, onGuardarFlujo, onBorrarFlujo }: { d: Datos; onCerrar: () => void; onVer: () => void; onPedir: (plan: Plan) => Promise<void>; onGuardarFlujo: (id: number | null, nombre: string, pasos: { slug: string; texto: string }[]) => Promise<void>; onBorrarFlujo: (id: number) => Promise<void> }) {
  const [paso, setPaso] = useState(0);
  const [modo, setModo] = useState<'catalogo' | 'flujos'>('catalogo');
  const [area, setArea] = useState('todas');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [editando, setEditando] = useState<Flujo | 'nuevo' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const nombreDe = (slug: string) => d.agentes.find((a) => a.slug === slug);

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
  const tab = (id: 'catalogo' | 'flujos', texto: string) => (
    <button type="button" role="tab" aria-selected={modo === id} onClick={() => { setModo(id); setEditando(null); }} style={{ ...soft, borderRadius: 999, background: modo === id ? ds.brand : 'transparent', borderColor: modo === id ? ds.brand : ds.borderCard, color: modo === id ? ds.textOnBrand : ds.textPrimary }}>
      {texto}
    </button>
  );
  const fila1 = (key: string, Ic: typeof IconCompass, titulo: string, sub: string, onClick: () => void) => (
    <button key={key} type="button" onClick={onClick} style={{ ...soft, width: '100%', justifyContent: 'flex-start', gap: 12, padding: 12, marginBottom: 8, textAlign: 'left', borderRadius: 12 }}>
      <Ic size={22} aria-hidden />
      <span><b style={{ fontWeight: 700, color: ds.textPrimary }}>{titulo}</b><br /><span style={muted}>{sub}</span></span>
    </button>
  );

  return (
    <div role="dialog" aria-modal="true" aria-label="Pedir marketing" style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(8,17,52,.45)', display: 'grid', placeItems: 'center', padding: 16 }}>
      <div style={{ width: 'min(580px, 100%)', maxHeight: '92vh', overflowY: 'auto', background: ds.bgCard, borderRadius: 18, padding: 22 }}>
        <div style={{ display: 'flex', gap: 5, marginBottom: 14 }} aria-hidden>
          {[0, 1, 2].map((i) => (
            <i key={i} style={{ flex: 1, height: 4, borderRadius: 2, background: i <= paso ? '#1d5bd8' : ds.borderCard }} />
          ))}
        </div>
        {paso === 0 && editando ? (
          <EditorFlujo
            d={d}
            inicial={editando === 'nuevo' ? null : editando}
            onCancelar={() => setEditando(null)}
            onGuardar={async (nombre, pasos) => {
              await onGuardarFlujo(editando === 'nuevo' ? null : editando.id, nombre, pasos);
              setEditando(null);
            }}
          />
        ) : null}
        {paso === 0 && !editando ? (
          <>
            <div style={muted}>Paso 1 de 3</div>
            <h2 style={{ ...h2, fontSize: 19, margin: '2px 0 10px' }}>¿Qué necesitas?</h2>
            <div role="tablist" style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
              {tab('catalogo', 'Tareas listas')}
              {tab('flujos', `Mis flujos${d.flujos.length ? ` (${d.flujos.length})` : ''}`)}
            </div>
            {modo === 'catalogo' ? (
              <>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                  {AREAS.map((a) => (
                    <button key={a.id} type="button" onClick={() => setArea(a.id)} style={{ ...pill(area === a.id), border: 0, cursor: 'pointer' }}>{a.label}</button>
                  ))}
                </div>
                {porArea(d.objetivos, area).map((o) => fila1(o.id, AREA_ICON[o.area] || IconCompass, o.nombre, o.descripcion, () => { setPlan({ clave: o.id, nombre: o.nombre, descripcion: o.descripcion, pasos: o.pasos }); setPaso(1); }))}
                {!porArea(d.objetivos, area).length ? <p style={muted}>No hay tareas en esta área todavía.</p> : null}
              </>
            ) : (
              <>
                {d.flujos.map((f) => (
                  <div key={f.id} style={{ border: `1px solid ${ds.borderCard}`, borderRadius: 12, padding: 12, marginBottom: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <b style={{ color: ds.textPrimary }}>{f.nombre}</b>
                      <span style={muted}>{f.veces ? `Lanzado ${f.veces} ${f.veces === 1 ? 'vez' : 'veces'}` : 'Aún sin lanzar'}</span>
                    </div>
                    <div style={{ ...muted, margin: '6px 0 8px' }}>{f.pasos.map((p) => nombreDe(p.slug)?.nombre || p.slug).join(' → ')}</div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button type="button" style={primary} onClick={() => { setPlan({ clave: `flujo:${f.id}`, nombre: f.nombre, descripcion: '', pasos: f.pasos }); setPaso(1); }}>Lanzar flujo</button>
                      <button type="button" style={soft} onClick={() => setEditando(f)}>Editar pasos</button>
                      <button type="button" style={soft} disabled={busy} onClick={() => { setBusy(true); void onBorrarFlujo(f.id).finally(() => setBusy(false)); }}>Borrar</button>
                    </div>
                  </div>
                ))}
                {!d.flujos.length ? <p style={muted}>Aún no tienes flujos. Un flujo es una cadena de pasos que armas una vez y lanzas cuando quieras.</p> : null}
                <button type="button" style={soft} onClick={() => setEditando('nuevo')}>+ Crear flujo</button>
              </>
            )}
          </>
        ) : null}
        {paso === 1 && plan ? (
          <>
            <div style={muted}>Paso 2 de 3</div>
            <h2 style={{ ...h2, fontSize: 19, margin: '2px 0 4px' }}>Esto va a hacer tu equipo</h2>
            <div style={{ ...muted, marginBottom: 8 }}>{plan.clave.startsWith('flujo:') ? 'Flujo' : 'Tarea'}: {plan.nombre}</div>
            {plan.pasos.map((p, i) => {
              const ag = nombreDe(p.slug);
              const { color, Icon } = look(p.slug);
              return (
                <div key={i + p.slug + p.texto} style={{ ...fila, flexWrap: 'nowrap' }}>
                  <Icon size={20} style={{ color, flex: 'none' }} aria-hidden />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <b style={{ fontWeight: 700, color: ds.textPrimary }}>{ag ? ag.nombre : p.slug}</b>
                    <div style={muted}>{p.texto}</div>
                  </div>
                  <span style={pill(!!ag?.activo)}>{ag?.activo ? 'Activo' : 'Apagado'}</span>
                </div>
              );
            })}
            <p style={{ ...muted, margin: '10px 0' }}>
              <IconLock size={13} style={{ verticalAlign: -2, marginRight: 4 }} aria-hidden />
              Nada se publica ni se gasta sin que tú lo apruebes.
            </p>
            {error ? <Notice tone="warn">{error}</Notice> : null}
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" style={soft} disabled={busy} onClick={() => { setError(''); setPaso(0); }}>Cambiar</button>
              <button type="button" style={primary} disabled={busy} onClick={() => void empezar()}>Empezar</button>
            </div>
          </>
        ) : null}
        {paso === 2 ? (
          <>
            <div style={muted}>Paso 3 de 3</div>
            <h2 style={{ ...h2, fontSize: 19, margin: '2px 0 10px' }}>Tu equipo ya está trabajando</h2>
            <p style={{ ...muted, margin: '0 0 14px' }}>Sigue el avance en «Qué está pasando ahora». Cuando algo necesite tu respuesta, aparece en «Esperando tu aprobación» y queda registrado quién lo aprobó.</p>
            <button type="button" style={primary} onClick={onVer}>Ver el panel</button>
          </>
        ) : null}
        {paso < 2 ? (
          <div style={{ marginTop: 14 }}><button type="button" style={{ ...soft, border: 0, background: 'transparent' }} onClick={onCerrar}>Cancelar</button></div>
        ) : null}
      </div>
    </div>
  );
}

const SEMAFORO = { verde: '#1f9d55', amarillo: '#e08a14', rojo: '#d23c3c' } as const;

export default function AgentesPage() {
  const { organization } = useAuth();
  const canEdit = useCanEdit();
  const [d, setD] = useState<Datos | null>(null);
  const [error, setError] = useState('');
  const [avisos, setAvisos] = useState<Record<number, string>>({});
  const [editando, setEditando] = useState<number | null>(null);
  const [pidiendo, setPidiendo] = useState(false);
  const [cambio, setCambio] = useState<{ tarea: Tarea; texto: string } | null>(null);
  const [nuevo, setNuevo] = useState({ agente: 0, texto: '' });
  const [lecciones, setLecciones] = useState<Record<number, string>>({});

  useEffect(() => {
    let off = false;
    let leyendo = false;
    const leer = () => {
      if (leyendo) return Promise.resolve();
      leyendo = true;
      return getJson<Datos>(`${API}?t=${Date.now()}`, 'No se pudo abrir el Sistema agéntico')
        .then((r) => {
          if (off) return;
          setD(r);
          setError('');
        })
        .catch((e: Error) => !off && setError(e.message))
        .finally(() => {
          leyendo = false;
        });
    };
    void leer();
    const onFocus = () => void leer();
    window.addEventListener('focus', onFocus);
    return () => {
      off = true;
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  const enviar = async (path: string, method: 'POST' | 'PUT', body: unknown, agenteId?: number) => {
    try {
      setD(await sendJson<Datos>(`${API}${path}`, method, body));
      setError('');
      if (agenteId) setAvisos((x) => ({ ...x, [agenteId]: '' }));
    } catch (e) {
      if (agenteId) setAvisos((x) => ({ ...x, [agenteId]: (e as Error).message }));
      else setError((e as Error).message);
    }
  };

  const enviarTarea = async (t: Tarea, accion: 'empezar' | 'enviar' | 'aprobar' | 'cambiar', nota = '') => {
    if (accion === 'cambiar' && !nota) {
      setCambio({ tarea: t, texto: '' });
      return;
    }
    await enviar(`/tareas/${t.id}`, 'PUT', { accion, nota }, t.agente_id);
  };

  const chips: HeroChip[] = d
    ? [
        { n: d.pausado ? 0 : d.agentes.filter((a) => a.activo).length, label: 'agentes activos' },
        { n: porEstado(d.tareas, 'apr').length, label: 'por aprobar' },
        { n: abiertos(d.errores), label: 'errores abiertos', warn: abiertos(d.errores) > 0 },
      ]
    : [];
  const sel = d && editando ? d.agentes.find((a) => a.id === editando) : undefined;
  const columnas: CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 22, background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 18, padding: '22px 18px' };

  return (
    <Page>
      <CreativeHeader kicker={`Marketing · ${organization?.name || 'Tu empresa'}`} line1="Tu equipo" line2="de agentes" sub="Cada agente tiene su cerebro, su horario y una persona que lo supervisa." chips={chips} />
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {!d && !error ? <p style={{ fontSize: 13, color: ds.textSecondary }}>Cargando…</p> : null}
      {d ? (
        <>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
            {canEdit ? (
              <button type="button" style={primary} onClick={() => setPidiendo(true)}>
                Pedir marketing
              </button>
            ) : null}
            {canEdit ? (
              <button type="button" style={soft} onClick={() => void enviar('/pausa', 'POST', { pausado: !d.pausado })}>
                {d.pausado ? <IconPlayerPlay size={16} aria-hidden /> : <IconPlayerPause size={16} aria-hidden />}
                {d.pausado ? 'Reactivar' : 'Pausar todo'}
              </button>
            ) : null}
          </div>
          {d.pausado ? <Notice tone="warn">Todos los agentes están en pausa. No publican ni responden nada hasta que los reactives.</Notice> : null}
          <div style={columnas}>
            {d.agentes.map((a) => (
              <Personaje
                key={a.id}
                a={a}
                tareas={d.tareas}
                canEdit={canEdit}
                pausado={d.pausado}
                error={avisos[a.id] || ''}
                onToggle={() => void enviar(`/${a.id}`, 'PUT', { activo: !a.activo }, a.id)}
                onAutonomia={(v) => void enviar(`/${a.id}`, 'PUT', { autonomia: v }, a.id)}
                onEditar={() => setEditando(a.id)}
                onFoto={(foto) => void enviar(`/${a.id}`, 'PUT', { avatar: foto }, a.id)}
              />
            ))}
          </div>
          <p style={{ ...muted, margin: 0 }}>
            <IconLock size={13} style={{ verticalAlign: -2, marginRight: 4 }} aria-hidden />
            Ningún agente se activa sin cerebro completo, horario y una persona responsable.
          </p>

          <div id="panel-trabajo" style={{ scrollMarginTop: 12 }} />
          <Bloque titulo="Qué está pasando ahora">
            <p style={{ ...muted, margin: '0 0 10px' }}>
              {porEstado(d.tareas, 'run').length} en ejecución · {porEstado(d.tareas, 'apr').length} esperando tu aprobación
            </p>
            <Tablero d={d} canEdit={canEdit} accion={(t, a) => void enviarTarea(t, a)} />
            {!d.tareas.length ? <p style={{ ...muted, margin: '10px 0 0' }}>Aún no hay trabajo. Pulsa «Pedir marketing» y elige qué quieres lograr.</p> : null}
          </Bloque>

          <Bloque titulo="Revisión técnica de la noche">
            {d.informe ? (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                  <i style={{ width: 10, height: 10, borderRadius: '50%', background: SEMAFORO[d.informe.semaforo] }} />
                  <b style={{ fontSize: 14, textTransform: 'capitalize' }}>{d.informe.semaforo}</b>
                  <span style={muted}>{new Date(d.informe.fecha).toLocaleDateString('es', { day: 'numeric', month: 'long' })}</span>
                </div>
                {d.informe.hallazgos.map((h, i) => (
                  <div key={i} style={fila}>
                    <div style={{ flex: '1 1 100%' }}>
                      <b style={{ color: ds.textPrimary }}>{h.titulo}</b>
                      <div style={{ ...muted, display: 'grid', gap: 2, marginTop: 4 }}>
                        {h.que_paso ? <span>Qué pasó: {h.que_paso}</span> : null}
                        {h.por_que ? <span>Por qué: {h.por_que}</span> : null}
                        {h.que_hizo ? <span>Qué se hizo: {h.que_hizo}</span> : null}
                        {h.para_que_no_se_repita ? <span>Para que no se repita: {h.para_que_no_se_repita}</span> : null}
                      </div>
                    </div>
                  </div>
                ))}
              </>
            ) : (
              <p style={{ ...muted, margin: 0 }}>Todavía no hay revisiones. El auditor técnico dejará aquí cada mañana qué pasó, por qué y qué cambió para que no se repita.</p>
            )}
          </Bloque>

          <Bloque titulo="Errores y lecciones">
            {d.errores.length ? (
              d.errores.map((e, i) => (
                <div key={e.id} style={{ ...fila, borderTop: i ? fila.borderTop : 'none', paddingTop: i ? 10 : 0 }}>
                  <div style={{ minWidth: 0, flex: '1 1 260px' }}>
                    <div style={{ color: ds.textPrimary, overflowWrap: 'anywhere' }}>{e.agente}: {e.que_paso}</div>
                    {e.estado === 'corregido' ? (
                      <div style={muted}>Lección: {e.leccion} · guardada en {e.guardada_en}</div>
                    ) : canEdit ? (
                      <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
                        <input style={{ ...input, flex: '1 1 200px', height: 32 }} placeholder="Qué debe hacer distinto el agente" value={lecciones[e.id] || ''} onChange={(ev) => setLecciones({ ...lecciones, [e.id]: ev.target.value })} />
                        <button type="button" style={soft} onClick={() => void enviar(`/errores/${e.id}/leccion`, 'POST', { leccion: lecciones[e.id] || '' })}>Guardar lección</button>
                      </div>
                    ) : null}
                  </div>
                  <span style={pill(e.estado === 'corregido')}>{e.estado === 'corregido' ? 'Corregido' : 'Abierto'}</span>
                </div>
              ))
            ) : (
              <p style={{ ...muted, margin: 0 }}>Sin errores registrados. Cuando un agente falle, anótalo: la lección queda guardada en su cerebro para que no se repita.</p>
            )}
            {canEdit ? (
              <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                <select aria-label="Agente que falló" style={{ ...input, flex: '0 1 220px', height: 34 }} value={nuevo.agente} onChange={(e) => setNuevo({ ...nuevo, agente: Number(e.target.value) })}>
                  <option value={0}>¿Qué agente falló?</option>
                  {d.agentes.map((a) => (
                    <option key={a.id} value={a.id}>{a.nombre}</option>
                  ))}
                </select>
                <input style={{ ...input, flex: '1 1 240px', height: 34 }} placeholder="Qué falló" value={nuevo.texto} onChange={(e) => setNuevo({ ...nuevo, texto: e.target.value })} />
                <button
                  type="button"
                  style={soft}
                  onClick={() => {
                    if (!nuevo.agente || !nuevo.texto.trim()) return setError('Elige el agente y cuenta qué falló.');
                    void enviar(`/${nuevo.agente}/errores`, 'POST', { que_paso: nuevo.texto }).then(() => setNuevo({ agente: 0, texto: '' }));
                  }}
                >
                  Registrar error
                </button>
              </div>
            ) : null}
          </Bloque>

          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <div style={{ flex: '1 1 300px', minWidth: 0 }}>
              <Bloque titulo="Seguridad de tus datos">
                {[
                  'Los datos de tu empresa están separados de los de las demás.',
                  'Solo el dueño o un administrador puede cambiar los agentes.',
                  'Cada cambio queda en el historial, con quién lo hizo.',
                  'Los agentes no pueden activarse sin una persona responsable.',
                ].map((t) => (
                  <div key={t} style={{ ...muted, display: 'flex', gap: 8, padding: '4px 0', color: ds.textPrimary }}>
                    <IconLock size={14} style={{ flex: 'none', marginTop: 2, color: ds.successText }} aria-hidden />
                    {t}
                  </div>
                ))}
              </Bloque>
            </div>
            <div style={{ flex: '1 1 300px', minWidth: 0 }}>
              <Bloque titulo="Actividad reciente">
                {d.historial.length ? (
                  d.historial.map((h) => (
                    <div key={h.id} style={{ ...muted, padding: '4px 0', color: ds.textPrimary }}>
                      {h.accion}{h.detalle ? ` · ${h.detalle}` : ''}
                      <span style={{ color: ds.textMuted }}> · {h.persona ? `${h.persona}, ` : ''}{fecha(h.created_at)}</span>
                    </div>
                  ))
                ) : (
                  <p style={{ ...muted, margin: 0 }}>Aquí queda registrado lo que se cambie.</p>
                )}
              </Bloque>
            </div>
          </div>
        </>
      ) : null}
      {cambio ? (
        <div role="dialog" aria-modal="true" aria-label="Pedir cambios" style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(8,17,52,.45)', display: 'grid', placeItems: 'center', padding: 16 }}>
          <div style={{ width: 'min(460px, 100%)', background: ds.bgCard, borderRadius: 18, padding: 22, display: 'grid', gap: 12 }}>
            <h2 style={{ ...h2, fontSize: 18, margin: 0 }}>¿Qué quieres que cambie?</h2>
            <div style={muted}>{cambio.tarea.agente}: {cambio.tarea.titulo}</div>
            <textarea autoFocus style={{ ...area, minHeight: 90 }} value={cambio.texto} placeholder="Por ejemplo: más corto y con el tono de la marca" onChange={(e) => setCambio({ ...cambio, texto: e.target.value })} />
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                style={primary}
                onClick={() => {
                  const texto = cambio.texto.trim();
                  if (!texto) return;
                  setCambio(null);
                  void enviarTarea(cambio.tarea, 'cambiar', texto);
                }}
              >
                Enviar cambios
              </button>
              <button type="button" style={soft} onClick={() => setCambio(null)}>Cancelar</button>
            </div>
          </div>
        </div>
      ) : null}
      {d && pidiendo ? (
        <Pedido
          d={d}
          onCerrar={() => setPidiendo(false)}
          onVer={() => {
            setPidiendo(false);
            window.setTimeout(() => document.getElementById('panel-trabajo')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
          }}
          onPedir={async (plan) => {
            setD(plan.clave.startsWith('flujo:') ? await sendJson<Datos>(`${API}/flujos/${plan.clave.slice(6)}/lanzar`, 'POST', {}) : await sendJson<Datos>(`${API}/pedido`, 'POST', { objetivo: plan.clave }));
          }}
          onGuardarFlujo={async (id, nombre, pasos) => {
            setD(await sendJson<Datos>(id ? `${API}/flujos/${id}` : `${API}/flujos`, id ? 'PUT' : 'POST', { nombre, pasos }));
          }}
          onBorrarFlujo={async (id) => {
            setD(await sendJson<Datos>(`${API}/flujos/${id}`, 'DELETE'));
          }}
        />
      ) : null}
      {d && sel ? (
        <Panel
          key={sel.id}
          a={sel}
          datos={d}
          onCerrar={() => setEditando(null)}
          onGuardar={async (cambios) => {
            setD(await sendJson<Datos>(`${API}/${sel.id}`, 'PUT', cambios));
            setAvisos((x) => ({ ...x, [sel.id]: '' }));
            setEditando(null);
          }}
        />
      ) : null}
    </Page>
  );
}
