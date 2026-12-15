'use strict';

/**
 * Proyectos en curso (empresas de servicios): lo que ya se vendió y se está entregando, con las seis etapas
 * del proceso de Raizko, fecha de entrega, tareas por etapa y horas. El cobro se lee de Whop en el frontend.
 *
 *   GET    /api/proyectos            → proyectos de la empresa
 *   GET    /api/proyectos/deals      → ventas ganadas que aún no son proyecto
 *   POST   /api/proyectos            → crea un proyecto (con deal_id nace de una venta ganada) (owner/admin)
 *   PUT    /api/proyectos/:id        → cambia datos, etapa, tareas u horas (owner/admin)
 *   DELETE /api/proyectos/:id        → borra el proyecto (owner/admin)
 */

const express = require('express');

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const STAGES = 6;
const MAX_AMOUNT = 1e12;
const DEFAULT_TASKS = [
  [1, 'Definir el objetivo y la meta medible'],
  [2, 'Completar el brief del negocio'],
  [3, 'Recibir accesos (tienda, WhatsApp, anuncios)'],
  [3, 'Reunión de arranque'],
  [4, 'Ajustar y aprobar la ruta'],
  [5, 'Revisión semanal con el cliente'],
  [6, 'Informe de resultados'],
  [6, 'Cobrar el pago final'],
  [6, 'Pedir testimonio'],
];

const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const dateOrNull = (v) => (v && YMD.test(String(v)) ? String(v) : null);
const intIn = (v, min, max) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};
const num = (v, max) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 100) / 100 : null;
};
const todayBogota = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);

function ymdOf(d) {
  const p = (n) => String(n).padStart(2, '0');
  if (d.getHours() === 0 && d.getMinutes() === 0) return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}

function out(row) {
  const r = { ...row };
  for (const k of ['due_on', 'stage_changed_on', 'closed_on', 'created_on']) if (r[k] instanceof Date) r[k] = ymdOf(r[k]);
  for (const k of ['amount', 'hours_est']) if (r[k] !== undefined) r[k] = Number(r[k]) || 0;
  return r;
}

const cleanTasks = (v) =>
  (Array.isArray(v) ? v : [])
    .slice(0, 80)
    .map((t) => ({ text: str(t && t.text, 200), stage: intIn(t && t.stage, 1, STAGES) || 1, done: Boolean(t && t.done) }))
    .filter((t) => t.text);
const cleanHours = (v) =>
  (Array.isArray(v) ? v : [])
    .slice(0, 500)
    .map((h) => ({ on: dateOrNull(h && h.on) || todayBogota(), h: num(h && h.h, 1000) || 0, note: str(h && h.note, 200) }))
    .filter((h) => h.h > 0);

const COLS = ['name', 'service', 'contact', 'owner', 'amount', 'stage', 'due_on', 'hours_est', 'deal_id', 'tasks', 'hours', 'notes', 'stage_changed_on', 'closed_on'];
const JSONS = ['tasks', 'hours'];

function clean(b, cur) {
  const c = cur || {};
  const pick = (k) => (b[k] !== undefined ? b[k] : c[k]);
  const name = str(pick('name'), 160);
  if (!name) return { error: 'Escribe el nombre del proyecto' };
  const amount = num(pick('amount') === '' || pick('amount') == null ? 0 : pick('amount'), MAX_AMOUNT);
  if (amount === null) return { error: 'Valor no válido' };
  const hoursEst = num(pick('hours_est') === '' || pick('hours_est') == null ? 0 : pick('hours_est'), 10000);
  if (hoursEst === null) return { error: 'Horas estimadas no válidas' };
  const stage = intIn(pick('stage'), 1, STAGES) || Number(c.stage) || 1;
  const changed = cur ? stage !== c.stage : false;
  const today = todayBogota();
  return {
    changed,
    value: {
      name,
      service: str(pick('service'), 160),
      contact: str(pick('contact'), 160),
      owner: str(pick('owner'), 120),
      amount,
      stage,
      due_on: b.due_on !== undefined ? dateOrNull(b.due_on) : c.due_on || null,
      hours_est: hoursEst,
      deal_id: intIn(pick('deal_id'), 1, 2147483647),
      tasks: JSON.stringify(b.tasks !== undefined ? cleanTasks(b.tasks) : cleanTasks(c.tasks)),
      hours: JSON.stringify(b.hours !== undefined ? cleanHours(b.hours) : cleanHours(c.hours)),
      notes: str(pick('notes'), 3000),
      stage_changed_on: changed || !cur ? today : c.stage_changed_on || today,
      closed_on: stage === STAGES ? (changed || !c.closed_on ? today : c.closed_on) : null,
    },
  };
}

