/** Cálculos de «Proyectos en curso»: etapas, plazos, horas y cobro. */
import type { Project as WhopProject } from '../whop/whopModels';
import type { PjProject } from './api';

export const STAGES = ['Brief de objetivo', 'Brief de negocio', 'Onboarding', 'Ruta ajustada', 'Operación semanal', 'Cierre'] as const;
export const stageLabel = (n: number) => `${n} · ${STAGES[n - 1] || ''}`;

const dayNum = (ymd: string) => Math.round(Date.parse(`${ymd}T12:00:00Z`) / 86400000);

export const isActive = (p: PjProject) => p.stage < 6;

export type Deadline = { days: number | null; label: string; tone: 'bad' | 'warn' | 'neutral' | 'good' };
/** Días que faltan para la entrega (negativo = atrasado). Un proyecto cerrado no tiene plazo. */
export function deadline(p: PjProject, today: string): Deadline {
  if (!isActive(p)) return { days: null, label: p.closed_on ? 'Cerrado' : 'Entregado', tone: 'good' };
  if (!p.due_on) return { days: null, label: 'Sin fecha', tone: 'neutral' };
  const d = dayNum(p.due_on) - dayNum(today);
  if (d < 0) return { days: d, label: `${-d} ${-d === 1 ? 'día' : 'días'} de retraso`, tone: 'bad' };
  if (d === 0) return { days: 0, label: 'Entrega hoy', tone: 'warn' };
  return { days: d, label: `Faltan ${d} ${d === 1 ? 'día' : 'días'}`, tone: d <= 3 ? 'warn' : 'neutral' };
}

export const hoursUsed = (p: PjProject) => Math.round(p.hours.reduce((s, h) => s + h.h, 0) * 100) / 100;
export const hoursInMonth = (list: PjProject[], month: string) =>
  Math.round(list.flatMap((p) => p.hours).filter((h) => h.on.startsWith(month)).reduce((s, h) => s + h.h, 0) * 100) / 100;

export function totals(list: PjProject[], today: string) {
  const active = list.filter(isActive);
  const month = today.slice(0, 7);
  const dl = active.map((p) => deadline(p, today).days);
  return {
    active: active.length,
    notStarted: active.filter((p) => p.stage === 1).length,
    dueWeek: dl.filter((d) => d != null && d >= 0 && d <= 7).length,
    overdue: dl.filter((d) => d != null && d < 0).length,
    hoursMonth: hoursInMonth(list, month),
    hoursEstActive: Math.round(active.reduce((s, p) => s + p.hours_est, 0) * 100) / 100,
  };
}

/** Avance en tareas de la etapa actual (hechas / total), o null si la etapa no tiene tareas. */
export function stageTasks(p: PjProject) {
  const t = p.tasks.filter((x) => x.stage === p.stage);
  return t.length ? { done: t.filter((x) => x.done).length, total: t.length } : null;
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();

/** Proyecto de Whop que corresponde a este proyecto: por correo, o por nombre del cliente y servicio. */
export function matchCobro(p: PjProject, whop: WhopProject[]): WhopProject | null {
  const mail = p.contact.includes('@') ? norm(p.contact) : '';
  const name = norm(p.name);
  const svc = norm(p.service);
  const byClient = whop.filter((w) => (mail && w.customerEmail && norm(w.customerEmail) === mail) || norm(w.customer) === name);
  if (!byClient.length) return null;
  const bySvc = svc ? byClient.filter((w) => norm(w.name).includes(svc) || svc.includes(norm(w.name))) : [];
  const pool = bySvc.length ? bySvc : byClient;
  return pool.length === 1 || bySvc.length ? pool[0] : null;
}

export type CobroState = 'pagado' | 'esperando' | 'fallido' | 'sin_cobros' | 'sin_conexion';
export function cobroState(w: WhopProject | null, connected: boolean): CobroState {
  if (!connected) return 'sin_conexion';
  return w ? w.status : 'sin_cobros';
}
