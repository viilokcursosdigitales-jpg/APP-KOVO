/** Lectura y guardado del organigrama. */
import { getJson } from '../control/api';
import { sendJson } from '../fisico/data';

export type OgArea = { id: number; name: string; color: string; icon: string; objective: string; position: number };
export type OgRole = {
  id: number;
  area_id: number | null;
  title: string;
  user_id: number | null;
  person_name: string;
  mission: string;
  summary: string;
  functions: string[];
  kpis: string[];
  tools: string[];
  position: number;
};
export type OgData = { areas: OgArea[]; roles: OgRole[] };

const base = '/api/organigrama';
export const loadOrg = () => getJson<OgData>(base, 'No se pudo leer el organigrama');
export const createTemplate = (blank: boolean) => sendJson<OgData>(`${base}/template`, 'POST', { blank });
export const createArea = (body: Partial<OgArea>) => sendJson<OgArea>(`${base}/areas`, 'POST', body);
export const saveArea = (id: number, body: Partial<OgArea>) => sendJson<OgArea>(`${base}/areas/${id}`, 'PUT', body);
export const deleteArea = (id: number) => sendJson<{ ok: true }>(`${base}/areas/${id}`, 'DELETE');
export const createRole = (body: Partial<OgRole>) => sendJson<OgRole>(`${base}/roles`, 'POST', body);
export const saveRole = (id: number, body: Partial<OgRole>) => sendJson<OgRole>(`${base}/roles/${id}`, 'PUT', body);
export const deleteRole = (id: number) => sendJson<{ ok: true }>(`${base}/roles/${id}`, 'DELETE');
export const moveRole = (id: number, areaId: number, beforeId: number | null) => sendJson<{ ok: true }>(`${base}/roles/${id}/move`, 'PUT', { area_id: areaId, before_id: beforeId });
