'use strict';

/**
 * Automatización de procesos (solo empresas de servicios).
 *   GET  /api/automatizacion                         → conexión al CRM, dirección del webhook, recetas, campos y actividad
 *   PUT  /api/automatizacion/config                  → modo, teléfonos de prueba, recetas y campos. Solo owner o admin.
 *   POST /api/automatizacion/direccion               → cambia la dirección secreta (la anterior deja de funcionar)
 *   POST /api/automatizacion/actividad/:id/reintentar
 *   GET  /api/automatizacion/correos                 → servicio de envío, reglas, plantillas, dirección para el CRM y actividad
 *   PUT  /api/automatizacion/correos/config          → servicio, remitente, modo, reglas y plantillas
 *   PUT  /api/automatizacion/correos/clave           → API key o contraseña SMTP (se guarda cifrada)
 *   POST /api/automatizacion/correos/prueba          → correo de prueba
 *   POST /api/automatizacion/correos/vista-previa    → plantilla rellena con un prospecto real del CRM
 *   POST /api/automatizacion/correos/direccion       → cambia la dirección secreta para el CRM
 *   POST /api/automatizacion/correos/actividad/:id/reintentar
 * Público (sin sesión):
 *   POST /api/auto/calcom/:token   (lo llama Cal.com)
 *   POST /api/auto/crm/:token      (lo llama el CRM de Pancake)
 */

const express = require('express');

function publicBase(req) {
  const env = String(process.env.PUBLIC_API_URL || process.env.PUBLIC_APP_URL || '').trim().replace(/\/$/, '');
  if (env && !/localhost|127\.0\.0\.1/.test(env)) return env;
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0];
  return `${proto}://${req.get('host')}`;
}

function createAutomatizacionRouter({ pool, automatizacion, correos, verifyToken, scopeToOrganization, requireRole }) {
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

  // ---------------------------------------------------------------- Correos automáticos
  const verCorreos = async (req, res) => {
    const v = await correos.vista(req.organizationId);
    const { token, ...rest } = v;
    res.json({ ...rest, webhookUrl: `${publicBase(req)}/api/auto/crm/${token}` });
  };
  const correosRuta = (method, path, accion, fallo) => {
    router[method](`/correos${path}`, admin, async (req, res) => {
      try {
        const extra = await accion(req);
        if (extra && extra.respuesta) return res.json(extra.respuesta);
        await verCorreos(req, res);
      } catch (e) {
        console.error('[correos]', path || 'vista', e.message);
        res.status(e.status || 500).json({ error: e.publico ? e.message : fallo });
      }
    });
  };
  const publico = (e) => Object.assign(e, { publico: true, status: 400 });
  correosRuta('get', '', async () => null, 'No se pudieron leer los correos automáticos');
  correosRuta('put', '/config', (req) => correos.guardarConfig(req.organizationId, req.body || {}).then(() => null), 'No se pudo guardar');
  correosRuta('put', '/clave', (req) => correos.guardarClave(req.organizationId, (req.body || {}).clave).then(() => null), 'No se pudo guardar la clave');
  correosRuta('post', '/direccion', (req) => correos.nuevaDireccion(req.organizationId).then(() => null), 'No se pudo cambiar la dirección');
  correosRuta('post', '/prueba', async (req) => {
    try {
      await correos.enviarPrueba(req.organizationId, (req.body || {}).para);
    } catch (e) {
      throw publico(e);
    }
    return null;
  }, 'No se pudo enviar la prueba');
  correosRuta('post', '/vista-previa', async (req) => ({ respuesta: await correos.vistaPrevia(req.organizationId, (req.body || {}).plantilla, (req.body || {}).correo) }), 'No se pudo preparar la vista previa');
  correosRuta('post', '/actividad/:id/reintentar', async (req) => {
    const r = await correos.reintentarAhora(req.organizationId, Number(req.params.id));
    if (!r) throw Object.assign(new Error('Esa fila ya no se puede reintentar'), { publico: true, status: 404 });
    return null;
  }, 'No se pudo reintentar');

  return router;
}

/** Webhook de Cal.com. Siempre contesta rápido; el detalle queda en la actividad de la empresa. */
function createAutomatizacionWebhook({ automatizacion, correos }) {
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
  // Aviso del CRM de Pancake: siempre 200 (si no, el CRM suspende el webhook); el trabajo sigue en segundo plano.
  router.post('/crm/:token', async (req, res) => {
    try {
      const r = await correos.recibirCrm(req.params.token, req.body || {});
      if (r.status === 404) return res.status(404).json({ error: 'Dirección no válida' });
      res.json({ ok: true });
    } catch (e) {
      console.error('[correos] webhook crm', e.message);
      res.status(200).json({ ok: false });
    }
  });
  return router;
}

module.exports = { createAutomatizacionRouter, createAutomatizacionWebhook };
