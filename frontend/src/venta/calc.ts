/** Cálculos de «Venta»: dinero por etapa, propuesta para WhatsApp y lista de «Qué hacer hoy». */
import type { Deal, DealStage, Task } from './api';
import { OPEN_STAGES } from './api';

const DAY = 86400000;
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY);

export type StageTotal = { stage: DealStage; count: number; amount: number };
export function byStage(deals: Deal[]): StageTotal[] {
  return OPEN_STAGES.map((stage) => {
    const list = deals.filter((d) => d.stage === stage);
    return { stage, count: list.length, amount: list.reduce((s, d) => s + d.amount, 0) };
  });
}

export const proposalTotal = (items: { price: number }[]) => items.reduce((s, i) => s + (Number(i.price) || 0), 0);

/** Texto listo para pegar en WhatsApp. */
export function proposalText(deal: Deal, money: (v: number) => string, validUntil: string | null): string {
  const lines = deal.items.filter((i) => i.name);
  const rows = lines.map((i) => `• ${i.name}: ${money(i.price)}`).join('\n');
  const parts = [`Hola ${deal.name.split(' ')[0]}, esta es tu propuesta:`, '', rows, '', `Total: ${money(proposalTotal(lines))}`];
  if (validUntil) parts.push(`Válida hasta el ${validUntil}.`);
  parts.push('¿Te parece que avancemos?');
  return parts.join('\n');
}

export type Todo = { tone: 'bad' | 'warn' | 'info'; text: string; to: string };
const BASE = '/venta/servicios';

export function todos(deals: Deal[], tasks: Task[], today: string): Todo[] {
  const out: Todo[] = [];
  const open = deals.filter((d) => OPEN_STAGES.includes(d.stage));
  const cooling = open.filter((d) => (d.stage === 'propuesta' || d.stage === 'negociacion') && daysBetween(d.stage_changed_on, today) >= 4);
  for (const d of cooling.slice(0, 3)) {
    out.push({ tone: 'bad', text: `${d.name} lleva ${daysBetween(d.stage_changed_on, today)} días en ${d.stage === 'propuesta' ? 'propuesta' : 'negociación'} sin avanzar.`, to: `${BASE}/pipeline` });
  }
  const pending = tasks.filter((t) => !t.done && t.due_on <= today);
  const late = pending.filter((t) => t.due_on < today).length;
  if (pending.length) {
    out.push({ tone: late ? 'bad' : 'warn', text: `${pending.length} ${pending.length === 1 ? 'seguimiento toca' : 'seguimientos tocan'} hoy${late ? `, ${late} atrasados` : ''}.`, to: `${BASE}/seguimiento` });
  }
  const expiring = open.filter((d) => d.stage === 'propuesta' && d.valid_until && daysBetween(today, d.valid_until) >= 0 && daysBetween(today, d.valid_until) <= 3);
  if (expiring.length) out.push({ tone: 'warn', text: `${expiring.length} ${expiring.length === 1 ? 'propuesta vence' : 'propuestas vencen'} en 3 días o menos.`, to: `${BASE}/propuestas` });
  const noStep = open.filter((d) => !d.next_step.trim()).length;
  if (noStep) out.push({ tone: 'info', text: `${noStep} ${noStep === 1 ? 'oportunidad no tiene' : 'oportunidades no tienen'} próximo paso.`, to: `${BASE}/pipeline` });
  return out;
}
