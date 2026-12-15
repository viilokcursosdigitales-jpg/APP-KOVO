'use strict';

/**
 * Espacio personal · Finanzas: cuentas, movimientos, presupuesto, reglas y análisis.
 * Solo para el dueño de la herramienta (cavimo25@gmail.com) dentro de su espacio personal
 * (una fila de organizations con business_model = 'personal').
 *
 *   GET/POST        /api/personal/accounts          · PUT/DELETE /api/personal/accounts/:id
 *   GET             /api/personal/transactions?month&account_id&category&q
 *   POST            /api/personal/transactions      → movimiento manual
 *   POST            /api/personal/transactions/import → { account_id, rows:[{date,description,amount}] }
 *   PUT/DELETE      /api/personal/transactions/:id
 *   GET/POST/DELETE /api/personal/rules             · POST /api/personal/rules/apply
 *   GET/PUT         /api/personal/budget?month      → presupuesto del mes por categoría · POST /budget/copy · GET /budget/year
 *   GET             /api/personal/analytics?month   → resumen, series, categorías, presupuesto y suscripciones
 *
 * Importes con signo: negativo = gasto, positivo = ingreso.
 */

const express = require('express');
const crypto = require('crypto');

const FOUNDER_EMAIL = 'cavimo25@gmail.com';
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const YM = /^\d{4}-\d{2}$/;
const MAX_AMOUNT = 1e12;
const MAX_IMPORT_ROWS = 5000;
const BANKS = ['nequi', 'nu', 'bancolombia', 'otro'];

const INCOME = 'Ingreso';
const UNCATEGORIZED = 'Sin categoría';
const DEFAULT_CATEGORIES = [
  'Vivienda',
  'Mercado',
  'Salidas',
  'Transporte',
  'Suscripciones',
  'Servicios',
  'Salud',
  'Educación',
  'Ahorro e inversión',
  'Otros',
  INCOME,
];

/** Palabras que sugieren categoría cuando no hay una regla propia. Se comparan sin tildes y en minúscula. */
const BUILTIN_RULES = [
  ['Suscripciones', ['netflix', 'spotify', 'youtube', 'disney', 'hbo', 'prime video', 'apple.com', 'google one', 'icloud', 'chatgpt', 'openai', 'canva', 'suscripcion']],
  ['Mercado', ['supermercado', 'exito', 'carulla', 'jumbo', 'olimpica', 'd1 ', 'tiendas d1', 'ara ', 'justo y bueno', 'surtimax', 'plaza de mercado', 'pricesmart']],
  ['Transporte', ['uber', 'didi', 'cabify', 'indriver', 'taxi', 'gasolina', 'terpel', 'primax', 'transmilenio', 'peaje', 'parqueadero', 'sitp']],
  ['Salidas', ['restaurante', 'rappi', 'domicilio', 'cafe', 'bar ', 'mcdonald', 'kfc', 'crepes', 'cine', 'cinemark', 'procinal', 'ifood']],
  ['Servicios', ['epm', 'codensa', 'enel', 'acueducto', 'vanti', 'gas natural', 'claro', 'movistar', 'tigo', 'etb', 'wom', 'internet', 'energia']],
  ['Salud', ['drogueria', 'farmacia', 'cruz verde', 'farmatodo', 'eps', 'clinica', 'medico', 'odontolog', 'laboratorio']],
  ['Educación', ['universidad', 'colegio', 'curso', 'udemy', 'platzi', 'coursera', 'matricula']],
  ['Vivienda', ['arriendo', 'administracion', 'hipoteca', 'predial', 'canon']],
  ['Ahorro e inversión', ['cdt', 'fondo de inversion', 'ahorro', 'bolsillo', 'meta de ahorro']],
];

/** Importes con dos decimales, sin redondear a pesos enteros. */
const round2 = (n) => Math.round(Number(n) * 100) / 100;
const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);

