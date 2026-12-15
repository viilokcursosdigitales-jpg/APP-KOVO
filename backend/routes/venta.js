'use strict';

/**
 * Venta para empresas de servicios: pipeline de oportunidades, tareas de seguimiento, propuestas,
 * objeciones y resultados. Empieza en la primera respuesta a un lead de Marketing y termina cuando paga.
 *
 *   GET/POST/PUT/DELETE /api/venta/{deals|tasks|objections}   → altas, cambios y bajas (escribir: owner/admin)
 *   GET/PUT             /api/venta/settings                   → cadencia de seguimiento y guion
 *   GET                 /api/venta/results?month=YYYY-MM      → embudo, ventas, cierre y origen
 *   GET                 /api/venta/funnel?month=YYYY-MM       → embudo completo: del gasto de Marketing a la venta ganada
 *
 * Al pasar una oportunidad a «propuesta» se crean sus tareas de seguimiento según la cadencia.
 */

const express = require('express');

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const YM = /^\d{4}-\d{2}$/;
const MAX_AMOUNT = 1e12;
const STAGES = ['conversacion', 'diagnostico', 'propuesta', 'negociacion', 'ganada', 'perdida'];
const OPEN_REACH = { conversacion: 0, diagnostico: 1, propuesta: 2, negociacion: 3, ganada: 3 };
const TYPES = ['organico', 'pago', 'hibrido', 'referido'];
const DEFAULT_CADENCE = [
  { day: 0, action: 'Enviar la propuesta y resumirla en 3 líneas', channel: 'WhatsApp' },
  { day: 2, action: 'Preguntar si tiene dudas', channel: 'WhatsApp' },
  { day: 4, action: 'Enviar un caso parecido', channel: 'WhatsApp' },
  { day: 7, action: 'Llamar y acordar fecha de decisión', channel: 'Llamada' },
  { day: 10, action: 'Último mensaje de cierre', channel: 'WhatsApp' },
];

const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const oneOf = (v, list, dflt) => (list.includes(String(v)) ? String(v) : dflt);
const dateOrNull = (v) => (v && YMD.test(String(v)) ? String(v) : null);
const intIn = (v, min, max) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};
const todayBogota = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const monthRange = (month) => {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
};
const money = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= MAX_AMOUNT ? Math.round(n * 100) / 100 : null;
};
const cleanItems = (v) =>
  (Array.isArray(v) ? v : []).slice(0, 20).map((i) => ({ name: str(i && i.name, 160), price: money(i && i.price) || 0 })).filter((i) => i.name);
const cleanCadence = (v) =>
  (Array.isArray(v) ? v : [])
    .slice(0, 20)
    .map((c) => ({ day: intIn(c && c.day, 0, 365) || 0, action: str(c && c.action, 200), channel: str(c && c.channel, 40) }))
    .filter((c) => c.action);

/** Fecha de la base como YYYY-MM-DD: el controlador la crea a medianoche local; otros, a medianoche UTC. */
function ymdOf(d) {
  const p = (n) => String(n).padStart(2, '0');
  if (d.getHours() === 0 && d.getMinutes() === 0) return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}

/** Fechas de la base como YYYY-MM-DD (pg las crea a medianoche local) y números como número. */
function out(row) {
  const r = { ...row };
  for (const k of ['valid_until', 'created_on', 'stage_changed_on', 'closed_on', 'due_on']) {
    if (r[k] instanceof Date) r[k] = ymdOf(r[k]);
  }
  if (r.amount !== undefined) r.amount = Number(r.amount) || 0;
  return r;
}

