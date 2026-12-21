'use strict';

/**
 * Automatización de procesos (solo empresas de servicios).
 *   GET  /api/automatizacion                         → conexión al CRM, dirección del webhook, recetas, campos y actividad
 *   PUT  /api/automatizacion/config                  → modo, teléfonos de prueba, recetas y campos. Solo owner o admin.
 *   POST /api/automatizacion/direccion               → cambia la dirección secreta (la anterior deja de funcionar)
 *   POST /api/automatizacion/actividad/:id/reintentar
 * Público (sin sesión, lo llama Cal.com):
 *   POST /api/auto/calcom/:token
 */

const express = require('express');

function publicBase(req) {
  const env = String(process.env.PUBLIC_API_URL || process.env.PUBLIC_APP_URL || '').trim().replace(/\/$/, '');
  if (env && !/localhost|127\.0\.0\.1/.test(env)) return env;
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0];
  return `${proto}://${req.get('host')}`;
}

function createAutomatizacionRouter({ pool, automatizacion, verifyToken, scopeToOrganization, requireRole }) {
  const router = express.Router();
  router.use(verifyToken, scopeToOrganization);
  router.use(async (req, res, next) => {
    try {
      const q = await pool.query('SELECT business_model FROM organizations WHERE id=$1', [req.organizationId]);
      if (!q.rows[0] || q.rows[0].business_model !== 'servicio') return res.status(403).json({ error: 'Automatización de procesos es para empresas de servicios' });
      next();
    } catch (e) {
      next(e);
    }
  });
  const admin = requireRole('owner', 'admin');

  const responder = async (req, res) => {
    const v = await automatizacion.vista(req.organizationId);
    const { token, ...rest } = v;
    res.json({ ...rest, webhookUrl: `${publicBase(req)}/api/auto/calcom/${token}` });
  };

  router.get('/', admin, async (req, res) => {
    try {
      await responder(req, res);
    } catch (e) {
      console.error('[automatizacion] vista', e.message);
      res.status(500).json({ error: 'No se pudo leer la automatización' });
    }
  });

  router.put('/config', admin, async (req, res) => {
    try {
      await automatizacion.guardarConfig(req.organizationId, req.body || {});
      await responder(req, res);
    } catch (e) {
      console.error('[automatizacion] guardar', e.message);
      res.status(500).json({ error: 'No se pudo guardar' });
    }
  });

  router.post('/direccion', admin, async (req, res) => {
    try {
      await automatizacion.nuevaDireccion(req.organizationId);
      await responder(req, res);
    } catch (e) {
      console.error('[automatizacion] direccion', e.message);
      res.status(500).json({ error: 'No se pudo cambiar la dirección' });
    }
  });

  router.post('/actividad/:id/reintentar', admin, async (req, res) => {
    try {
      const r = await automatizacion.reintentarAhora(req.organizationId, Number(req.params.id));
      if (!r) return res.status(404).json({ error: 'Esa fila ya no se puede reintentar' });
      await responder(req, res);
    } catch (e) {
      console.error('[automatizacion] reintentar', e.message);
      res.status(500).json({ error: 'No se pudo reintentar' });
    }
  });

  return router;
}

/** Webhook de Cal.com. Siempre contesta rápido; el detalle queda en la actividad de la empresa. */
function createAutomatizacionWebhook({ automatizacion }) {
  const router = express.Router();
  router.post('/calcom/:token', async (req, res) => {
    try {
      const r = await automatizacion.recibirCalcom(req.params.token, req.body || {});
      if (r.status === 404) return res.status(404).json({ error: 'Dirección no válida' });
      res.json({ ok: true });
    } catch (e) {
      console.error('[automatizacion] webhook calcom', e.message);
      res.status(200).json({ ok: false });
    }
  });
  return router;
}

module.exports = { createAutomatizacionRouter, createAutomatizacionWebhook };
