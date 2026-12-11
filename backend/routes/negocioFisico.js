'use strict';

/**
 * Productos físicos: datos propios de Kovo para Panel CEO, Logística y Finanzas.
 *
 *   GET    /api/fisico/gastos-fijos               → lista de gastos fijos
 *   POST   /api/fisico/gastos-fijos               → crea (owner/admin)
 *   PUT    /api/fisico/gastos-fijos/:id           → edita (owner/admin)
 *   DELETE /api/fisico/gastos-fijos/:id           → borra (owner/admin)
 *
 *   GET    /api/fisico/logistica/resumen          → tarjetas del tablero: Dropi, Manual y Complementario
 *                                                  (?days=30 o ?since=YYYY-MM-DD&until=YYYY-MM-DD)
 *   GET    /api/fisico/logistica/manual           → registros manuales (?since=&until=)
 *   POST   /api/fisico/logistica/manual           → nuevo registro manual
 *   DELETE /api/fisico/logistica/manual/:id       → borra (owner/admin)
 *   GET    /api/fisico/logistica/complementario   → productos de Dropi con su costo y flete promedio
 *   PUT    /api/fisico/logistica/complementario   → guarda costo y flete de un producto (owner/admin)
 */

const express = require('express');

const DAY_MS = 86400000;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
/** Número opcional: vacío → null; texto no numérico o negativo → NaN (error). */
function optMoney(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}
const str = (v, max = 200) => String(v == null ? '' : v).trim().slice(0, max);

function normStatus(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/_/g, ' ')
    .trim();
}

/** Mismo criterio que los embudos (embudosService.dropiFlags). */
function dropiFlags(status) {
  const st = normStatus(status);
  const del = st === 'ENTREGADO';
  const ret = /DEVOLUCI/.test(st);
  const canc = /CANCELAD|RECHAZAD|ANULAD/.test(st);
  const ship = del || ret || /GUIA|TRANSPORTADORA|TRANSITO|REPARTO|NOVEDAD|DESPACH|BODEGA|OFICINA|REEXPEDI|RECOGID|EN CAMINO/.test(st);
  return { del, ret, canc, ship };
}

/** Clave estable de un producto de Dropi: su id, o el nombre si no trae id. */
function productKey(it) {
  if (it && it.product_id != null && String(it.product_id).trim()) return `id:${String(it.product_id).trim()}`;
  return `n:${str(it && it.name, 160).toLowerCase() || 'sin producto'}`;
}

function clampDays(v, def = 30) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 1 && n <= 366 ? n : def;
}

