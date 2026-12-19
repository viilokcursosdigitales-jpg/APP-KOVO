/** Submódulo Revisión técnica: lo que revisó el auditor cada noche, los errores con su lección, la seguridad de los datos y la actividad reciente. */
import { useState, type CSSProperties, type ReactNode } from 'react';
import { IconAlertTriangle, IconCircleCheck, IconHistory, IconLock, IconMoon, IconShieldCheck } from '@tabler/icons-react';
import { Page } from '../../control/ui';
import { ds } from '../../design-system/ds';
import { useCanEdit } from '../../marketing/useCanEdit';
import { input } from '../../marketing/shared';
import { abiertos, type Datos } from '../../marketing/agentes';
import { useAgentesDatos } from '../../marketing/useAgentesDatos';
import { fecha, muted, primary, SEMAFORO } from './agentesEstilos';
import { AgenticoShell } from './AgenticoShell';

const tarjeta: CSSProperties = { background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 20, boxShadow: '0 2px 10px rgba(8,17,52,.06)' };

function Seccion({ icono, color, titulo, sub, children }: { icono: ReactNode; color: string; titulo: string; sub: string; children: ReactNode }) {
  return (
    <section style={{ ...tarjeta, padding: 18, display: 'grid', gap: 14, alignContent: 'start' }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{ width: 40, height: 40, borderRadius: 12, background: `${color}1f`, color, display: 'grid', placeItems: 'center', flex: 'none' }}>{icono}</span>
        <div>
          <h2 style={{ margin: 0, fontSize: 16.5, fontWeight: 800, color: ds.textPrimary }}>{titulo}</h2>
          <div style={muted}>{sub}</div>
        </div>
      </header>
      {children}
    </section>
  );
}

function Dato({ n, label, color, icono }: { n: number | string; label: string; color: string; icono: ReactNode }) {
  return (
    <div style={{ ...tarjeta, padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 12, borderTop: `4px solid ${color}` }}>
      <span style={{ width: 38, height: 38, borderRadius: 12, background: `${color}1f`, color, display: 'grid', placeItems: 'center', flex: 'none' }}>{icono}</span>
      <div>
        <div style={{ fontSize: 24, fontWeight: 800, color: ds.textPrimary, lineHeight: 1 }}>{n}</div>
        <div style={muted}>{label}</div>
      </div>
    </div>
  );
}

const ETIQUETAS: { k: 'que_paso' | 'por_que' | 'que_hizo' | 'para_que_no_se_repita'; t: string; c: string }[] = [
  { k: 'que_paso', t: 'Qué pasó', c: '#d23c3c' },
  { k: 'por_que', t: 'Por qué', c: '#e08a14' },
  { k: 'que_hizo', t: 'Qué se hizo', c: '#1d5bd8' },
  { k: 'para_que_no_se_repita', t: 'Para que no se repita', c: '#1f9d55' },
];

const ESTADO_SEM: Record<'verde' | 'amarillo' | 'rojo', { titulo: string; texto: string }> = {
  verde: { titulo: 'Todo en orden', texto: 'La última revisión no encontró problemas.' },
  amarillo: { titulo: 'Hay cosas por mirar', texto: 'La última revisión dejó avisos que conviene revisar.' },
  rojo: { titulo: 'Atención', texto: 'La última revisión encontró fallos importantes.' },
};

const SEGURIDAD = [
  'Los datos de tu empresa están separados de los de las demás.',
  'Solo el dueño o un administrador puede cambiar los agentes.',
  'Cada cambio queda en el historial, con quién lo hizo.',
  'Los agentes no pueden activarse sin una persona responsable.',
];

