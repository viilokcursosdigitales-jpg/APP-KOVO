/** Submódulo Agentes: los personajes con su cerebro, horario y responsable, los errores con su lección y la revisión de la noche. */
import { useState } from 'react';
import { IconLock, IconPlayerPause, IconPlayerPlay } from '@tabler/icons-react';
import { Page } from '../../control/ui';
import { ds } from '../../design-system/ds';
import { useCanEdit } from '../../marketing/useCanEdit';
import { input } from '../../marketing/shared';
import { useAgentesDatos } from '../../marketing/useAgentesDatos';
import { Bloque, Panel, Personaje } from './agentesUi';
import { fecha, fila, muted, pill, SEMAFORO, soft } from './agentesEstilos';
import { AgenticoShell } from './AgenticoShell';
import { sendJson } from '../../fisico/data';
import { AGENTES_API, type Datos } from '../../marketing/agentes';

export default function AgentesPage() {
  const canEdit = useCanEdit();
  const { d, setD, error, setError, enviar } = useAgentesDatos();
  const [avisos, setAvisos] = useState<Record<number, string>>({});
  const [editando, setEditando] = useState<number | null>(null);
  const [nuevo, setNuevo] = useState({ agente: 0, texto: '' });
  const [lecciones, setLecciones] = useState<Record<number, string>>({});

  const deAgente = async (agenteId: number, path: string, body: unknown) => {
    const ok = await enviar(path, 'PUT', body, (m) => setAvisos((x) => ({ ...x, [agenteId]: m })));
    if (ok) setAvisos((x) => ({ ...x, [agenteId]: '' }));
  };
  const sel = d && editando ? d.agentes.find((a) => a.id === editando) : undefined;

  return (
    <Page>
      <AgenticoShell d={d} error={error}>
        {d ? (
          <>
            {canEdit ? (
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="button" style={soft} onClick={() => void enviar('/pausa', 'POST', { pausado: !d.pausado })}>
                  {d.pausado ? <IconPlayerPlay size={16} aria-hidden /> : <IconPlayerPause size={16} aria-hidden />}
                  {d.pausado ? 'Reactivar' : 'Pausar todo'}
                </button>
              </div>
            ) : null}
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: ds.textPrimary }}>Tu equipo</h2>
              <span style={muted}>Cada agente con su cerebro, su horario y quién lo supervisa</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
              {d.agentes.map((a) => (
                <Personaje
                  key={a.id}
                  a={a}
                  tareas={d.tareas}
                  canEdit={canEdit}
                  pausado={d.pausado}
                  error={avisos[a.id] || ''}
                  onToggle={() => void deAgente(a.id, `/${a.id}`, { activo: !a.activo })}
                  onAutonomia={(v) => void deAgente(a.id, `/${a.id}`, { autonomia: v })}
                  onEditar={() => setEditando(a.id)}
                  onFoto={(foto) => void deAgente(a.id, `/${a.id}`, { avatar: foto })}
                />
              ))}
            </div>
            <p style={{ ...muted, margin: 0 }}>
              <IconLock size={13} style={{ verticalAlign: -2, marginRight: 4 }} aria-hidden />
              Ningún agente se activa sin cerebro completo, horario y una persona responsable.
            </p>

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
      </AgenticoShell>
      {d && sel ? (
        <Panel
          key={sel.id}
          a={sel}
          datos={d}
          onCerrar={() => setEditando(null)}
          onGuardar={async (cambios) => {
            setD(await sendJson<Datos>(`${AGENTES_API}/${sel.id}`, 'PUT', cambios));
            setAvisos((x) => ({ ...x, [sel.id]: '' }));
            setEditando(null);
          }}
        />
      ) : null}
    </Page>
  );
}
