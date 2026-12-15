/** Lectura y guardado para «Venta» de empresas de servicios. */
import { useCallback, useEffect, useState } from 'react';
import { getJson } from '../control/api';
import { sendJson } from '../fisico/data';
import type { MkType } from '../marketing/api';

export type DealStage = 'conversacion' | 'diagnostico' | 'propuesta' | 'negociacion' | 'ganada' | 'perdida';
export type Deal = {
  id: number;
  name: string;
  company: string;
  contact: string;
  service: string;
  amount: number;
  stage: DealStage;
  reached: number;
  lead_id: number | null;
  piece_id: number | null;
  mk_type: MkType;
  angle: string;
  owner: string;
  next_step: string;
  items: { name: string; price: number }[];
  valid_until: string | null;
  lost_reason: string;
  notes: string;
  created_on: string;
  stage_changed_on: string;
  closed_on: string | null;
};
export type Task = { id: number; deal_id: number | null; text: string; channel: string; due_on: string; done: boolean };
export type Objection = { id: number; text: string; answer: string; times: number; won: number };
export type CadenceStep = { day: number; action: string; channel: string };
export type VentaSettings = { cadence: CadenceStep[]; script: string };
export type VentaResults = {
  month: string;
  leads: number;
  funnel: { conversation: number; diagnosis: number; proposal: number; won: number };
  won: number;
  lost: number;
  sales: number;
  avg_days: number;
  spend: number;
  meta_connected: boolean;
  by_origin: { mk_type: MkType; angle: string; deals: number; won: number; sales: number }[];
};

export const STAGES: DealStage[] = ['conversacion', 'diagnostico', 'propuesta', 'negociacion', 'ganada', 'perdida'];
export const STAGE_LABEL: Record<DealStage, string> = {
  conversacion: 'Conversación',
  diagnostico: 'Diagnóstico',
  propuesta: 'Propuesta',
  negociacion: 'Negociación',
  ganada: 'Ganada',
  perdida: 'Perdida',
};
export const OPEN_STAGES: DealStage[] = ['conversacion', 'diagnostico', 'propuesta', 'negociacion'];

const base = '/api/venta';
export const loadSettings = () => getJson<VentaSettings>(`${base}/settings`);
export const saveSettings = (body: VentaSettings) => sendJson<VentaSettings>(`${base}/settings`, 'PUT', body);
export const loadResults = (month: string) => getJson<VentaResults>(`${base}/results?month=${month}`, 'No se pudieron calcular los resultados');

/** Lista de una tabla de Venta con altas, cambios y bajas que actualizan la pantalla. */
export function useVenta<T extends { id: number }>(name: 'deals' | 'tasks' | 'objections') {
  const [rows, setRows] = useState<T[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let off = false;
    getJson<Record<string, T[]>>(`${base}/${name}`)
      .then((j) => !off && setRows(j[name] || []))
      .catch((e: Error) => !off && setError(e.message));
    return () => {
      off = true;
    };
  }, [name]);
  const add = useCallback(
    async (body: unknown) => {
      const row = await sendJson<T>(`${base}/${name}`, 'POST', body);
      setRows((cur) => [row, ...(cur || [])]);
      return row;
    },
    [name],
  );
  const change = useCallback(
    async (id: number, body: unknown) => {
      const row = await sendJson<T>(`${base}/${name}/${id}`, 'PUT', body);
      setRows((cur) => (cur || []).map((r) => (r.id === id ? row : r)));
      return row;
    },
    [name],
  );
  const remove = useCallback(
    async (id: number) => {
      await sendJson(`${base}/${name}/${id}`, 'DELETE');
      setRows((cur) => (cur || []).filter((r) => r.id !== id));
    },
    [name],
  );
  const reload = useCallback(
    () => getJson<Record<string, T[]>>(`${base}/${name}`).then((j) => setRows(j[name] || [])),
    [name],
  );
  return { rows, error, add, change, remove, reload };
}

export type FunnelData = {
  month: string;
  today: string;
  spend: { total: number; by_type: Record<MkType, number>; meta_connected: boolean };
  leads: { total: number; qualified: number; not_fit: number };
  funnel: { conversation: number; diagnosis: number; proposal: number; won: number };
  sales: number;
  proposals: { total: number; won: number; lost: number };
  by_origin: { mk_type: MkType; angle: string; leads: number; qualified: number; deals: number; won: number; sales: number }[];
  by_piece: { piece_id: number; title: string; angle: string; leads: number; qualified: number; deals: number; won: number }[];
  speed: { fast: { leads: number; deals: number }; slow: { leads: number; deals: number }; unknown: number };
  lost_reasons: { reason: string; count: number }[];
  overdue: { tasks: number; deals: number };
  goal: { clients: number; close_pct: number };
};
export const loadFunnel = (month: string) => getJson<FunnelData>(`${base}/funnel?month=${month}`, 'No se pudo calcular el embudo');