const SPECS = {
  deals: {
    table: 'vt_deals',
    order: 'created_at DESC',
    cols: ['name', 'company', 'contact', 'service', 'amount', 'stage', 'reached', 'lead_id', 'piece_id', 'mk_type', 'angle', 'owner', 'next_step', 'items', 'valid_until', 'lost_reason', 'notes', 'stage_changed_on', 'closed_on'],
    json: ['items'],
    clean(b, c) {
      const cur = c || {};
      const pick = (k) => (b[k] !== undefined ? b[k] : cur[k]);
      const name = str(pick('name'), 160);
      if (!name) return { error: 'Escribe el nombre de la oportunidad' };
      const amount = money(pick('amount') === '' ? 0 : pick('amount'));
      if (amount === null) return { error: 'Importe no válido' };
      const stage = oneOf(pick('stage'), STAGES, 'conversacion');
      const today = todayBogota();
      const changed = c ? stage !== cur.stage : false;
      let reached = Number(cur.reached) || 0;
      if (stage in OPEN_REACH) reached = Math.max(reached, OPEN_REACH[stage]);
      const closed = stage === 'ganada' || stage === 'perdida';
      if (stage === 'perdida' && !str(pick('lost_reason'), 200) && changed) return { error: 'Escribe el motivo de la pérdida' };
      return {
        changed,
        value: {
          name,
          company: str(pick('company'), 160),
          contact: str(pick('contact'), 160),
          service: str(pick('service'), 160),
          amount,
          stage,
          reached,
          lead_id: intIn(pick('lead_id'), 1, 2147483647),
          piece_id: intIn(pick('piece_id'), 1, 2147483647),
          mk_type: oneOf(pick('mk_type'), TYPES, 'pago'),
          angle: str(pick('angle'), 80),
          owner: str(pick('owner'), 120),
          next_step: str(pick('next_step'), 300),
          items: JSON.stringify(b.items !== undefined ? cleanItems(b.items) : cleanItems(cur.items)),
          valid_until: b.valid_until !== undefined ? dateOrNull(b.valid_until) : cur.valid_until || null,
          lost_reason: stage === 'perdida' ? str(pick('lost_reason'), 200) : '',
          notes: str(pick('notes'), 3000),
          stage_changed_on: changed || !c ? today : cur.stage_changed_on || today,
          closed_on: closed ? (changed || !cur.closed_on ? today : cur.closed_on) : null,
        },
      };
    },
  },
  tasks: {
    table: 'vt_tasks',
    order: 'done ASC, due_on ASC, id ASC',
    cols: ['deal_id', 'text', 'channel', 'due_on', 'done'],
    json: [],
    clean(b, c) {
      const cur = c || {};
      const pick = (k) => (b[k] !== undefined ? b[k] : cur[k]);
      const text = str(pick('text'), 300);
      if (!text) return { error: 'Escribe la tarea' };
      return {
        value: {
          deal_id: intIn(pick('deal_id'), 1, 2147483647),
          text,
          channel: str(pick('channel'), 40),
          due_on: dateOrNull(pick('due_on')) || todayBogota(),
          done: Boolean(pick('done')),
        },
      };
    },
  },
  objections: {
    table: 'vt_objections',
    order: 'times DESC, id ASC',
    cols: ['text', 'answer', 'times', 'won'],
    json: [],
    clean(b, c) {
      const cur = c || {};
      const pick = (k) => (b[k] !== undefined ? b[k] : cur[k]);
      const text = str(pick('text'), 200);
      if (!text) return { error: 'Escribe la objeción' };
      const times = intIn(pick('times'), 0, 100000) || 0;
      const won = Math.min(intIn(pick('won'), 0, 100000) || 0, times);
      return { value: { text, answer: str(pick('answer'), 2000), times, won } };
    },
  },
};

