/** Lectura y guardado para «Marketing» de empresas de servicios. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getJson } from '../control/api';
import { sendJson } from '../fisico/data';

export type MkType = 'organico' | 'pago' | 'hibrido' | 'referido';
export type Stage = 'idea' | 'guion' | 'edicion' | 'revision' | 'publicada';
export type Funnel = 'atraer' | 'nutrir' | 'cerrar' | 'conectar';
export type Slide = { title: string; body: string };

export type Piece = {
  id: number;
  destino: string;
  title: string;
  kind: string;
  stage: Stage;
  segment: string;
  angle: string;
  mk_type: MkType;
  funnel_stage: Funnel;
  network: string;
  owner_user_id: number | null;
  script: string;
  slides: Slide[];
  due_on: string | null;
  published_on: string | null;
  link: string;
  notes: string;
};
export type Lead = {
  id: number;
  name: string;
  contact: string;
  mk_type: MkType;
  piece_id: number | null;
  campaign: string;
  service: string;
  status: 'nuevo' | 'calificado' | 'no_encaja';
  created_on: string;
  responded_min: number | null;
  notes: string;
};
export type TestRow = { id: number; tested_on: string; change_text: string; expected: string; result: string; decision: 'seguir' | 'adoptar' | 'descartar' };
export type Intel = {
  id: number;
  kind: 'anuncio' | 'embudo';
  competitor: string;
  title: string;
  url: string;
  days_active: number;
  angle: string;
  status: 'ganador' | 'prueba' | 'descartado';
  offer: string;
  steps: { name: string; note: string }[];
  notes: string;
};
export type Spend = { id: number; month: string; mk_type: MkType; amount: number; note: string };
export type StrategyStep = { step: string; status: 'pendiente' | 'en_curso' | 'listo'; data: Record<string, string | number | string[]>; updated_at: string | null };

export type TypeRow = { type: MkType; spend: number; leads: number; qualified: number };
export type AngleRow = { angle: string; leads: number; qualified: number };
export type Totals = { spend: number; leads: number; qualified: number };
export type Results = {
  month: string;
  meta: { connected: boolean; spend: number; error: string };
  by_type: TypeRow[];
  by_angle: AngleRow[];
  totals: Totals;
  previous: Totals;
  waiting: number;
  avg_response_min: number;
};

export const TYPE_LABEL: Record<MkType, string> = { pago: 'Pago', hibrido: 'Híbrido', organico: 'Orgánico', referido: 'Referidos' };
export const STAGE_LABEL: Record<Stage, string> = { idea: 'Idea', guion: 'Guion', edicion: 'En edición', revision: 'Revisión', publicada: 'Publicada' };
export const STAGES: Stage[] = ['idea', 'guion', 'edicion', 'revision', 'publicada'];
export const ANGLES = ['Dolor', 'Prueba', 'Error', 'Oferta', 'Autoridad', 'Historia'];

const base = '/api/marketing';
export const loadList = <T,>(name: string) => getJson<Record<string, T[]>>(`${base}/${name}`).then((j) => j[name] || []);
export const addRow = <T,>(name: string, body: unknown) => sendJson<T>(`${base}/${name}`, 'POST', body);
export const changeRow = <T,>(name: string, id: number, body: unknown) => sendJson<T>(`${base}/${name}/${id}`, 'PUT', body);
export const removeRow = (name: string, id: number) => sendJson(`${base}/${name}/${id}`, 'DELETE');
export const importLeads = (rows: unknown[]) => sendJson<{ added: number; skipped: number }>(`${base}/leads/import`, 'POST', { rows });
export const loadStrategy = () => getJson<{ steps: StrategyStep[] }>(`${base}/strategy`).then((j) => j.steps);
export const saveStep = (step: string, status: string, data: Record<string, unknown>) => sendJson(`${base}/strategy/${step}`, 'PUT', { status, data });
export const loadResults = (month: string) => getJson<Results>(`${base}/results?month=${month}`, 'No se pudieron calcular los resultados');

/** Lista de una tabla con altas, cambios y bajas que actualizan la pantalla. */
export function useRows<T extends { id: number }>(name: string) {
  const [rows, setRows] = useState<T[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let off = false;
    loadList<T>(name)
      .then((r) => !off && setRows(r))
      .catch((e: Error) => !off && setError(e.message));
    return () => {
      off = true;
    };
  }, [name]);
  const add = useCallback(
    async (body: unknown) => {
      const row = await addRow<T>(name, body);
      setRows((cur) => [row, ...(cur || [])]);
      return row;
    },
    [name],
  );
  const change = useCallback(
    async (id: number, body: unknown) => {
      const row = await changeRow<T>(name, id, body);
      setRows((cur) => (cur || []).map((r) => (r.id === id ? row : r)));
      return row;
    },
    [name],
  );
  const rowsRef = useRef(rows);
  useEffect(() => {
    rowsRef.current = rows;
  });
  /** Cambia la fila al instante en pantalla y la guarda por detrás; si falla, la devuelve a como estaba. */
  const patch = useCallback(
    async (id: number, body: Partial<T>) => {
      const prev = rowsRef.current?.find((r) => r.id === id);
      setRows((cur) => (cur || []).map((r) => (r.id === id ? { ...r, ...body } : r)));
      try {
        const row = await changeRow<T>(name, id, body);
        setRows((cur) => (cur || []).map((r) => (r.id === id ? row : r)));
        return row;
      } catch (e) {
        if (prev) setRows((cur) => (cur || []).map((r) => (r.id === id ? prev : r)));
        throw e;
      }
    },
    [name],
  );
  const remove = useCallback(
    async (id: number) => {
      await removeRow(name, id);
      setRows((cur) => (cur || []).filter((r) => r.id !== id));
    },
    [name],
  );
  const reload = useCallback(() => loadList<T>(name).then(setRows), [name]);
  return { rows, error, add, change, patch, remove, reload };
}

export type TeamMember = { id: number; name: string; job_title: string; photo: string | null };

/** Personas del equipo (foto, nombre y cargo) para elegir responsable en las tarjetas. */
export function useTeam() {
  const [team, setTeam] = useState<TeamMember[]>([]);
  useEffect(() => {
    let live = true;
    getJson<{ team: TeamMember[] }>('/api/marketing/team')
      .then((r) => live && setTeam(r.team || []))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return team;
}
