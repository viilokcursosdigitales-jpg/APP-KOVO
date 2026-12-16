'use strict';

/**
 * Control de gestión (productos físicos): costeos guardados, reglas propias y base de pedidos.
 *
 *   GET    /api/control-gestion/costeos            → todos los costeos guardados de la empresa
 *   POST   /api/control-gestion/costeos            → guarda (o actualiza, si el nombre ya existe) una versión y la deja vigente (owner/admin)
 *   PUT    /api/control-gestion/costeos/:id/vigente → marca otra versión como vigente (owner/admin)
 *   DELETE /api/control-gestion/costeos/:id        → borra una versión (owner/admin)
 *   GET    /api/control-gestion/ajustes            → reglas y canal de cada campaña
 *   PUT    /api/control-gestion/ajustes            → guarda reglas y/o canales (owner/admin)
 *   GET    /api/control-gestion/pedidos?since&until → pedidos de POSCake y de Dropi del rango
 *   GET/PUT /api/control-gestion/gastos?year        → presupuesto y real de gastos fijos, mes por mes
 *   GET/PUT /api/control-gestion/plan?month         → meta de EBITDA y pedidos por producto de un mes
 *   GET    /api/control-gestion/publicidad?since&until → gasto de Meta por campaña y día
 *   GET    /api/control-gestion/envios?since&until  → envíos de Dropi de un periodo largo (hasta un año), para el análisis
 *
 * Los costos por producto, las comisiones y los gastos viven en las rutas de finanzas que ya existían.
 */

const express = require('express');

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86400000;
const GROUPS = ['producto', 'envio', 'devolucion', 'publicidad'];
const CHANNELS = ['shopify', 'poscake'];
const DEFAULT_RULES = { share_ant_pct: 70, reemb_ant_pct: 2, dev_cod_pct: 25, min_margin_pct: 10, min_orders: 30 };
const MAX_AMOUNT = 1e12;
const ROW_LIMIT = 5000;

const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const inRange = (v, min, max) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};

/** Valida un costeo que llega del cliente. Devuelve { value } o { error }. */
function cleanCosting(body) {
  const b = body || {};
  const productKey = str(b.product_key, 200);
  const productName = str(b.product_name, 160);
  const label = str(b.label, 80);
  const price = inRange(b.price, 0, MAX_AMOUNT);
  if (!productKey || !productName) return { error: 'Elige el producto' };
  if (!label) return { error: 'Ponle un nombre a esta versión del costeo' };
  if (price === null || price === 0) return { error: 'Escribe el precio de venta' };
  if (!Array.isArray(b.lines) || !b.lines.length) return { error: 'Agrega al menos un concepto de costo' };
  if (b.lines.length > 40) return { error: 'Máximo 40 conceptos' };
  const lines = [];
  for (const l of b.lines) {
    const name = str(l && l.name, 80);
    const value = inRange(l && l.value, 0, MAX_AMOUNT);
    if (!name || value === null || !GROUPS.includes(l.group)) return { error: 'Cada concepto necesita nombre, grupo y un valor de 0 o más' };
    lines.push({ name, group: l.group, value });
  }
  const r = b.rates || {};
  const rates = {
    share_ant_pct: inRange(r.share_ant_pct, 0, 100),
    reemb_ant_pct: inRange(r.reemb_ant_pct, 0, 100),
    dev_cod_pct: inRange(r.dev_cod_pct, 0, 100),
    fee_ant_pct: inRange(r.fee_ant_pct, 0, 100),
    fee_cod_pct: inRange(r.fee_cod_pct, 0, 100),
    min_margin_pct: inRange(r.min_margin_pct, 0, 100),
  };
  if (Object.values(rates).some((v) => v === null)) return { error: 'Los porcentajes van entre 0 y 100' };
  return { value: { productKey, productName, label, price, lines, rates } };
}

/** Valida las reglas; solo devuelve las claves conocidas. */
function cleanRules(input) {
  const rules = {};
  for (const key of Object.keys(DEFAULT_RULES)) {
    const max = key === 'min_orders' ? 100000 : 100;
    const v = inRange((input || {})[key], 0, max);
    if (v === null) return null;
    rules[key] = v;
  }
  return rules;
}

