import { describe, expect, it } from 'vitest';
import type { Project as WhopProject } from '../whop/whopModels';
import type { PjProject } from './api';
import { cobroState, deadline, hoursInMonth, hoursUsed, matchCobro, stageLabel, stageTasks, totals } from './calc';

const pj = (o: Partial<PjProject> = {}): PjProject => ({
  id: 1, name: 'Tienda Luna', service: 'AutoControl Total', contact: '', owner: '', amount: 2000000, stage: 3, due_on: '2026-12-18', hours_est: 14,
  deal_id: null, tasks: [], hours: [], notes: '', stage_changed_on: '2026-12-10', closed_on: null, ...o,
});
const wp = (o: Partial<WhopProject>): WhopProject => ({
  key: 'k', customer: 'Tienda Luna', customerEmail: null, name: 'AutoControl Total', payments: [], failed: [], paid: 0, anticipo: null, final: null,
  startedAt: null, closedAt: null, status: 'esperando', ...o,
});

describe('proyectos', () => {
  it('etapas', () => expect(stageLabel(4)).toBe('4 · Ruta ajustada'));
  it('plazos', () => {
    expect(deadline(pj(), '2026-12-15')).toMatchObject({ days: 3, label: 'Faltan 3 días', tone: 'warn' });
    expect(deadline(pj({ due_on: '2026-12-12' }), '2026-12-15')).toMatchObject({ days: -3, label: '3 días de retraso', tone: 'bad' });
    expect(deadline(pj({ due_on: '2026-12-15' }), '2026-12-15').label).toBe('Entrega hoy');
    expect(deadline(pj({ due_on: '2026-12-29' }), '2026-12-15').tone).toBe('neutral');
    expect(deadline(pj({ due_on: null }), '2026-12-15').label).toBe('Sin fecha');
    expect(deadline(pj({ stage: 6, closed_on: '2026-12-05' }), '2026-12-15').label).toBe('Cerrado');
  });
  it('horas', () => {
    const p = pj({ hours: [{ on: '2026-12-10', h: 2.5, note: '' }, { on: '2026-11-30', h: 4, note: '' }] });
    expect(hoursUsed(p)).toBe(6.5);
    expect(hoursInMonth([p], '2026-12')).toBe(2.5);
  });
  it('totales: activos, entregas de la semana y atrasados; los cerrados no cuentan', () => {
    const list = [pj(), pj({ id: 2, due_on: '2026-12-12', stage: 4 }), pj({ id: 3, stage: 1, due_on: '2026-12-29' }), pj({ id: 4, stage: 6, closed_on: '2026-12-05', due_on: '2026-12-01' })];
    expect(totals(list, '2026-12-15')).toMatchObject({ active: 3, notStarted: 1, dueWeek: 1, overdue: 1, hoursEstActive: 42 });
  });
  it('avance de tareas de la etapa actual', () => {
    expect(stageTasks(pj())).toBeNull();
    const p = pj({ tasks: [{ text: 'a', stage: 3, done: true }, { text: 'b', stage: 3, done: false }, { text: 'c', stage: 4, done: false }] });
    expect(stageTasks(p)).toEqual({ done: 1, total: 2 });
  });
  it('cobro: une por correo o por cliente y servicio', () => {
    expect(matchCobro(pj(), [wp({})])).not.toBeNull();
    expect(matchCobro(pj({ name: 'Otro', contact: 'a@x.com' }), [wp({ customer: 'Ana', customerEmail: 'A@X.com' })])).not.toBeNull();
    expect(matchCobro(pj(), [wp({ customer: 'Otro' })])).toBeNull();
  });
  it('cobro: con dos servicios del mismo cliente elige por el servicio; si no se puede, no adivina', () => {
    const a = wp({ key: 'a', name: 'AutoControl Total' });
    const b = wp({ key: 'b', name: 'Sistema Raíz' });
    expect(matchCobro(pj(), [b, a])?.key).toBe('a');
    expect(matchCobro(pj({ service: '' }), [a, b])).toBeNull();
  });
  it('estado de cobro', () => {
    expect(cobroState(null, false)).toBe('sin_conexion');
    expect(cobroState(null, true)).toBe('sin_cobros');
    expect(cobroState(wp({ status: 'pagado' }), true)).toBe('pagado');
  });
});
