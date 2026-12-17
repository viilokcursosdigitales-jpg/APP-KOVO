'use strict';

/**
 * Cerebro de marketing de la empresa activa.
 *   GET /api/cerebro  → { cerebro, conexiones }
 *   PUT /api/cerebro  → { <sección>: valor, … } reemplaza esas secciones. Solo owner o admin.
 */

const express = require('express');
const { MotorError } = require('../motor/datos');

module.exports = function createCerebroRouter({ pool, cerebro, verifyToken, scopeToOrganization, requireRole }) {
  const router = express.Router();
  router.use(verifyToken, scopeToOrganization);
  router.use(async (req, res, next) => {
    try {
      const q = await pool.query('SELECT business_model FROM organizations WHERE id=$1', [req.organizationId]);
      if (!q.rows[0] || q.rows[0].business_model !== 'servicio') {
        return res.status(403).json({ error: 'El Cerebro es para empresas de servicios' });
      }
      next();
    } catch (e) {
      console.error('[cerebro] modelo', e.message);
      res.status(500).json({ error: 'No se pudo abrir el Cerebro' });
    }
  });

  const handle = (fn) => async (req, res) => {
    try {
      res.json(await fn(req));
    } catch (e) {
      if (e instanceof MotorError) return res.status(400).json({ error: e.message });
      console.error('[cerebro]', e.message);
      res.status(500).json({ error: req.method === 'GET' ? 'No se pudo abrir el Cerebro' : 'No se pudo guardar' });
    }
  };

  router.get('/', handle((req) => cerebro.leer(req.organizationId)));
  router.put('/', requireRole('owner', 'admin'), handle((req) => cerebro.guardar(req.organizationId, req.body)));
  return router;
};
