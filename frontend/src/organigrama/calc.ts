import type { OgArea, OgRole } from './api';

export const AREA_COLORS = ['#7c4ddb', '#2f6fe4', '#1f9d55', '#e08a14', '#e0457b', '#17a2b8'];

/** Color con transparencia (#rrggbb + alfa en hexadecimal), para fondos y bordes suaves. */
export const tint = (hex: string, alpha: number) => `${hex}${Math.round(Math.min(1, Math.max(0, alpha)) * 255).toString(16).padStart(2, '0')}`;

/** Mezcla un color con blanco (pct = cuánto blanco, 0 a 1). html2canvas no entiende color-mix, por eso se calcula aquí. */
export function lighten(hex: string, pct: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.round(v + (255 - v) * pct).toString(16).padStart(2, '0');
  return `#${ch((n >> 16) & 255)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}

/** Variables CSS de color de un área para sus tarjetas. */
export const areaVars = (hex: string) =>
  ({ '--c': hex, '--c2': lighten(hex, 0.3), '--b': tint(hex, 0.3), '--bg': tint(hex, 0.1), '--sh': tint(hex, 0.35), '--ring': lighten(hex, 0.6) }) as Record<string, string>;

export const byOrder = (a: OgRole, b: OgRole) => a.position - b.position || a.id - b.id;
export const rolesOf = (roles: OgRole[], areaId: number | null) => roles.filter((r) => r.area_id === areaId).sort(byOrder);
export const headOf = (roles: OgRole[]) => roles.find((r) => r.area_id === null) || null;
export const isVacant = (r: OgRole) => !r.user_id && !r.person_name.trim();

/** Igual que el servidor: pone el puesto en un área, delante de otro (o al final), y renumera. */
export function applyMove(roles: OgRole[], id: number, areaId: number, beforeId: number | null): OgRole[] {
  const moving = roles.find((r) => r.id === id);
  if (!moving || moving.area_id === null) return roles;
  const fromArea = moving.area_id;
  const dest = rolesOf(roles, areaId).filter((r) => r.id !== id);
  const at = beforeId == null ? -1 : dest.findIndex((r) => r.id === beforeId);
  dest.splice(at >= 0 ? at : dest.length, 0, { ...moving, area_id: areaId });
  const pos = new Map<number, OgRole>();
  dest.forEach((r, i) => pos.set(r.id, { ...r, area_id: areaId, position: i }));
  if (fromArea !== areaId) rolesOf(roles, fromArea).filter((r) => r.id !== id).forEach((r, i) => pos.set(r.id, { ...r, position: i }));
  return roles.map((r) => pos.get(r.id) || r);
}

/** ¿Soltar aquí deja las cosas como estaban? (para no guardar de balde) */
export function isSameSpot(roles: OgRole[], id: number, areaId: number, beforeId: number | null): boolean {
  const moving = roles.find((r) => r.id === id);
  if (!moving || moving.area_id !== areaId) return false;
  const ids = rolesOf(roles, areaId).map((r) => r.id);
  const i = ids.indexOf(id);
  return beforeId == null ? i === ids.length - 1 : ids[i + 1] === beforeId || beforeId === id;
}

export function stats(areas: OgArea[], roles: OgRole[]) {
  const placed = roles.filter((r) => r.area_id !== null);
  const people = new Set(roles.filter((r) => !isVacant(r)).map((r) => (r.user_id ? `u${r.user_id}` : `n${r.person_name.trim().toLowerCase()}`)));
  return { roles: roles.length, areas: areas.length, vacant: roles.filter(isVacant).length, people: people.size, placed: placed.length };
}