module.exports = function createNegocioFisicoRouter({ pool, verifyToken, scopeToOrganization, requireRole }) {
  const router = express.Router();
  router.use(verifyToken, scopeToOrganization);
  const admin = requireRole('owner', 'admin');

  /* ---------- Gastos fijos ---------- */

  function parseExpense(body) {
    const name = str(body && body.name, 120);
    if (name.length < 2) return { error: 'Escribe el nombre del gasto' };
    const amount = optMoney(body && body.amount);
    if (amount === null || Number.isNaN(amount)) return { error: 'Escribe un valor válido (0 o más)' };
    const frequency = body && body.frequency === 'unico' ? 'unico' : 'mensual';
    const start = str(body && body.start_date, 10);
    if (!YMD.test(start)) return { error: 'Elige la fecha de inicio' };
    const endRaw = str(body && body.end_date, 10);
    const end = endRaw ? endRaw : null;
    if (end && !YMD.test(end)) return { error: 'La fecha final no es válida' };
    if (end && end < start) return { error: 'La fecha final no puede ser anterior a la de inicio' };
    return { name, amount, frequency, start, end: frequency === 'unico' ? null : end, category: str(body && body.category, 60) || null };
  }

  const expenseCols = `id, name, category, amount, frequency,
    to_char(start_date, 'YYYY-MM-DD') AS start_date, to_char(end_date, 'YYYY-MM-DD') AS end_date, created_at`;

  router.get('/gastos-fijos', async (req, res) => {
    try {
      const q = await pool.query(
        `SELECT ${expenseCols} FROM fixed_expenses WHERE organization_id = $1 ORDER BY frequency, name`,
        [req.organizationId],
      );
      res.json({ expenses: q.rows.map((r) => ({ ...r, amount: num(r.amount) })) });
    } catch (e) {
      console.error('[fisico] gastos-fijos GET', e.message);
      res.status(500).json({ error: 'No se pudieron leer los gastos fijos' });
    }
  });

  router.post('/gastos-fijos', admin, async (req, res) => {
    try {
      const p = parseExpense(req.body);
      if (p.error) return res.status(400).json({ error: p.error });
      const q = await pool.query(
        `INSERT INTO fixed_expenses (organization_id, name, category, amount, frequency, start_date, end_date)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING ${expenseCols}`,
        [req.organizationId, p.name, p.category, p.amount, p.frequency, p.start, p.end],
      );
      res.status(201).json({ expense: { ...q.rows[0], amount: num(q.rows[0].amount) } });
    } catch (e) {
      console.error('[fisico] gastos-fijos POST', e.message);
      res.status(500).json({ error: 'No se pudo guardar el gasto' });
    }
  });

  router.put('/gastos-fijos/:id', admin, async (req, res) => {
    try {
      const p = parseExpense(req.body);
      if (p.error) return res.status(400).json({ error: p.error });
      const q = await pool.query(
        `UPDATE fixed_expenses SET name=$3, category=$4, amount=$5, frequency=$6, start_date=$7, end_date=$8, updated_at=now()
         WHERE organization_id=$1 AND id=$2 RETURNING ${expenseCols}`,
        [req.organizationId, Number(req.params.id) || 0, p.name, p.category, p.amount, p.frequency, p.start, p.end],
      );
      if (!q.rows[0]) return res.status(404).json({ error: 'El gasto no existe' });
      res.json({ expense: { ...q.rows[0], amount: num(q.rows[0].amount) } });
    } catch (e) {
      console.error('[fisico] gastos-fijos PUT', e.message);
      res.status(500).json({ error: 'No se pudo guardar el gasto' });
    }
  });

  router.delete('/gastos-fijos/:id', admin, async (req, res) => {
    try {
      await pool.query('DELETE FROM fixed_expenses WHERE organization_id=$1 AND id=$2', [
        req.organizationId,
        Number(req.params.id) || 0,
      ]);
      res.json({ ok: true });
    } catch (e) {
      console.error('[fisico] gastos-fijos DELETE', e.message);
      res.status(500).json({ error: 'No se pudo borrar el gasto' });
    }
  });

  /* ---------- Logística manual ---------- */

  const manualCols = `id, to_char(entry_date, 'YYYY-MM-DD') AS entry_date, carrier, despachados, entregados, devueltos,
    flete_total, recaudo_total, notes`;
  const manualRow = (r) => ({ ...r, flete_total: num(r.flete_total), recaudo_total: num(r.recaudo_total) });

  router.get('/logistica/manual', async (req, res) => {
    try {
      const since = YMD.test(String(req.query.since || '')) ? String(req.query.since) : '1900-01-01';
      const until = YMD.test(String(req.query.until || '')) ? String(req.query.until) : '2999-12-31';
      const q = await pool.query(
        `SELECT ${manualCols} FROM logistics_manual_entries
         WHERE organization_id=$1 AND entry_date BETWEEN $2 AND $3 ORDER BY entry_date DESC, id DESC LIMIT 1000`,
        [req.organizationId, since, until],
      );
      res.json({ entries: q.rows.map(manualRow) });
    } catch (e) {
      console.error('[fisico] manual GET', e.message);
      res.status(500).json({ error: 'No se pudieron leer los registros' });
    }
  });

  router.post('/logistica/manual', async (req, res) => {
    try {
      const b = req.body || {};
      const date = str(b.entry_date, 10);
      if (!YMD.test(date)) return res.status(400).json({ error: 'Elige la fecha' });
      const ints = ['despachados', 'entregados', 'devueltos'].map((k) => Math.round(num(b[k])));
      if (ints.some((n) => n < 0)) return res.status(400).json({ error: 'Las cantidades no pueden ser negativas' });
      if (!ints.some((n) => n > 0)) return res.status(400).json({ error: 'Escribe al menos una cantidad' });
      const flete = optMoney(b.flete_total);
      const recaudo = optMoney(b.recaudo_total);
      if (Number.isNaN(flete) || Number.isNaN(recaudo)) return res.status(400).json({ error: 'Revisa el flete y el recaudo' });
      const q = await pool.query(
        `INSERT INTO logistics_manual_entries
           (organization_id, entry_date, carrier, despachados, entregados, devueltos, flete_total, recaudo_total, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${manualCols}`,
        [req.organizationId, date, str(b.carrier, 80) || null, ...ints, flete || 0, recaudo || 0, str(b.notes, 300) || null],
      );
      res.status(201).json({ entry: manualRow(q.rows[0]) });
    } catch (e) {
      console.error('[fisico] manual POST', e.message);
      res.status(500).json({ error: 'No se pudo guardar el registro' });
    }
  });

  router.delete('/logistica/manual/:id', admin, async (req, res) => {
    try {
      await pool.query('DELETE FROM logistics_manual_entries WHERE organization_id=$1 AND id=$2', [
        req.organizationId,
        Number(req.params.id) || 0,
      ]);
      res.json({ ok: true });
    } catch (e) {
      console.error('[fisico] manual DELETE', e.message);
      res.status(500).json({ error: 'No se pudo borrar el registro' });
    }
  });

  /* ---------- Complementario (costos que Dropi no trae) ---------- */

  async function loadCosts(orgId) {
    const q = await pool.query(
      `SELECT product_key, product_name, unit_cost, avg_freight, updated_at
       FROM logistics_product_costs WHERE organization_id=$1 AND source='dropi'`,
      [orgId],
    );
    const map = new Map();
    for (const r of q.rows) {
      map.set(r.product_key, {
        name: r.product_name,
        unit_cost: r.unit_cost == null ? null : num(r.unit_cost),
        avg_freight: r.avg_freight == null ? null : num(r.avg_freight),
        updated_at: r.updated_at,
      });
    }
    return map;
  }

  router.get('/logistica/complementario', async (req, res) => {
    try {
      const days = clampDays(req.query.days, 180);
      const conn = await pool.query('SELECT 1 FROM dropi_connections WHERE organization_id=$1', [req.organizationId]);
      const q = await pool.query(
        `SELECT status, items FROM dropi_orders
         WHERE organization_id=$1 AND items IS NOT NULL AND order_created_at >= now() - ($2::text || ' days')::interval`,
        [req.organizationId, String(days)],
      );
      const costs = await loadCosts(req.organizationId);
      const products = new Map();
      for (const o of q.rows) {
        const flags = dropiFlags(o.status);
        for (const it of Array.isArray(o.items) ? o.items : []) {
          const key = productKey(it);
          const p = products.get(key) || { key, name: str(it.name, 160) || 'Sin producto', orders: 0, units: 0, delivered_units: 0 };
          p.orders += 1;
          p.units += num(it.qty) || 1;
          if (flags.del) p.delivered_units += num(it.qty) || 1;
          products.set(key, p);
        }
      }
      for (const [key, c] of costs) {
        if (!products.has(key)) products.set(key, { key, name: c.name || key, orders: 0, units: 0, delivered_units: 0 });
      }
      const list = [...products.values()]
        .map((p) => {
          const c = costs.get(p.key);
          return { ...p, unit_cost: c ? c.unit_cost : null, avg_freight: c ? c.avg_freight : null, updated_at: c ? c.updated_at : null };
        })
        .sort((a, b) => b.units - a.units);
      res.json({ connected: Boolean(conn.rows[0]), days, products: list });
    } catch (e) {
      console.error('[fisico] complementario GET', e.message);
      res.status(500).json({ error: 'No se pudieron leer los productos' });
    }
  });

  const BASELINE = '1900-01-01';

  /** Fecha de hoy en Colombia/Ecuador (UTC-5), para que «desde hoy» no dependa de la hora del servidor. */
  const todayLocal = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);

  router.put('/logistica/complementario', admin, async (req, res) => {
    let client = null;
    try {
      const b = req.body || {};
      const key = str(b.key, 200);
      if (!key) return res.status(400).json({ error: 'Falta el producto' });
      const unitCost = optMoney(b.unit_cost);
      const freight = optMoney(b.avg_freight);
      if (Number.isNaN(unitCost) || Number.isNaN(freight)) return res.status(400).json({ error: 'Escribe valores válidos (0 o más)' });
      const all = b.apply_to === 'todo';
      let validFrom = todayLocal();
      if (!all && b.valid_from !== undefined && b.valid_from !== null && b.valid_from !== '') {
        validFrom = String(b.valid_from);
        const t = Date.parse(validFrom);
        if (!YMD.test(validFrom) || !Number.isFinite(t) || validFrom <= BASELINE || t > Date.now() + 366 * 86400000) {
          return res.status(400).json({ error: 'La fecha de vigencia no es válida' });
        }
      }
      const orgId = req.organizationId;
      client = await pool.connect();
      await client.query('BEGIN');
      const cur = await client.query(
        `SELECT unit_cost, avg_freight FROM logistics_product_costs WHERE organization_id=$1 AND source='dropi' AND product_key=$2 FOR UPDATE`,
        [orgId, key],
      );
      const old = cur.rows[0] || null;
      const firstTime = !old || (old.unit_cost == null && old.avg_freight == null);
      const same = old && (old.unit_cost == null ? null : num(old.unit_cost)) === unitCost && (old.avg_freight == null ? null : num(old.avg_freight)) === freight;
      if (!same) {
        const hist = await client.query(`SELECT 1 FROM cost_history WHERE organization_id=$1 AND source='dropi' AND product_key=$2 LIMIT 1`, [orgId, key]);
        const put = (d) =>
          client.query(
            `INSERT INTO cost_history (organization_id, source, product_key, valid_from, unit_cost, avg_freight) VALUES ($1,'dropi',$2,$3,$4,$5)
             ON CONFLICT (organization_id, source, product_key, valid_from) DO UPDATE SET unit_cost=EXCLUDED.unit_cost, avg_freight=EXCLUDED.avg_freight`,
            [orgId, key, d, unitCost, freight],
          );
        if (firstTime || all) {
          // Primer costo o corrección total: un solo valor que vale para todo el historial.
          await client.query(`DELETE FROM cost_history WHERE organization_id=$1 AND source='dropi' AND product_key=$2`, [orgId, key]);
          await put(BASELINE);
        } else {
          if (!hist.rows[0] && old) {
            // Aún sin historial: lo que había escrito vale como costo desde siempre hasta este cambio.
            await client.query(
              `INSERT INTO cost_history (organization_id, source, product_key, valid_from, unit_cost, avg_freight) VALUES ($1,'dropi',$2,$3,$4,$5)
               ON CONFLICT DO NOTHING`,
              [orgId, key, BASELINE, old.unit_cost, old.avg_freight],
            );
          }
          await put(validFrom);
        }
      }
      // El costo vigente hoy es el de la última vigencia que ya empezó.
      const eff = await client.query(
        `SELECT unit_cost, avg_freight FROM cost_history WHERE organization_id=$1 AND source='dropi' AND product_key=$2 AND valid_from <= $3::date
         ORDER BY valid_from DESC LIMIT 1`,
        [orgId, key, todayLocal()],
      );
      const e = eff.rows[0] || { unit_cost: unitCost, avg_freight: freight };
      await client.query(
        `INSERT INTO logistics_product_costs (organization_id, source, product_key, product_name, unit_cost, avg_freight, updated_at)
         VALUES ($1,'dropi',$2,$3,$4,$5,now())
         ON CONFLICT (organization_id, source, product_key) DO UPDATE SET
           product_name = COALESCE(EXCLUDED.product_name, logistics_product_costs.product_name),
           unit_cost = EXCLUDED.unit_cost, avg_freight = EXCLUDED.avg_freight, updated_at = now()`,
        [orgId, key, str(b.name, 160) || null, e.unit_cost, e.avg_freight],
      );
      await client.query('COMMIT');
      res.json({ ok: true, key, unit_cost: e.unit_cost == null ? null : num(e.unit_cost), avg_freight: e.avg_freight == null ? null : num(e.avg_freight) });
    } catch (e) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      console.error('[fisico] complementario PUT', e.message);
      res.status(500).json({ error: 'No se pudo guardar el costo' });
    } finally {
      if (client) client.release();
    }
  });

  router.get('/logistica/complementario/historial', async (req, res) => {
    try {
      const key = str(req.query.key, 200);
      if (!key) return res.status(400).json({ error: 'Falta el producto' });
      const q = await pool.query(
        `SELECT to_char(valid_from,'YYYY-MM-DD') AS valid_from, unit_cost, avg_freight FROM cost_history
         WHERE organization_id=$1 AND source='dropi' AND product_key=$2 ORDER BY valid_from DESC`,
        [req.organizationId, key],
      );
      res.json({
        history: q.rows.map((r) => ({
          valid_from: r.valid_from,
          unit_cost: r.unit_cost == null ? null : num(r.unit_cost),
          avg_freight: r.avg_freight == null ? null : num(r.avg_freight),
        })),
      });
    } catch (e) {
      if (e && e.code === '42P01') return res.json({ history: [] });
      console.error('[fisico] complementario historial', e.message);
      res.status(500).json({ error: 'No se pudo leer el historial' });
    }
  });

  /* ---------- Dashboard de Dropi: un registro por pedido, con el mismo criterio que el resumen ---------- */

  router.get('/logistica/dropi', async (req, res) => {
    try {
      const orgId = req.organizationId;
      const since = String(req.query.since || '');
      const until = String(req.query.until || '');
      if (!YMD.test(since) || !YMD.test(until) || since > until) return res.status(400).json({ error: 'Rango de fechas no válido' });
      const conn = await pool.query('SELECT status, last_error, last_sync_at FROM dropi_connections WHERE organization_id=$1', [orgId]);
      if (!conn.rows[0]) return res.json({ connected: false, orders: [] });
      const q = await pool.query(
        `SELECT status, total, city, carrier, items, customer_name, customer_phone, to_char(order_created_at, 'YYYY-MM-DD') AS day FROM dropi_orders
          WHERE organization_id=$1 AND order_created_at >= $2::date AND order_created_at < ($3::date + 1)`,
        [orgId, since, until],
      );
      const orders = q.rows.map((o) => {
        const f = dropiFlags(o.status);
        const items = Array.isArray(o.items) ? o.items : [];
        return {
          day: o.day,
          group: f.canc ? 'cancelado' : f.del ? 'entregado' : f.ret ? 'devolucion' : f.ship ? 'transito' : 'pendiente',
          total: num(o.total),
          city: o.city || '',
          carrier: o.carrier || '',
          customer: o.customer_name || '',
          phone: o.customer_phone || '',
          products: [...new Set(items.map((it) => String(it.name || '').trim()).filter(Boolean))],
        };
      });
      res.json({ connected: true, ...conn.rows[0], orders });
    } catch (e) {
      console.error('[fisico] logistica dropi', e.message);
      res.status(500).json({ error: 'No se pudieron leer los pedidos de Dropi' });
    }
  });

  /* ---------- Resumen para el tablero de Logística y el Panel CEO ---------- */

  router.get('/logistica/resumen', async (req, res) => {
    try {
      const orgId = req.organizationId;
      // Rango exacto (?since=&until=) o los últimos N días (?days=).
      let sinceYmd;
      let untilYmd;
      if (YMD.test(String(req.query.since || '')) && YMD.test(String(req.query.until || '')) && req.query.since <= req.query.until) {
        sinceYmd = String(req.query.since);
        untilYmd = String(req.query.until);
      } else {
        const n = clampDays(req.query.days, 30);
        untilYmd = new Date(Date.now()).toISOString().slice(0, 10);
        sinceYmd = new Date(Date.now() - (n - 1) * DAY_MS).toISOString().slice(0, 10);
      }
      const days = Math.round((Date.parse(untilYmd) - Date.parse(sinceYmd)) / DAY_MS) + 1;

      const connQ = await pool.query(
        'SELECT status, last_error, last_sync_at FROM dropi_connections WHERE organization_id=$1',
        [orgId],
      );
      let dropi = { connected: false };
      if (connQ.rows[0]) {
        const c = connQ.rows[0];
        const q = await pool.query(
          `SELECT status, total, items FROM dropi_orders
           WHERE organization_id=$1 AND order_created_at >= $2::date AND order_created_at < ($3::date + 1)`,
          [orgId, sinceYmd, untilYmd],
        );
        const costs = await loadCosts(orgId);
        const d = {
          pedidos: 0, entregados: 0, devoluciones: 0, cancelados: 0, en_transito: 0, pendientes: 0,
          ventas_entregadas: 0, costo_producto: 0, flete: 0,
        };
        const missing = new Set();
        const seen = new Set();
        let entregadosConCosto = 0;
        for (const o of q.rows) {
          const f = dropiFlags(o.status);
          d.pedidos += 1;
          if (f.canc) d.cancelados += 1;
          else if (f.del) d.entregados += 1;
          else if (f.ret) d.devoluciones += 1;
          else if (f.ship) d.en_transito += 1;
          else d.pendientes += 1;
          const items = Array.isArray(o.items) ? o.items : [];
          for (const it of items) {
            const k = productKey(it);
            seen.add(k);
            const c = costs.get(k);
            if (!c || c.unit_cost == null || c.avg_freight == null) missing.add(k);
          }
          if (f.del) d.ventas_entregadas += num(o.total);
          if ((f.del || f.ret) && items.length) {
            // Flete: uno por pedido (el mayor flete promedio de sus productos). Devoluciones también pagan flete.
            const fr = Math.max(0, ...items.map((it) => (costs.get(productKey(it)) || {}).avg_freight || 0));
            d.flete += fr;
          }
          if (f.del && items.length) {
            let complete = true;
            for (const it of items) {
              const c = costs.get(productKey(it));
              if (!c || c.unit_cost == null) complete = false;
              else d.costo_producto += c.unit_cost * (num(it.qty) || 1);
            }
            if (complete) entregadosConCosto += 1;
          }
        }
        const cerrados = d.entregados + d.devoluciones;
        dropi = {
          connected: true,
          status: c.status,
          last_error: c.last_error,
          last_sync_at: c.last_sync_at,
          ...d,
          tasa_entrega: cerrados ? Math.round((d.entregados / cerrados) * 1000) / 10 : null,
          productos: seen.size,
          productos_sin_costo: missing.size,
          entregados_con_costo: entregadosConCosto,
          utilidad_estimada: missing.size === 0 ? d.ventas_entregadas - d.costo_producto - d.flete : null,
        };
      }

      const mq = await pool.query(
        `SELECT COUNT(*)::int AS registros, COALESCE(SUM(despachados),0)::int AS despachados,
                COALESCE(SUM(entregados),0)::int AS entregados, COALESCE(SUM(devueltos),0)::int AS devueltos,
                COALESCE(SUM(flete_total),0) AS flete, COALESCE(SUM(recaudo_total),0) AS recaudo,
                to_char(MAX(entry_date), 'YYYY-MM-DD') AS ultimo
         FROM logistics_manual_entries WHERE organization_id=$1 AND entry_date BETWEEN $2 AND $3`,
        [orgId, sinceYmd, untilYmd],
      );
      const m = mq.rows[0];
      const mCerr = m.entregados + m.devueltos;
      const manual = {
        registros: m.registros,
        despachados: m.despachados,
        entregados: m.entregados,
        devueltos: m.devueltos,
        flete: num(m.flete),
        recaudo: num(m.recaudo),
        ultimo: m.ultimo,
        tasa_entrega: mCerr ? Math.round((m.entregados / mCerr) * 1000) / 10 : null,
      };

      const cq = await pool.query(
        `SELECT COUNT(*)::int AS guardados,
                COUNT(*) FILTER (WHERE unit_cost IS NOT NULL AND avg_freight IS NOT NULL)::int AS completos
         FROM logistics_product_costs WHERE organization_id=$1`,
        [orgId],
      );
      const complementario = {
        guardados: cq.rows[0].guardados,
        completos: cq.rows[0].completos,
        productos_sin_costo: dropi.connected ? dropi.productos_sin_costo : null,
      };

      res.json({ days, since: sinceYmd, until: untilYmd, dropi, manual, complementario });
    } catch (e) {
      console.error('[fisico] resumen', e.message);
      res.status(500).json({ error: 'No se pudo calcular el resumen de logística' });
    }
  });

  return router;
};

module.exports.dropiFlags = dropiFlags;
module.exports.productKey = productKey;