module.exports = function createProyectosRouter({ pool, verifyToken, scopeToOrganization, requireRole }) {
  const router = express.Router();
  router.use(verifyToken, scopeToOrganization);
  const admin = requireRole('owner', 'admin');
  const fail = (res, where, e, msg) => {
    console.error(`[proyectos] ${where}`, e.message);
    res.status(500).json({ error: msg });
  };

  router.get('/', async (req, res) => {
    try {
      const q = await pool.query('SELECT * FROM pj_projects WHERE organization_id=$1 ORDER BY created_at DESC LIMIT 2000', [req.organizationId]);
      res.json({ projects: q.rows.map(out) });
    } catch (e) {
      fail(res, 'GET', e, 'No se pudieron leer los proyectos');
    }
  });

  router.get('/deals', async (req, res) => {
    try {
      const q = await pool.query(
        `SELECT d.id, d.name, d.company, d.contact, d.service, d.amount FROM vt_deals d
         WHERE d.organization_id=$1 AND d.stage='ganada'
           AND NOT EXISTS (SELECT 1 FROM pj_projects p WHERE p.organization_id=d.organization_id AND p.deal_id=d.id)
         ORDER BY d.closed_on DESC NULLS LAST, d.id DESC LIMIT 200`,
        [req.organizationId],
      );
      res.json({ deals: q.rows.map((r) => ({ ...r, amount: Number(r.amount) || 0 })) });
    } catch (e) {
      fail(res, 'deals', e, 'No se pudieron leer las ventas ganadas');
    }
  });

  router.post('/', admin, async (req, res) => {
    try {
      let body = req.body || {};
      const dealId = intIn(body.deal_id, 1, 2147483647);
      if (dealId) {
        const d = await pool.query("SELECT * FROM vt_deals WHERE id=$1 AND organization_id=$2 AND stage='ganada'", [dealId, req.organizationId]);
        if (!d.rows[0]) return res.status(400).json({ error: 'La venta ganada no existe' });
        const dup = await pool.query('SELECT 1 FROM pj_projects WHERE organization_id=$1 AND deal_id=$2', [req.organizationId, dealId]);
        if (dup.rows[0]) return res.status(400).json({ error: 'Esa venta ya tiene un proyecto' });
        const x = d.rows[0];
        body = { name: x.company || x.name, service: x.service, contact: x.contact, amount: Number(x.amount) || 0, ...body, deal_id: dealId };
      } else {
        body = { ...body, deal_id: null };
      }
      if (body.tasks === undefined) body.tasks = DEFAULT_TASKS.map(([stage, text]) => ({ stage, text, done: false }));
      const { value, error } = clean(body, null);
      if (error) return res.status(400).json({ error });
      const marks = COLS.map((c, i) => (JSONS.includes(c) ? `$${i + 2}::jsonb` : `$${i + 2}`));
      const q = await pool.query(`INSERT INTO pj_projects (organization_id, ${COLS.join(', ')}) VALUES ($1, ${marks.join(', ')}) RETURNING *`, [
        req.organizationId, ...COLS.map((c) => value[c]),
      ]);
      res.status(201).json(out(q.rows[0]));
    } catch (e) {
      fail(res, 'POST', e, 'No se pudo guardar');
    }
  });

  router.put('/:id', admin, async (req, res) => {
    try {
      const id = intIn(req.params.id, 1, 2147483647);
      if (!id) return res.status(400).json({ error: 'Proyecto no válido' });
      const cur = await pool.query('SELECT * FROM pj_projects WHERE id=$1 AND organization_id=$2', [id, req.organizationId]);
      if (!cur.rows[0]) return res.status(404).json({ error: 'No existe' });
      const { value, error } = clean({ ...(req.body || {}), deal_id: undefined }, out(cur.rows[0]));
      if (error) return res.status(400).json({ error });
      const sets = COLS.map((c, i) => `${c}=${JSONS.includes(c) ? `$${i + 3}::jsonb` : `$${i + 3}`}`);
      const q = await pool.query(`UPDATE pj_projects SET ${sets.join(', ')} WHERE id=$1 AND organization_id=$2 RETURNING *`, [
        id, req.organizationId, ...COLS.map((c) => value[c]),
      ]);
      res.json(out(q.rows[0]));
    } catch (e) {
      fail(res, 'PUT', e, 'No se pudo guardar');
    }
  });

  router.delete('/:id', admin, async (req, res) => {
    try {
      const id = intIn(req.params.id, 1, 2147483647);
      if (!id) return res.status(400).json({ error: 'Proyecto no válido' });
      await pool.query('DELETE FROM pj_projects WHERE id=$1 AND organization_id=$2', [id, req.organizationId]);
      res.json({ ok: true });
    } catch (e) {
      fail(res, 'DELETE', e, 'No se pudo borrar');
    }
  });

  return router;
};
