/** Cálculos de «Marketing»: cuenta hacia atrás de la meta y lista de «Qué hacer hoy». */
import type { Lead, Piece, Results, StrategyStep } from './api';

export type Countdown = { leads: number; maxCostPerLead: number | null };

/** Leads necesarios para cerrar `clients` clientes con una tasa de cierre, y lo máximo que puedes pagar por lead. */
export function countdown(clients: number, closePct: number, budget: number): Countdown | null {
  if (!(clients > 0) || !(closePct > 0) || closePct > 100) return null;
  const leads = Math.ceil((clients * 100) / closePct - 1e-9);
  return { leads, maxCostPerLead: budget > 0 ? budget / leads : null };
}

export type Todo = { tone: 'bad' | 'warn' | 'info'; text: string; to: string };

const STEP_NAME: Record<string, string> = {
  investigacion: 'Investigación del cliente',
  segmento: 'Segmento',
  oferta: 'Oferta',
  mecanismo: 'Mecanismo único',
  mensaje: 'Mensaje',
  meta: 'Meta y presupuesto',
};
const BASE = '/marketing/servicios';

export function todos(strategy: StrategyStep[], pieces: Piece[], leads: Lead[], results: Results | null): Todo[] {
  const out: Todo[] = [];
  const waiting = leads.filter((l) => l.status === 'nuevo' && l.responded_min == null).length;
  if (waiting > 0) out.push({ tone: 'bad', text: `Hay ${waiting} ${waiting === 1 ? 'lead sin respuesta' : 'leads sin respuesta'}: contéstalos primero.`, to: `${BASE}/traspaso` });

  const meta = strategy.find((s) => s.step === 'meta');
  const maxCpl = meta ? Number(meta.data.max_cpl) || 0 : 0;
  const pago = results ? results.by_type.find((t) => t.type === 'pago') : null;
  if (results && pago && maxCpl > 0 && pago.leads > 0 && pago.spend / pago.leads > maxCpl) {
    out.push({ tone: 'bad', text: 'Tu costo por lead de anuncios supera el máximo de tu meta: revisa qué anuncio lo sube.', to: `${BASE}/resultados` });
  }

  const published = pieces.filter((p) => p.stage === 'publicada');
  const perPiece = published.map((p) => ({ p, n: leads.filter((l) => l.piece_id === p.id).length }));
  const avg = perPiece.length ? perPiece.reduce((s, x) => s + x.n, 0) / perPiece.length : 0;
  const best = perPiece.filter((x) => x.p.mk_type === 'organico' && x.n >= 2 && x.n >= avg * 2).sort((a, b) => b.n - a.n)[0];
  if (best) out.push({ tone: 'info', text: `«${best.p.title}» trajo ${best.n} leads, más del doble que el promedio: valora impulsarla con anuncios.`, to: `${BASE}/produccion` });

  const review = pieces.filter((p) => p.stage === 'revision').length;
  if (review > 0) out.push({ tone: 'warn', text: `${review} ${review === 1 ? 'pieza espera' : 'piezas esperan'} tu revisión.`, to: `${BASE}/produccion` });

  const pending = strategy.filter((s) => s.step !== 'traspaso' && s.status !== 'listo');
  if (pending.length) out.push({ tone: 'warn', text: `Completa en Estrategia: ${STEP_NAME[pending[0].step] || pending[0].step}.`, to: `${BASE}/estrategia` });

  if (!pieces.some((p) => p.stage !== 'idea' && p.stage !== 'publicada') && pieces.length > 0) {
    out.push({ tone: 'info', text: 'No tienes piezas en producción: pasa una idea a guion.', to: `${BASE}/produccion` });
  }
  return out;
}
