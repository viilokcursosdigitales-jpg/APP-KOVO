'use strict';

/**
 * Finanzas de ecommerce (productos físicos) — estructura de costos P&G con datos reales de Dropi.
 *
 *   GET  /api/fisico/finanzas/config           → ajustes de costos (recaudo, pasarela, 4x1000, flete de devolución)
 *   PUT  /api/fisico/finanzas/config           → guarda los ajustes (owner/admin)
 *   GET  /api/fisico/finanzas/pyg-dropi        → cascada por tipo de pago (?since=YYYY-MM-DD&until=YYYY-MM-DD)
 *   GET  /api/fisico/finanzas/comparativo      → Dropi y Poscake por separado: cascada, por día, estado y tipo de pago
 *   GET/PUT /api/fisico/finanzas/gastos-mes    → presupuesto contra real por categoría (?month=YYYY-MM); PUT /gastos-mes/cierre abre o cierra el mes
 *   GET  /api/fisico/finanzas/tablero          → cascada por tipo de pago y por día (base Dropi)
 *   GET  /api/fisico/finanzas/product-links    → pares producto de Dropi ↔ producto de Shopify
 *   PUT  /api/fisico/finanzas/product-links    → crea o quita un par (owner/admin)
 *
 * Tipo de pago: Dropi manda rate_type «CON RECAUDO» (contra entrega) o «SIN RECAUDO» (pago anticipado).
 * La publicidad y los gastos fijos NO se calculan aquí: se suman en el cliente (Meta y gastos fijos).
 */

const express = require('express');
const negocioFisico = require('./negocioFisico');

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86400000;

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const str = (v, max = 200) => String(v == null ? '' : v).trim().slice(0, max);

const DEFAULT_SETTINGS = {
  cod_collection_pct: 0, // % del valor cobrado que cobra la transportadora por el recaudo
  gateway_pct: 0, // % de comisión de la pasarela sobre ventas con pago anticipado
  gateway_fixed: 0, // valor fijo por venta con pago anticipado
  bank_tax_pct: 0.4, // 4x1000 (Colombia). En otros países se pone 0.
  return_freight_pct: 100, // el flete de vuelta de una devolución, como % del flete de ida
};