function fold(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

/** Categoría de un movimiento: reglas propias primero, luego las del sistema; el signo decide Ingreso. */
function categorize(description, amount, userRules) {
  const text = fold(description);
  for (const r of userRules || []) {
    if (r.pattern && text.includes(fold(r.pattern))) return r.category;
  }
  if (Number(amount) > 0) return INCOME;
  const padded = ` ${text} `;
  for (const [cat, words] of BUILTIN_RULES) {
    if (words.some((w) => padded.includes(w))) return cat;
  }
  return UNCATEGORIZED;
}

/** Clave estable para no duplicar un movimiento al importar el mismo extracto dos veces. */
function externalKey(accountId, date, amount, description, nth) {
  return crypto
    .createHash('sha1')
    .update([accountId || 0, date, Number(amount).toFixed(2), fold(description).replace(/\s+/g, ' ').trim(), nth].join('|'))
    .digest('hex');
}

/** «Netflix 1234» y «NETFLIX 5678» son el mismo comercio: se quitan números y símbolos. */
function merchantKey(description) {
  return fold(description).replace(/[0-9]+/g, ' ').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
}

/**
 * Gastos que se repiten: mismo comercio en al menos 2 meses distintos con importes parecidos.
 * @param {{occurred_on: string, description: string, amount: number, category: string}[]} expenses gastos con importe positivo
 */
function detectRecurring(expenses) {
  const groups = new Map();
  for (const e of expenses) {
    const key = merchantKey(e.description);
    if (key.length < 3) continue;
    const g = groups.get(key) || { key, label: e.description, category: e.category, months: new Map() };
    const month = String(e.occurred_on).slice(0, 7);
    g.months.set(month, (g.months.get(month) || 0) + e.amount);
    groups.set(key, g);
  }
  const out = [];
  for (const g of groups.values()) {
    if (g.months.size < 2) continue;
    const values = [...g.months.values()];
    const avg = values.reduce((a, b) => a + b, 0) / values.length;
    const spread = Math.max(...values) - Math.min(...values);
    if (avg <= 0 || spread / avg > 0.15) continue;
    out.push({
      name: g.label,
      category: g.category,
      monthly: round2(avg),
      months_seen: g.months.size,
      last_month: [...g.months.keys()].sort().pop(),
    });
  }
  return out.sort((a, b) => b.monthly - a.monthly);
}

function monthRange(ym) {
  const [y, m] = ym.split('-').map(Number);
  const from = `${ym}-01`;
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return { from, to: next };
}

function addMonths(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function currentMonth() {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

function cleanAmount(v) {
  const n = Number(v);
  return Number.isFinite(n) && Math.abs(n) <= MAX_AMOUNT && n !== 0 ? Math.round(n * 100) / 100 : null;
}

module.exports = function createPersonalRouter({ pool, verifyToken, scopeToOrganization }) {
  const router = express.Router();

  /** Solo el dueño de la herramienta y solo dentro de un espacio personal. */
  async function personalOnly(req, res, next) {
    try {
      if (String((req.user && req.user.email) || '').trim().toLowerCase() !== FOUNDER_EMAIL) {
        return res.status(403).json({ error: 'Este espacio aún no está disponible para tu cuenta.' });
      }
      const { rows } = await pool.query('SELECT business_model FROM organizations WHERE id = $1 AND deleted_at IS NULL', [
        req.organizationId,
      ]);
      if (!rows[0] || rows[0].business_model !== 'personal') {
        return res.status(403).json({ error: 'Esto solo existe dentro de tu espacio personal.' });
      }
      return next();
    } catch (e) {
      console.error('[personal guard]', e);
      return res.status(500).json({ error: 'No se pudo comprobar el acceso' });
    }
  }

  router.use(verifyToken, scopeToOrganization, personalOnly);

  const org = (req) => req.organizationId;
  const fail = (res, tag) => (e) => {
    console.error(`[personal ${tag}]`, e);
    return res.status(500).json({ error: 'No se pudo completar la acción' });
  };

  /**
   * Categorías en dos niveles: grupos (Alimentación) con sus gastos dentro (Mercado, Comidas rápidas).
   * Los movimientos y presupuestos guardan el nombre del gasto. Se siembra con las de siempre la primera vez
   * (cada una es un grupo con un gasto del mismo nombre). «Ingreso» va aparte.
   */
  async function loadTree(orgId) {
    const read = async () => ({
      g: (await pool.query('SELECT name FROM pf_category_groups WHERE organization_id = $1 ORDER BY position, name', [orgId])).rows,
      it: (await pool.query('SELECT name, parent FROM pf_categories WHERE organization_id = $1 ORDER BY position, name', [orgId])).rows,
    });
    let { g, it } = await read();
    if (!g.length && !it.length) {
      const defaults = DEFAULT_CATEGORIES.filter((c) => c !== INCOME);
      await pool.query(
        `INSERT INTO pf_category_groups (organization_id, name, position)
         SELECT $1::int, n, i::int FROM unnest($2::text[]) WITH ORDINALITY AS t(n, i) ON CONFLICT DO NOTHING`,
        [orgId, defaults],
      );
      await pool.query(
        `INSERT INTO pf_categories (organization_id, name, position, parent)
         SELECT $1::int, n, i::int, n FROM unnest($2::text[]) WITH ORDINALITY AS t(n, i) ON CONFLICT DO NOTHING`,
        [orgId, defaults],
      );
      ({ g, it } = await read());
    }
    const names = g.map((x) => x.name);
    for (const i of it) if (i.parent && !names.includes(i.parent)) names.push(i.parent);
    const groups = names.map((name) => ({ name, items: it.filter((i) => (i.parent || i.name) === name).map((i) => i.name) }));
    return { groups, items: groups.flatMap((x) => x.items), parents: Object.fromEntries(it.map((i) => [i.name, i.parent || i.name])) };
  }
  const expenseCategories = async (orgId) => (await loadTree(orgId)).items;
  const allCategories = async (orgId) => [...(await expenseCategories(orgId)), INCOME];
  /** Si la categoría sugerida ya no existe (la renombraste o quitaste), cae en «Otros» o «Sin categoría». */
  const validCategory = (cat, cats) => (cat === INCOME || cat === UNCATEGORIZED || cats.includes(cat) ? cat : cats.includes('Otros') ? 'Otros' : UNCATEGORIZED);

  async function loadRules(orgId) {
    return (await pool.query('SELECT id, pattern, category FROM pf_rules WHERE organization_id = $1 ORDER BY id', [orgId])).rows;
  }

  /* ---------- Cuentas ---------- */
  router.get('/accounts', async (req, res) => {
    try {
      const { rows } = await pool.query(
        `SELECT a.id, a.name, a.bank,
                COUNT(t.id)::int AS movements,
                MAX(t.occurred_on) AS last_date
           FROM pf_accounts a
           LEFT JOIN pf_transactions t ON t.account_id = a.id
          WHERE a.organization_id = $1
          GROUP BY a.id
          ORDER BY a.id`,
        [org(req)],
      );
      res.json({ accounts: rows, categories: await allCategories(org(req)) });
    } catch (e) {
      fail(res, 'accounts')(e);
    }
  });

  router.post('/accounts', async (req, res) => {
    try {
      const name = str(req.body && req.body.name, 60);
      const bank = BANKS.includes(req.body && req.body.bank) ? req.body.bank : 'otro';
      if (name.length < 2) return res.status(400).json({ error: 'Escribe el nombre de la cuenta' });
      const { rows } = await pool.query(
        'INSERT INTO pf_accounts (organization_id, name, bank) VALUES ($1, $2, $3) RETURNING id, name, bank',
        [org(req), name, bank],
      );
      res.status(201).json(rows[0]);
    } catch (e) {
      fail(res, 'account create')(e);
    }
  });

  router.put('/accounts/:id', async (req, res) => {
    try {
      const name = str(req.body && req.body.name, 60);
      if (name.length < 2) return res.status(400).json({ error: 'Escribe el nombre de la cuenta' });
      const r = await pool.query('UPDATE pf_accounts SET name = $3 WHERE id = $1 AND organization_id = $2', [
        parseInt(req.params.id, 10) || 0,
        org(req),
        name,
      ]);
      if (!r.rowCount) return res.status(404).json({ error: 'Cuenta no encontrada' });
      res.json({ ok: true });
    } catch (e) {
      fail(res, 'account update')(e);
    }
  });

  router.delete('/accounts/:id', async (req, res) => {
    try {
      const r = await pool.query('DELETE FROM pf_accounts WHERE id = $1 AND organization_id = $2', [
        parseInt(req.params.id, 10) || 0,
        org(req),
      ]);
      if (!r.rowCount) return res.status(404).json({ error: 'Cuenta no encontrada' });
      res.json({ ok: true });
    } catch (e) {
      fail(res, 'account delete')(e);
    }
  });

  /* ---------- Movimientos ---------- */
  router.get('/transactions', async (req, res) => {
    try {
      const month = YM.test(String(req.query.month || '')) ? String(req.query.month) : currentMonth();
      const { from, to } = monthRange(month);
      const params = [org(req), from, to];
      let where = 't.organization_id = $1 AND t.occurred_on >= $2 AND t.occurred_on < $3';
      const accountId = parseInt(String(req.query.account_id || ''), 10);
      if (accountId > 0) {
        params.push(accountId);
        where += ` AND t.account_id = $${params.length}`;
      }
      const category = str(req.query.category, 60);
      if (category) {
        params.push(category);
        where += ` AND t.category = $${params.length}`;
      }
      const q = str(req.query.q, 80);
      if (q) {
        params.push(`%${q.replace(/[%_]/g, '')}%`);
        where += ` AND t.description ILIKE $${params.length}`;
      }
      const { rows } = await pool.query(
        `SELECT t.id, t.occurred_on::text AS occurred_on, t.description, t.amount::float8 AS amount, t.category,
                t.source, t.account_id, a.name AS account_name, a.bank
           FROM pf_transactions t
           LEFT JOIN pf_accounts a ON a.id = t.account_id
          WHERE ${where}
          ORDER BY t.occurred_on DESC, t.id DESC
          LIMIT 1000`,
        params,
      );
      const totals = rows.reduce(
        (acc, r) => {
          if (r.amount > 0) acc.income += r.amount;
          else acc.expense += -r.amount;
          return acc;
        },
        { income: 0, expense: 0 },
      );
      res.json({ month, transactions: rows, totals, categories: await allCategories(org(req)), parents: (await loadTree(org(req))).parents });
    } catch (e) {
      fail(res, 'transactions')(e);
    }
  });

  async function accountBelongs(orgId, accountId) {
    if (!accountId) return true;
    const r = await pool.query('SELECT 1 FROM pf_accounts WHERE id = $1 AND organization_id = $2', [accountId, orgId]);
    return r.rowCount > 0;
  }

  router.post('/transactions', async (req, res) => {
    try {
      const b = req.body || {};
      const date = str(b.date, 10);
      const amount = cleanAmount(b.amount);
      const description = str(b.description, 200);
      const accountId = b.account_id ? parseInt(b.account_id, 10) : null;
      if (!YMD.test(date)) return res.status(400).json({ error: 'Escribe la fecha' });
      if (amount === null) return res.status(400).json({ error: 'Escribe un valor distinto de cero' });
      if (!description) return res.status(400).json({ error: 'Escribe el detalle' });
      if (!(await accountBelongs(org(req), accountId))) return res.status(400).json({ error: 'Cuenta no válida' });
      const chosen = str(b.category, 60);
      const category = chosen || validCategory(categorize(description, amount, await loadRules(org(req))), await allCategories(org(req)));
      const { rows } = await pool.query(
        `INSERT INTO pf_transactions (organization_id, account_id, occurred_on, description, amount, category, category_manual, source)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'manual') RETURNING id`,
        [org(req), accountId, date, description, amount, category, Boolean(chosen)],
      );
      res.status(201).json({ id: rows[0].id, category });
    } catch (e) {
      fail(res, 'transaction create')(e);
    }
  });

  router.post('/transactions/import', async (req, res) => {
    try {
      const b = req.body || {};
      const accountId = parseInt(b.account_id, 10);
      const rowsIn = Array.isArray(b.rows) ? b.rows : null;
      if (!accountId || !(await accountBelongs(org(req), accountId))) return res.status(400).json({ error: 'Elige la cuenta' });
      if (!rowsIn || !rowsIn.length) return res.status(400).json({ error: 'No hay movimientos para importar' });
      if (rowsIn.length > MAX_IMPORT_ROWS) return res.status(400).json({ error: `Máximo ${MAX_IMPORT_ROWS} movimientos por archivo` });
      const source = b.source === 'correo' ? 'correo' : 'extracto';
      const rules = await loadRules(org(req));
      const cats = await allCategories(org(req));
      const seen = new Map();
      let added = 0;
      let skipped = 0;
      let invalid = 0;
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        for (const r of rowsIn) {
          const date = str(r && r.date, 10);
          const amount = cleanAmount(r && r.amount);
          const description = str(r && r.description, 200) || 'Sin detalle';
          if (!YMD.test(date) || amount === null) {
            invalid += 1;
            continue;
          }
          // Dos movimientos idénticos el mismo día (dos cafés) se numeran para no perder el segundo.
          const base = [date, amount, fold(description)].join('|');
          const nth = (seen.get(base) || 0) + 1;
          seen.set(base, nth);
          const key = externalKey(accountId, date, amount, description, nth);
          const ins = await client.query(
            `INSERT INTO pf_transactions (organization_id, account_id, occurred_on, description, amount, category, source, external_key)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             ON CONFLICT (organization_id, external_key) WHERE external_key IS NOT NULL DO NOTHING`,
            [org(req), accountId, date, description, amount, validCategory(categorize(description, amount, rules), cats), source, key],
          );
          if (ins.rowCount) added += 1;
          else skipped += 1;
        }
        await client.query('COMMIT');
      } catch (txErr) {
        await client.query('ROLLBACK').catch(() => {});
        throw txErr;
      } finally {
        client.release();
      }
      res.json({ added, duplicates: skipped, invalid });
    } catch (e) {
      fail(res, 'import')(e);
    }
  });

  router.put('/transactions/:id', async (req, res) => {
    try {
      const b = req.body || {};
      const sets = [];
      const params = [parseInt(req.params.id, 10) || 0, org(req)];
      if (b.category !== undefined) {
        const category = str(b.category, 60);
        if (!category) return res.status(400).json({ error: 'Elige la categoría' });
        params.push(category);
        sets.push(`category = $${params.length}`, 'category_manual = true');
      }
      if (b.description !== undefined) {
        const d = str(b.description, 200);
        if (!d) return res.status(400).json({ error: 'Escribe el detalle' });
        params.push(d);
        sets.push(`description = $${params.length}`);
      }
      if (!sets.length) return res.status(400).json({ error: 'Nada que cambiar' });
      const r = await pool.query(`UPDATE pf_transactions SET ${sets.join(', ')} WHERE id = $1 AND organization_id = $2`, params);
      if (!r.rowCount) return res.status(404).json({ error: 'Movimiento no encontrado' });
      res.json({ ok: true });
    } catch (e) {
      fail(res, 'transaction update')(e);
    }
  });

  router.delete('/transactions/:id', async (req, res) => {
    try {
      const r = await pool.query('DELETE FROM pf_transactions WHERE id = $1 AND organization_id = $2', [
        parseInt(req.params.id, 10) || 0,
        org(req),
      ]);
      if (!r.rowCount) return res.status(404).json({ error: 'Movimiento no encontrado' });
      res.json({ ok: true });
    } catch (e) {
      fail(res, 'transaction delete')(e);
    }
  });

  /* ---------- Categorías propias (grupos y gastos) ---------- */
  const catName = (v) => str(v, 40).replace(/\s+/g, ' ');
  const reserved = (name) => name.toLowerCase() === INCOME.toLowerCase() || name.toLowerCase() === UNCATEGORIZED.toLowerCase();
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();

  async function usageOf(orgId, name) {
    const r = await pool.query(
      `SELECT (SELECT COUNT(*) FROM pf_transactions WHERE organization_id = $1 AND category = $2)::int AS movements,
              (SELECT COUNT(*) FROM pf_budgets WHERE organization_id = $1 AND category = $2)::int AS budgets,
              (SELECT COUNT(*) FROM pf_rules WHERE organization_id = $1 AND category = $2)::int AS rules`,
      [orgId, name],
    );
    return r.rows[0];
  }

  router.get('/categories', async (req, res) => {
    try {
      const orgId = org(req);
      const tree = await loadTree(orgId);
      const count = async (table) => new Map((await pool.query(`SELECT category AS c, COUNT(*)::int AS n FROM ${table} WHERE organization_id = $1 GROUP BY 1`, [orgId])).rows.map((r) => [r.c, r.n]));
      const tx = await count('pf_transactions');
      const bud = await count('pf_budgets');
      const rul = await count('pf_rules');
      res.json({
        groups: tree.groups.map((g) => ({
          name: g.name,
          items: g.items.map((name) => ({ name, movements: tx.get(name) || 0, budgets: bud.get(name) || 0, rules: rul.get(name) || 0 })),
        })),
        fixed: [
          { name: INCOME, movements: tx.get(INCOME) || 0 },
          { name: UNCATEGORIZED, movements: tx.get(UNCATEGORIZED) || 0 },
        ],
      });
    } catch (e) {
      fail(res, 'categories')(e);
    }
  });

  /** Crea una categoría (grupo) vacía. */
  router.post('/categories', async (req, res) => {
    try {
      const name = catName(req.body && req.body.name);
      if (!name) return res.status(400).json({ error: 'Escribe el nombre de la categoría' });
      if (reserved(name)) return res.status(400).json({ error: `«${name}» es una categoría fija del sistema` });
      const tree = await loadTree(org(req));
      if (tree.groups.some((g) => same(g.name, name))) return res.status(409).json({ error: 'Ya tienes una categoría con ese nombre' });
      await pool.query('INSERT INTO pf_category_groups (organization_id, name, position) VALUES ($1, $2, (SELECT COALESCE(MAX(position), 0) + 1 FROM pf_category_groups WHERE organization_id = $1))', [org(req), name]);
      res.status(201).json({ name });
    } catch (e) {
      fail(res, 'category create')(e);
    }
  });

  /** Crea un gasto dentro de una categoría. */
  router.post('/categories/item', async (req, res) => {
    try {
      const group = catName(req.body && req.body.group);
      const name = catName(req.body && req.body.name);
      if (!name) return res.status(400).json({ error: 'Escribe el nombre del gasto' });
      if (reserved(name)) return res.status(400).json({ error: `«${name}» es una categoría fija del sistema` });
      const tree = await loadTree(org(req));
      if (!tree.groups.some((g) => g.name === group)) return res.status(404).json({ error: 'Categoría no encontrada' });
      if (tree.items.some((n) => same(n, name))) return res.status(409).json({ error: 'Ya tienes un gasto con ese nombre' });
      await pool.query('INSERT INTO pf_categories (organization_id, name, parent, position) VALUES ($1, $2, $3, (SELECT COALESCE(MAX(position), 0) + 1 FROM pf_categories WHERE organization_id = $1))', [org(req), name, group]);
      res.status(201).json({ name });
    } catch (e) {
      fail(res, 'category item create')(e);
    }
  });

  /** Cambia el nombre de una categoría (`kind: 'group'`) o de un gasto (`kind: 'item'`). Un gasto se propaga a movimientos, presupuestos y reglas. */
  router.post('/categories/rename', async (req, res) => {
    const client = await pool.connect();
    try {
      const orgId = org(req);
      const kind = req.body && req.body.kind === 'group' ? 'group' : 'item';
      const from = catName(req.body && req.body.from);
      const to = catName(req.body && req.body.to);
      if (!from || !to) return res.status(400).json({ error: 'Escribe el nombre nuevo' });
      if (reserved(to)) return res.status(400).json({ error: `«${to}» es una categoría fija del sistema` });
      const tree = await loadTree(orgId);
      const list = kind === 'group' ? tree.groups.map((g) => g.name) : tree.items;
      if (!list.includes(from)) return res.status(404).json({ error: 'No encontrado' });
      if (from === to) return res.json({ ok: true });
      if (list.some((n) => n !== from && same(n, to))) return res.status(409).json({ error: kind === 'group' ? 'Ya tienes una categoría con ese nombre' : 'Ya tienes un gasto con ese nombre' });
      await client.query('BEGIN');
      if (kind === 'group') {
        await client.query('UPDATE pf_category_groups SET name = $3 WHERE organization_id = $1 AND name = $2', [orgId, from, to]);
        await client.query('UPDATE pf_categories SET parent = $3 WHERE organization_id = $1 AND parent = $2', [orgId, from, to]);
      } else {
        await client.query('UPDATE pf_categories SET name = $3 WHERE organization_id = $1 AND name = $2', [orgId, from, to]);
        for (const table of ['pf_transactions', 'pf_budgets', 'pf_rules']) {
          await client.query(`UPDATE ${table} SET category = $3 WHERE organization_id = $1 AND category = $2`, [orgId, from, to]);
        }
      }
      await client.query('COMMIT');
      res.json({ ok: true });
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      fail(res, 'category rename')(e);
    } finally {
      client.release();
    }
  });

  /** Quita un gasto de la tabla pasando sus movimientos, reglas y presupuestos (que se suman por mes) a `target`. */
  async function dropItem(client, orgId, name, target) {
    await client.query('UPDATE pf_transactions SET category = $3 WHERE organization_id = $1 AND category = $2', [orgId, name, target]);
    await client.query('UPDATE pf_rules SET category = $3 WHERE organization_id = $1 AND category = $2', [orgId, name, target]);
    if (target !== UNCATEGORIZED) {
      await client.query(
        `INSERT INTO pf_budgets (organization_id, month, category, amount)
         SELECT organization_id, month, $3::text, amount FROM pf_budgets WHERE organization_id = $1 AND category = $2
         ON CONFLICT (organization_id, month, category) DO UPDATE SET amount = pf_budgets.amount + EXCLUDED.amount`,
        [orgId, name, target],
      );
    }
    await client.query('DELETE FROM pf_budgets WHERE organization_id = $1 AND category = $2', [orgId, name]);
    await client.query('DELETE FROM pf_categories WHERE organization_id = $1 AND name = $2', [orgId, name]);
  }

  /** Quita un gasto (`kind: 'item'`) o una categoría entera con sus gastos (`kind: 'group'`). Si algo tiene datos hay que decir a qué gasto pasarlos. */
  router.post('/categories/remove', async (req, res) => {
    const client = await pool.connect();
    try {
      const orgId = org(req);
      const kind = req.body && req.body.kind === 'group' ? 'group' : 'item';
      const name = catName(req.body && req.body.name);
      const target = catName(req.body && req.body.move_to);
      const tree = await loadTree(orgId);
      const group = kind === 'group' ? tree.groups.find((g) => g.name === name) : null;
      const doomed = kind === 'group' ? (group ? group.items : null) : tree.items.includes(name) ? [name] : null;
      if (!doomed) return res.status(404).json({ error: 'No encontrado' });
      let used = 0;
      for (const n of doomed) {
        const u = await usageOf(orgId, n);
        used += u.movements + u.budgets + u.rules;
      }
      if (used > 0) {
        if (!target) return res.status(400).json({ error: 'Elige a qué gasto pasar sus datos' });
        if (doomed.includes(target) || !(tree.items.includes(target) || target === UNCATEGORIZED)) return res.status(400).json({ error: 'Gasto de destino no válido' });
      }
      await client.query('BEGIN');
      for (const n of doomed) await dropItem(client, orgId, n, used > 0 ? target : n);
      if (kind === 'group') await client.query('DELETE FROM pf_category_groups WHERE organization_id = $1 AND name = $2', [orgId, name]);
      await client.query('COMMIT');
      res.json({ ok: true });
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      fail(res, 'category remove')(e);
    } finally {
      client.release();
    }
  });

  /* ---------- Reglas de categoría ---------- */
  router.get('/rules', async (req, res) => {
    try {
      res.json({ rules: await loadRules(org(req)), categories: await allCategories(org(req)), parents: (await loadTree(org(req))).parents });
    } catch (e) {
      fail(res, 'rules')(e);
    }
  });

  router.post('/rules', async (req, res) => {
    try {
      const pattern = str(req.body && req.body.pattern, 80);
      const category = str(req.body && req.body.category, 60);
      if (pattern.length < 2) return res.status(400).json({ error: 'Escribe la palabra del comercio (mínimo 2 letras)' });
      if (!category) return res.status(400).json({ error: 'Elige la categoría' });
      await pool.query('INSERT INTO pf_rules (organization_id, pattern, category) VALUES ($1, $2, $3)', [org(req), pattern, category]);
      res.status(201).json({ ok: true });
    } catch (e) {
      fail(res, 'rule create')(e);
    }
  });

  router.delete('/rules/:id', async (req, res) => {
    try {
      await pool.query('DELETE FROM pf_rules WHERE id = $1 AND organization_id = $2', [parseInt(req.params.id, 10) || 0, org(req)]);
      res.json({ ok: true });
    } catch (e) {
      fail(res, 'rule delete')(e);
    }
  });

  /** Vuelve a categorizar los movimientos que el usuario no ha tocado a mano. */
  router.post('/rules/apply', async (req, res) => {
    try {
      const rules = await loadRules(org(req));
      const cats = await allCategories(org(req));
      const { rows } = await pool.query(
        'SELECT id, description, amount::float8 AS amount, category FROM pf_transactions WHERE organization_id = $1 AND category_manual = false',
        [org(req)],
      );
      let changed = 0;
      for (const t of rows) {
        const next = validCategory(categorize(t.description, t.amount, rules), cats);
        if (next !== t.category) {
          await pool.query('UPDATE pf_transactions SET category = $2 WHERE id = $1', [t.id, next]);
          changed += 1;
        }
      }
      res.json({ changed });
    } catch (e) {
      fail(res, 'rules apply')(e);
    }
  });

  /* ---------- Presupuesto (por mes) ---------- */
  const monthParam = (v) => (YM.test(String(v || '')) ? String(v) : currentMonth());

  router.get('/budget', async (req, res) => {
    try {
      const month = monthParam(req.query.month);
      const { rows } = await pool.query(
        'SELECT month, category, amount::float8 AS amount FROM pf_budgets WHERE organization_id = $1 AND month IN ($2, $3)',
        [org(req), month, addMonths(month, -1)],
      );
      res.json({
        month,
        budget: rows.filter((r) => r.month === month).map(({ category, amount }) => ({ category, amount })),
        previous: rows.filter((r) => r.month !== month).map(({ category, amount }) => ({ category, amount })),
        categories: await expenseCategories(org(req)),
        parents: (await loadTree(org(req))).parents,
      });
    } catch (e) {
      fail(res, 'budget')(e);
    }
  });

  router.put('/budget', async (req, res) => {
    try {
      const month = YM.test(String(req.body && req.body.month)) ? String(req.body.month) : null;
      const category = str(req.body && req.body.category, 60);
      const amount = Number(req.body && req.body.amount);
      if (!month) return res.status(400).json({ error: 'Elige el mes' });
      if (!category) return res.status(400).json({ error: 'Elige la categoría' });
      if (!Number.isFinite(amount) || amount < 0 || amount > MAX_AMOUNT) return res.status(400).json({ error: 'Escribe un valor de 0 o más' });
      if (amount === 0) {
        await pool.query('DELETE FROM pf_budgets WHERE organization_id = $1 AND month = $2 AND category = $3', [org(req), month, category]);
      } else {
        await pool.query(
          `INSERT INTO pf_budgets (organization_id, month, category, amount) VALUES ($1, $2, $3, $4)
           ON CONFLICT (organization_id, month, category) DO UPDATE SET amount = EXCLUDED.amount`,
          [org(req), month, category, round2(amount)],
        );
      }
      res.json({ ok: true });
    } catch (e) {
      fail(res, 'budget save')(e);
    }
  });

  /** Llena el mes con los límites del mes anterior, sin pisar los que ya escribiste. */
  router.post('/budget/copy', async (req, res) => {
    try {
      const month = YM.test(String(req.body && req.body.month)) ? String(req.body.month) : null;
      if (!month) return res.status(400).json({ error: 'Elige el mes' });
      const r = await pool.query(
        `INSERT INTO pf_budgets (organization_id, month, category, amount)
         SELECT organization_id, $2::char(7), category, amount FROM pf_budgets WHERE organization_id = $1 AND month = $3
         ON CONFLICT (organization_id, month, category) DO NOTHING`,
        [org(req), month, addMonths(month, -1)],
      );
      res.json({ copied: r.rowCount });
    } catch (e) {
      fail(res, 'budget copy')(e);
    }
  });

  /** Año completo: presupuesto y gasto real de cada categoría, mes por mes. */
  router.get('/budget/year', async (req, res) => {
    try {
      const year = /^\d{4}$/.test(String(req.query.year || '')) ? String(req.query.year) : currentMonth().slice(0, 4);
      const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
      const budgets = (
        await pool.query('SELECT month, category, amount::float8 AS amount FROM pf_budgets WHERE organization_id = $1 AND month >= $2 AND month <= $3', [
          org(req),
          months[0],
          months[11],
        ])
      ).rows;
      const spent = (
        await pool.query(
          `SELECT to_char(occurred_on, 'YYYY-MM') AS month, category, SUM(-amount)::float8 AS amount
             FROM pf_transactions
            WHERE organization_id = $1 AND amount < 0 AND occurred_on >= $2 AND occurred_on < $3
            GROUP BY 1, 2`,
          [org(req), `${year}-01-01`, `${Number(year) + 1}-01-01`],
        )
      ).rows;
      const tree = await loadTree(org(req));
      const cats = new Set(tree.items);
      for (const r of [...budgets, ...spent]) cats.add(r.category);
      res.json({
        year: Number(year),
        parents: tree.parents,
        current_month: currentMonth(),
        categories: [...cats],
        budget: budgets,
        spent: spent.map((r) => ({ ...r, amount: round2(r.amount) })),
      });
    } catch (e) {
      fail(res, 'budget year')(e);
    }
  });

  /* ---------- Análisis ---------- */
  router.get('/analytics', async (req, res) => {
    try {
      const month = YM.test(String(req.query.month || '')) ? String(req.query.month) : currentMonth();
      const first = addMonths(month, -5);
      const { from } = monthRange(first);
      const { to } = monthRange(month);
      const { rows } = await pool.query(
        `SELECT occurred_on::text AS occurred_on, description, amount::float8 AS amount, category
           FROM pf_transactions
          WHERE organization_id = $1 AND occurred_on >= $2 AND occurred_on < $3`,
        [org(req), from, to],
      );
      const months = [];
      for (let i = 0; i < 6; i += 1) months.push(addMonths(first, i));
      const series = months.map((m) => ({ month: m, income: 0, expense: 0 }));
      const byCategory = {};
      const prevByCategory = {};
      const daily = {};
      const prevMonth = addMonths(month, -1);
      const expenses = [];
      for (const t of rows) {
        const m = t.occurred_on.slice(0, 7);
        const s = series.find((x) => x.month === m);
        if (!s) continue;
        if (t.amount > 0) s.income += t.amount;
        else {
          s.expense += -t.amount;
          expenses.push({ occurred_on: t.occurred_on, description: t.description, amount: -t.amount, category: t.category });
          if (m === month) {
            byCategory[t.category] = (byCategory[t.category] || 0) + -t.amount;
            const d = parseInt(t.occurred_on.slice(8, 10), 10);
            daily[d] = (daily[d] || 0) + -t.amount;
          } else if (m === prevMonth) {
            prevByCategory[t.category] = (prevByCategory[t.category] || 0) + -t.amount;
          }
        }
      }
      // Flujo acumulado: suma de ingresos menos gastos desde el primer mes. No es el saldo del banco.
      let running = 0;
      for (const s of series) {
        running += s.income - s.expense;
        s.cumulative = round2(running);
        s.income = round2(s.income);
        s.expense = round2(s.expense);
      }
      const budgets = (
        await pool.query('SELECT category, amount::float8 AS amount FROM pf_budgets WHERE organization_id = $1 AND month = $2', [org(req), month])
      ).rows;
      const budgetVsReal = budgets
        .map((b) => ({ category: b.category, budget: b.amount, spent: round2(byCategory[b.category] || 0) }))
        .sort((a, b) => b.budget - a.budget);
      res.json({
        month,
        series,
        by_category: Object.entries(byCategory)
          .map(([category, amount]) => ({ category, amount: round2(amount) }))
          .sort((a, b) => b.amount - a.amount),
        budget_vs_real: budgetVsReal,
        prev_by_category: Object.entries(prevByCategory).map(([category, amount]) => ({ category, amount: round2(amount) })),
        daily: Object.entries(daily).map(([day, amount]) => ({ day: Number(day), amount: round2(amount) })).sort((a, b) => a.day - b.day),
        recurring: detectRecurring(expenses),
      });
    } catch (e) {
      fail(res, 'analytics')(e);
    }
  });

  return router;
};

module.exports.categorize = categorize;
module.exports.detectRecurring = detectRecurring;
module.exports.merchantKey = merchantKey;
module.exports.externalKey = externalKey;
module.exports.monthRange = monthRange;
module.exports.addMonths = addMonths;
