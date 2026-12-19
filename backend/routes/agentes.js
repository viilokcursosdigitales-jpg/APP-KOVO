'use strict';

/**
 * Sistema agéntico de la empresa activa (solo empresas de servicios, igual que el Cerebro).
 *   GET  /api/agentes                        → agentes, tareas, errores, historial y última revisión
 *   PUT  /api/agentes/:id                    → cerebro, horario, autonomía, responsable o activo. Solo owner o admin.
 *   POST /api/agentes/pausa                  → { pausado: boolean } pausa o reactiva a todos
 *   POST /api/agentes/:id/errores            → registra un error (y su lección, si ya se corrigió)
 *   POST /api/agentes/errores/:id/leccion    → cierra un error con su lección, que pasa al cerebro del agente
 *   POST /api/agentes/pedido                 → { objetivo } crea el plan: una tarea por agente, ya en marcha
 *   POST /api/agentes/carpetas               → { nombre } crea una carpeta propia para flujos
 *   POST /api/agentes/flujos                 → { nombre, pasos:[{slug,texto}] } guarda un flujo; PUT /flujos/:id lo edita, DELETE lo borra
 *   POST /api/agentes/flujos/:id/lanzar      → crea una tarea por paso del flujo
 *   PUT  /api/agentes/tareas/:id             → { accion: empezar | enviar | aprobar | cambiar, nota? }
 * Todo se acota por empresa y cada cambio queda en el historial.
 */

const express = require('express');
const { MotorError } = require('../motor/datos');

module.exports = function createAgentesRouter({ pool, agentes, verifyToken, scopeToOrganization, requireRole }) {
  const router = express.Router();
  router.use(verifyToken, scopeToOrganization);
  router.use(async (req, res, next) => {
    try {
      const q = await pool.query('SELECT business_model FROM organizations WHERE id=$1', [req.organizationId]);
      if (!q.rows[0] || q.rows[0].business_model !== 'servicio') {
        return res.status(403).json({ error: 'El Sistema agéntico es para empresas de servicios' });
      }
      next();
    } catch (e) {
      console.error('[agentes] modelo', e.message);
      res.status(500).json({ error: 'No se pudo abrir el Sistema agéntico' });
    }
  });

  const handle = (fn) => async (req, res) => {
    try {
      res.json(await fn(req));
    } catch (e) {
      if (e instanceof MotorError) return res.status(400).json({ error: e.message });
      console.error('[agentes]', e.message);
      res.status(500).json({ error: req.method === 'GET' ? 'No se pudo abrir el Sistema agéntico' : 'No se pudo guardar' });
    }
  };
  const admin = requireRole('owner', 'admin');
  const org = (req) => req.organizationId;
  const yo = (req) => req.user && req.user.userId;

  router.get('/', handle((req) => agentes.leer(org(req), yo(req))));
  router.post('/pausa', admin, handle((req) => agentes.pausar(org(req), yo(req), !!(req.body && req.body.pausado))));
  router.post('/errores/:id/leccion', admin, handle((req) => agentes.corregirError(org(req), yo(req), req.params.id, req.body && req.body.leccion)));
  router.post('/pedido', admin, handle((req) => agentes.pedir(org(req), yo(req), req.body && req.body.objetivo)));
  router.post('/carpetas', admin, handle((req) => agentes.crearCarpeta(org(req), yo(req), req.body && req.body.nombre)));
  router.post('/carpetas/restaurar', admin, handle((req) => agentes.restaurarCarpetas(org(req), yo(req))));
  router.delete('/carpetas/:slug', admin, handle((req) => agentes.borrarCarpeta(org(req), yo(req), req.params.slug)));
  router.post('/flujos', admin, handle((req) => agentes.guardarFlujo(org(req), yo(req), null, req.body)));
  router.put('/flujos/:id', admin, handle((req) => agentes.guardarFlujo(org(req), yo(req), req.params.id, req.body)));
  router.delete('/flujos/:id', admin, handle((req) => agentes.borrarFlujo(org(req), yo(req), req.params.id)));
  router.post('/flujos/:id/lanzar', admin, handle((req) => agentes.lanzarFlujo(org(req), yo(req), req.params.id)));
  router.put('/tareas/:id', admin, handle((req) => agentes.moverTarea(org(req), yo(req), req.params.id, req.body && req.body.accion, req.body && req.body.nota)));
  router.put('/:id', admin, handle((req) => agentes.actualizar(org(req), yo(req), req.params.id, req.body)));
  router.post('/:id/errores', admin, handle((req) => agentes.registrarError(org(req), yo(req), req.params.id, req.body)));
  return router;
};
