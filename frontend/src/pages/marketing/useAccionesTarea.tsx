import { useState, type ReactNode } from 'react';
import { ds } from '../../design-system/ds';
import { area } from '../../marketing/shared';
import type { Tarea } from '../../marketing/agentes';
import { h2, muted, primary, soft, type AccionTarea } from './agentesEstilos';

/** Acciones sobre tareas con su ventana de notas. Devuelve la función y la ventana (hay que pintarla en la página). */
export function useAccionesTarea(enviar: (path: string, method: 'POST' | 'PUT' | 'DELETE', body?: unknown, alFallar?: (m: string) => void) => Promise<boolean>, alFallar?: (m: string) => void): [(t: Tarea, a: AccionTarea, nota?: string) => Promise<void>, ReactNode] {
  const [cambio, setCambio] = useState<{ tarea: Tarea; texto: string; accion: 'cambiar' | 'terminar' } | null>(null);
  const enviarTarea = async (t: Tarea, accion: AccionTarea, nota?: string) => {
    if (nota === undefined && (accion === 'cambiar' || accion === 'terminar')) {
      setCambio({ tarea: t, texto: '', accion });
      return;
    }
    await enviar(`/tareas/${t.id}`, 'PUT', { accion, nota: nota || '' }, alFallar);
  };
  const ventana = cambio ? (
    <div role="dialog" aria-modal="true" aria-label={cambio.accion === 'terminar' ? 'Terminar paso' : 'Pedir cambios'} style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(8,17,52,.45)', display: 'grid', placeItems: 'center', padding: 16 }}>
      <div style={{ width: 'min(460px, 100%)', background: ds.bgCard, borderRadius: 18, padding: 22, display: 'grid', gap: 12 }}>
        <h2 style={{ ...h2, fontSize: 18, margin: 0 }}>{cambio.accion === 'terminar' ? (cambio.tarea.tipo === 'tu' ? 'Tu respuesta o dato' : 'Dejar constancia') : '¿Qué quieres que cambie?'}</h2>
        <div style={muted}>{cambio.tarea.agente}: {cambio.tarea.titulo}</div>
        <textarea autoFocus style={{ ...area, minHeight: 90 }} value={cambio.texto} placeholder={cambio.accion === 'terminar' ? (cambio.tarea.tipo === 'tu' ? 'Por ejemplo: mi competencia son la tienda A y la tienda B' : 'Opcional: una nota de lo que se hizo') : 'Por ejemplo: más corto y con el tono de la marca'} onChange={(e) => setCambio({ ...cambio, texto: e.target.value })} />
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            style={primary}
            onClick={() => {
              const texto = cambio.texto.trim();
              if (!texto && cambio.accion === 'cambiar') return;
              setCambio(null);
              void enviarTarea(cambio.tarea, cambio.accion, texto);
            }}
          >
            {cambio.accion === 'terminar' ? 'Terminar paso' : 'Enviar cambios'}
          </button>
          <button type="button" style={soft} onClick={() => setCambio(null)}>Cancelar</button>
        </div>
      </div>
    </div>
  ) : null;
  return [enviarTarea, ventana];
}
