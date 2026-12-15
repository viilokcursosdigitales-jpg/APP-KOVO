import { describe, expect, it } from 'vitest';
import type { Lead, Piece, StrategyStep } from './api';
import { countdown, todos } from './calc';

const piece = (o: Partial<Piece>): Piece => ({
  id: 1, title: 'Reel', kind: 'reel', stage: 'publicada', segment: '', angle: 'Dolor', mk_type: 'organico', funnel_stage: 'atraer', network: '', owner_user_id: null, script: '', slides: [], due_on: null, published_on: null, link: '', notes: '', ...o,
});
const lead = (o: Partial<Lead>): Lead => ({
  id: 1, name: 'Ana', contact: '', mk_type: 'organico', piece_id: null, campaign: '', service: '', status: 'nuevo', created_on: '2026-12-01', responded_min: null, notes: '', ...o,
});
const done = (step: string, data: StrategyStep['data'] = {}): StrategyStep => ({ step, status: 'listo', data, updated_at: null });

describe('countdown', () => {
  it('5 clientes con 8 % de cierre piden 63 leads', () => {
    expect(countdown(5, 8, 1200)).toEqual({ leads: 63, maxCostPerLead: 1200 / 63 });
  });
  it('sin presupuesto no da máximo por lead', () => {
    expect(countdown(5, 10, 0)).toEqual({ leads: 50, maxCostPerLead: null });
  });
  it('datos no válidos → null', () => {
    expect(countdown(0, 10, 100)).toBeNull();
    expect(countdown(5, 0, 100)).toBeNull();
    expect(countdown(5, 150, 100)).toBeNull();
  });
});

describe('todos', () => {
  const ready = ['investigacion', 'segmento', 'oferta', 'mecanismo', 'mensaje', 'meta'].map((s) => done(s));
  it('sin nada que hacer no inventa tareas', () => {
    expect(todos(ready, [], [], null)).toEqual([]);
  });
  it('leads sin responder van primero', () => {
    const t = todos(ready, [], [lead({ id: 1 }), lead({ id: 2 }), lead({ id: 3, responded_min: 5 })], null);
    expect(t[0].text).toContain('2 leads sin respuesta');
  });
  it('avisa de piezas en revisión y de pasos pendientes', () => {
    const strat = [done('investigacion'), { ...done('segmento'), status: 'pendiente' as const }];
    const t = todos(strat, [piece({ stage: 'revision' })], [], null).map((x) => x.text);
    expect(t.some((x) => x.includes('espera tu revisión'))).toBe(true);
    expect(t.some((x) => x.includes('Segmento'))).toBe(true);
  });
  it('propone impulsar una pieza orgánica que rinde el doble', () => {
    const pieces = [piece({ id: 1, title: 'Gana' }), piece({ id: 2, title: 'Normal' }), piece({ id: 3, title: 'Otra' })];
    const leads = [1, 2, 3, 4, 5].map((i) => lead({ id: i, piece_id: 1, responded_min: 1 })).concat([lead({ id: 9, piece_id: 2, responded_min: 1 })]);
    expect(todos(ready, pieces, leads, null).some((x) => x.text.includes('«Gana»'))).toBe(true);
  });
  it('avisa si el costo por lead de pago supera el máximo', () => {
    const strat = ready.map((s) => (s.step === 'meta' ? done('meta', { max_cpl: 10 }) : s));
    const results = { by_type: [{ type: 'pago', spend: 500, leads: 10, qualified: 4 }] } as never;
    expect(todos(strat, [], [], results).some((x) => x.text.includes('supera el máximo'))).toBe(true);
  });
});
