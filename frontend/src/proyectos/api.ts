/** Lectura y guardado de «Proyectos en curso» (empresas de servicios). */
import { getJson } from '../control/api';
import { sendJson } from '../fisico/data';

export type PjTask = { text: string; stage: number; done: boolean };
export type PjHour = { on: string; h: number; note: string };
export type PjProject = {
  id: number;
  name: string;
  service: string;
  contact: string;
  owner: string;
  amount: number;
  stage: number;
  due_on: string | null;
  hours_est: number;
  deal_id: number | null;
  tasks: PjTask[];
  hours: PjHour[];
  notes: string;
  stage_changed_on: string;
  closed_on: string | null;
};
export type WonDeal = { id: number; name: string; company: string; contact: string; service: string; amount: number };

const base = '/api/proyectos';
export const loadProjects = () => getJson<{ projects: PjProject[] }>(base, 'No se pudieron leer los proyectos').then((j) => j.projects);
export const loadWonDeals = () => getJson<{ deals: WonDeal[] }>(`${base}/deals`, 'No se pudieron leer las ventas ganadas').then((j) => j.deals);
export const createProject = (body: Partial<PjProject>) => sendJson<PjProject>(base, 'POST', body);
export const saveProject = (id: number, body: Partial<PjProject>) => sendJson<PjProject>(`${base}/${id}`, 'PUT', body);
export const deleteProject = (id: number) => sendJson<{ ok: true }>(`${base}/${id}`, 'DELETE');
