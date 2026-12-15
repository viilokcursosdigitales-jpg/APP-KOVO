import { describe, expect, it } from 'vitest';
import type { FunnelData } from './api';
import { biggestLeak, findings, levers, pieceVerdict, projection, steps } from './embudo';

const base = (o: Partial<FunnelData> = {}): FunnelData => ({
  month: '2026-12',
  today: '2026-12-15',
  spend: { total: 4200000, by_type: { organico: 0, pago: 3100000, hibrido: 1100000, referido: 0 }, meta_connected: false },
  leads: { total: 312, qualified: 200, not_fit: 112 },
  funnel: { conversation: 96, diagnosis: 41, proposal: 12, won: 3 },
  sales: 7800000,
  proposals: { total: 12, won: 3, lost: 5 },
  by_origin: [],
  by_piece: [],
  speed: { fast: { leads: 40, deals: 24 }, slow: { leads: 60, deals: 13 }, unknown: 0 },
  lost_reasons: [{ reason: 'precio', count: 5 }],
  overdue: { tasks: 6, deals: 4 },
  goal: { clients: 5, close_pct: 8 },
  ...o,
});

describe('embudo', () => {
  it('pasos con el porcentaje sobre la etapa anterior', () => {
    const s = steps(base());
    expect(s.map((x) => x.n)).toEqual([312, 200, 96, 41, 12, 3, 3]);
    expect(s[1].pct).toBeCloseTo(64.1, 1);
    expect(s[2].pct).toBeNull();
    expect(s[3].pct).toBeCloseTo(42.7, 1);
    expect(s[4].pct).toBeCloseTo(29.3, 1);
    expect(s[5].pct).toBe(25);
  });
  it('mayor fuga: la etapa con menor paso, sin contar cobradas ni etapas con pocos datos', () => {
    expect(biggestLeak(steps(base()))?.key).toBe('won');
    const few = base({ funnel: { conversation: 2, diagnosis: 1, proposal: 0, won: 0 }, leads: { total: 2, qualified: 1, not_fit: 0 } });
    expect(biggestLeak(steps(few))).toBeNull();
  });
  it('veredicto por pieza', () => {
    expect(pieceVerdict({ leads: 24, qualified: 19, won: 1 })).toBe('vende');
    expect(pieceVerdict({ leads: 31, qualified: 12, won: 0 })).toBe('curiosos');
    expect(pieceVerdict({ leads: 6, qualified: 4, won: 0 })).toBe('pocos');
    expect(pieceVerdict({ leads: 20, qualified: 15, won: 0 })).toBe('sin_ventas');
  });
  it('hallazgos con datos suficientes', () => {
    const f = findings(base()).map((x) => x.text);
    expect(f.some((t) => t.includes('Respuesta lenta') && t.includes('60 %') && t.includes('22 %'))).toBe(true);
    expect(f.some((t) => t.includes('9 de 12') && t.includes('precio (5)'))).toBe(true);
    expect(f.some((t) => t.includes('4 propuestas tienen tareas atrasadas'))).toBe(true);
    expect(f.some((t) => t.includes('36 %'))).toBe(true);
  });
  it('no inventa hallazgos con pocos datos', () => {
    const none = base({ leads: { total: 4, qualified: 2, not_fit: 2 }, speed: { fast: { leads: 1, deals: 1 }, slow: { leads: 1, deals: 0 }, unknown: 0 }, proposals: { total: 2, won: 0, lost: 1 }, overdue: { tasks: 0, deals: 0 } });
    expect(findings(none)).toEqual([]);
  });
  it('ritmo: 3 ganados en 15 de 31 días → 6,2; faltan 2', () => {
    const p = projection(base())!;
    expect(p.projected).toBeCloseTo(6.2, 1);
    expect(p.missing).toBe(2);
    expect(p.leadsNeeded).toBe(Math.ceil(2 / (3 / 312)));
    expect(p.daysLeft).toBe(16);
    expect(p.onTrack).toBe(true);
  });
  it('ritmo de un mes pasado = lo ganado; sin meta no hay proyección', () => {
    expect(projection(base({ month: '2026-11' }))?.projected).toBe(3);
    expect(projection(base({ goal: { clients: 0, close_pct: 0 } }))).toBeNull();
  });
  it('sin ventas no se puede estimar leads necesarios', () => {
    const p = projection(base({ funnel: { conversation: 5, diagnosis: 2, proposal: 1, won: 0 } }))!;
    expect(p.leadsNeeded).toBeNull();
  });
  it('palancas ordenadas de mayor a menor efecto', () => {
    const l = levers(base());
    expect(l[0].extra).toBeGreaterThanOrEqual(l[l.length - 1].extra);
    expect(l.find((x) => x.label.includes('cierre'))?.extra).toBeCloseTo(1.8, 5);
    expect(l.find((x) => x.label.includes('25 %'))?.extra).toBeCloseTo(0.75, 5);
  });
});
