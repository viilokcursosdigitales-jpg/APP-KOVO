'use strict';

/**
 * Motor creativo para empresas de servicios (pantalla de KOVO).
 *
 *   GET  /api/motor-creativo                      → etapas, avance y contenido
 *   PUT  /api/motor-creativo/servicios            → { servicios, confirmar }
 *   PUT  /api/motor-creativo/datos                → { voz_cliente, servicio_foco, sin_datos }
 *   PUT  /api/motor-creativo/angulos              → { angulos, aprobar }
 *   POST /api/motor-creativo/estrategia/aprobar
 *   POST /api/motor-creativo/nueva-ola
 * Escribir: owner o admin. Todo acotado a la empresa activa.
 */

const express = require('express');
const { MotorError } = require('../motor/datos');

module.exports = function createMotorRouter({ pool, motor, verifyToken, scopeToOrganization, requireRole }) {
  const router = express.Router();
  router.use(verifyToken, scopeToOrganization);
  router.use(async (req, res, next) => {
    try {
      const q = await pool.query('SELECT business_model FROM organizations WHERE id=$1', [req.organizationId]);
      if (!q.rows[0] || q.rows[0].business_model !== 'servicio') {
        return res.status(403).json({ error: 'El Motor creativo es para empresas de servicios' });
      }
      next();
    } catch (e) {
      console.error('[motor-creativo] modelo', e.message);
      res.status(500).json({ error: 'No se pudo abrir el Motor creativo' });
    }
  });
  const admin = requireRole('owner', 'admin');

  const handle = (fn) => async (req, res) => {
    try {
      // Sin ?tipo= es el de servicios (así llamaba la pantalla anterior).
      const tipo = String(req.query.tipo || 'servicio');
      if (fn) await fn(req.organizationId, tipo, req.body || {});
      res.json(await motor.estado(req.organizationId, tipo));
    } catch (e) {
      if (e instanceof MotorError) return res.status(400).json({ error: e.message });
      console.error('[motor-creativo]', e.message);
      res.status(500).json({ error: 'No se pudo guardar' });
    }
  };

  router.get('/tipos', async (req, res) => {
    try {
      res.json({ tipos: await motor.resumen(req.organizationId) });
    } catch (e) {
      console.error('[motor-creativo] tipos', e.message);
      res.status(500).json({ error: 'No se pudo abrir el Motor creativo' });
    }
  });
  router.get('/', handle(null));
  router.put('/servicios', admin, handle((org, t, b) => motor.guardarServicios(org, t, b, 'persona')));
  router.put('/datos', admin, handle((org, t, b) => motor.guardarDatos(org, t, b, 'persona')));
  router.put('/angulos', admin, handle((org, t, b) => motor.guardarAngulos(org, t, b, 'persona')));
  router.post('/estrategia/aprobar', admin, handle((org, t) => motor.aprobarEstrategia(org, t)));
  router.post('/nueva-ola', admin, handle((org, t) => motor.nuevaOla(org, t)));
  return router;
};