module.exports = function createVentaRouter({ pool, verifyToken, scopeToOrganization, requireRole, fetchCampaignSpend }) {
  const router = express.Router();
  router.use(verifyToken, scopeToOrganization);
  const admin = requireRole('owner', 'admin');
  const fail = (res, where, e, msg) => {
    console.error(`[venta] ${where}`, e.message);
    res.status(500).json({ error: msg });
  };

  async function getSettings(orgId) {
    const q = await pool.query('SELECT cadence, script FROM vt_settings WHERE organization_id=$1', [orgId]);
    const r = q.rows[0];
    return { cadence: r && Array.isArray(r.cadence) && r.cadence.length ? r.cadence : DEFAULT_CADENCE, script: r ? r.script : '' };
  }

  router.get('/settings', async (req, res) => {
    try {
      res.json(await getSettings(req.organizationId));
    } catch (e) {
      fail(res, 'settings GET', e, 'No se pudo leer la cadencia');
    }
  });

  router.put('/settings', admin, async (req, res) => {
    try {
      const cadence = cleanCadence(req.body && req.body.cadence);
      const script = str(req.body && req.body.script, 20000);
      await pool.query(
        `INSERT INTO vt_settings (organization_id, cadence, script, updated_at) VALUES ($1,$2::jsonb,$3,now())
         ON CONFLICT (organization_id) DO UPDATE SET cadence=EXCLUDED.cadence, script=EXCLUDED.script, updated_at=now()`,
        [req.organizationId, JSON.stringify(cadence), script],
      );
      res.json(await getSettings(req.organizationId));
    } catch (e) {
      fail(res, 'settings PUT', e, 'No se pudo guardar');
    }
  });

  /** Tareas de seguimiento de una propuesta, una por paso de la cadencia, contadas desde hoy. */
  async function createCadenceTasks(orgId, dealId, dealName) {
    const exists = await pool.query('SELECT 1 FROM vt_tasks WHERE organization_id=$1 AND deal_id=$2 LIMIT 1', [orgId, dealId]);
    if (exists.rows[0]) return;
    const { cadence } = await getSettings(orgId);
    const today = todayBogota();
    for (const c of cadence) {
      await pool.query('INSERT INTO vt_tasks (organization_id, deal_id, text, channel, due_on) VALUES ($1,$2,$3,$4,$5)', [
        orgId, dealId, `${dealName}: ${c.action}`, c.channel, addDays(today, c.day),
      ]);
    }
  }

  /** Una oportunidad nacida de un lead hereda su origen, y el lead pasa a calificado. */
  async function fromLead(orgId, body) {
    const leadId = intIn(body.lead_id, 1, 2147483647);
    if (!leadId) return body;
    const q = await pool.query(
      `SELECT l.id, l.name, l.contact, l.mk_type, l.piece_id, l.service, p.angle
       FROM mk_leads l LEFT JOIN mk_pieces p ON p.id = l.piece_id WHERE l.id=$1 AND l.organization_id=$2`,
      [leadId, orgId],
    );
    const l = q.rows[0];
    if (!l) return { ...body, lead_id: null };
    await pool.query("UPDATE mk_leads SET status='calificado' WHERE id=$1 AND status='nuevo'", [l.id]);
    return {
      name: l.name, contact: l.contact, service: l.service, ...body,
      lead_id: l.id, piece_id: l.piece_id, mk_type: l.mk_type, angle: l.angle || '',
    };
  }

  for (const [name, spec] of Object.entries(SPECS)) {
    router.get(`/${name}`, async (req, res) => {
      try {
        const q = await pool.query(`SELECT * FROM ${spec.table} WHERE organization_id=$1 ORDER BY ${spec.order} LIMIT 5000`, [req.organizationId]);
        res.json({ [name]: q.rows.map(out) });
      } catch (e) {
        fail(res, `${name} GET`, e, 'No se pudieron leer los datos');
      }
    });

    router.post(`/${name}`, admin, async (req, res) => {
      try {
        let body = req.body || {};
        if (name === 'deals') body = await fromLead(req.organizationId, body);
        if (name === 'tasks' && body.deal_id) {
          const d = await pool.query('SELECT 1 FROM vt_deals WHERE id=$1 AND organization_id=$2', [intIn(body.deal_id, 1, 2147483647), req.organizationId]);
          if (!d.rows[0]) return res.status(400).json({ error: 'La oportunidad no existe' });
        }
        const { value, error } = spec.clean(body, null);
        if (error) return res.status(400).json({ error });
        const cols = spec.cols;
        const marks = cols.map((c, i) => (spec.json.includes(c) ? `$${i + 2}::jsonb` : `$${i + 2}`));
        const q = await pool.query(`INSERT INTO ${spec.table} (organization_id, ${cols.join(', ')}) VALUES ($1, ${marks.join(', ')}) RETURNING *`, [
          req.organizationId, ...cols.map((c) => value[c]),
        ]);
        const row = q.rows[0];
        if (name === 'deals' && value.stage === 'propuesta') await createCadenceTasks(req.organizationId, row.id, row.name);
        res.status(201).json(out(row));
      } catch (e) {
        fail(res, `${name} POST`, e, 'No se pudo guardar');
      }
    });

    router.put(`/${name}/:id`, admin, async (req, res) => {
      try {
        const id = intIn(req.params.id, 1, 2147483647);
        if (!id) return res.status(400).json({ error: 'Registro no válido' });
        const cur = await pool.query(`SELECT * FROM ${spec.table} WHERE id=$1 AND organization_id=$2`, [id, req.organizationId]);
        if (!cur.rows[0]) return res.status(404).json({ error: 'No existe' });
        const { value, error, changed } = spec.clean(req.body || {}, out(cur.rows[0]));
        if (error) return res.status(400).json({ error });
        const sets = spec.cols.map((c, i) => `${c}=${spec.json.includes(c) ? `$${i + 3}::jsonb` : `$${i + 3}`}`);
        const q = await pool.query(`UPDATE ${spec.table} SET ${sets.join(', ')} WHERE id=$1 AND organization_id=$2 RETURNING *`, [
          id, req.organizationId, ...spec.cols.map((c) => value[c]),
        ]);
        if (name === 'deals' && changed && value.stage === 'propuesta') await createCadenceTasks(req.organizationId, id, value.name);
        res.json(out(q.rows[0]));
      } catch (e) {
        fail(res, `${name} PUT`, e, 'No se pudo guardar');
      }
    });

    router.delete(`/${name}/:id`, admin, async (req, res) => {
      try {
        const id = intIn(req.params.id, 1, 2147483647);
        if (!id) return res.status(400).json({ error: 'Registro no válido' });
        await pool.query(`DELETE FROM ${spec.table} WHERE id=$1 AND organization_id=$2`, [id, req.organizationId]);
        res.json({ ok: true });
      } catch (e) {
        fail(res, `${name} DELETE`, e, 'No se pudo borrar');
      }
    });
  }

  router.get('/results', async (req, res) => {
    try {
      const month = String(req.query.month || '');
      if (!YM.test(month)) return res.status(400).json({ error: 'Mes no válido' });
      const { from, to } = monthRange(month);
      const org = req.organizationId;
      const [leads, created, closed, origin, spendQ] = await Promise.all([
        pool.query('SELECT COUNT(*)::int AS n FROM mk_leads WHERE organization_id=$1 AND created_on BETWEEN $2 AND $3', [org, from, to]),
        pool.query(
          `SELECT COUNT(*)::int AS conversation, COUNT(*) FILTER (WHERE reached>=1)::int AS diagnosis,
                  COUNT(*) FILTER (WHERE reached>=2)::int AS proposal, COUNT(*) FILTER (WHERE stage='ganada')::int AS won
           FROM vt_deals WHERE organization_id=$1 AND created_on BETWEEN $2 AND $3`, [org, from, to]),
        pool.query(
          `SELECT COUNT(*) FILTER (WHERE stage='ganada')::int AS won, COUNT(*) FILTER (WHERE stage='perdida')::int AS lost,
                  COALESCE(SUM(amount) FILTER (WHERE stage='ganada'),0)::float AS sales,
                  COALESCE(AVG(closed_on - created_on) FILTER (WHERE stage='ganada'),0)::float AS days
           FROM vt_deals WHERE organization_id=$1 AND closed_on BETWEEN $2 AND $3`, [org, from, to]),
        pool.query(
          `SELECT mk_type, angle, COUNT(*)::int AS deals, COUNT(*) FILTER (WHERE stage='ganada')::int AS won,
                  COALESCE(SUM(amount) FILTER (WHERE stage='ganada'),0)::float AS sales
           FROM vt_deals WHERE organization_id=$1 AND created_on BETWEEN $2 AND $3 GROUP BY mk_type, angle ORDER BY won DESC, deals DESC`, [org, from, to]),
        pool.query('SELECT COALESCE(SUM(amount),0)::float AS s FROM mk_spend WHERE organization_id=$1 AND month=$2', [org, month]),
      ]);
      let spend = Number(spendQ.rows[0].s) || 0;
      let metaConnected = false;
      if (typeof fetchCampaignSpend === 'function') {
        try {
          const m = await fetchCampaignSpend(org, from, to);
          metaConnected = Boolean(m.connected);
          spend += (m.rows || []).reduce((s, x) => s + (Number(x.spend) || 0), 0);
        } catch (e) {
          console.error('[venta] meta spend', e.message);
        }
      }
      const c = closed.rows[0];
      res.json({
        month,
        leads: leads.rows[0].n,
        funnel: created.rows[0],
        won: c.won,
        lost: c.lost,
        sales: c.sales,
        avg_days: Math.round(c.days),
        spend,
        meta_connected: metaConnected,
        by_origin: origin.rows,
      });
    } catch (e) {
      fail(res, 'results', e, 'No se pudieron calcular los resultados');
    }
  });

  /** Inversión del mes por tipo de marketing: lo anotado a mano y el gasto de Meta (que cuenta como «pago»). */
  async function spendByType(org, month, from, to) {
    const q = await pool.query('SELECT mk_type, COALESCE(SUM(amount),0)::float AS s FROM mk_spend WHERE organization_id=$1 AND month=$2 GROUP BY mk_type', [org, month]);
    const by = Object.fromEntries(TYPES.map((t) => [t, 0]));
    for (const r of q.rows) if (r.mk_type in by) by[r.mk_type] += Number(r.s) || 0;
    let connected = false;
    if (typeof fetchCampaignSpend === 'function') {
      try {
        const m = await fetchCampaignSpend(org, from, to);
        connected = Boolean(m.connected);
        by.pago += (m.rows || []).reduce((t, x) => t + (Number(x.spend) || 0), 0);
      } catch (e) {
        console.error('[venta] meta spend', e.message);
      }
    }
    return { by, connected };
  }

  /** Embudo completo: del gasto de Marketing a la venta ganada. Solo lee lo que ya se registra en Marketing y Venta. */
  router.get('/funnel', async (req, res) => {
    try {
      const month = String(req.query.month || '');
      if (!YM.test(month)) return res.status(400).json({ error: 'Mes no válido' });
      const { from, to } = monthRange(month);
      const org = req.organizationId;
      const today = todayBogota();
      const [leadsQ, dealsQ, piecesQ, overdueQ, goalQ, sp] = await Promise.all([
        pool.query(
          `SELECT l.id, l.mk_type, l.status, l.responded_min, l.piece_id, p.angle
           FROM mk_leads l LEFT JOIN mk_pieces p ON p.id = l.piece_id
           WHERE l.organization_id=$1 AND l.created_on BETWEEN $2 AND $3`, [org, from, to]),
        pool.query(
          `SELECT id, lead_id, piece_id, mk_type, angle, stage, reached, amount, lost_reason
           FROM vt_deals WHERE organization_id=$1 AND created_on BETWEEN $2 AND $3`, [org, from, to]),
        pool.query('SELECT id, title, angle FROM mk_pieces WHERE organization_id=$1', [org]),
        pool.query(
          `SELECT COUNT(*)::int AS tasks, COUNT(DISTINCT t.deal_id)::int AS deals
           FROM vt_tasks t JOIN vt_deals d ON d.id = t.deal_id
           WHERE t.organization_id=$1 AND t.done=false AND t.due_on < $2 AND d.stage='propuesta'`, [org, today]),
        pool.query("SELECT data FROM mk_strategy WHERE organization_id=$1 AND step='meta'", [org]),
        spendByType(org, month, from, to),
      ]);
      const leads = leadsQ.rows;
      const deals = dealsQ.rows.map((d) => ({ ...d, amount: Number(d.amount) || 0 }));
      const dealOfLead = new Set(deals.map((d) => d.lead_id).filter(Boolean));

      const origin = new Map();
      const slot = (type, angle) => {
        const k = `${type}|${angle || ''}`;
        if (!origin.has(k)) origin.set(k, { mk_type: type, angle: angle || '', leads: 0, qualified: 0, deals: 0, won: 0, sales: 0 });
        return origin.get(k);
      };
      const piece = new Map(piecesQ.rows.map((p) => [p.id, { piece_id: p.id, title: p.title, angle: p.angle, leads: 0, qualified: 0, deals: 0, won: 0 }]));
      for (const l of leads) {
        const o = slot(l.mk_type, l.angle);
        o.leads += 1;
        if (l.status === 'calificado') o.qualified += 1;
        const pc = l.piece_id ? piece.get(l.piece_id) : null;
        if (pc) {
          pc.leads += 1;
          if (l.status === 'calificado') pc.qualified += 1;
        }
      }
      for (const d of deals) {
        const o = slot(d.mk_type, d.angle);
        o.deals += 1;
        const pc = d.piece_id ? piece.get(d.piece_id) : null;
        if (pc) pc.deals += 1;
        if (d.stage === 'ganada') {
          o.won += 1;
          o.sales += d.amount;
          if (pc) pc.won += 1;
        }
      }

      const speed = { fast: { leads: 0, deals: 0 }, slow: { leads: 0, deals: 0 }, unknown: 0 };
      for (const l of leads) {
        if (l.responded_min == null) {
          speed.unknown += 1;
          continue;
        }
        const k = l.responded_min <= 10 ? 'fast' : 'slow';
        speed[k].leads += 1;
        if (dealOfLead.has(l.id)) speed[k].deals += 1;
      }

      const reasons = new Map();
      for (const d of deals) {
        if (d.stage !== 'perdida') continue;
        const r = (d.lost_reason || 'Sin motivo').toLowerCase();
        reasons.set(r, (reasons.get(r) || 0) + 1);
      }
      const proposals = deals.filter((d) => d.reached >= 2);
      const goal = goalQ.rows[0] ? goalQ.rows[0].data || {} : {};
      const total = Object.values(sp.by).reduce((a, b) => a + b, 0);

      res.json({
        month,
        today,
        spend: { total, by_type: sp.by, meta_connected: sp.connected },
        leads: { total: leads.length, qualified: leads.filter((l) => l.status === 'calificado').length, not_fit: leads.filter((l) => l.status === 'no_encaja').length },
        funnel: {
          conversation: deals.length,
          diagnosis: deals.filter((d) => d.reached >= 1).length,
          proposal: proposals.length,
          won: deals.filter((d) => d.stage === 'ganada').length,
        },
        sales: deals.filter((d) => d.stage === 'ganada').reduce((t, d) => t + d.amount, 0),
        proposals: { total: proposals.length, won: proposals.filter((d) => d.stage === 'ganada').length, lost: proposals.filter((d) => d.stage === 'perdida').length },
        by_origin: [...origin.values()].sort((a, b) => b.won - a.won || b.leads - a.leads),
        by_piece: [...piece.values()].filter((p) => p.leads > 0 || p.deals > 0).sort((a, b) => b.won - a.won || b.leads - a.leads),
        speed,
        lost_reasons: [...reasons.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
        overdue: overdueQ.rows[0],
        goal: { clients: Number(goal.clientes) || 0, close_pct: Number(goal.cierre) || 0 },
      });
    } catch (e) {
      fail(res, 'funnel', e, 'No se pudo calcular el embudo');
    }
  });

  return router;
};

module.exports.SPECS = SPECS;
module.exports.DEFAULT_CADENCE = DEFAULT_CADENCE;
