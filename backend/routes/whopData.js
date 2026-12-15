'use strict';

/**
 * Whop como fuente de datos de una empresa (modelo Plataformas): el cliente conecta SU cuenta de Whop con
 * una clave de API y KOVO lee sus suscripciones y pagos. No tiene nada que ver con el cobro de KOVO
 * (billing/whop.js usa la clave de KOVO).
 *
 *   GET    /api/whop-data/connection     → estado de la conexión
 *   POST   /api/whop-data/connection     → { api_key } guarda la clave (owner/admin) tras comprobarla
 *   DELETE /api/whop-data/connection     → desconecta (owner/admin)
 *   GET    /api/whop-data/subscriptions  → suscripciones, estado y resumen (?refresh=1 sin caché)
 *   GET    /api/whop-data/pay-rules      → tipo de pago fijado por producto y plan (servicios)
 *   PUT    /api/whop-data/pay-rules      → { product, plan, kind } fija o quita (kind vacío) la regla (owner/admin)
 *   GET    /api/whop-data/fx?from=USD&to=COP → tasa de cambio del día (para ver el tablero en tu moneda)
 */

const express = require('express');
const { encryptShopifyToken, decryptShopifyToken } = require('../shopifyTokenCrypto');
const { offerLabel, discountFor } = require('../billing/whopDiscounts');

const WHOP_API = 'https://api.whop.com/api/v1';
const CACHE_MS = 2 * 60 * 1000;
const MAX_PAGES = 20; // 20 × 100 = hasta 2000 registros por lista

/** Caché en memoria por empresa: evita llamar a Whop en cada recarga. */
const cache = new Map();