/** Ajusta un porcentaje a un rango válido; vacío o inválido → null. */
function pct(v, max = 100) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= max ? n : null;
}
function money(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Contra entrega (CON RECAUDO) o pago anticipado (SIN RECAUDO). Sin dato se toma como contra entrega. */
function paymentTypeOf(rateType) {
  return /SIN\s*RECAUDO/i.test(String(rateType || '')) ? 'ant' : 'cod';
}

/** Categorías fijas de los gastos del mes. admin = antes del EBITDA; fin = debajo del EBITDA. */
const EXPENSE_CATEGORIES = {
  admin: ['Personal y comisiones', 'Arriendo y servicios', 'Plataformas y software', 'Contabilidad y legales', 'Otros administrativos'],
  fin: ['Intereses', 'Comisiones bancarias', 'Otros financieros'],
};

function emptyBlock() {
  return {
    pedidos: 0, cancelados: 0, devueltos: 0, entregados: 0, en_transito: 0, pendientes: 0,
    ventas_tienda: 0, cancelados_monto: 0, devueltos_monto: 0, en_transito_monto: 0,
    ingresos_reales: 0, costo_producto: 0, envio: 0, devolucion: 0, recaudo: 0, pasarela: 0, impuesto: 0,
    margen_antes_publicidad: 0,
  };
}

/**
 * Cascada P&G con pedidos reales de Dropi.
 * Solo se reconocen ingresos y costos de pedidos ya cerrados (entregados o devueltos); lo que sigue en camino se muestra aparte.
 * @param {Array<{status:string,total:number,rate_type:string,items:any[]}>} orders
 * @param {Map<string,{unit_cost:number|null,avg_freight:number|null}>} costs
 */
function computePyg(orders, costs, settings, flagsOf, keyOf) {
  // costs: Map(key → costo) o función (key, 'YYYY-MM-DD') → costo vigente ese día.
  const costAt = typeof costs === 'function' ? costs : (k) => costs.get(k);
  const blocks = { cod: emptyBlock(), ant: emptyBlock() };
  const missing = new Set();
  const seen = new Set();
  let entregadosSinCosto = 0;

  for (const o of orders) {
    const b = blocks[paymentTypeOf(o.rate_type)];
    const f = flagsOf(o.status);
    const total = num(o.total);
    const items = Array.isArray(o.items) ? o.items : [];
    b.pedidos += 1;
    b.ventas_tienda += total;

    for (const it of items) {
      const k = keyOf(it);
      seen.add(k);
      const c = costAt(k, o.d);
      if (!c || c.unit_cost == null || c.avg_freight == null) missing.add(k);
    }

    if (f.canc) {
      b.cancelados += 1;
      b.cancelados_monto += total;
      continue;
    }
    if (!f.del && !f.ret) {
      if (f.ship) {
        b.en_transito += 1;
        b.en_transito_monto += total;
      } else {
        b.pendientes += 1;
        b.en_transito_monto += total;
      }
      continue;
    }

    // Pedido cerrado: un solo flete por pedido (el mayor flete promedio de sus productos).
    const freight = Math.max(0, ...items.map((it) => (costAt(keyOf(it), o.d) || {}).avg_freight || 0));
    b.envio += freight;
    if (f.ret) {
      b.devueltos += 1;
      b.devueltos_monto += total;
      b.devolucion += (freight * settings.return_freight_pct) / 100;
      continue;
    }
    b.entregados += 1;
    b.ingresos_reales += total;
    let complete = items.length > 0;
    for (const it of items) {
      const c = costAt(keyOf(it), o.d);
      if (!c || c.unit_cost == null) complete = false;
      else b.costo_producto += c.unit_cost * (num(it.qty) || 1);
    }
    if (!complete) entregadosSinCosto += 1;
  }

  for (const key of ['cod', 'ant']) {
    const b = blocks[key];
    if (key === 'cod') b.recaudo = (b.ingresos_reales * settings.cod_collection_pct) / 100;
    else b.pasarela = (b.ingresos_reales * settings.gateway_pct) / 100 + b.entregados * settings.gateway_fixed;
    b.impuesto = (b.ingresos_reales * settings.bank_tax_pct) / 100;
    b.margen_antes_publicidad =
      b.ingresos_reales - b.costo_producto - b.envio - b.devolucion - b.recaudo - b.pasarela - b.impuesto;
  }

  const total = emptyBlock();
  for (const key of ['cod', 'ant']) for (const k of Object.keys(total)) total[k] += blocks[key][k];

  return {
    cod: blocks.cod,
    ant: blocks.ant,
    total,
    cobertura: { productos: seen.size, productos_sin_costo: missing.size, entregados_sin_costo: entregadosSinCosto },
  };
}

module.exports = function createFinanzasEcommerceRouter({ pool, verifyToken, scopeToOrganization, requireRole }) {
  const router = express.Router();
  router.use(verifyToken, scopeToOrganization);
  const admin = requireRole('owner', 'admin');

  /** Costo vigente de cada producto según la fecha del pedido (usa el historial; sin historial, el costo actual). */
  async function loadCostBook(orgId) {
    const cq = await pool.query(
      `SELECT product_key, unit_cost, avg_freight FROM logistics_product_costs WHERE organization_id=$1 AND source='dropi'`,
      [orgId],
    );
    const current = new Map();
    for (const r of cq.rows) current.set(r.product_key, { unit_cost: r.unit_cost == null ? null : num(r.unit_cost), avg_freight: r.avg_freight == null ? null : num(r.avg_freight) });
    const byKey = new Map();
    try {
      const hq = await pool.query(
        `SELECT product_key, to_char(valid_from,'YYYY-MM-DD') AS d, unit_cost, avg_freight FROM cost_history
         WHERE organization_id=$1 AND source='dropi' ORDER BY product_key, valid_from`,
        [orgId],
      );
      for (const r of hq.rows) {
        if (!byKey.has(r.product_key)) byKey.set(r.product_key, []);
        byKey.get(r.product_key).push({ d: r.d, unit_cost: r.unit_cost == null ? null : num(r.unit_cost), avg_freight: r.avg_freight == null ? null : num(r.avg_freight) });
      }
    } catch (e) {
      if (!e || e.code !== '42P01') throw e;
    }
    return (key, ymd) => {
      const list = byKey.get(key);
      if (!list || !list.length) return current.get(key);
      let pick = null;
      for (const h of list) if (!ymd || h.d <= ymd) pick = h;
      return pick || list[0];
    };
  }

  async function loadSettings(orgId) {
    try {
      const q = await pool.query(
        `SELECT cod_collection_pct, gateway_pct, gateway_fixed, bank_tax_pct, return_freight_pct
         FROM finance_settings WHERE organization_id=$1`,
        [orgId],
      );
      if (!q.rows[0]) return { ...DEFAULT_SETTINGS, saved: false };
      const r = q.rows[0];
      return {
        cod_collection_pct: num(r.cod_collection_pct),
        gateway_pct: num(r.gateway_pct),
        gateway_fixed: num(r.gateway_fixed),
        bank_tax_pct: num(r.bank_tax_pct),
        return_freight_pct: num(r.return_freight_pct),
        saved: true,
      };
    } catch (e) {
      if (e && e.code === '42P01') return { ...DEFAULT_SETTINGS, saved: false };
      throw e;
    }
  }

  router.get('/config', async (req, res) => {
    try {
      res.json({ settings: await loadSettings(req.organizationId), defaults: DEFAULT_SETTINGS });
    } catch (e) {
      console.error('[finanzas] config GET', e.message);
      res.status(500).json({ error: 'No se pudieron leer los ajustes' });
    }
  });

  router.put('/config', admin, async (req, res) => {
    try {
      const b = req.body || {};
      const cod = pct(b.cod_collection_pct);
      const gw = pct(b.gateway_pct);
      const tax = pct(b.bank_tax_pct, 10);
      const ret = pct(b.return_freight_pct, 300);
      const fixed = money(b.gateway_fixed);
      if ([cod, gw, tax, ret, fixed].some((v) => v === null)) {
        return res.status(400).json({ error: 'Revisa los valores: los porcentajes van entre 0 y 100 (4x1000 hasta 10) y los montos no pueden ser negativos' });
      }
      await pool.query(
        `INSERT INTO finance_settings (organization_id, cod_collection_pct, gateway_pct, gateway_fixed, bank_tax_pct, return_freight_pct, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,now())
         ON CONFLICT (organization_id) DO UPDATE SET
           cod_collection_pct=EXCLUDED.cod_collection_pct, gateway_pct=EXCLUDED.gateway_pct, gateway_fixed=EXCLUDED.gateway_fixed,
           bank_tax_pct=EXCLUDED.bank_tax_pct, return_freight_pct=EXCLUDED.return_freight_pct, updated_at=now()`,
        [req.organizationId, cod, gw, fixed, tax, ret],
      );
      res.json({ settings: await loadSettings(req.organizationId) });
    } catch (e) {
      console.error('[finanzas] config PUT', e.message);
      res.status(500).json({ error: 'No se pudieron guardar los ajustes' });
    }
  });

  router.get('/pyg-dropi', async (req, res) => {
    try {
      const since = String(req.query.since || '');
      const until = String(req.query.until || '');
      if (!YMD.test(since) || !YMD.test(until) || since > until) return res.status(400).json({ error: 'Rango de fechas no válido' });
      if (Date.parse(until) - Date.parse(since) > 400 * DAY_MS) return res.status(400).json({ error: 'El rango es demasiado largo (máximo 400 días)' });
      const orgId = req.organizationId;
      const conn = await pool.query('SELECT 1 FROM dropi_connections WHERE organization_id=$1', [orgId]);
      if (!conn.rows[0]) return res.json({ connected: false });

      const [oq, costs, settings] = await Promise.all([
        pool.query(
          `SELECT status, total, rate_type, items, to_char(order_created_at,'YYYY-MM-DD') AS d FROM dropi_orders
           WHERE organization_id=$1 AND order_created_at >= $2::date AND order_created_at < ($3::date + 1)`,
          [orgId, since, until],
        ),
        loadCostBook(orgId),
        loadSettings(orgId),
      ]);
      const pyg = computePyg(oq.rows, costs, settings, negocioFisico.dropiFlags, negocioFisico.productKey);
      res.json({ connected: true, since, until, settings, ...pyg });
    } catch (e) {
      console.error('[finanzas] pyg-dropi', e.message);
      res.status(500).json({ error: 'No se pudo calcular el resultado con los pedidos de Dropi' });
    }
  });

  /**
   * Comparativo por fuente: Dropi y Poscake se calculan aquí por separado (Shopify lo calcula el cliente con la serie de ganancia diaria).
   * NO cruza pedidos: solo agrupa cada fuente por día, estado y tipo de pago para que se puedan comparar.
   */
  router.get('/comparativo', async (req, res) => {
    try {
      const since = String(req.query.since || '');
      const until = String(req.query.until || '');
      if (!YMD.test(since) || !YMD.test(until) || since > until) return res.status(400).json({ error: 'Rango de fechas no válido' });
      if (Date.parse(until) - Date.parse(since) > 400 * DAY_MS) return res.status(400).json({ error: 'El rango es demasiado largo (máximo 400 días)' });
      const orgId = req.organizationId;
      const [dc, pc] = await Promise.all([
        pool.query('SELECT 1 FROM dropi_connections WHERE organization_id=$1', [orgId]),
        pool.query('SELECT 1 FROM pancake_connections WHERE organization_id=$1', [orgId]).catch(() => ({ rows: [] })),
      ]);
      const out = { since, until, dropi: { connected: Boolean(dc.rows[0]) }, poscake: { connected: Boolean(pc.rows[0]) } };
      const settings = await loadSettings(orgId);
      out.settings = settings;

      if (out.dropi.connected) {
        const [oq, costs] = await Promise.all([
          pool.query(
            `SELECT status, total, rate_type, items, to_char(order_created_at,'YYYY-MM-DD') AS d FROM dropi_orders
             WHERE organization_id=$1 AND order_created_at >= $2::date AND order_created_at < ($3::date + 1)`,
            [orgId, since, until],
          ),
          loadCostBook(orgId),
        ]);
        const pyg = computePyg(oq.rows, costs, settings, negocioFisico.dropiFlags, negocioFisico.productKey);
        const daily = {};
        const estados = { entregado: 0, devuelto: 0, cancelado: 0, en_camino: 0 };
        const pago = { cod: 0, ant: 0, sin_dato: 0 };
        for (const o of oq.rows) {
          daily[o.d] = (daily[o.d] || 0) + num(o.total);
          const f = negocioFisico.dropiFlags(o.status);
          estados[f.canc ? 'cancelado' : f.ret ? 'devuelto' : f.del ? 'entregado' : 'en_camino'] += 1;
          pago[paymentTypeOf(o.rate_type)] += num(o.total);
        }
        out.dropi = { connected: true, total: pyg.total, cobertura: pyg.cobertura, daily, estados, pago };
      }

      if (out.poscake.connected) {
        const q = await pool.query(
          `SELECT status, total_price, payment_type, to_char(created_at,'YYYY-MM-DD') AS d FROM pancake_orders
           WHERE organization_id=$1 AND test_excluded = false AND created_at >= $2::date AND created_at < ($3::date + 1)`,
          [orgId, since, until],
        );
        const b = emptyBlock();
        const daily = {};
        const estados = { entregado: 0, devuelto: 0, cancelado: 0, en_camino: 0 };
        const pago = { cod: 0, ant: 0, sin_dato: 0 };
        for (const o of q.rows) {
          const t = num(o.total_price);
          b.pedidos += 1;
          b.ventas_tienda += t;
          daily[o.d] = (daily[o.d] || 0) + t;
          const st = Number(o.status);
          if (st === 6) { b.cancelados += 1; b.cancelados_monto += t; estados.cancelado += 1; }
          else if (st === 5) { b.devueltos += 1; b.devueltos_monto += t; estados.devuelto += 1; }
          else if (st === 3) { b.entregados += 1; b.ingresos_reales += t; estados.entregado += 1; }
          else { b.en_transito += 1; b.en_transito_monto += t; estados.en_camino += 1; }
          const pt = o.payment_type === 'cod' ? 'cod' : o.payment_type === 'prepaid' || o.payment_type === 'ant' ? 'ant' : 'sin_dato';
          pago[pt] += t;
        }
        b.impuesto = (b.ingresos_reales * settings.bank_tax_pct) / 100;
        out.poscake = { connected: true, total: b, daily, estados, pago };
      }
      res.json(out);
    } catch (e) {
      console.error('[finanzas] comparativo', e.message);
      res.status(500).json({ error: 'No se pudo calcular el comparativo' });
    }
  });

  // ---- Gastos del mes: presupuesto contra real por categoría, meta de ventas y cierre ----
  const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
  const MAX_AMOUNT = 1e12;

  async function loadMonth(orgId, month) {
    const [b, e] = await Promise.all([
      pool.query('SELECT sales_goal, closed FROM month_budgets WHERE organization_id=$1 AND month=$2', [orgId, month]),
      pool.query('SELECT kind, category, budget, actual FROM month_expenses WHERE organization_id=$1 AND month=$2', [orgId, month]),
    ]);
    const stored = new Map(e.rows.map((r) => [`${r.kind}|${r.category}`, r]));
    const items = [];
    for (const kind of ['admin', 'fin']) {
      for (const category of EXPENSE_CATEGORIES[kind]) {
        const r = stored.get(`${kind}|${category}`);
        items.push({ kind, category, budget: r ? num(r.budget) : 0, actual: r ? num(r.actual) : 0 });
      }
    }
    return { month, sales_goal: b.rows[0] ? num(b.rows[0].sales_goal) : 0, closed: b.rows[0] ? Boolean(b.rows[0].closed) : false, items };
  }

  router.get('/gastos-mes', async (req, res) => {
    try {
      const month = String(req.query.month || '');
      if (!MONTH_RE.test(month)) return res.status(400).json({ error: 'Mes no válido' });
      res.json(await loadMonth(req.organizationId, month));
    } catch (e) {
      if (e && e.code === '42P01') return res.json({ month: String(req.query.month || ''), sales_goal: 0, closed: false, items: [] });
      console.error('[finanzas] gastos-mes GET', e.message);
      res.status(500).json({ error: 'No se pudieron leer los gastos del mes' });
    }
  });

  router.put('/gastos-mes', admin, async (req, res) => {
    let client = null;
    try {
      const b = req.body || {};
      const month = String(b.month || '');
      if (!MONTH_RE.test(month)) return res.status(400).json({ error: 'Mes no válido' });
      const goalIn = b.sales_goal === undefined ? null : money(b.sales_goal);
      if (goalIn === null && b.sales_goal !== undefined) return res.status(400).json({ error: 'La meta de ventas no es válida' });
      const items = Array.isArray(b.items) ? b.items : [];
      if (items.length > 40) return res.status(400).json({ error: 'Demasiadas categorías' });
      const clean = [];
      for (const it of items) {
        const kind = it && it.kind;
        const category = it && String(it.category || '');
        if (!EXPENSE_CATEGORIES[kind] || !EXPENSE_CATEGORIES[kind].includes(category)) return res.status(400).json({ error: 'Categoría no válida' });
        const budget = money(it.budget);
        const actual = money(it.actual);
        if (budget === null || actual === null || budget > MAX_AMOUNT || actual > MAX_AMOUNT) return res.status(400).json({ error: 'Los montos no pueden ser negativos ni vacíos' });
        clean.push({ kind, category, budget, actual });
      }
      const orgId = req.organizationId;
      client = await pool.connect();
      await client.query('BEGIN');
      const cur = await client.query('SELECT sales_goal, closed FROM month_budgets WHERE organization_id=$1 AND month=$2 FOR UPDATE', [orgId, month]);
      const closed = cur.rows[0] ? Boolean(cur.rows[0].closed) : false;
      // Mes cerrado: el presupuesto y la meta quedan bloqueados; solo se corrige el real.
      const goal = closed ? (cur.rows[0] ? num(cur.rows[0].sales_goal) : 0) : goalIn === null ? (cur.rows[0] ? num(cur.rows[0].sales_goal) : 0) : goalIn;
      await client.query(
        `INSERT INTO month_budgets (organization_id, month, sales_goal, closed) VALUES ($1,$2,$3,$4)
         ON CONFLICT (organization_id, month) DO UPDATE SET sales_goal=EXCLUDED.sales_goal, updated_at=now()`,
        [orgId, month, goal, closed],
      );
      for (const it of clean) {
        await client.query(
          `INSERT INTO month_expenses (organization_id, month, kind, category, budget, actual) VALUES ($1,$2,$3,$4,$5,$6)
           ON CONFLICT (organization_id, month, kind, category) DO UPDATE SET
             budget = CASE WHEN $7 THEN month_expenses.budget ELSE EXCLUDED.budget END, actual=EXCLUDED.actual, updated_at=now()`,
          [orgId, month, it.kind, it.category, it.budget, it.actual, closed],
        );
      }
      await client.query('COMMIT');
      res.json(await loadMonth(orgId, month));
    } catch (e) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      console.error('[finanzas] gastos-mes PUT', e.message);
      res.status(500).json({ error: 'No se pudieron guardar los gastos del mes' });
    } finally {
      if (client) client.release();
    }
  });

  router.put('/gastos-mes/cierre', admin, async (req, res) => {
    try {
      const month = String((req.body && req.body.month) || '');
      if (!MONTH_RE.test(month)) return res.status(400).json({ error: 'Mes no válido' });
      const closed = Boolean(req.body && req.body.closed);
      await pool.query(
        `INSERT INTO month_budgets (organization_id, month, closed) VALUES ($1,$2,$3)
         ON CONFLICT (organization_id, month) DO UPDATE SET closed=EXCLUDED.closed, updated_at=now()`,
        [req.organizationId, month, closed],
      );
      res.json(await loadMonth(req.organizationId, month));
    } catch (e) {
      console.error('[finanzas] gastos-mes cierre', e.message);
      res.status(500).json({ error: 'No se pudo cambiar el estado del mes' });
    }
  });

  /**
   * Tablero de operación y rentabilidad (base Dropi): cascada por tipo de pago y la misma cascada día por día.
   * La publicidad (Meta) y los gastos del mes se suman en el cliente: aquí termina en el margen antes de publicidad.
   */
  router.get('/tablero', async (req, res) => {
    try {
      const since = String(req.query.since || '');
      const until = String(req.query.until || '');
      if (!YMD.test(since) || !YMD.test(until) || since > until) return res.status(400).json({ error: 'Rango de fechas no válido' });
      if (Date.parse(until) - Date.parse(since) > 400 * DAY_MS) return res.status(400).json({ error: 'El rango es demasiado largo (máximo 400 días)' });
      const orgId = req.organizationId;
      const conn = await pool.query('SELECT 1 FROM dropi_connections WHERE organization_id=$1', [orgId]);
      if (!conn.rows[0]) return res.json({ connected: false });
      const [oq, costs, settings] = await Promise.all([
        pool.query(
          `SELECT status, total, rate_type, items, to_char(order_created_at,'YYYY-MM-DD') AS d FROM dropi_orders
           WHERE organization_id=$1 AND order_created_at >= $2::date AND order_created_at < ($3::date + 1)`,
          [orgId, since, until],
        ),
        loadCostBook(orgId),
        loadSettings(orgId),
      ]);
      const pyg = computePyg(oq.rows, costs, settings, negocioFisico.dropiFlags, negocioFisico.productKey);
      const byDay = new Map();
      for (const o of oq.rows) {
        if (!byDay.has(o.d)) byDay.set(o.d, []);
        byDay.get(o.d).push(o);
      }
      const daily = [...byDay.keys()].sort().map((d) => {
        const r = computePyg(byDay.get(d), costs, settings, negocioFisico.dropiFlags, negocioFisico.productKey);
        const pick = (b) => ({ pedidos: b.pedidos, ventas_tienda: b.ventas_tienda, ingresos_reales: b.ingresos_reales, margen: b.margen_antes_publicidad });
        return { d, cod: pick(r.cod), ant: pick(r.ant), total: pick(r.total) };
      });
      res.json({ connected: true, since, until, settings, cod: pyg.cod, ant: pyg.ant, total: pyg.total, cobertura: pyg.cobertura, daily });
    } catch (e) {
      console.error('[finanzas] tablero', e.message);
      res.status(500).json({ error: 'No se pudo calcular el tablero' });
    }
  });

  router.get('/product-links', async (req, res) => {
    try {
      const q = await pool.query(
        'SELECT dropi_key, shopify_product_id::text AS shopify_product_id FROM product_links WHERE organization_id=$1',
        [req.organizationId],
      );
      res.json({ links: q.rows });
    } catch (e) {
      if (e && e.code === '42P01') return res.json({ links: [] });
      console.error('[finanzas] product-links GET', e.message);
      res.status(500).json({ error: 'No se pudieron leer los productos emparejados' });
    }
  });

  router.put('/product-links', admin, async (req, res) => {
    try {
      const key = str(req.body && req.body.dropi_key, 200);
      if (!key) return res.status(400).json({ error: 'Falta el producto de Dropi' });
      const raw = req.body && req.body.shopify_product_id;
      if (raw === null || raw === undefined || raw === '') {
        await pool.query('DELETE FROM product_links WHERE organization_id=$1 AND dropi_key=$2', [req.organizationId, key]);
        return res.json({ ok: true, dropi_key: key, shopify_product_id: null });
      }
      const sid = String(raw).trim();
      if (!/^\d{1,20}$/.test(sid)) return res.status(400).json({ error: 'El producto de Shopify no es válido' });
      await pool.query(
        `INSERT INTO product_links (organization_id, dropi_key, shopify_product_id) VALUES ($1,$2,$3)
         ON CONFLICT (organization_id, dropi_key) DO UPDATE SET shopify_product_id=EXCLUDED.shopify_product_id`,
        [req.organizationId, key, sid],
      );
      res.json({ ok: true, dropi_key: key, shopify_product_id: sid });
    } catch (e) {
      console.error('[finanzas] product-links PUT', e.message);
      res.status(500).json({ error: 'No se pudo guardar el emparejamiento' });
    }
  });

  return router;
};

module.exports.computePyg = computePyg;
module.exports.paymentTypeOf = paymentTypeOf;
module.exports.DEFAULT_SETTINGS = DEFAULT_SETTINGS;
module.exports.EXPENSE_CATEGORIES = EXPENSE_CATEGORIES;
