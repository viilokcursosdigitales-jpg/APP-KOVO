'use strict';

/**
 * Marketing para empresas de servicios: estrategia, inteligencia de mercado, producción de contenido,
 * leads, pruebas y resultados. Marketing llega hasta que la persona escribe; desde la primera respuesta es Venta.
 *
 *   GET  /api/marketing/strategy              → pasos de la estrategia (estado y datos)
 *   PUT  /api/marketing/strategy/:step        → guarda un paso (owner/admin)
 *   GET/POST/PUT/DELETE /api/marketing/{pieces|leads|tests|intel|spend}   → altas, cambios y bajas (escribir: owner/admin)
 *   POST /api/marketing/leads/import          → { rows: [...] } hasta 2000 leads de un Excel
 *   GET  /api/marketing/results?month=YYYY-MM → leads, gasto y costo por lead por tipo y por ángulo, contra el mes anterior
 */

const express = require('express');
const imagenes = require('../motor/imagenes');
const videos = require('../motor/videos');

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const YM = /^\d{4}-\d{2}$/;
const MAX_AMOUNT = 1e12;
const STEPS = ['investigacion', 'segmento', 'oferta', 'mecanismo', 'mensaje', 'meta', 'traspaso'];
const STEP_STATUS = ['pendiente', 'en_curso', 'listo'];
const TYPES = ['organico', 'pago', 'hibrido', 'referido'];
const KINDS = ['reel', 'carrusel', 'historia', 'anuncio', 'pagina', 'video', 'otro', 'anuncio_imagen', 'anuncio_video', 'mensajes', 'seccion_web', 'vsl', 'carta_tsl', 'anuncio_vsl', 'estado_imagen', 'estado_varias', 'estado_video'];
const DESTINOS = ['social', 'whatsapp', 'web', 'tsl_vsl', 'estados'];
const STAGES = ['idea', 'guion', 'edicion', 'revision', 'publicada'];
const FUNNEL = ['atraer', 'nutrir', 'cerrar', 'conectar'];
const NETWORKS = ['instagram', 'facebook', 'tiktok', 'youtube'];
const LEAD_STATUS = ['nuevo', 'calificado', 'no_encaja'];
const DECISIONS = ['seguir', 'adoptar', 'descartar'];
const INTEL_KINDS = ['anuncio', 'embudo'];
const INTEL_STATUS = ['ganador', 'prueba', 'descartado'];

const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const oneOf = (v, list, dflt) => (list.includes(String(v)) ? String(v) : dflt);
const dateOrNull = (v) => (v && YMD.test(String(v)) ? String(v) : null);
const intIn = (v, min, max) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};
const todayBogota = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
const monthRange = (month) => {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
};
const prevMonth = (month) => {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};

/** Datos libres de la estrategia: solo texto, números y listas cortas, sin objetos anidados profundos. */
function cleanStrategyData(input) {
  const out = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  for (const [k, v] of Object.entries(input).slice(0, 40)) {
    const key = str(k, 40);
    if (!key) continue;
    if (typeof v === 'number' && Number.isFinite(v)) out[key] = v;
    else if (Array.isArray(v)) out[key] = v.slice(0, 30).map((x) => str(x, 500));
    else out[key] = str(v, 6000);
  }
  return out;
}

const cleanSlides = (v) =>
  (Array.isArray(v) ? v : []).slice(0, 20).map((s) => ({ title: str(s && s.title, 120), body: str(s && s.body, 600) }));
const cleanSteps = (v) =>
  (Array.isArray(v) ? v : []).slice(0, 12).map((s) => ({ name: str(s && s.name, 120), note: str(s && s.note, 300) }));