async function whopGet(apiKey, path) {
  const res = await fetch(`${WHOP_API}${path}`, {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { ok: res.ok, status: res.status, json };
}

function whopError(r) {
  const msg = (r.json && (r.json.error?.message || r.json.message || r.json.error)) || '';
  if (r.status === 401) return 'Whop rechazó la clave de API. Revisa que esté bien copiada y activa.';
  if (r.status === 403) {
    // Whop suele decir qué permiso falta (p. ej. member:basic:read): se muestra tal cual para saber cuál marcar.
    return `La clave de API no tiene permisos suficientes. Dale permiso de lectura de miembros y de pagos.${msg ? ` Whop dice: ${String(msg).slice(0, 200)}` : ''}`;
  }
  return `Whop respondió con un error (${r.status})${msg ? `: ${String(msg).slice(0, 160)}` : ''}.`;
}

/** Recorre todas las páginas de una lista de Whop (paginación por cursor). */
async function whopList(apiKey, path) {
  const out = [];
  let after = null;
  for (let i = 0; i < MAX_PAGES; i += 1) {
    const sep = path.includes('?') ? '&' : '?';
    const r = await whopGet(apiKey, `${path}${sep}first=100${after ? `&after=${encodeURIComponent(after)}` : ''}`);
    if (!r.ok) {
      const err = new Error(whopError(r));
      err.status = r.status;
      throw err;
    }
    const data = Array.isArray(r.json?.data) ? r.json.data : [];
    out.push(...data);
    const pi = r.json?.page_info || r.json?.pagination || {};
    const next = pi.end_cursor || pi.next_cursor || null;
    if (!(pi.has_next_page || pi.next_page) || !next || !data.length) break;
    after = next;
  }
  return out;
}

/** Importe de Whop: número, texto o { amount, currency }. Devuelve unidades (20 = 20 USD). */
function money(v) {
  if (v == null) return { amount: null, currency: null };
  if (typeof v === 'number') return { amount: v, currency: null };
  if (typeof v === 'string') {
    const n = Number(v);
    return { amount: Number.isFinite(n) ? n : null, currency: null };
  }
  if (typeof v === 'object') {
    const n = Number(v.amount ?? v.value);
    return { amount: Number.isFinite(n) ? n : null, currency: v.currency ? String(v.currency).toUpperCase() : null };
  }
  return { amount: null, currency: null };
}

const iso = (v) => {
  if (!v) return null;
  const d = typeof v === 'number' ? new Date(v < 1e12 ? v * 1000 : v) : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/** Normaliza una membresía de Whop (acepta los nombres de campo de las distintas versiones de la API). */
function mapMembership(m, payer) {
  const plan = m.plan && typeof m.plan === 'object' ? m.plan : {};
  const price = money(m.renewal_price ?? plan.renewal_price ?? m.initial_price ?? plan.initial_price);
  const user = m.user && typeof m.user === 'object' ? m.user : {};
  let status = String(m.status || '').toLowerCase();
  if (status === 'active' && m.cancel_at_period_end) status = 'canceling';
  return {
    id: String(m.id || ''),
    status,
    product: (m.product && (m.product.title || m.product.name)) || null,
    plan_id: m.variant_id || plan.id || m.plan_id || null,
    price: price.amount,
    currency: price.currency || (plan.base_currency ? String(plan.base_currency).toUpperCase() : null) || payer?.currency || 'USD',
    period_days: Number(m.billing_period_days ?? plan.billing_period) || null,
    created_at: iso(m.created_at),
    current_period_end: iso(m.current_period_end ?? m.renewal_period_end ?? m.expires_at),
    canceled_at: iso(m.canceled_at),
    promo_code_id: m.promo_code_id || (m.promo_code && m.promo_code.id) || null,
    cancel_at_period_end: Boolean(m.cancel_at_period_end),
    cancellation_reason: m.cancellation_reason || null,
    customer_name: user.name || user.username || payer?.name || null,
    customer_email: user.email || m.email || payer?.email || null,
  };
}

function mapPayment(p) {
  const user = p.user && typeof p.user === 'object' ? p.user : {};
  const total = money(p.usd_total ?? p.total ?? p.final_amount ?? p.amount);
  const status = String(p.status || '').toLowerCase();
  const sub = String(p.substatus || '').toLowerCase();
  const failed = sub === 'failed' || status === 'failed' || Boolean(p.failure_message);
  return {
    id: String(p.id || ''),
    membership_id: p.membership_id || (p.membership && (p.membership.id || p.membership)) || null,
    status: failed ? 'failed' : sub === 'refunded' || Number(p.refunded_amount) > 0 ? 'refunded' : status === 'paid' || sub === 'succeeded' ? 'paid' : status || sub,
    amount: total.amount,
    currency: total.currency || (p.currency ? String(p.currency).toUpperCase() : 'USD'),
    created_at: iso(p.paid_at ?? p.created_at),
    failure_message: p.failure_message || null,
    name: user.name || user.username || null,
    email: p.customer_email || user.email || null,
    // Para agrupar ventas (cursos) y proyectos (servicios): producto, plan y cliente del pago.
    product: (p.product && (p.product.title || p.product.name)) || (p.access_pass && (p.access_pass.title || p.access_pass.name)) || null,
    plan_id: (p.plan && (p.plan.id || (typeof p.plan === 'string' ? p.plan : null))) || p.plan_id || null,
    plan_title: (p.plan && typeof p.plan === 'object' && (p.plan.title || p.plan.name || p.plan.internal_notes)) || null,
    user_id: user.id || p.user_id || null,
    billing_reason: p.billing_reason || null,
    refunded_amount: money(p.refunded_amount).amount,
  };
}

/** Ingreso mensual recurrente: precio de renovación llevado a 30 días, solo de las que siguen cobrándose. */
function monthlyValue(m) {
  if (m.price == null || !['active', 'past_due'].includes(m.status)) return 0;
  const days = m.period_days && m.period_days > 0 ? m.period_days : 30;
  return (m.price * 30) / days;
}

async function loadSubscriptions(apiKey) {
  const [rawMemberships, rawPayments] = await Promise.all([
    whopList(apiKey, '/memberships?direction=desc'),
    whopList(apiKey, '/payments?direction=desc').catch(() => []),
  ]);
  const payments = rawPayments.map(mapPayment);
  // Whop no da el nombre ni el correo en la membresía: se toman del pago más reciente de esa membresía.
  const payerByMembership = new Map();
  for (const p of payments) {
    if (p.membership_id && !payerByMembership.has(p.membership_id)) payerByMembership.set(p.membership_id, p);
  }
  const memberships = rawMemberships.map((m) => mapMembership(m, payerByMembership.get(String(m.id))));
  // Oferta vigente y cupón de cada una (los cupones se consultan una sola vez y se guardan un rato).
  for (const m of memberships) {
    m.offer = offerLabel(m.period_days);
    m.discount = await discountFor((path) => whopGet(apiKey, path), {
      promoId: m.promo_code_id,
      startedAt: m.created_at,
      periodDays: m.period_days,
    });
  }

  const now = Date.now();
  const since30 = now - 30 * 86400000;
  const count = (s) => memberships.filter((m) => m.status === s).length;
  const paid30 = payments.filter((p) => p.status === 'paid' && p.created_at && Date.parse(p.created_at) >= since30);
  const failed30 = payments.filter((p) => p.status === 'failed' && p.created_at && Date.parse(p.created_at) >= since30);
  const canceled30 = memberships.filter((m) => m.canceled_at && Date.parse(m.canceled_at) >= since30).length;
  const currencies = new Set(memberships.map((m) => m.currency).filter(Boolean));

  return {
    memberships,
    // Todos los pagos: los tableros calculan cobros, fallos, ventas y proyectos por rango de fechas
    payments,
    summary: {
      total: memberships.length,
      active: count('active'),
      trialing: count('trialing'),
      past_due: count('past_due'),
      canceling: count('canceling'),
      canceled: memberships.filter((m) => ['canceled', 'expired', 'completed'].includes(m.status)).length,
      mrr: Math.round(memberships.reduce((s, m) => s + monthlyValue(m), 0) * 100) / 100,
      currency: currencies.size === 1 ? [...currencies][0] : 'USD',
      revenue_30d: Math.round(paid30.reduce((s, p) => s + (p.amount || 0), 0) * 100) / 100,
      payments_30d: paid30.length,
      failed_30d: failed30.length,
      canceled_30d: canceled30,
    },
  };
}

/**
 * @param {{ pool: import('pg').Pool, verifyToken: Function, scopeToOrganization: Function, requireRole: Function }} deps
 */
/* ---------- Tasa de cambio (open.er-api.com, gratis y sin clave; se guarda 6 h) ---------- */

const FX_TTL_MS = 6 * 60 * 60 * 1000;
const fxCache = new Map(); // base -> { at, rates, updated }

async function fxRates(base) {
  const hit = fxCache.get(base);
  if (hit && Date.now() - hit.at < FX_TTL_MS) return hit;
  const r = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`, {
    signal: AbortSignal.timeout(10000),
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || j.result !== 'success' || !j.rates) {
    if (hit) return hit; // mejor una tasa de unas horas que ninguna
    throw new Error('No se pudo leer la tasa de cambio.');
  }
  const out = { at: Date.now(), rates: j.rates, updated: j.time_last_update_utc || null };
  fxCache.set(base, out);
  return out;
}

module.exports = function createWhopDataRouter({ pool, verifyToken, scopeToOrganization, requireRole }) {
  const router = express.Router();
  router.use(verifyToken, scopeToOrganization);

  const getRow = async (orgId) =>
    (await pool.query('SELECT * FROM whop_data_connections WHERE organization_id = $1', [orgId])).rows[0] || null;

  router.get('/connection', async (req, res) => {
    try {
      const row = await getRow(req.organizationId);
      if (!row) return res.json({ connected: false });
      res.json({
        connected: true,
        status: row.status,
        account_title: row.account_title,
        account_id: row.account_id,
        last_error: row.last_error,
        last_sync_at: row.last_sync_at,
        created_at: row.created_at,
      });
    } catch (e) {
      console.error('[whop-data] connection', e.message);
      res.status(500).json({ error: 'No se pudo leer la conexión con Whop' });
    }
  });

  router.post('/connection', requireRole('owner', 'admin'), async (req, res) => {
    try {
      const apiKey = String(req.body?.api_key || '').trim();
      if (apiKey.length < 20 || /\s/.test(apiKey)) {
        return res.status(400).json({ error: 'Pega la clave de API de Whop completa.' });
      }
      // Comprueba la clave leyendo una membresía (es lo que necesita KOVO)
      const probe = await whopGet(apiKey, '/memberships?first=1');
      if (!probe.ok) return res.status(400).json({ error: whopError(probe) });
      const me = await whopGet(apiKey, '/accounts/me').catch(() => ({ ok: false }));
      const acc = me.ok && me.json ? me.json : {};
      let enc;
      try {
        enc = encryptShopifyToken(apiKey);
      } catch {
        return res.status(500).json({ error: 'El servidor no tiene configurada la clave de cifrado.' });
      }
      await pool.query(
        `INSERT INTO whop_data_connections
           (organization_id, api_key_enc, account_id, account_title, connected_by, status, last_error, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,'connected',NULL,now(),now())
         ON CONFLICT (organization_id) DO UPDATE SET
           api_key_enc = EXCLUDED.api_key_enc, account_id = EXCLUDED.account_id, account_title = EXCLUDED.account_title,
           connected_by = EXCLUDED.connected_by, status = 'connected', last_error = NULL, updated_at = now()`,
        [req.organizationId, enc, acc.id || null, acc.title || acc.name || null, req.user?.userId || null],
      );
      cache.delete(req.organizationId);
      res.json({ ok: true, account_title: acc.title || acc.name || null });
    } catch (e) {
      console.error('[whop-data] connect', e.message);
      res.status(502).json({ error: 'No se pudo comprobar la clave con Whop. Inténtalo de nuevo en un momento.' });
    }
  });

  router.delete('/connection', requireRole('owner', 'admin'), async (req, res) => {
    try {
      await pool.query('DELETE FROM whop_data_connections WHERE organization_id = $1', [req.organizationId]);
      cache.delete(req.organizationId);
      res.json({ ok: true });
    } catch (e) {
      console.error('[whop-data] disconnect', e.message);
      res.status(500).json({ error: 'No se pudo desconectar Whop' });
    }
  });

  router.get('/pay-rules', async (req, res) => {
    try {
      const { rows } = await pool.query(
        'SELECT product, plan, kind FROM whop_pay_rules WHERE organization_id = $1 ORDER BY product, plan',
        [req.organizationId],
      );
      res.json({ rules: rows });
    } catch (e) {
      console.error('[whop-data] pay-rules', e.message);
      res.status(500).json({ error: 'No se pudieron leer los tipos de pago' });
    }
  });

  router.put('/pay-rules', requireRole('owner', 'admin'), async (req, res) => {
    try {
      const product = String(req.body?.product || '').trim().slice(0, 300);
      const plan = String(req.body?.plan || '').trim().slice(0, 300);
      const kind = String(req.body?.kind || '');
      if (!product) return res.status(400).json({ error: 'Falta el producto.' });
      if (kind === '') {
        await pool.query('DELETE FROM whop_pay_rules WHERE organization_id = $1 AND product = $2 AND plan = $3', [req.organizationId, product, plan]);
        return res.json({ ok: true });
      }
      if (!['anticipo', 'final', 'completo'].includes(kind)) return res.status(400).json({ error: 'Tipo de pago no válido.' });
      await pool.query(
        `INSERT INTO whop_pay_rules (organization_id, product, plan, kind, updated_at) VALUES ($1,$2,$3,$4,now())
         ON CONFLICT (organization_id, product, plan) DO UPDATE SET kind = EXCLUDED.kind, updated_at = now()`,
        [req.organizationId, product, plan, kind],
      );
      res.json({ ok: true });
    } catch (e) {
      console.error('[whop-data] pay-rules put', e.message);
      res.status(500).json({ error: 'No se pudo guardar el tipo de pago' });
    }
  });

  router.get('/subscriptions', async (req, res) => {
    try {
      const row = await getRow(req.organizationId);
      if (!row) return res.status(404).json({ error: 'Whop no está conectado', code: 'not_connected' });
      const hit = cache.get(req.organizationId);
      if (hit && req.query.refresh !== '1' && Date.now() - hit.at < CACHE_MS) return res.json(hit.data);
      const apiKey = decryptShopifyToken(row.api_key_enc);
      try {
        const data = { ...(await loadSubscriptions(apiKey)), synced_at: new Date().toISOString() };
        cache.set(req.organizationId, { at: Date.now(), data });
        await pool.query(
          `UPDATE whop_data_connections SET status='connected', last_error=NULL, last_sync_at=now(), updated_at=now()
           WHERE organization_id=$1`,
          [req.organizationId],
        );
        res.json(data);
      } catch (e) {
        const st = e.status === 401 || e.status === 403 ? 'reauth' : 'error';
        await pool.query(
          'UPDATE whop_data_connections SET status=$2, last_error=$3, updated_at=now() WHERE organization_id=$1',
          [req.organizationId, st, String(e.message).slice(0, 500)],
        );
        res.status(502).json({ error: e.message, code: st });
      }
    } catch (e) {
      console.error('[whop-data] subscriptions', e.message);
      res.status(500).json({ error: 'No se pudieron leer las suscripciones de Whop' });
    }
  });

  router.get('/fx', async (req, res) => {
    const from = String(req.query.from || 'USD').toUpperCase();
    const to = String(req.query.to || 'USD').toUpperCase();
    if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) return res.status(400).json({ error: 'Moneda no válida.' });
    if (from === to) return res.json({ from, to, rate: 1, updated: null });
    try {
      const fx = await fxRates(from);
      const rate = Number(fx.rates[to]);
      if (!Number.isFinite(rate) || rate <= 0) return res.status(404).json({ error: `No hay tasa de ${from} a ${to}.` });
      res.json({ from, to, rate, updated: fx.updated });
    } catch (e) {
      res.status(502).json({ error: e.message });
    }
  });

  return router;
};
