'use strict';

/**
 * Llave de la API de Anthropic de la empresa activa. Solo dueño o administrador, también para leer.
 *   GET    /api/ia               → estado (sin la llave), tope y gasto del mes
 *   PUT    /api/ia/llave         → { llave } la comprueba, la cifra y la guarda
 *   POST   /api/ia/llave/probar  → la vuelve a comprobar
 *   DELETE /api/ia/llave         → la quita
 *   PUT    /api/ia/tope          → { usd } tope de gasto mensual
 */

const express = require('express');
const { MotorError } = require('../motor/datos');

// Lo que se escribe en los registros nunca lleva una llave, ni por accidente.
const seguro = (m) => String(m).replace(/sk-ant-[A-Za-z0-9_-]+/g, '[llave]');

module.exports = function createIaRouter({ pool, ia, creativos, verifyToken, scopeToOrganization, requireRole }) {
  const router = express.Router();
  router.use(verifyToken, scopeToOrganization, requireRole('owner', 'admin'));
  router.use(async (req, res, next) => {
    try {
      const q = await pool.query('SELECT business_model FROM organizations WHERE id=$1', [req.organizationId]);
      if (!q.rows[0] || q.rows[0].business_model !== 'servicio') return res.status(403).json({ error: 'La IA con llave propia es para empresas de servicios' });
      next();
    } catch (e) {
      console.error('[ia] modelo', seguro(e.message));
      res.status(500).json({ error: 'No se pudo abrir la configuración de IA' });
    }
  });

  // Freno para las comprobaciones, que llaman a un servicio externo.
  const usos = new Map();
  const limitar = (req, res, next) => {
    const ahora = Date.now();
    if (usos.size > 2000) usos.clear();
    const u = usos.get(req.organizationId);
    if (!u || u.reinicio < ahora) {
      usos.set(req.organizationId, { n: 1, reinicio: ahora + 600_000 });
      return next();
    }
    if (++u.n > 12) return res.status(429).json({ error: 'Demasiados intentos seguidos. Espera unos minutos.' });
    next();
  };

  const handle = (fn) => async (req, res) => {
    try {
      res.json(await fn(req));
    } catch (e) {
      if (e instanceof MotorError) return res.status(400).json({ error: e.message });
      console.error('[ia]', seguro(e.message)); // nunca el cuerpo de la petición: ahí viaja la llave
      res.status(500).json({ error: 'No se pudo completar. Intenta otra vez.' });
    }
  };

  router.post('/creativo', limitar, handle((req) => creativos.generar(req.organizationId, req.body || {})));
  router.get('/', handle((req) => ia.leer(req.organizationId)));
  router.put('/llave', limitar, handle((req) => ia.guardarLlave(req.organizationId, req.body && req.body.llave)));
  router.post('/llave/probar', limitar, handle((req) => ia.probar(req.organizationId)));
  router.delete('/llave', handle((req) => ia.quitarLlave(req.organizationId)));
  router.put('/tope', handle((req) => ia.ponerTope(req.organizationId, req.body && req.body.usd)));
  return router;
};