/** Validadores por tabla. Cada uno devuelve { value } con las columnas listas o { error }. */
const SPECS = {
  pieces: {
    table: 'mk_pieces',
    order: 'created_at DESC',
    cols: ['destino', 'title', 'kind', 'stage', 'segment', 'angle', 'mk_type', 'funnel_stage', 'network', 'owner_user_id', 'script', 'slides', 'due_on', 'published_on', 'link', 'notes'],
    json: ['slides'],
    clean(b, current) {
      const c = current || {};
      const title = str(b.title !== undefined ? b.title : c.title, 160);
      if (!title) return { error: 'Escribe el título de la pieza' };
      const stage = oneOf(b.stage !== undefined ? b.stage : c.stage, STAGES, 'idea');
      const published = b.published_on !== undefined ? dateOrNull(b.published_on) : c.published_on || null;
      return {
        value: {
          destino: oneOf(b.destino !== undefined ? b.destino : c.destino, DESTINOS, ''),
          title,
          kind: oneOf(b.kind !== undefined ? b.kind : c.kind, KINDS, 'reel'),
          stage,
          segment: str(b.segment !== undefined ? b.segment : c.segment, 120),
          angle: str(b.angle !== undefined ? b.angle : c.angle, 80),
          mk_type: oneOf(b.mk_type !== undefined ? b.mk_type : c.mk_type, TYPES, 'organico'),
          funnel_stage: oneOf(b.funnel_stage !== undefined ? b.funnel_stage : c.funnel_stage, FUNNEL, 'atraer'),
          network: oneOf(b.network !== undefined ? b.network : c.network, NETWORKS, ''),
          owner_user_id: intIn(b.owner_user_id !== undefined ? b.owner_user_id : c.owner_user_id, 1, 2147483647),
          script: str(b.script !== undefined ? b.script : c.script, 20000),
          slides: JSON.stringify(b.slides !== undefined ? cleanSlides(b.slides) : cleanSlides(c.slides)),
          due_on: b.due_on !== undefined ? dateOrNull(b.due_on) : c.due_on || null,
          published_on: stage === 'publicada' && !published ? todayBogota() : published,
          link: str(b.link !== undefined ? b.link : c.link, 500),
          notes: str(b.notes !== undefined ? b.notes : c.notes, 2000),
        },
      };
    },
  },
  leads: {
    table: 'mk_leads',
    order: 'created_on DESC, id DESC',
    cols: ['name', 'contact', 'mk_type', 'piece_id', 'campaign', 'service', 'status', 'created_on', 'responded_min', 'notes'],
    json: [],
    clean(b, current) {
      const c = current || {};
      const pick = (k) => (b[k] !== undefined ? b[k] : c[k]);
      const name = str(pick('name'), 160);
      if (!name) return { error: 'Escribe el nombre del lead' };
      return {
        value: {
          name,
          contact: str(pick('contact'), 160),
          mk_type: oneOf(pick('mk_type'), TYPES, 'pago'),
          piece_id: intIn(pick('piece_id'), 1, 2147483647),
          campaign: str(pick('campaign'), 160),
          service: str(pick('service'), 160),
          status: oneOf(pick('status'), LEAD_STATUS, 'nuevo'),
          created_on: dateOrNull(pick('created_on')) || todayBogota(),
          responded_min: intIn(pick('responded_min'), 0, 525600),
          notes: str(pick('notes'), 2000),
        },
      };
    },
  },
  tests: {
    table: 'mk_tests',
    order: 'tested_on DESC, id DESC',
    cols: ['tested_on', 'change_text', 'expected', 'result', 'decision'],
    json: [],
    clean(b, current) {
      const c = current || {};
      const pick = (k) => (b[k] !== undefined ? b[k] : c[k]);
      const change = str(pick('change_text'), 300);
      if (!change) return { error: 'Escribe qué cambiaste' };
      return {
        value: {
          tested_on: dateOrNull(pick('tested_on')) || todayBogota(),
          change_text: change,
          expected: str(pick('expected'), 300),
          result: str(pick('result'), 300),
          decision: oneOf(pick('decision'), DECISIONS, 'seguir'),
        },
      };
    },
  },
  intel: {
    table: 'mk_intel',
    order: 'created_at DESC',
    cols: ['kind', 'competitor', 'title', 'url', 'days_active', 'angle', 'status', 'offer', 'steps', 'notes'],
    json: ['steps'],
    clean(b, current) {
      const c = current || {};
      const pick = (k) => (b[k] !== undefined ? b[k] : c[k]);
      const competitor = str(pick('competitor'), 160);
      if (!competitor) return { error: 'Escribe el nombre del competidor' };
      return {
        value: {
          kind: oneOf(pick('kind'), INTEL_KINDS, 'anuncio'),
          competitor,
          title: str(pick('title'), 200),
          url: str(pick('url'), 500),
          days_active: intIn(pick('days_active'), 0, 5000) || 0,
          angle: str(pick('angle'), 80),
          status: oneOf(pick('status'), INTEL_STATUS, 'prueba'),
          offer: str(pick('offer'), 500),
          steps: JSON.stringify(b.steps !== undefined ? cleanSteps(b.steps) : cleanSteps(c.steps)),
          notes: str(pick('notes'), 2000),
        },
      };
    },
  },
  spend: {
    table: 'mk_spend',
    order: 'month DESC, id DESC',
    cols: ['month', 'mk_type', 'amount', 'note'],
    json: [],
    clean(b, current) {
      const c = current || {};
      const pick = (k) => (b[k] !== undefined ? b[k] : c[k]);
      const month = String(pick('month') || '');
      if (!YM.test(month)) return { error: 'Mes no válido' };
      const amount = Number(pick('amount'));
      if (!Number.isFinite(amount) || amount < 0 || amount > MAX_AMOUNT) return { error: 'Importe no válido' };
      return { value: { month, mk_type: oneOf(pick('mk_type'), TYPES, 'hibrido'), amount: Math.round(amount * 100) / 100, note: str(pick('note'), 200) } };
    },
  },
};

