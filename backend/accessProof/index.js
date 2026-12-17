'use strict';

/**
 * Comprobantes de acceso: registra aceptación de términos, activación y uso de Kovo por empresa,
 * para poder demostrar a la pasarela de pagos que el cliente recibió el servicio.
 */

const express = require('express');
const mail = require('../mailService');

const TERMS_VERSION = '1.0';
const THROTTLE_MS = 5 * 60 * 1000;
const lastTouch = new Map();

function clientIp(req) {
  const cf = req.headers && req.headers['cf-connecting-ip'];
  return String(cf || req.ip || (req.socket && req.socket.remoteAddress) || '').slice(0, 64) || null;
}

/** Anota que este usuario usó esta empresa hoy. Nunca lanza ni retrasa la petición. */
function trackActivity(pool, req, now = Date.now()) {
  const userId = req.user && req.user.userId;
  const orgId = req.organizationId;
  if (!userId || !orgId) return null;
  const key = `${userId}:${orgId}`;
  if (now - (lastTouch.get(key) || 0) < THROTTLE_MS) return null;
  if (lastTouch.size > 20000) lastTouch.clear();
  lastTouch.set(key, now);
  return pool
    .query(
      `INSERT INTO access_activity_days AS a (user_id, organization_id, day, ip)
       VALUES ($1, $2, (now() AT TIME ZONE 'America/Bogota')::date, $3)
       ON CONFLICT (user_id, organization_id, day) DO UPDATE
         SET sessions = a.sessions + CASE WHEN a.last_seen_at < now() - interval '30 minutes' THEN 1 ELSE 0 END,
             last_seen_at = now()`,
      [userId, orgId, clientIp(req)],
    )
    .catch((e) => console.warn('[comprobantes] actividad no registrada:', e.message));
}

async function recordTerms(pool, userId, req) {
  await pool.query(
    'UPDATE users SET terms_accepted_at = now(), terms_version = $2, terms_ip = $3 WHERE id = $1',
    [userId, TERMS_VERSION, clientIp(req)],
  );
}

const OWNER_SQL = `
  SELECT u.* FROM organization_members m JOIN users u ON u.id = m.user_id
   WHERE m.organization_id = o.id AND m.role = 'owner' AND m.is_active
   ORDER BY u.id LIMIT 1`;

/** Tras un aviso de Whop: si la empresa se acaba de activar, guarda la fecha y manda el correo una sola vez. */
async function onWhopApplied(pool, orgId, sendMail = mail.sendAccessActiveEmail) {
  if (!orgId) return;
  const claimed = await pool.query(
    `UPDATE organizations
        SET access_activated_at = COALESCE(access_activated_at, now()), access_email_sent_at = now()
      WHERE id = $1 AND access_email_sent_at IS NULL
        AND subscription_status = 'active' AND whop_membership_id IS NOT NULL
        AND plan_activated_at > now() - interval '1 hour'
      RETURNING id`,
    [orgId],
  );
  if (!claimed.rowCount) return;
  const { rows } = await pool.query(
    `SELECT w.email, w.name FROM organizations o JOIN LATERAL (${OWNER_SQL}) w ON true WHERE o.id = $1`,
    [orgId],
  );
  if (!rows[0]) return;
  const r = await sendMail({ to: rows[0].email, name: rows[0].name });
  if (!r.ok) console.warn('[comprobantes] correo de acceso activo no enviado:', r.error || 'correo sin configurar');
}

const iso = (v) => (v ? new Date(v).toISOString() : null);

function toRow(r, planLabel, ownEmails) {
  const integrations = [
    r.has_shopify && 'Shopify',
    r.has_meta && 'Meta Ads',
    r.has_pancake && 'Pancake',
    r.has_dropi && 'Dropi',
  ].filter(Boolean);
  const active = r.subscription_status === 'active' && r.subscription_expires_at && new Date(r.subscription_expires_at) > new Date();
  const sessions = Number(r.sessions) || 0;
  let state = 'incompleta';
  if (ownEmails.has(String(r.email || '').trim().toLowerCase())) state = 'propia';
  else if (sessions > 0 && integrations.length) state = 'completa';
  else if (sessions > 0) state = 'sin_conectar';
  else state = 'sin_ingresos';
  return {
    id: r.id,
    company: r.company,
    name: r.name,
    email: r.email,
    plan: planLabel(r.whop_plan_id),
    membership_id: r.whop_membership_id,
    active: Boolean(active),
    state,
    created_at: iso(r.user_created_at),
    terms_accepted_at: iso(r.terms_accepted_at),
    terms_version: r.terms_version,
    terms_ip: r.terms_ip,
    activated_at: iso(r.access_activated_at || r.plan_activated_at),
    access_email_sent_at: iso(r.access_email_sent_at),
    last_payment_at: iso(r.last_payment_at),
    reminder_sent_at: iso(r.access_reminder_sent_at),
    integrations,
    sessions,
    active_days: Number(r.active_days) || 0,
    first_seen_at: iso(r.first_seen_at),
    last_seen_at: iso(r.last_seen_at),
    first_ip: r.first_ip || null,
  };
}

