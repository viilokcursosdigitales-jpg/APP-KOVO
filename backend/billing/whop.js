'use strict';

/**
 * Suscripción a Kovo con Whop.
 * - Cada empresa paga con un enlace de pago propio (checkout configuration) que lleva
 *   metadata.kovo_org_id. Whop copia esa metadata a la membresía.
 * - El plan de Whop define el precio (20 USD/mes). No hay prueba gratis: los descuentos son cupones de Whop.
 * - Webhook (Standard Webhooks): eventos que hay que marcar en Whop:
 *   membership.activated / membership.updated → activa hasta current_period_end (o la corta);
 *   payment.succeeded (cobro > 0) → alarga el acceso al menos 32 días (renovaciones);
 *   membership.cancel_at_period_end_changed → solo lo anota, el acceso sigue hasta la fecha pagada;
 *   membership.deactivated → corta el acceso.
 *   Si no llega ningún aviso, el acceso caduca solo en subscription_expires_at.
 * Docs: https://docs.whop.com/developer/guides/webhooks
 *
 * Variables de entorno:
 *   WHOP_API_KEY          clave de API de la empresa en Whop (Developer → API keys)
 *   WHOP_PLAN_ID          plan mensual: 20 USD/mes con 3 días de prueba (plan_…)
 *   WHOP_PLAN_ID_3M       opcional, plan de 3 meses (54 USD, sin prueba)
 *   WHOP_PLAN_ID_6M       opcional, plan de 6 meses (102 USD, sin prueba)
 *   WHOP_PLAN_ID_12M      opcional, plan de 12 meses (180 USD, sin prueba)
 *   WHOP_PLAN_ID_NOW      opcional, mensual SIN prueba (20 USD/mes) para quien ya está en prueba y quiere pagar ya
 *   WHOP_WEBHOOK_SECRET   secreto del webhook (ws_…)
 *   WHOP_ACCOUNT_ID       opcional, id de la empresa en Whop (biz_…)
 *   WHOP_REDIRECT_URL     opcional, a dónde vuelve el cliente tras pagar
 */

const crypto = require('crypto');
const { discountFor } = require('./whopDiscounts');

const WHOP_API = 'https://api.whop.com/api/v1';
const TIMESTAMP_TOLERANCE_SEC = 5 * 60;
/** Días para pagar tras un cobro fallido (contados desde el primer fallo) antes de cortar el acceso. */
const PAST_DUE_GRACE_DAYS = 7;

/** Oferta Kovo por empresa. Los precios son los que se muestran; el cobro real lo define cada plan en Whop. */
const PLAN_CATALOG = [
  { key: 'monthly', months: 1, price: 20, listPrice: null, trialDays: 0, env: 'WHOP_PLAN_ID', label: 'Mensual' },
  { key: 'quarterly', months: 3, price: 54, listPrice: 60, trialDays: 0, env: 'WHOP_PLAN_ID_3M', label: '3 meses' },
  { key: 'semiannual', months: 6, price: 102, listPrice: 120, trialDays: 0, env: 'WHOP_PLAN_ID_6M', label: '6 meses', popular: true },
  { key: 'annual', months: 12, price: 180, listPrice: 240, trialDays: 0, env: 'WHOP_PLAN_ID_12M', label: '12 meses' },
];

function planIdFor(entry) {
  return String(process.env[entry.env] || '').trim();
}

/** Mensual sin prueba: para pasar a pago en mitad de la prueba gratis. */
function payNowMonthlyPlanId() {
  return String(process.env.WHOP_PLAN_ID_NOW || '').trim();
}

/** Clave del plan (monthly, quarterly…) a partir del id de Whop. */
function planKeyForPlanId(planId) {
  const id = String(planId || '').trim();
  if (!id) return null;
  if (id === payNowMonthlyPlanId()) return 'monthly';
  const hit = PLAN_CATALOG.find((p) => planIdFor(p) === id);
  return hit ? hit.key : null;
}

/** Planes para la pantalla de precios (sin ids internos). */
function listPlans() {
  const hasKey = Boolean(String(process.env.WHOP_API_KEY || '').trim());
  return PLAN_CATALOG.map((p) => ({
    key: p.key,
    label: p.label,
    months: p.months,
    price: p.price,
    listPrice: p.listPrice,
    monthlyEquivalent: Math.round((p.price / p.months) * 100) / 100,
    savingsPct: p.listPrice ? Math.round((1 - p.price / p.listPrice) * 100) : 0,
    trialDays: p.trialDays,
    popular: Boolean(p.popular),
    available: Boolean(planIdFor(p)) && hasKey,
    // Pagar ya estando en prueba: el mensual necesita su versión sin prueba; los demás no tienen prueba.
    payNowAvailable: hasKey && Boolean(p.trialDays ? payNowMonthlyPlanId() : planIdFor(p)),
  }));
}