function Cabecera({ d }: { d: Datos }) {
  const inf = d.informe;
  const color = inf ? SEMAFORO[inf.semaforo] : '#8a94b3';
  const est = inf ? ESTADO_SEM[inf.semaforo] : { titulo: 'Sin revisiones todavía', texto: 'El auditor técnico dejará aquí su informe cada mañana.' };
  return (
    <div style={{ ...tarjeta, padding: 20, display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap', background: `linear-gradient(120deg, ${color}1c, ${ds.bgCard} 60%)` }}>
      <span aria-hidden style={{ width: 64, height: 64, borderRadius: '50%', background: color, boxShadow: `0 0 0 8px ${color}33, 0 0 0 16px ${color}14`, display: 'grid', placeItems: 'center', color: '#fff', flex: 'none', margin: '8px 16px 8px 8px' }}>
        {inf?.semaforo === 'verde' ? <IconCircleCheck size={32} /> : inf ? <IconAlertTriangle size={30} /> : <IconMoon size={30} />}
      </span>
      <div style={{ flex: '1 1 240px' }}>
        <div style={{ ...muted, fontWeight: 700, letterSpacing: 1.2, textTransform: 'uppercase', fontSize: 11 }}>Revisión técnica de la noche</div>
        <div style={{ fontSize: 24, fontWeight: 800, color: ds.textPrimary }}>{est.titulo}</div>
        <div style={muted}>{est.texto}{inf ? ` · ${new Date(inf.fecha).toLocaleDateString('es', { day: 'numeric', month: 'long' })}` : ''}</div>
      </div>
    </div>
  );
}

export default function RevisionTecnicaPage() {
  const canEdit = useCanEdit();
  const { d, error, setError, enviar } = useAgentesDatos();
  const [nuevo, setNuevo] = useState({ agente: 0, texto: '' });
  const [lecciones, setLecciones] = useState<Record<number, string>>({});

  return (
    <Page>
      <AgenticoShell d={d} error={error}>
        {d ? (
          <>
            <Cabecera d={d} />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
              <Dato n={d.informe ? d.informe.hallazgos.length : 0} label="Hallazgos de la última revisión" color="#7c4ddb" icono={<IconMoon size={20} aria-hidden />} />
              <Dato n={abiertos(d.errores)} label="Errores abiertos" color="#d23c3c" icono={<IconAlertTriangle size={20} aria-hidden />} />
              <Dato n={d.errores.filter((e) => e.estado === 'corregido').length} label="Lecciones guardadas" color="#1f9d55" icono={<IconCircleCheck size={20} aria-hidden />} />
              <Dato n={d.historial.length} label="Movimientos recientes" color="#1d5bd8" icono={<IconHistory size={20} aria-hidden />} />
            </div>

            <Seccion icono={<IconMoon size={20} aria-hidden />} color="#7c4ddb" titulo="Qué encontró el auditor" sub="Cada mañana: qué pasó, por qué y qué cambió">
              {d.informe && d.informe.hallazgos.length ? (
                d.informe.hallazgos.map((h, i) => (
                  <div key={i} style={{ border: `1px solid ${ds.borderCard}`, borderRadius: 14, padding: 14, display: 'grid', gap: 10, background: ds.bgSubtle }}>
                    <b style={{ color: ds.textPrimary, fontSize: 14.5 }}>{h.titulo}</b>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
                      {ETIQUETAS.filter((e) => h[e.k]).map((e) => (
                        <div key={e.k} style={{ background: ds.bgCard, borderLeft: `3px solid ${e.c}`, borderRadius: 10, padding: '8px 11px' }}>
                          <div style={{ fontSize: 11, fontWeight: 800, color: e.c, textTransform: 'uppercase', letterSpacing: 0.8 }}>{e.t}</div>
                          <div style={{ fontSize: 13, color: ds.textPrimary, marginTop: 2 }}>{h[e.k]}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              ) : (
                <p style={{ ...muted, margin: 0, background: ds.bgSubtle, borderRadius: 14, padding: 16, textAlign: 'center' }}>
                  Todavía no hay revisiones. El auditor técnico dejará aquí cada mañana qué pasó, por qué y qué cambió para que no se repita.
                </p>
              )}
            </Seccion>

            <Seccion icono={<IconAlertTriangle size={20} aria-hidden />} color="#e08a14" titulo="Errores y lecciones" sub="Cada error deja una lección guardada en el cerebro del agente">
              {d.errores.length ? (
                d.errores.map((e) => (
                  <div key={e.id} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap', border: `1px solid ${ds.borderCard}`, borderLeft: `4px solid ${e.estado === 'corregido' ? '#1f9d55' : '#d23c3c'}`, borderRadius: 14, padding: 12 }}>
                    <div style={{ minWidth: 0, flex: '1 1 260px' }}>
                      <div style={{ color: ds.textPrimary, overflowWrap: 'anywhere' }}><b>{e.agente}</b>: {e.que_paso}</div>
                      {e.estado === 'corregido' ? (
                        <div style={{ ...muted, marginTop: 4 }}>Lección: {e.leccion} · guardada en {e.guardada_en}</div>
                      ) : canEdit ? (
                        <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                          <input style={{ ...input, flex: '1 1 200px', height: 34 }} placeholder="Qué debe hacer distinto el agente" value={lecciones[e.id] || ''} onChange={(ev) => setLecciones({ ...lecciones, [e.id]: ev.target.value })} />
                          <button type="button" style={primary} onClick={() => void enviar(`/errores/${e.id}/leccion`, 'POST', { leccion: lecciones[e.id] || '' })}>Guardar lección</button>
                        </div>
                      ) : null}
                    </div>
                    <span style={{ fontSize: 11.5, fontWeight: 700, padding: '3px 10px', borderRadius: 999, background: e.estado === 'corregido' ? '#e3f6ea' : '#fde7e7', color: e.estado === 'corregido' ? '#1f7a45' : '#b42323' }}>{e.estado === 'corregido' ? 'Corregido' : 'Abierto'}</span>
                  </div>
                ))
              ) : (
                <p style={{ ...muted, margin: 0, background: ds.bgSubtle, borderRadius: 14, padding: 16, textAlign: 'center' }}>Sin errores registrados. Cuando un agente falle, anótalo: la lección queda guardada en su cerebro para que no se repita.</p>
              )}
              {canEdit ? (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', background: ds.bgSubtle, borderRadius: 14, padding: 12 }}>
                  <select aria-label="Agente que falló" style={{ ...input, flex: '0 1 220px', height: 36 }} value={nuevo.agente} onChange={(e) => setNuevo({ ...nuevo, agente: Number(e.target.value) })}>
                    <option value={0}>¿Qué agente falló?</option>
                    {d.agentes.map((a) => (
                      <option key={a.id} value={a.id}>{a.nombre}</option>
                    ))}
                  </select>
                  <input style={{ ...input, flex: '1 1 240px', height: 36 }} placeholder="Qué falló" value={nuevo.texto} onChange={(e) => setNuevo({ ...nuevo, texto: e.target.value })} />
                  <button
                    type="button"
                    style={primary}
                    onClick={() => {
                      if (!nuevo.agente || !nuevo.texto.trim()) return setError('Elige el agente y cuenta qué falló.');
                      void enviar(`/${nuevo.agente}/errores`, 'POST', { que_paso: nuevo.texto }).then(() => setNuevo({ agente: 0, texto: '' }));
                    }}
                  >
                    Registrar error
                  </button>
                </div>
              ) : null}
            </Seccion>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14, alignItems: 'start' }}>
              <Seccion icono={<IconShieldCheck size={20} aria-hidden />} color="#1f9d55" titulo="Seguridad de tus datos" sub="Lo que el sistema cuida por ti">
                <div style={{ display: 'grid', gap: 8 }}>
                  {SEGURIDAD.map((t) => (
                    <div key={t} style={{ display: 'flex', gap: 10, alignItems: 'center', background: '#eef9f2', borderRadius: 12, padding: '10px 12px', fontSize: 13, color: ds.textPrimary }}>
                      <IconLock size={16} style={{ color: '#1f9d55', flex: 'none' }} aria-hidden />
                      {t}
                    </div>
                  ))}
                </div>
              </Seccion>
              <Seccion icono={<IconHistory size={20} aria-hidden />} color="#1d5bd8" titulo="Actividad reciente" sub="Quién cambió qué y cuándo">
                {d.historial.length ? (
                  <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid' }}>
                    {d.historial.map((h, i) => (
                      <li key={h.id} style={{ display: 'flex', gap: 12, position: 'relative', paddingBottom: i < d.historial.length - 1 ? 12 : 0 }}>
                        <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 'none' }}>
                          <i style={{ width: 11, height: 11, borderRadius: '50%', background: '#1d5bd8', boxShadow: '0 0 0 3px #1d5bd822', marginTop: 4 }} />
                          {i < d.historial.length - 1 ? <i style={{ flex: 1, width: 2, background: ds.borderCard, marginTop: 3 }} /> : null}
                        </span>
                        <div style={{ fontSize: 13, color: ds.textPrimary }}>
                          {h.accion}{h.detalle ? ` · ${h.detalle}` : ''}
                          <div style={muted}>{h.persona ? `${h.persona} · ` : ''}{fecha(h.created_at)}</div>
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p style={{ ...muted, margin: 0 }}>Aquí queda registrado lo que se cambie.</p>
                )}
              </Seccion>
            </div>
          </>
        ) : null}
      </AgenticoShell>
    </Page>
  );
}
