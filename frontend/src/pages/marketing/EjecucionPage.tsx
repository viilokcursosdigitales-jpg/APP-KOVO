/** Submódulo Ejecución: el tablero de trabajo (sin iniciar, ejecutando, esperando aprobación, terminado) con filtros por estado y por flujo. */
import { useState } from 'react';
import { Page } from '../../control/ui';
import { useCanEdit } from '../../marketing/useCanEdit';
import { COLUMNAS, porEstado, type EstadoTarea } from '../../marketing/agentes';
import { useAgentesDatos } from '../../marketing/useAgentesDatos';
import { Tablero, TeEsperan } from './agentesUi';
import { muted, pill } from './agentesEstilos';
import { AgenticoShell } from './AgenticoShell';
import { useAccionesTarea } from './useAccionesTarea';

export default function EjecucionPage() {
  const canEdit = useCanEdit();
  const { d, error, setError, enviar } = useAgentesDatos();
  const [estado, setEstado] = useState<'todo' | EstadoTarea>('todo');
  const [flujo, setFlujo] = useState('todos');
  const [accion, ventana] = useAccionesTarea(enviar, setError);

  const etiquetas = d ? [...new Set(d.tareas.map((t) => t.objetivo).filter(Boolean))] : [];
  const nombreDe = (e: string) => (e.startsWith('flujo:') ? d?.flujos.find((f) => `flujo:${f.id}` === e)?.nombre || 'Flujo borrado' : d?.objetivos.find((o) => o.id === e)?.nombre || e);
  const visibles = d ? d.tareas.filter((t) => flujo === 'todos' || t.objetivo === flujo) : [];
  const filtros: { id: 'todo' | EstadoTarea; label: string }[] = [{ id: 'todo', label: 'Todo' }, ...COLUMNAS.map((c) => ({ id: c.id, label: c.titulo }))];

  return (
    <Page>
      <AgenticoShell d={d} error={error}>
        {d ? (
          <>
            {canEdit ? <TeEsperan d={d} accion={(t, a) => void accion(t, a)} /> : null}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }} role="group" aria-label="Filtrar por estado">
              {filtros.map((f) => (
                <button key={f.id} type="button" onClick={() => setEstado(f.id)} aria-pressed={estado === f.id} style={{ ...pill(estado === f.id), border: 0, cursor: 'pointer', padding: '6px 13px', fontSize: 12.5 }}>
                  {f.label} · {f.id === 'todo' ? visibles.length : porEstado(visibles, f.id).length}
                </button>
              ))}
              {etiquetas.length ? (
                <select aria-label="Filtrar por flujo" value={flujo} onChange={(e) => setFlujo(e.target.value)} style={{ marginLeft: 'auto', height: 32, borderRadius: 8, padding: '0 10px', fontSize: 12.5 }}>
                  <option value="todos">Todos los flujos</option>
                  {etiquetas.map((e) => (
                    <option key={e} value={e}>{nombreDe(e)}</option>
                  ))}
                </select>
              ) : null}
            </div>
            <Tablero d={{ ...d, tareas: visibles }} canEdit={canEdit} accion={(t, a) => void accion(t, a)} solo={estado === 'todo' ? undefined : estado} />
            {!d.tareas.length ? <p style={{ ...muted, margin: 0 }}>Aún no hay trabajo. Ve a Inicio, abre una carpeta y lanza un flujo.</p> : null}
          </>
        ) : null}
      </AgenticoShell>
      {ventana}
    </Page>
  );
}
