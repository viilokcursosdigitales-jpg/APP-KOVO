/** Cálculos del «Embudo completo»: pasos, fugas, veredicto por pieza, ritmo y palancas. */
import type { FunnelData } from './api';

export type Step = { key: string; label: string; n: number; prev: number | null; pct: number | null };

const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);

/** Camino de una persona. «Cobradas» se toma de las ganadas mientras Cobros de proyectos no esté conectado. */
export function steps(d: FunnelData): Step[] {
  const raw: [string, string, number][] = [
    ['leads', 'Leads', d.leads.total],
    ['qualified', 'Calificados', d.leads.qualified],
    ['conversation', 'Conversación', d.funnel.conversation],
    ['diagnosis', 'Diagnóstico', d.funnel.diagnosis],
    ['proposal', 'Propuesta', d.funnel.proposal],
    ['won', 'Ganadas', d.funnel.won],
    ['paid', 'Cobradas', d.funnel.won],
  ];
  return raw.map(([key, label, n], i) => {
    // Las oportunidades pueden crearse a mano: la conversación no se compara con los calificados.
    const prev = i === 0 || key === 'conversation' ? null : raw[i - 1][2];
    return { key, label, n, prev, pct: prev == null ? null : pct(n, prev) };
  });
}

/** Etapa con menor paso al siguiente, entre las que tienen al menos 3 personas de partida. */
export function biggestLeak(list: Step[]): Step | null {
  const c = list.filter((s) => s.pct != null && s.prev != null && s.prev >= 3 && s.key !== 'paid');
  if (!c.length) return null;
  return c.reduce((a, b) => ((b.pct as number) < (a.pct as number) ? b : a));
}

export type Verdict = 'vende' | 'curiosos' | 'pocos' | 'sin_ventas';
export function pieceVerdict(p: { leads: number; qualified: number; won: number }): Verdict {
  if (p.won > 0) return 'vende';
  if (p.leads < 8) return 'pocos';
  return (pct(p.qualified, p.leads) ?? 0) < 50 ? 'curiosos' : 'sin_ventas';
}

export type Finding = { tone: 'bad' | 'warn' | 'info'; text: string };
export function findings(d: FunnelData): Finding[] {
  const out: Finding[] = [];
  const { fast, slow } = d.speed;
  const fastRate = pct(fast.deals, fast.leads);
  const slowRate = pct(slow.deals, slow.leads);
  if (fast.leads >= 3 && slow.leads >= 3 && fastRate != null && slowRate != null && fastRate > slowRate) {
    out.push({ tone: 'bad', text: `Respuesta lenta. Los leads respondidos en 10 minutos o menos pasan a conversación el ${Math.round(fastRate)} %; los demás, el ${Math.round(slowRate)} %.` });
  }
  const notWon = d.proposals.total - d.proposals.won;
  if (d.proposals.total >= 3 && notWon / d.proposals.total >= 0.5) {
    const top = d.lost_reasons[0];
    out.push({ tone: 'bad', text: `Propuestas sin cierre. ${notWon} de ${d.proposals.total} propuestas no se ganaron.${top ? ` Motivo más repetido: ${top.reason} (${top.count}).` : ''}` });
  }
  if (d.overdue.deals > 0) out.push({ tone: 'warn', text: `Seguimiento. ${d.overdue.deals} ${d.overdue.deals === 1 ? 'propuesta tiene' : 'propuestas tienen'} tareas atrasadas.` });
  const nf = pct(d.leads.not_fit, d.leads.total);
  if (d.leads.total >= 10 && nf != null && nf >= 30) out.push({ tone: 'info', text: `Calificación. El ${Math.round(nf)} % de los leads no encaja: revisa el segmento de tus anuncios y piezas.` });
  return out;
}

const daysIn = (month: string) => new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate();

export type Projection = {
  goal: number;
  won: number;
  projected: number;
  daysLeft: number;
  closeRate: number | null;
  missing: number;
  leadsNeeded: number | null;
  onTrack: boolean;
};

/** Ritmo del mes: si el mes ya pasó, lo proyectado es lo ganado. */
export function projection(d: FunnelData): Projection | null {
  if (!(d.goal.clients > 0)) return null;
  const total = daysIn(d.month);
  const cur = d.today.slice(0, 7);
  const elapsed = d.month < cur ? total : d.month > cur ? 0 : Number(d.today.slice(8));
  const daysLeft = Math.max(0, total - elapsed);
  const won = d.funnel.won;
  const projected = d.month === cur && elapsed > 0 ? (won / elapsed) * total : won;
  const closeRate = d.leads.total > 0 && won > 0 ? won / d.leads.total : null;
  const missing = Math.max(0, d.goal.clients - won);
  return {
    goal: d.goal.clients,
    won,
    projected,
    daysLeft,
    closeRate,
    missing,
    leadsNeeded: missing === 0 ? 0 : closeRate ? Math.ceil(missing / closeRate) : null,
    onTrack: projected >= d.goal.clients,
  };
}

export type Lever = { label: string; extra: number };
/** Cuántos clientes más traería cada palanca con las tasas del mes. Son estimaciones, no promesas. */
export function levers(d: FunnelData): Lever[] {
  const out: Lever[] = [];
  if (d.proposals.total >= 3) out.push({ label: 'Subir el cierre de propuestas 15 puntos', extra: d.proposals.total * 0.15 });
  const { fast, slow } = d.speed;
  const fastRate = pct(fast.deals, fast.leads);
  const slowRate = pct(slow.deals, slow.leads);
  const dealToWon = d.funnel.conversation > 0 ? d.funnel.won / d.funnel.conversation : 0;
  if (fast.leads >= 3 && slow.leads >= 3 && fastRate != null && slowRate != null && fastRate > slowRate && dealToWon > 0) {
    out.push({ label: 'Responder en menos de 10 minutos', extra: slow.leads * ((fastRate - slowRate) / 100) * dealToWon });
  }
  if (d.funnel.won > 0) out.push({ label: 'Traer 25 % más leads', extra: d.funnel.won * 0.25 });
  return out.sort((a, b) => b.extra - a.extra);
}