/** Meses que paga un plan de Whop (por su id). null si no es de la oferta. */
function monthsForPlanId(planId) {
  const id = String(planId || '').trim();
  if (!id) return null;
  if (id === payNowMonthlyPlanId()) return 1;
  const hit = PLAN_CATALOG.find((p) => planIdFor(p) === id);
  return hit ? hit.months : null;
}

function whopConfigured() {
  return Boolean(String(process.env.WHOP_API_KEY || '').trim() && String(process.env.WHOP_PLAN_ID || '').trim());
}

function redirectUrl() {
  const base = String(process.env.PUBLIC_APP_URL || 'https://kovo.services').replace(/\/$/, '');
  return String(process.env.WHOP_REDIRECT_URL || `${base}/inicio?pago=whop`).trim();
}

async function whopRequest(method, path, body) {
  const res = await fetch(`${WHOP_API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${String(process.env.WHOP_API_KEY || '').trim()}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { ok: res.ok, status: res.status, json, text };
}

/**
 * Crea un enlace de pago de Whop para una empresa de Kovo.
 * @returns {Promise<string>} purchase_url
 */
async function createCheckoutUrl({ organizationId, userId, email, planKey, payNow = false }) {
  const entry = PLAN_CATALOG.find((p) => p.key === planKey) || PLAN_CATALOG[0];
  // El mensual usa el plan de Whop sin prueba (WHOP_PLAN_ID_NOW). El plan antiguo con prueba solo se reconoce.
  const planId = (entry.key === 'monthly' && payNowMonthlyPlanId()) || planIdFor(entry);
  if (!planId) {
    const err = new Error(`El plan «${entry.label}» todavía no está disponible.`);
    err.code = 'plan_not_available';
    throw err;
  }
  const metadata = {
    kovo_org_id: String(organizationId),
    kovo_user_id: String(userId || ''),
    kovo_email: String(email || ''),
    kovo_plan: entry.key,
    kovo_pay_now: payNow ? '1' : '0',
  };
  const base = { metadata, redirect_url: redirectUrl() };
  const accountId = String(process.env.WHOP_ACCOUNT_ID || '').trim();
  if (accountId) base.account_id = accountId;

  // La API actual llama "variant" al plan; versiones anteriores usan plan_id.
  const attempts = [{ ...base, variant_id: planId }, { ...base, plan_id: planId }];
  let last = null;
  for (const body of attempts) {
    last = await whopRequest('POST', '/checkout_configurations', body);
    const url = last.json && (last.json.purchase_url || (last.json.data && last.json.data.purchase_url));
    if (last.ok && url) return url;
    if (last.status === 401 || last.status === 403) break;
  }
  const msg = (last && last.json && (last.json.message || (last.json.error && last.json.error.message))) || (last && last.text) || 'sin respuesta';
  throw new Error(`Whop no creó el enlace de pago (HTTP ${last ? last.status : '?'}): ${String(msg).slice(0, 300)}`);
}

/* ---------- Webhook ---------- */

function signingKeys(secret) {
  const s = String(secret || '').trim();
  const keys = [Buffer.from(s, 'utf8')];
  // Formato Standard Webhooks "whsec_<base64>"
  if (s.startsWith('whsec_')) keys.push(Buffer.from(s.slice(6), 'base64'));
  // Por si el secreto se guardó sin prefijo y en base64
  if (/^[A-Za-z0-9+/=]+$/.test(s) && s.length % 4 === 0) keys.push(Buffer.from(s, 'base64'));
  return keys;
}

/**
 * Verifica la firma Standard Webhooks: HMAC-SHA256 de "{id}.{timestamp}.{body}" en base64, cabecera "v1,<firma>".
 * @returns {{ ok: boolean, reason?: string }}
 */
function verifyWebhook(rawBody, headers, secret, nowSec = Math.floor(Date.now() / 1000)) {
  const id = headers['webhook-id'];
  const ts = headers['webhook-timestamp'];
  const sigHeader = headers['webhook-signature'];
  if (!id || !ts || !sigHeader) return { ok: false, reason: 'faltan cabeceras webhook-*' };
  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum) || Math.abs(nowSec - tsNum) > TIMESTAMP_TOLERANCE_SEC) {
    return { ok: false, reason: 'timestamp fuera de margen' };
  }
  const body = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody || '');
  const signedContent = `${id}.${ts}.${body}`;
  const provided = String(sigHeader)
    .split(' ')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => (p.includes(',') ? p.split(',')[1] : p));
  for (const key of signingKeys(secret)) {
    const expected = crypto.createHmac('sha256', key).update(signedContent).digest('base64');
    const eb = Buffer.from(expected);
    for (const sig of provided) {
      const sb = Buffer.from(sig);
      if (sb.length === eb.length && crypto.timingSafeEqual(sb, eb)) return { ok: true };
    }
  }
  return { ok: false, reason: 'firma no válida' };
}

const ACCESS_STATUSES = new Set(['trialing', 'active', 'completed']);

/** Busca la empresa de Kovo: por metadata, por membresía ya guardada o por el correo del usuario de Whop. */
async function resolveOrganizationId(pool, m) {
  const meta = (m && m.metadata) || {};
  // Primero la empresa que tiene hoy la membresía: si se eliminó una empresa y su pago pasó a otra nueva,
  // la metadata de Whop sigue apuntando a la eliminada.
  if (m && m.id) {
    const q = await pool.query('SELECT id FROM organizations WHERE whop_membership_id = $1 LIMIT 1', [String(m.id)]);
    if (q.rows[0]) return q.rows[0].id;
  }
  const metaOrg = Number(meta.kovo_org_id);
  if (Number.isInteger(metaOrg) && metaOrg > 0) {
    const q = await pool.query('SELECT id, whop_transferred_to FROM organizations WHERE id = $1', [metaOrg]);
    if (q.rows[0]) return q.rows[0].whop_transferred_to || q.rows[0].id;
  }
  let email = (m && (m.email || (m.user && m.user.email))) || meta.kovo_email || null;
  const userId = m && (m.user_id || (m.user && m.user.id));
  if (!email && userId && process.env.WHOP_API_KEY) {
    try {
      const r = await whopRequest('GET', `/users/${encodeURIComponent(userId)}`);
      email = r.ok && r.json ? r.json.email || (r.json.data && r.json.data.email) : null;
    } catch {
      email = null;
    }
  }
  if (email) {
    // Solo si el correo es dueño de una única empresa: con varias empresas no se adivina cuál pagó.
    const q = await pool.query(
      `SELECT m.organization_id
       FROM users u JOIN organization_members m ON m.user_id = u.id
       WHERE lower(trim(u.email)) = lower(trim($1)) AND m.role = 'owner' AND m.is_active = true`,
      [email],
    );
    if (q.rows.length === 1) return q.rows[0].organization_id;
  }
  return null;
}

/**
 * Aplica un evento de Whop. Devuelve un resumen para el log.
 * @param {import('pg').Pool} pool
 * @param {{ id?: string, type: string, data: object }} event
 */
const MEMBERSHIP_EVENTS = new Set([
  'membership.activated',
  'membership.updated',
  'membership.deactivated',
  'membership.cancel_at_period_end_changed',
]);
const PAYMENT_EVENTS = new Set(['payment.succeeded', 'payment.failed']);
const PAID_PERIOD_DAYS = 32; // plan mensual + margen
const DAYS_PER_MONTH = 30.5;

async function cancelWhopMembership(membershipId, mode) {
  if (!String(process.env.WHOP_API_KEY || '').trim()) return { ok: false, status: 0 };
  const path = `/memberships/${encodeURIComponent(membershipId)}/cancel`;
  let r = await whopRequest('POST', path, { cancellation_mode: mode });
  if (!r.ok && r.status !== 401 && r.status !== 403 && r.status !== 404) r = await whopRequest('POST', path);
  return { ok: r.ok, status: r.status };
}

/**
 * Si la empresa pagó una membresía nueva (p. ej. pasó de la prueba al plan anual), cancela la anterior en Whop
 * para que no se cobre dos veces: en prueba, al momento; si ya estaba pagada, al final de su periodo.
 * La anterior queda en whop_previous_membership_id y sus avisos se ignoran.
 */
async function supersedePreviousMembership(pool, orgId, newMembershipId) {
  if (!newMembershipId) return null;
  const q = await pool.query(
    'SELECT whop_membership_id, whop_status FROM organizations WHERE id = $1',
    [orgId],
  );
  const org = q.rows[0];
  const oldId = org && org.whop_membership_id ? String(org.whop_membership_id) : null;
  if (!oldId || oldId === String(newMembershipId)) return null;
  // En prueba o con un cobro fallido pendiente se cancela ya: si no, Whop seguiría reintentando el cobro
  // de la membresía vieja y cobraría dos veces.
  const oldStatus = String(org.whop_status || '').toLowerCase();
  const mode = oldStatus === 'trialing' || oldStatus === 'past_due' ? 'immediate' : 'at_period_end';
  await pool.query('UPDATE organizations SET whop_previous_membership_id = $2 WHERE id = $1', [orgId, oldId]);
  try {
    const r = await cancelWhopMembership(oldId, mode);
    if (!r.ok) console.error(`[whop] no se pudo cancelar la membresía anterior ${oldId} (HTTP ${r.status}); cancélala a mano en Whop`);
    return { cancelled: oldId, mode, ok: r.ok };
  } catch (e) {
    console.error(`[whop] error cancelando la membresía anterior ${oldId}:`, e.message);
    return { cancelled: oldId, mode, ok: false };
  }
}

async function isPreviousMembership(pool, orgId, membershipId) {
  if (!membershipId) return false;
  const q = await pool.query('SELECT whop_previous_membership_id FROM organizations WHERE id = $1', [orgId]);
  return Boolean(q.rows[0] && q.rows[0].whop_previous_membership_id === String(membershipId));
}

function firstPositiveNumber(...values) {
  for (const v of values) {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

function membershipPlanId(m) {
  const id = (m && (m.variant_id || m.plan_id || (m.plan && m.plan.id) || (m.variant && m.variant.id))) || null;
  return id ? String(id) : null;
}

/** Motivo del rechazo tal como lo da Whop (el banco o la pasarela). */
function paymentFailureReason(p) {
  const v = p.failure_message || p.failure_reason || p.decline_reason || p.decline_message || p.status_message || p.substatus || null;
  return v ? String(v).slice(0, 300) : null;
}

/**
 * Cobro fallido. Se guarda el motivo para mostrárselo al cliente. Si la empresa ya tenía acceso con esa
 * membresía (fin de la prueba o renovación), le quedan PAST_DUE_GRACE_DAYS días desde el primer fallo para pagar.
 */
async function applyPaymentFailedEvent(pool, type, p) {
  const membership = p.membership && typeof p.membership === 'object' ? p.membership : {};
  const membershipId = membership.id || p.membership_id || (typeof p.membership === 'string' ? p.membership : null);
  const orgId = await resolveOrganizationId(pool, {
    id: membershipId,
    metadata: { ...(p.metadata || {}), ...(membership.metadata || {}) },
    user_id: p.user_id || (p.user && p.user.id),
    user: p.user,
    email: p.email || (p.user && p.user.email),
  });
  if (!orgId) return { ignored: true, type, reason: 'empresa no encontrada', membership: membershipId };
  if (await isPreviousMembership(pool, orgId, membershipId)) {
    return { ignored: true, type, reason: 'membresía anterior (ya se cambió de plan)', membership: membershipId };
  }
  const reason = paymentFailureReason(p);
  const { rows } = await pool.query(
    `UPDATE organizations
        SET payment_failure_reason = COALESCE($2, payment_failure_reason, 'El pago fue rechazado'),
            payment_failed_at = COALESCE(payment_failed_at, now()),
            whop_status = CASE
              WHEN subscription_status = 'active' AND ($3::text IS NULL OR whop_membership_id = $3::text) THEN 'past_due'
              ELSE whop_status END,
            subscription_expires_at = CASE
              WHEN subscription_status = 'active' AND ($3::text IS NULL OR whop_membership_id = $3::text)
                THEN COALESCE(payment_failed_at, now()) + ($4::text || ' days')::interval
              ELSE subscription_expires_at END
      WHERE id = $1
      RETURNING subscription_expires_at, whop_status`,
    [orgId, reason, membershipId ? String(membershipId) : null, String(PAST_DUE_GRACE_DAYS)],
  );
  return { orgId, type, reason, until: rows[0] && rows[0].subscription_expires_at, whop_status: rows[0] && rows[0].whop_status };
}

/** Pago cobrado (renovación o primer cobro tras la prueba): alarga el acceso un mes. */
async function applyPaymentEvent(pool, type, p) {
  if (type === 'payment.failed') return applyPaymentFailedEvent(pool, type, p);
  const amount = firstPositiveNumber(p.total, p.final_amount, p.usd_total, p.subtotal, p.amount);
  if (!amount) return { ignored: true, type, reason: 'pago de 0 (prueba gratis)' };
  const membership = p.membership && typeof p.membership === 'object' ? p.membership : {};
  const membershipId = membership.id || p.membership_id || (typeof p.membership === 'string' ? p.membership : null);
  const lookup = {
    id: membershipId,
    metadata: { ...(p.metadata || {}), ...(membership.metadata || {}) },
    user_id: p.user_id || (p.user && p.user.id),
    user: p.user,
    email: p.email || (p.user && p.user.email),
  };
  const orgId = await resolveOrganizationId(pool, lookup);
  if (!orgId) return { ignored: true, type, reason: 'empresa no encontrada', membership: membershipId };
  if (await isPreviousMembership(pool, orgId, membershipId)) {
    return { ignored: true, type, reason: 'membresía anterior (ya se cambió de plan)', membership: membershipId };
  }
  const switched = await supersedePreviousMembership(pool, orgId, membershipId);
  const periodEnd = membership.current_period_end ? new Date(membership.current_period_end) : null;
  const planId = (p.plan && p.plan.id) || p.plan_id || membership.plan_id || membership.variant_id || (membership.plan && membership.plan.id) || null;
  let months = monthsForPlanId(planId);
  if (!months && membershipId) {
    const q = await pool.query('SELECT whop_plan_id FROM organizations WHERE whop_membership_id = $1 LIMIT 1', [String(membershipId)]);
    months = monthsForPlanId(q.rows[0] && q.rows[0].whop_plan_id);
  }
  const paidDays = months && months > 1 ? Math.ceil(months * DAYS_PER_MONTH) + 2 : PAID_PERIOD_DAYS;
  const minUntil = new Date(Date.now() + paidDays * 86400000);
  const until = periodEnd && !Number.isNaN(periodEnd.getTime()) && periodEnd > minUntil ? periodEnd : minUntil;
  await pool.query(
    `UPDATE organizations
        SET plan = 'pro',
            subscription_status = 'active',
            subscription_expires_at = GREATEST(COALESCE(subscription_expires_at, now()), $2::timestamptz),
            plan_activated_at = COALESCE(plan_activated_at, now()),
            last_payment_at = now(),
            whop_membership_id = COALESCE($3, whop_membership_id),
            whop_plan_id = COALESCE($4, whop_plan_id),
            whop_status = 'active',
            payment_failed_at = NULL,
            payment_failure_reason = NULL
      WHERE id = $1`,
    [orgId, until.toISOString(), membershipId ? String(membershipId) : null, planId ? String(planId) : null],
  );
  return { orgId, type, until: until.toISOString(), switched };
}

async function applyWhopEvent(pool, event) {
  const type = String(event && event.type || '');
  if (PAYMENT_EVENTS.has(type)) return applyPaymentEvent(pool, type, event.data || {});
  if (!MEMBERSHIP_EVENTS.has(type)) {
    return { ignored: true, type };
  }
  const m = event.data || {};

  // La baja se programa para fin de periodo: el acceso sigue hasta la fecha ya guardada.
  if (type === 'membership.cancel_at_period_end_changed') {
    const orgId = await resolveOrganizationId(pool, m);
    if (!orgId) return { ignored: true, type, reason: 'empresa no encontrada', membership: m.id };
    if (await isPreviousMembership(pool, orgId, m.id)) {
      return { ignored: true, type, reason: 'membresía anterior (ya se cambió de plan)', membership: m.id };
    }
    const flag = m.cancel_at_period_end ? 'cancel_at_period_end' : String(m.status || 'active').toLowerCase();
    await pool.query('UPDATE organizations SET whop_status = $2 WHERE id = $1', [orgId, flag]);
    return { orgId, type, whop_status: flag };
  }
  // Perdió el acceso en Whop: se corta en Kovo aunque el estado venga vacío.
  if (type === 'membership.deactivated' && ACCESS_STATUSES.has(String(m.status || '').toLowerCase())) {
    m.status = 'expired';
  }
  if (type === 'membership.deactivated' && !m.status) m.status = 'expired';
  const status = String(m.status || '').toLowerCase();
  const orgId = await resolveOrganizationId(pool, m);
  if (!orgId) return { ignored: true, type, reason: 'empresa no encontrada', membership: m.id };
  if (await isPreviousMembership(pool, orgId, m.id)) {
    return { ignored: true, type, reason: 'membresía anterior (ya se cambió de plan)', membership: m.id };
  }

  const periodEnd = m.current_period_end || m.renewal_period_end || m.expires_at || null;
  const periodEndDate = periodEnd ? new Date(periodEnd) : null;
  const validEnd = periodEndDate && !Number.isNaN(periodEndDate.getTime()) ? periodEndDate : null;

  if (ACCESS_STATUSES.has(status) || (type === 'membership.activated' && !status)) {
    // Membresía nueva ya pagada (no otra prueba) → se cancela la anterior
    if (status !== 'trialing') await supersedePreviousMembership(pool, orgId, m.id);
    const planMonths = monthsForPlanId(membershipPlanId(m)) || 1;
    const until = validEnd || new Date(Date.now() + Math.ceil(planMonths * DAYS_PER_MONTH) * 86400000);
    await pool.query(
      `UPDATE organizations
          SET plan = 'pro',
              subscription_status = 'active',
              subscription_expires_at = $2,
              plan_activated_at = COALESCE(plan_activated_at, now()),
              trial_started_at = COALESCE(trial_started_at, now()),
              last_payment_at = CASE WHEN $3 = 'active' THEN now() ELSE last_payment_at END,
              whop_membership_id = $4,
              whop_plan_id = COALESCE($5, whop_plan_id),
              whop_status = $3,
              payment_failed_at = CASE WHEN $3 = 'active' THEN NULL ELSE payment_failed_at END,
              payment_failure_reason = CASE WHEN $3 = 'active' THEN NULL ELSE payment_failure_reason END
        WHERE id = $1`,
      [orgId, until.toISOString(), status || 'active', m.id ? String(m.id) : null, membershipPlanId(m)],
    );
    return { orgId, status, until: until.toISOString() };
  }

  if (status === 'past_due') {
    // Gracia contada desde el primer cobro fallido: los reintentos de Whop no la alargan.
    const { rows } = await pool.query(
      `UPDATE organizations SET subscription_status = 'active',
              payment_failed_at = COALESCE(payment_failed_at, now()),
              payment_failure_reason = COALESCE(payment_failure_reason, 'El pago fue rechazado'),
              subscription_expires_at = COALESCE(payment_failed_at, now()) + ($2::text || ' days')::interval,
              whop_membership_id = COALESCE($3, whop_membership_id), whop_status = 'past_due'
        WHERE id = $1
        RETURNING subscription_expires_at`,
      [orgId, String(PAST_DUE_GRACE_DAYS), m.id ? String(m.id) : null],
    );
    return { orgId, status, until: rows[0] && rows[0].subscription_expires_at };
  }

  // canceled, expired, unresolved…: se corta el acceso
  await pool.query(
    `UPDATE organizations SET plan = 'free', subscription_status = 'expired', subscription_expires_at = now(),
            whop_membership_id = COALESCE($2, whop_membership_id), whop_status = $3
      WHERE id = $1`,
    [orgId, m.id ? String(m.id) : null, status || 'canceled'],
  );
  return { orgId, status };
}

const membershipCache = new Map();

/** Descuento con el que entró una membresía de Kovo; null si no usó cupón. */
async function membershipDiscount(membershipId) {
  if (!membershipId || !String(process.env.WHOP_API_KEY || '').trim()) return null;
  const get = (path) => whopRequest('GET', path);
  let hit = membershipCache.get(membershipId);
  if (!hit || Date.now() - hit.at > 10 * 60 * 1000) {
    try {
      const r = await get(`/memberships/${encodeURIComponent(membershipId)}`);
      if (!r.ok || !r.json) return { error: r.status === 401 || r.status === 403 ? 'permiso' : 'whop' };
      hit = { at: Date.now(), m: r.json.data || r.json };
      membershipCache.set(membershipId, hit);
    } catch {
      return { error: 'whop' };
    }
  }
  const { m } = hit;
  return discountFor(get, {
    promoId: m.promo_code_id || (m.promo_code && m.promo_code.id),
    startedAt: m.created_at,
    periodDays: m.billing_period_days,
  });
}

module.exports = {
  membershipDiscount,
  PAST_DUE_GRACE_DAYS,
  PLAN_CATALOG,
  listPlans,
  planKeyForPlanId,
  monthsForPlanId,
  whopConfigured,
  createCheckoutUrl,
  verifyWebhook,
  applyWhopEvent,
  cancelWhopMembership,
};