/** Líneas de gastos fijos: nombre y 12 valores de presupuesto y de real. Devuelve null si algo no es válido. */
function cleanBudgetLines(input) {
  if (!Array.isArray(input) || input.length > 60) return null;
  const months = (v) => {
    if (!Array.isArray(v) || v.length !== 12) return null;
    const out = v.map((x) => inRange(x, 0, MAX_AMOUNT));
    return out.includes(null) ? null : out;
  };
  const lines = [];
  for (const l of input) {
    const name = str(l && l.name, 80);
    const budget = months(l && l.budget);
    const actual = months(l && l.actual);
    if (!name || !budget || !actual) return null;
    lines.push({ name, budget, actual });
  }
  return lines;
}

/** Plan del mes: meta y pedidos por producto. */
function cleanPlan(body) {
  const b = body || {};
  const goal = inRange(b.ebitda_goal, 0, MAX_AMOUNT);
  if (goal === null) return { error: 'Escribe la meta de EBITDA del mes' };
  if (!Array.isArray(b.items) || b.items.length > 500) return { error: 'La lista de productos no es válida' };
  const items = [];
  for (const it of b.items) {
    const productKey = str(it && it.product_key, 200);
    const productName = str(it && it.product_name, 160);
    const orders = inRange(it && it.orders, 0, 1e7);
    if (!productKey || !productName || orders === null) return { error: 'Cada producto necesita un número de pedidos de 0 o más' };
    if (orders > 0) items.push({ product_key: productKey, product_name: productName, orders: Math.round(orders) });
  }
  return { value: { goal, items } };
}

/** { idDeCampaña: 'shopify' | 'poscake' }; descarta lo que no reconoce. */
function cleanChannels(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  for (const [id, ch] of Object.entries(input).slice(0, 2000)) {
    if (/^\d{1,30}$/.test(id) && CHANNELS.includes(ch)) out[id] = ch;
  }
  return out;
}

function costingRow(r) {
  return {
    id: r.id,
    product_key: r.product_key,
    product_name: r.product_name,
    label: r.label,
    price: Number(r.price) || 0,
    lines: Array.isArray(r.lines) ? r.lines : [],
    rates: r.rates || {},
    active: Boolean(r.active),
    created_at: r.created_at,
  };
}