function router({ pool, verifyToken, isAdminEmail, ownEmails, planLabel }) {
  const r = express.Router();
  const own = new Set(ownEmails.map((e) => e.toLowerCase()));
  const onlyAdmin = (req, res, next) =>
    isAdminEmail(req.user && req.user.email) ? next() : res.status(403).json({ error: 'No tienes permisos para ver los comprobantes' });

  r.get('/', verifyToken, onlyAdmin, async (req, res) => {
    try {
      // El uso solo cuenta a las personas de esa empresa; las visitas de soporte del admin no cuentan.
      const { rows } = await pool.query(
        `SELECT o.id, o.name AS company, o.subscription_status, o.subscription_expires_at,
                o.whop_membership_id, o.whop_plan_id, o.plan_activated_at, o.last_payment_at,
                o.access_activated_at, o.access_email_sent_at, o.access_reminder_sent_at,
                w.name, w.email, w.created_at AS user_created_at, w.terms_accepted_at, w.terms_version, w.terms_ip,
                EXISTS (SELECT 1 FROM shopify_connections c WHERE c.organization_id = o.id AND c.status = 'connected') AS has_shopify,
                EXISTS (SELECT 1 FROM meta_connections c WHERE c.organization_id = o.id AND c.status = 'connected') AS has_meta,
                EXISTS (SELECT 1 FROM pancake_connections c WHERE c.organization_id = o.id AND c.status = 'connected') AS has_pancake,
                EXISTS (SELECT 1 FROM dropi_connections c WHERE c.organization_id = o.id AND c.status = 'connected') AS has_dropi,
                act.*
           FROM organizations o
           JOIN LATERAL (${OWNER_SQL}) w ON true
           LEFT JOIN LATERAL (
             SELECT COALESCE(SUM(a.sessions), 0)::int AS sessions,
                    COUNT(DISTINCT a.day) FILTER (WHERE a.day > (now() AT TIME ZONE 'America/Bogota')::date - 30)::int AS active_days,
                    MIN(a.first_seen_at) AS first_seen_at,
                    MAX(a.last_seen_at) AS last_seen_at,
                    (array_agg(a.ip ORDER BY a.first_seen_at))[1] AS first_ip
               FROM access_activity_days a JOIN users au ON au.id = a.user_id
              WHERE a.organization_id = o.id
                AND (au.id = w.id OR NOT (lower(trim(au.email)) = ANY($1::text[])))
           ) act ON true
          WHERE o.whop_membership_id IS NOT NULL AND o.whop_transferred_to IS NULL AND o.deleted_at IS NULL
          ORDER BY COALESCE(o.access_activated_at, o.plan_activated_at) DESC NULLS LAST, o.id DESC`,
        [[...own]],
      );
      res.json({ customers: rows.map((x) => toRow(x, planLabel, own)) });
    } catch (e) {
      console.error('[comprobantes]', e);
      res.status(500).json({ error: 'No se pudieron leer los comprobantes' });
    }
  });

  r.post('/:id/recordatorio', verifyToken, onlyAdmin, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Empresa no válida' });
    try {
      const claimed = await pool.query(
        `UPDATE organizations o SET access_reminder_sent_at = now()
          WHERE o.id = $1 AND o.subscription_status = 'active' AND o.subscription_expires_at > now()
            AND o.whop_membership_id IS NOT NULL AND o.whop_transferred_to IS NULL AND o.deleted_at IS NULL
            AND (o.access_reminder_sent_at IS NULL OR o.access_reminder_sent_at < now() - interval '24 hours')
          RETURNING o.id`,
        [id],
      );
      if (!claimed.rowCount) return res.status(409).json({ error: 'Ya le escribiste en las últimas 24 horas o su suscripción no está activa.' });
      const { rows } = await pool.query(
        `SELECT w.email, w.name FROM organizations o JOIN LATERAL (${OWNER_SQL}) w ON true WHERE o.id = $1`,
        [id],
      );
      const sent = rows[0] ? await mail.sendAccessReminderEmail({ to: rows[0].email, name: rows[0].name }) : { ok: false };
      if (!sent.ok) {
        await pool.query('UPDATE organizations SET access_reminder_sent_at = NULL WHERE id = $1', [id]);
        return res.status(502).json({ error: 'No se pudo enviar el correo. Revisa la configuración de correo.' });
      }
      res.json({ ok: true });
    } catch (e) {
      console.error('[comprobantes/recordatorio]', e);
      res.status(500).json({ error: 'No se pudo enviar el recordatorio' });
    }
  });

  return r;
}

module.exports = { router, trackActivity, recordTerms, onWhopApplied, toRow, clientIp, TERMS_VERSION };
