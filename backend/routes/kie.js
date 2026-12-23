'use strict';

/** KIE.ai de la empresa: llave, tope y creación de imágenes y videos. Solo dueño o administrador. */
const express = require('express');
const { MotorError } = require('../motor/datos');

module.exports = function createKieRouter({ pool, kie, verifyToken, scopeToOrganization, requireRole }) {
  const router = express.Router();
  router.use(verifyToken, scopeToOrganization, requireRole('owner', 'admin'));
  router.use(async (req, res, next) => {
    try {
      const q = await pool.query('SELECT business_model FROM organizations WHERE id=$1', [req.organizationId]);
      if (!q.rows[0] || q.rows[0].business_model !== 'servicio') return res.status(403).json({ error: 'KIE.ai es para empresas de servicios' });
      next();
    } catch (e) {
      console.error('[kie] modelo', String(e.message).slice(0, 120));
      res.status(500).json({ error: 'No se pudo abrir KIE.ai' });
    }
  });

  // Freno para lo que cuesta dinero o llama fuera.
  const usos = new Map();
  const limitar = (req, res, next) => {
    const ahora = Date.now();
    if (usos.size > 2000) usos.clear();
    const u = usos.get(req.organizationId);
    if (!u || u.reinicio < ahora) {
      usos.set(req.organizationId, { n: 1, reinicio: ahora + 600_000 });
      return next();
    }
    if (++u.n > 20) return res.status(429).json({ error: 'Demasiados pedidos seguidos. Espera unos minutos.' });
    next();
  };

  const handle = (fn) => async (req, res) => {
    try {
      res.json(await fn(req));
    } catch (e) {
      if (e instanceof MotorError) return res.status(400).json({ error: e.message });
      console.error('[kie]', String(e.message).slice(0, 120)); // nunca el cuerpo: ahí viaja la llave
      res.status(500).json({ error: 'No se pudo completar. Intenta otra vez.' });
    }
  };

  router.get('/', handle((req) => kie.leer(req.organizationId)));
  router.put('/llave', limitar, handle((req) => kie.guardarLlave(req.organizationId, req.body && req.body.llave)));
  router.delete('/llave', handle((req) => kie.quitarLlave(req.organizationId)));
  router.put('/tope', handle((req) => kie.ponerTope(req.organizationId, req.body && req.body.usd)));
  router.post('/crear', limitar, handle((req) => kie.crear(req.organizationId, req.body || {})));
  router.get('/trabajos', handle((req) => kie.trabajos(req.organizationId, req.query.pieza)));
  return router;
};