module.exports = function createControlGestionRouter({ pool, verifyToken, scopeToOrganization, requireRole, fetchCampaignSpend }) {
  const router = express.Router();
  router.use(verifyToken, scopeToOrganization);
  const admin = requireRole('owner', 'admin');

  const fail = (res, where, e, msg) => {
    console.error(`[control-gestion] ${where}`, e.message);
    res.status(500).json({ error: msg });
  };

  async function listCostings(orgId) {
    const q = await pool.query(
      `SELECT id, product_key, product_name, label, price, lines, rates, active, created_at
       FROM cg_costings WHERE organization_id=$1 ORDER BY product_name, created_at DESC`,
      [orgId],
    );
    return q.rows.map(costingRow);
  }

  router.get('/costeos', async (req, res) => {
    try {
      res.json({ costings: await listCostings(req.organizationId) });
    } catch (e) {
      fail(res, 'costeos GET', e, 'No se pudieron leer los costeos');
    }
  });

  router.post('/costeos', admin, async (req, res) => {
    const { value, error } = cleanCosting(req.body);
    if (error) return res.status(400).json({ error });
    let client = null;
    try {
      const orgId = req.organizationId;
      client = await pool.connect();
      await client.query('BEGIN');
      await client.query('UPDATE cg_costings SET active=false WHERE organization_id=$1 AND product_key=$2', [orgId, value.productKey]);
      const row = [orgId, value.productKey, value.productName, value.label, value.price, JSON.stringify(value.lines), JSON.stringify(value.rates)];
      const updated = await client.query(
        `UPDATE cg_costings SET product_name=$3, price=$5, lines=$6::jsonb, rates=$7::jsonb, active=true, created_at=now()
         WHERE id = (SELECT id FROM cg_costings WHERE organization_id=$1 AND product_key=$2 AND label=$4 ORDER BY created_at DESC LIMIT 1)`,
        row,
      );
      if (!updated.rowCount) {
        await client.query(
          `INSERT INTO cg_costings (organization_id, product_key, product_name, label, price, lines, rates, active)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,true)`,
          row,
        );
      }
      await client.query('COMMIT');
      res.json({ costings: await listCostings(orgId) });
    } catch (e) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      fail(res, 'costeos POST', e, 'No se pudo guardar el costeo');
    } finally {
      if (client) client.release();
    }
  });

  router.put('/costeos/:id/vigente', admin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Costeo no válido' });
      const orgId = req.organizationId;
      const cur = await pool.query('SELECT product_key FROM cg_costings WHERE id=$1 AND organization_id=$2', [id, orgId]);
      if (!cur.rows[0]) return res.status(404).json({ error: 'Ese costeo ya no existe' });
      await pool.query('UPDATE cg_costings SET active = (id=$1) WHERE organization_id=$2 AND product_key=$3', [id, orgId, cur.rows[0].product_key]);
      res.json({ costings: await listCostings(orgId) });
    } catch (e) {
      fail(res, 'costeos vigente', e, 'No se pudo cambiar la versión vigente');
    }
  });

  router.delete('/costeos/:id', admin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Costeo no válido' });
      await pool.query('DELETE FROM cg_costings WHERE id=$1 AND organization_id=$2', [id, req.organizationId]);
      res.json({ costings: await listCostings(req.organizationId) });
    } catch (e) {
      fail(res, 'costeos DELETE', e, 'No se pudo borrar el costeo');
    }
  });

  async function loadDropiIds(orgId) {
    const q = await pool.query('SELECT shopify_product_id, dropi_product_id FROM shopify_product_dropi_ids WHERE organization_id=$1', [orgId]);
    return Object.fromEntries(q.rows.map((r) => [String(r.shopify_product_id), r.dropi_product_id]));
  }

  router.get('/productos-dropi', async (req, res) => {
    try {
      res.json({ links: await loadDropiIds(req.organizationId) });
    } catch (e) {
      fail(res, 'productos-dropi GET', e, 'No se pudieron leer los IDs de Dropi');
    }
  });

  router.put('/productos-dropi', admin, async (req, res) => {
    try {
      const productId = String((req.body && req.body.product_id) || '');
      const dropiId = String((req.body && req.body.dropi_id) || '').trim();
      if (!/^\d{1,18}$/.test(productId)) return res.status(400).json({ error: 'Producto no válido' });
      if (dropiId && !/^[A-Za-z0-9_-]{1,64}$/.test(dropiId)) return res.status(400).json({ error: 'El ID de Dropi solo lleva letras y números' });
      const orgId = req.organizationId;
      if (dropiId) {
        await pool.query(
          `INSERT INTO shopify_product_dropi_ids (organization_id, shopify_product_id, dropi_product_id, updated_at) VALUES ($1,$2,$3,now())
           ON CONFLICT (organization_id, shopify_product_id) DO UPDATE SET dropi_product_id=EXCLUDED.dropi_product_id, updated_at=now()`,
          [orgId, productId, dropiId],
        );
      } else {
        await pool.query('DELETE FROM shopify_product_dropi_ids WHERE organization_id=$1 AND shopify_product_id=$2', [orgId, productId]);
      }
      res.json({ links: await loadDropiIds(orgId) });
    } catch (e) {
      fail(res, 'productos-dropi PUT', e, 'No se pudo guardar el ID de Dropi');
    }
  });

  async function loadSettings(orgId) {
    const q = await pool.query('SELECT rules, campaign_channels FROM cg_settings WHERE organization_id=$1', [orgId]);
    const r = q.rows[0] || {};
    return { rules: { ...DEFAULT_RULES, ...(r.rules || {}) }, campaign_channels: r.campaign_channels || {} };
  }

  router.get('/ajustes', async (req, res) => {
    try {
      res.json(await loadSettings(req.organizationId));
    } catch (e) {
      fail(res, 'ajustes GET', e, 'No se pudieron leer las reglas');
    }
  });

  router.put('/ajustes', admin, async (req, res) => {
    try {
      const b = req.body || {};
      const orgId = req.organizationId;
      const cur = await loadSettings(orgId);
      let { rules } = cur;
      if (b.rules !== undefined) {
        rules = cleanRules(b.rules);
        if (!rules) return res.status(400).json({ error: 'Los porcentajes van entre 0 y 100 y el mínimo de pedidos no puede ser negativo' });
      }
      const channels = b.campaign_channels !== undefined ? cleanChannels(b.campaign_channels) : cur.campaign_channels;
      await pool.query(
        `INSERT INTO cg_settings (organization_id, rules, campaign_channels, updated_at) VALUES ($1,$2::jsonb,$3::jsonb,now())
         ON CONFLICT (organization_id) DO UPDATE SET rules=EXCLUDED.rules, campaign_channels=EXCLUDED.campaign_channels, updated_at=now()`,
        [orgId, JSON.stringify(rules), JSON.stringify(channels)],
      );
      res.json({ rules, campaign_channels: channels });
    } catch (e) {
      fail(res, 'ajustes PUT', e, 'No se pudieron guardar las reglas');
    }
  });

  router.get('/pedidos', async (req, res) => {
    try {
      const since = String(req.query.since || '');
      const until = String(req.query.until || '');
      if (!YMD.test(since) || !YMD.test(until) || since > until) return res.status(400).json({ error: 'Rango de fechas no válido' });
      if (Date.parse(until) - Date.parse(since) > 92 * DAY_MS) return res.status(400).json({ error: 'El rango es demasiado largo (máximo 3 meses)' });
      const orgId = req.organizationId;
      const [dc, pc] = await Promise.all([
        pool.query('SELECT 1 FROM dropi_connections WHERE organization_id=$1', [orgId]),
        pool.query('SELECT 1 FROM pancake_connections WHERE organization_id=$1', [orgId]),
      ]);
      const [dq, pq] = await Promise.all([
        // Dropi hasta 7 días después: un pedido puede enviarse a Dropi días más tarde y así se puede cruzar.
        pool.query(
          `SELECT order_id, status, total, rate_type, items, carrier, tracking_code, customer_phone,
                  to_char(order_created_at,'YYYY-MM-DD"T"HH24:MI') AS created
           FROM dropi_orders WHERE organization_id=$1 AND order_created_at >= $2::date AND order_created_at < ($3::date + 8)
           ORDER BY order_created_at DESC LIMIT ${ROW_LIMIT}`,
          [orgId, since, until],
        ),
        pool.query(
          `SELECT order_id, status_name, total_price, payment_type, items, phone, tracking_code,
                  to_char(created_at AT TIME ZONE 'America/Bogota','YYYY-MM-DD"T"HH24:MI') AS created,
                  -- Despachado = ya tiene guía o salió a la transportadora (mismo criterio del embudo de POSCake).
                  (guide_at IS NOT NULL OR shipped_at IS NOT NULL OR tracking_code IS NOT NULL OR status IN (9, 13)) AS dispatched,
                  (status IN (6, 7) OR canceled_at IS NOT NULL) AS canceled
           FROM pancake_orders
           WHERE organization_id=$1 AND test_excluded = false
             AND (created_at AT TIME ZONE 'America/Bogota') >= $2::date AND (created_at AT TIME ZONE 'America/Bogota') < ($3::date + 1)
           ORDER BY created_at DESC LIMIT ${ROW_LIMIT}`,
          [orgId, since, until],
        ),
      ]);
      res.json({
        dropi: { connected: Boolean(dc.rows[0]), orders: dq.rows },
        poscake: { connected: Boolean(pc.rows[0]), orders: pq.rows },
      });
    } catch (e) {
      fail(res, 'pedidos', e, 'No se pudieron leer los pedidos');
    }
  });

  const YEAR = /^20\d{2}$/;
  const MONTH = /^20\d{2}-(0[1-9]|1[0-2])$/;

  async function loadBudget(orgId, year) {
    const q = await pool.query('SELECT lines FROM cg_fixed_budget WHERE organization_id=$1 AND year=$2', [orgId, year]);
    return { year, lines: q.rows[0] && Array.isArray(q.rows[0].lines) ? q.rows[0].lines : [] };
  }

  router.get('/gastos', async (req, res) => {
    try {
      const year = String(req.query.year || '');
      if (!YEAR.test(year)) return res.status(400).json({ error: 'Año no válido' });
      res.json(await loadBudget(req.organizationId, Number(year)));
    } catch (e) {
      fail(res, 'gastos GET', e, 'No se pudieron leer los gastos fijos');
    }
  });

  router.put('/gastos', admin, async (req, res) => {
    try {
      const year = String((req.body && req.body.year) || '');
      if (!YEAR.test(year)) return res.status(400).json({ error: 'Año no válido' });
      const lines = cleanBudgetLines(req.body.lines);
      if (!lines) return res.status(400).json({ error: 'Cada concepto necesita nombre y valores de 0 o más' });
      await pool.query(
        `INSERT INTO cg_fixed_budget (organization_id, year, lines, updated_at) VALUES ($1,$2,$3::jsonb,now())
         ON CONFLICT (organization_id, year) DO UPDATE SET lines=EXCLUDED.lines, updated_at=now()`,
        [req.organizationId, Number(year), JSON.stringify(lines)],
      );
      res.json(await loadBudget(req.organizationId, Number(year)));
    } catch (e) {
      fail(res, 'gastos PUT', e, 'No se pudieron guardar los gastos fijos');
    }
  });

  async function loadPlan(orgId, month) {
    const q = await pool.query('SELECT ebitda_goal, items, approved_at FROM cg_plans WHERE organization_id=$1 AND month=$2', [orgId, month]);
    const r = q.rows[0];
    return {
      month,
      saved: Boolean(r),
      ebitda_goal: r ? Number(r.ebitda_goal) || 0 : 0,
      items: r && Array.isArray(r.items) ? r.items : [],
      approved_at: r ? r.approved_at : null,
    };
  }

  router.get('/plan', async (req, res) => {
    try {
      const month = String(req.query.month || '');
      if (!MONTH.test(month)) return res.status(400).json({ error: 'Mes no válido' });
      res.json(await loadPlan(req.organizationId, month));
    } catch (e) {
      fail(res, 'plan GET', e, 'No se pudo leer el plan');
    }
  });

  router.put('/plan', admin, async (req, res) => {
    try {
      const month = String((req.body && req.body.month) || '');
      if (!MONTH.test(month)) return res.status(400).json({ error: 'Mes no válido' });
      const { value, error } = cleanPlan(req.body);
      if (error) return res.status(400).json({ error });
      await pool.query(
        `INSERT INTO cg_plans (organization_id, month, ebitda_goal, items, approved_at, updated_at) VALUES ($1,$2,$3,$4::jsonb,now(),now())
         ON CONFLICT (organization_id, month) DO UPDATE SET ebitda_goal=EXCLUDED.ebitda_goal, items=EXCLUDED.items, approved_at=now(), updated_at=now()`,
        [req.organizationId, month, value.goal, JSON.stringify(value.items)],
      );
      res.json(await loadPlan(req.organizationId, month));
    } catch (e) {
      fail(res, 'plan PUT', e, 'No se pudo guardar el plan');
    }
  });

  router.get('/envios', async (req, res) => {
    try {
      const since = String(req.query.since || '');
      const until = String(req.query.until || '');
      if (!YMD.test(since) || !YMD.test(until) || since > until) return res.status(400).json({ error: 'Rango de fechas no válido' });
      if (Date.parse(until) - Date.parse(since) > 366 * DAY_MS) return res.status(400).json({ error: 'El rango es demasiado largo (máximo un año)' });
      const orgId = req.organizationId;
      const [conn, q] = await Promise.all([
        pool.query('SELECT 1 FROM dropi_connections WHERE organization_id=$1', [orgId]),
        pool.query(
          `SELECT order_id, status, total, rate_type, items, to_char(order_created_at,'YYYY-MM-DD"T"HH24:MI') AS created
           FROM dropi_orders WHERE organization_id=$1 AND order_created_at >= $2::date AND order_created_at < ($3::date + 1)`,
          [orgId, since, until],
        ),
      ]);
      res.json({ connected: Boolean(conn.rows[0]), orders: q.rows });
    } catch (e) {
      fail(res, 'envios', e, 'No se pudieron leer los envíos de Dropi');
    }
  });

  router.get('/publicidad', async (req, res) => {
    try {
      const since = String(req.query.since || '');
      const until = String(req.query.until || '');
      if (!YMD.test(since) || !YMD.test(until) || since > until) return res.status(400).json({ error: 'Rango de fechas no válido' });
      if (Date.parse(until) - Date.parse(since) > 366 * DAY_MS) return res.status(400).json({ error: 'El rango es demasiado largo (máximo un año)' });
      res.json(await fetchCampaignSpend(req.organizationId, since, until));
    } catch (e) {
      fail(res, 'publicidad', e, 'No se pudo leer el gasto de Meta');
    }
  });

  return router;
};

module.exports.cleanCosting = cleanCosting;
module.exports.cleanRules = cleanRules;
module.exports.cleanChannels = cleanChannels;
module.exports.cleanBudgetLines = cleanBudgetLines;
module.exports.cleanPlan = cleanPlan;
module.exports.DEFAULT_RULES = DEFAULT_RULES;
