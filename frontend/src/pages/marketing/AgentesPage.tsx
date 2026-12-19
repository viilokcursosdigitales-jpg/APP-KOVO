/** Submódulo Agentes: los personajes con su cerebro, horario y responsable, los errores con su lección y la revisión de la noche. */
import { useState } from 'react';
import { IconLock, IconPlayerPause, IconPlayerPlay } from '@tabler/icons-react';
import { Page } from '../../control/ui';
import { ds } from '../../design-system/ds';
import { useCanEdit } from '../../marketing/useCanEdit';
import { useAgentesDatos } from '../../marketing/useAgentesDatos';
import { Panel, Personaje } from './agentesUi';
import { muted, soft } from './agentesEstilos';
import { AgenticoShell } from './AgenticoShell';
import { sendJson } from '../../fisico/data';
import { AGENTES_API, type Datos } from '../../marketing/agentes';

export default function AgentesPage() {
  const canEdit = useCanEdit();
  const { d, setD, error, enviar } = useAgentesDatos();
  const [avisos, setAvisos] = useState<Record<number, string>>({});
  const [editando, setEditando] = useState<number | null>(null);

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
