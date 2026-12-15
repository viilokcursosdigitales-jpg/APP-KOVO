import { describe, expect, it } from 'vitest';
import type { Deal, Task } from './api';
import { byStage, daysBetween, proposalText, proposalTotal, todos } from './calc';

const deal = (o: Partial<Deal>): Deal => ({
  id: 1, name: 'Ana Ruiz', company: '', contact: '', service: '', amount: 1000, stage: 'conversacion', reached: 0, lead_id: null, piece_id: null, mk_type: 'pago', angle: '', owner: '', next_step: 'Llamar', items: [], valid_until: null, lost_reason: '', notes: '', created_on: '2026-12-01', stage_changed_on: '2026-12-01', closed_on: null, ...o,
});
const task = (o: Partial<Task>): Task => ({ id: 1, deal_id: 1, text: 't', channel: '', due_on: '2026-12-15', done: false, ...o });

describe('venta', () => {
  it('días entre fechas', () => expect(daysBetween('2026-12-01', '2026-12-15')).toBe(14));
  it('dinero por etapa solo cuenta las abiertas', () => {
    const t = byStage([deal({ amount: 100 }), deal({ id: 2, amount: 50 }), deal({ id: 3, stage: 'propuesta', amount: 300 }), deal({ id: 4, stage: 'ganada', amount: 999 })]);
    expect(t.find((x) => x.stage === 'conversacion')).toEqual({ stage: 'conversacion', count: 2, amount: 150 });
    expect(t.find((x) => x.stage === 'propuesta')?.amount).toBe(300);
    expect(t.some((x) => x.stage === 'ganada')).toBe(false);
  });
  it('total de la propuesta', () => expect(proposalTotal([{ price: 3000000 }, { price: 500 }])).toBe(3000500));
  it('texto de WhatsApp con total y vigencia', () => {
    const t = proposalText(deal({ items: [{ name: 'Implantación', price: 3000000 }] }), (v) => `$${v}`, '2026-12-20');
    expect(t).toContain('Hola Ana');
    expect(t).toContain('• Implantación: $3000000');
    expect(t).toContain('Total: $3000000');
    expect(t).toContain('Válida hasta el 2026-12-20');
  });
  it('sin tareas ni problemas no inventa nada', () => {
    expect(todos([deal({})], [], '2026-12-15')).toEqual([]);
  });
  it('avisa de propuestas estancadas, tareas atrasadas, vencimientos y falta de próximo paso', () => {
    const deals = [deal({ id: 1, stage: 'propuesta', stage_changed_on: '2026-12-10', valid_until: '2026-12-17' }), deal({ id: 2, next_step: '' })];
    const t = todos(deals, [task({ due_on: '2026-12-14' }), task({ id: 2, done: true })], '2026-12-15').map((x) => x.text);
    expect(t.some((x) => x.includes('5 días en propuesta'))).toBe(true);
    expect(t.some((x) => x.includes('1 seguimiento toca hoy, 1 atrasados'))).toBe(true);
    expect(t.some((x) => x.includes('vence'))).toBe(true);
    expect(t.some((x) => x.includes('no tiene próximo paso'))).toBe(true);
  });
});