/** Fecha de la base como YYYY-MM-DD: el controlador la crea a medianoche local; otros, a medianoche UTC. */
function ymdOf(d) {
  const p = (n) => String(n).padStart(2, '0');
  if (d.getHours() === 0 && d.getMinutes() === 0) return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}

/** Fila de la base lista para enviar: fechas en YYYY-MM-DD y números como número. */
function out(row) {
  const r = { ...row };
  for (const k of ['due_on', 'published_on', 'created_on', 'tested_on']) {
    if (r[k] instanceof Date) r[k] = ymdOf(r[k]);
  }
  if (r.amount !== undefined) r.amount = Number(r.amount) || 0;
  return r;
}

module.exports = function createMarketingRouter({ pool, verifyToken, scopeToOrganization, requireRole, fetchCampaignSpend }) {
  const router = express.Router();
  router.use(verifyToken, scopeToOrganization);
  const admin = requireRole('owner', 'admin');
  const fail = (res, where, e, msg) => {
    console.error(`[marketing] ${where}`, e.message);
    res.status(500).json({ error: msg });
  };

  /* ------------------------------ estrategia ------------------------------ */
  router.get('/strategy', async (req, res) => {
    try {
      const q = await pool.query('SELECT step, status, data, updated_at FROM mk_strategy WHERE organization_id=$1', [req.organizationId]);
      const byStep = Object.fromEntries(q.rows.map((r) => [r.step, r]));
      res.json({
        steps: STEPS.map((s) => ({
          step: s,
          status: byStep[s] ? byStep[s].status : 'pendiente',
          data: byStep[s] ? byStep[s].data : {},
          updated_at: byStep[s] ? byStep[s].updated_at : null,
        })),
      });
    } catch (e) {
      fail(res, 'strategy GET', e, 'No se pudo leer la estrategia');
    }
  });

  router.put('/strategy/:step', admin, async (req, res) => {
    try {
      const step = String(req.params.step || '');
      if (!STEPS.includes(step)) return res.status(400).json({ error: 'Paso no válido' });
      const status = oneOf(req.body && req.body.status, STEP_STATUS, 'pendiente');
      const data = cleanStrategyData(req.body && req.body.data);
      await pool.query(
        `INSERT INTO mk_strategy (organization_id, step, status, data, updated_at) VALUES ($1,$2,$3,$4::jsonb,now())
         ON CONFLICT (organization_id, step) DO UPDATE SET status=EXCLUDED.status, data=EXCLUDED.data, updated_at=now()`,
        [req.organizationId, step, status, JSON.stringify(data)],
      );
      res.json({ step, status, data });
    } catch (e) {
      fail(res, 'strategy PUT', e, 'No se pudo guardar el paso');
    }
  });

  /* ------------------------------ equipo (responsables) ------------------------------ */
  const isMember = async (orgId, userId) =>
    (await pool.query('SELECT 1 FROM organization_members WHERE organization_id=$1 AND user_id=$2 AND is_active', [orgId, userId])).rowCount > 0;

  /** Personas del equipo con su foto y cargo, para elegir responsable en las tarjetas. */
  router.get('/team', async (req, res) => {
    try {
      const q = await pool.query(
        `SELECT u.id, u.name, m.job_title, u.photo_data_url
           FROM organization_members m JOIN users u ON u.id = m.user_id
          WHERE m.organization_id=$1 AND m.is_active ORDER BY u.name`,
        [req.organizationId],
      );
      res.json({ team: q.rows.map((r) => ({ id: r.id, name: r.name, job_title: r.job_title || '', photo: r.photo_data_url || null })) });
    } catch (e) {
      fail(res, 'team GET', e, 'No se pudo leer el equipo');
    }
  });

  /** Cargo de una persona del equipo (por ejemplo «Gerente de Redes Sociales»). */
  router.put('/team/:id/title', admin, async (req, res) => {
    try {
      const id = intIn(req.params.id, 1, 2147483647);
      if (!id) return res.status(400).json({ error: 'Persona no válida' });
      const title = str(req.body && req.body.job_title, 80);
      const q = await pool.query('UPDATE organization_members SET job_title=$3 WHERE organization_id=$1 AND user_id=$2', [req.organizationId, id, title]);
      if (!q.rowCount) return res.status(404).json({ error: 'Esa persona no es del equipo' });
      res.json({ id, job_title: title });
    } catch (e) {
      fail(res, 'team PUT', e, 'No se pudo guardar el cargo');
    }
  });

  /* ------------------------- altas, cambios y bajas ------------------------ */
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
        const { value, error } = spec.clean(req.body || {}, null);
        if (error) return res.status(400).json({ error });
        if (name === 'pieces' && value.owner_user_id && !(await isMember(req.organizationId, value.owner_user_id))) {
          return res.status(400).json({ error: 'Ese responsable no es del equipo' });
        }
        const cols = spec.cols;
        const marks = cols.map((c, i) => (spec.json.includes(c) ? `$${i + 2}::jsonb` : `$${i + 2}`));
        const q = await pool.query(
          `INSERT INTO ${spec.table} (organization_id, ${cols.join(', ')}) VALUES ($1, ${marks.join(', ')}) RETURNING *`,
          [req.organizationId, ...cols.map((c) => value[c])],
        );
        res.status(201).json(out(q.rows[0]));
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
        const { value, error } = spec.clean(req.body || {}, out(cur.rows[0]));
        if (error) return res.status(400).json({ error });
        if (name === 'pieces' && value.owner_user_id && !(await isMember(req.organizationId, value.owner_user_id))) {
          return res.status(400).json({ error: 'Ese responsable no es del equipo' });
        }
        const sets = spec.cols.map((c, i) => `${c}=${spec.json.includes(c) ? `$${i + 3}::jsonb` : `$${i + 3}`}`);
        const q = await pool.query(
          `UPDATE ${spec.table} SET ${sets.join(', ')} WHERE id=$1 AND organization_id=$2 RETURNING *`,
          [id, req.organizationId, ...spec.cols.map((c) => value[c])],
        );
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

  /* --------------------- imágenes de las piezas, por aprobar ---------------- */
  const imgFail = (res, where, e, msg) => (e instanceof imagenes.ImagenError ? res.status(e.status).json({ error: e.message }) : fail(res, where, e, msg));

  router.get('/piece-images', async (req, res) => {
    try {
      res.json({ images: await imagenes.listar(pool, req.organizationId) });
    } catch (e) {
      fail(res, 'piece-images GET', e, 'No se pudieron leer las imágenes');
    }
  });

  router.get('/piece-images/:id/file', async (req, res) => {
    try {
      const id = intIn(req.params.id, 1, 2147483647);
      const f = id ? await imagenes.archivo(pool, req.organizationId, id) : null;
      if (!f) return res.status(404).json({ error: 'Esa imagen ya no existe' });
      res.set({ 'Content-Type': f.mime, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff', Vary: 'Authorization, Cookie, X-Organization-Id' }).send(f.data);
    } catch (e) {
      fail(res, 'piece-images file', e, 'No se pudo leer la imagen');
    }
  });

  router.post('/pieces/:id/images', admin, async (req, res) => {
    try {
      const id = intIn(req.params.id, 1, 2147483647);
      if (!id) return res.status(400).json({ error: 'Registro no válido' });
      const m = /^data:image\/[a-z+.-]+;base64,([A-Za-z0-9+/=]+)$/.exec(String((req.body && req.body.data_url) || ''));
      if (!m) return res.status(400).json({ error: 'El archivo tiene que ser una imagen PNG, JPG o WebP' });
      res.status(201).json(await imagenes.guardar(pool, req.organizationId, id, Buffer.from(m[1], 'base64'), req.body.slot));
    } catch (e) {
      imgFail(res, 'piece-images POST', e, 'No se pudo subir la imagen');
    }
  });

  router.get('/pieces/:id/video', async (req, res) => {
    try {
      const id = intIn(req.params.id, 1, 2147483647);
      const f = id ? await videos.archivo(pool, req.organizationId, id) : null;
      if (!f) return res.status(404).json({ error: 'Esta pieza no tiene video' });
      res.set({ 'Content-Type': f.mime, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }).send(f.data);
    } catch (e) {
      fail(res, 'pieces video GET', e, 'No se pudo leer el video');
    }
  });

  router.post('/pieces/:id/video', admin, express.raw({ type: 'video/*', limit: videos.MAX_BYTES }), async (req, res) => {
    try {
      const id = intIn(req.params.id, 1, 2147483647);
      if (!id || !videos.tipoDe(req.body)) return res.status(400).json({ error: 'El archivo tiene que ser un video MP4 o MOV' });
      if (!(await videos.guardar(pool, req.organizationId, id, req.body))) return res.status(404).json({ error: 'Esa pieza ya no existe' });
      res.status(201).json({ ok: true });
    } catch (e) {
      fail(res, 'pieces video POST', e, 'No se pudo subir el video');
    }
  });

  router.post('/piece-images/:id/review', admin, async (req, res) => {
    try {
      const id = intIn(req.params.id, 1, 2147483647);
      if (!id) return res.status(400).json({ error: 'Registro no válido' });
      res.json(await imagenes.revisar(pool, req.organizationId, id, req.body && req.body.aprobar === true, req.body && req.body.comentario));
    } catch (e) {
      imgFail(res, 'piece-images review', e, 'No se pudo guardar tu respuesta');
    }
  });

  router.post('/leads/import', admin, async (req, res) => {
    try {
      const rows = Array.isArray(req.body && req.body.rows) ? req.body.rows.slice(0, 2000) : [];
      if (!rows.length) return res.status(400).json({ error: 'No hay filas para importar' });
      let added = 0;
      let skipped = 0;
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        for (const r of rows) {
          const { value } = SPECS.leads.clean(r || {}, null);
          if (!value) {
            skipped += 1;
            continue;
          }
          value.piece_id = null;
          const cols = SPECS.leads.cols;
          await client.query(`INSERT INTO mk_leads (organization_id, ${cols.join(', ')}) VALUES ($1, ${cols.map((_, i) => `$${i + 2}`).join(', ')})`, [
            req.organizationId,
            ...cols.map((c) => value[c]),
          ]);
          added += 1;
        }
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
      res.json({ added, skipped });
    } catch (e) {
      fail(res, 'leads import', e, 'No se pudo importar');
    }
  });

  /* -------------------------------- resultados ------------------------------ */
  async function monthTotals(orgId, month, metaSpend) {
    const { from, to } = monthRange(month);
    const [leads, spend] = await Promise.all([
      pool.query(
        `SELECT l.mk_type, p.angle, COUNT(*)::int AS leads, COUNT(*) FILTER (WHERE l.status='calificado')::int AS qualified
         FROM mk_leads l LEFT JOIN mk_pieces p ON p.id = l.piece_id
         WHERE l.organization_id=$1 AND l.created_on BETWEEN $2 AND $3 GROUP BY l.mk_type, p.angle`,
        [orgId, from, to],
      ),
      pool.query('SELECT mk_type, COALESCE(SUM(amount),0)::float AS spend FROM mk_spend WHERE organization_id=$1 AND month=$2 GROUP BY mk_type', [orgId, month]),
    ]);
    const types = Object.fromEntries(TYPES.map((t) => [t, { type: t, spend: 0, leads: 0, qualified: 0 }]));
    for (const r of spend.rows) if (types[r.mk_type]) types[r.mk_type].spend += Number(r.spend) || 0;
    types.pago.spend += metaSpend;
    const angles = {};
    for (const r of leads.rows) {
      types[r.mk_type].leads += r.leads;
      types[r.mk_type].qualified += r.qualified;
      const a = r.angle || 'Sin ángulo';
      angles[a] = angles[a] || { angle: a, leads: 0, qualified: 0 };
      angles[a].leads += r.leads;
      angles[a].qualified += r.qualified;
    }
    const list = Object.values(types);
    return {
      by_type: list,
      by_angle: Object.values(angles).sort((a, b) => b.leads - a.leads),
      totals: {
        spend: list.reduce((s, t) => s + t.spend, 0),
        leads: list.reduce((s, t) => s + t.leads, 0),
        qualified: list.reduce((s, t) => s + t.qualified, 0),
      },
    };
  }

  async function metaSpendOf(orgId, month) {
    if (typeof fetchCampaignSpend !== 'function') return { connected: false, total: 0, error: '' };
    const { from, to } = monthRange(month);
    try {
      const r = await fetchCampaignSpend(orgId, from, to);
      return { connected: Boolean(r.connected), total: (r.rows || []).reduce((s, x) => s + (Number(x.spend) || 0), 0), error: (r.errors || [])[0] || '' };
    } catch (e) {
      console.error('[marketing] meta spend', e.message);
      return { connected: false, total: 0, error: 'No se pudo leer el gasto de Meta' };
    }
  }

  router.get('/results', async (req, res) => {
    try {
      const month = String(req.query.month || '');
      if (!YM.test(month)) return res.status(400).json({ error: 'Mes no válido' });
      const prev = prevMonth(month);
      const [metaNow, metaPrev] = await Promise.all([metaSpendOf(req.organizationId, month), metaSpendOf(req.organizationId, prev)]);
      const [now, before, reply] = await Promise.all([
        monthTotals(req.organizationId, month, metaNow.total),
        monthTotals(req.organizationId, prev, metaPrev.total),
        pool.query(
          `SELECT COUNT(*) FILTER (WHERE responded_min IS NULL AND status='nuevo')::int AS waiting,
                  COALESCE(AVG(responded_min) FILTER (WHERE responded_min IS NOT NULL),0)::float AS avg_min
           FROM mk_leads WHERE organization_id=$1 AND created_on BETWEEN $2 AND $3`,
          [req.organizationId, monthRange(month).from, monthRange(month).to],
        ),
      ]);
      res.json({
        month,
        meta: { connected: metaNow.connected, spend: metaNow.total, error: metaNow.error },
        ...now,
        previous: before.totals,
        waiting: reply.rows[0].waiting,
        avg_response_min: Math.round(reply.rows[0].avg_min),
      });
    } catch (e) {
      fail(res, 'results', e, 'No se pudieron calcular los resultados');
    }
  });

  return router;
};

module.exports.SPECS = SPECS;
module.exports.cleanStrategyData = cleanStrategyData;
