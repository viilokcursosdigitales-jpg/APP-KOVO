'use strict';

/** Oferta y descuento de una membresía de Whop, para mostrarlos en Suscripciones. */

const CACHE_MS = 10 * 60 * 1000;
const promoCache = new Map();

/** Nombre de la oferta según cada cuántos días se cobra. */
function offerLabel(periodDays) {
  const days = Number(periodDays) || 0;
  if (!days) return 'Pago único';
  if (days >= 28 && days <= 31) return 'Mensual';
  if (days >= 85 && days <= 95) return '3 meses';
  if (days >= 175 && days <= 190) return '6 meses';
  if (days >= 360 && days <= 370) return '12 meses';
  return `${days} días`;
}

function discountLabel(promo) {
  const value = Number(promo.amount_off) || 0;
  if (promo.promo_type === 'percentage') {
    // Whop puede dar el porcentaje como fracción (0.5) o como número (50).
    return `${Math.round(value <= 1 ? value * 100 : value)} %`;
  }
  const currency = String(promo.currency || 'usd').toUpperCase();
  return `${currency === 'USD' ? 'US$' : currency} ${value}`;
}

function addMonths(date, months) {
  const out = new Date(date);
  const day = out.getUTCDate();
  out.setUTCDate(1);
  out.setUTCMonth(out.getUTCMonth() + months);
  const last = new Date(Date.UTC(out.getUTCFullYear(), out.getUTCMonth() + 1, 0)).getUTCDate();
  out.setUTCDate(Math.min(day, last));
  return out;
}

/**
 * Cuándo deja de aplicarse: desde que empezó la suscripción, los cobros que cubre el cupón.
 * @returns {{ forever: boolean, ends: string | null }}
 */
function discountEnd(promo, startedAt, periodDays) {
  if (promo.duration === 'forever') return { forever: true, ends: null };
  const charges = promo.duration === 'once' ? 1 : Number(promo.promo_duration_months) || 0;
  const start = new Date(startedAt || '');
  if (!charges || Number.isNaN(start.getTime())) return { forever: false, ends: null };
  const monthsPerCharge = Math.max(1, Math.round((Number(periodDays) || 30) / 30.4));
  return { forever: false, ends: addMonths(start, monthsPerCharge * charges).toISOString() };
}

/**
 * @param {(path: string) => Promise<{ ok: boolean, status: number, json: any }>} get llamada GET a Whop
 * @returns {Promise<null | { code?: string, label?: string, forever?: boolean, ends?: string | null, error?: 'permiso' | 'whop' }>}
 */
async function discountFor(get, { promoId, startedAt, periodDays }) {
  if (!promoId) return null;
  let hit = promoCache.get(promoId);
  if (!hit || Date.now() - hit.at > CACHE_MS) {
    try {
      const r = await get(`/promo_codes/${encodeURIComponent(promoId)}`);
      // El fallo también se guarda: sin permiso, no se repite la llamada por cada suscripción.
      hit = !r.ok || !r.json
        ? { at: Date.now(), error: r.status === 401 || r.status === 403 ? 'permiso' : 'whop' }
        : { at: Date.now(), promo: r.json.data || r.json };
      promoCache.set(promoId, hit);
    } catch {
      return { error: 'whop' };
    }
  }
  if (hit.error) return { error: hit.error };
  return { code: hit.promo.code || '', label: discountLabel(hit.promo), ...discountEnd(hit.promo, startedAt, periodDays) };
}

module.exports = { offerLabel, discountFor, discountLabel, discountEnd };
