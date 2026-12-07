'use strict';

/**
 * Embudo de WhatsApp por etapas, a partir de las etiquetas de Pancake.
 *
 * Cada empresa elige qué etiqueta(s) marcan cada etapa (las pone Botcake o el equipo en el chat).
 * Se cuentan dos cosas en el rango:
 *  - pasaron: conversaciones que recibieron la etiqueta de la etapa dentro del rango (historial de Pancake).
 *  - ahora:   etapa actual de cada conversación del rango = la última etiqueta de etapa que tiene puesta.
 * Además: números nuevos (primer mensaje en el rango) y pedidos del POS por forma de pago.
 */

const { platformOf } = require('./pancakePlatform');

const STAGES = [
  { key: 'inicio', label: 'Conversación inicial' },
  { key: 'oferta', label: 'Oferta' },
  { key: 'link_pago', label: 'Link de pago enviado' },
  { key: 'captura_pago', label: 'Envió captura de pago' },
  { key: 'confirmado_ce', label: 'Confirmó contra entrega' },
];
const STAGE_KEYS = new Set(STAGES.map((s) => s.key));

const norm = (s) => String(s || '').trim().toUpperCase();

/** Limpia la configuración que llega del cliente: { etapa: [etiquetas] }. */
function sanitizeStageTags(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  for (const [k, v] of Object.entries(input)) {
    if (!STAGE_KEYS.has(k) || !Array.isArray(v)) continue;
    const tags = [...new Set(v.map((t) => String(t || '').trim()).filter((t) => t && t.length <= 80))].slice(0, 10);
    if (tags.length) out[k] = tags;
  }
  return out;
}

function inRange(iso, range) {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return t >= range.since.getTime() && t < range.until.getTime();
}

/**
 * @param {import('pg').Pool} pool
 * @param {number} orgId
 * @param {{ since: Date, until: Date }} range
 */
async function buildStages(pool, orgId, range) {
  const connQ = await pool.query('SELECT stage_tags FROM pancake_connections WHERE organization_id = $1', [orgId]);
  if (!connQ.rows[0]) return { connected: false, stages: STAGES, config: {}, tags: [] };
  const config = sanitizeStageTags(connQ.rows[0].stage_tags || {});

  // Etiqueta (normalizada) → índice de etapa
  const tagStage = new Map();
  STAGES.forEach((s, i) => {
    for (const t of config[s.key] || []) tagStage.set(norm(t), i);
  });

  // Etiquetas existentes (para elegir en la configuración), solo de WhatsApp
  const tagsQ = await pool.query(
    `SELECT page_id, t->>'text' AS text, count(*)::int AS n
       FROM pancake_conversations, jsonb_array_elements(tags) t
      WHERE organization_id = $1
      GROUP BY 1, 2`,
    [orgId],
  );
  const tagCounts = new Map();
  for (const r of tagsQ.rows) {
    if (platformOf(r.page_id) !== 'whatsapp' || !r.text) continue;
    tagCounts.set(r.text, (tagCounts.get(r.text) || 0) + r.n);
  }
  const tags = [...tagCounts.entries()].map(([text, count]) => ({ text, count })).sort((a, b) => b.count - a.count);

  const convQ = await pool.query(
    `SELECT conversation_id, page_id, phone, first_at, tags, tag_history
       FROM pancake_conversations
      WHERE organization_id = $1 AND (first_at >= $2 OR updated_at >= $2) AND first_at < $3`,
    [orgId, range.since, range.until],
  );

  const nuevos = new Set();
  const passed = STAGES.map(() => new Set());
  const now = STAGES.map(() => 0);
  let sinEtapa = 0;

  for (const c of convQ.rows) {
    if (platformOf(c.page_id) !== 'whatsapp') continue;
    const isNew = inRange(c.first_at, range);
    if (isNew) nuevos.add(c.phone || c.conversation_id);

    const history = Array.isArray(c.tag_history) ? c.tag_history : [];
    const current = (Array.isArray(c.tags) ? c.tags : []).map((t) => norm(t && t.text));
    const lastAdd = new Map(); // etiqueta → última vez que se puso
    let touchedInRange = false;
    for (const h of history) {
      if (!h || h.action !== 'add') continue;
      const tag = norm(h.text);
      const i = tagStage.get(tag);
      if (i == null) continue;
      const prev = lastAdd.get(tag);
      if (!prev || String(h.at) > prev) lastAdd.set(tag, String(h.at));
      if (inRange(h.at, range)) {
        passed[i].add(c.conversation_id);
        touchedInRange = true;
      }
    }
    // Etiqueta puesta sin historial (p. ej. antigua): cuenta si la conversación empezó en el rango
    for (const tag of current) {
      const i = tagStage.get(tag);
      if (i != null && !lastAdd.has(tag) && isNew) passed[i].add(c.conversation_id);
    }

    if (!isNew && !touchedInRange) continue;
    // Etapa actual: la etiqueta de etapa que tiene puesta, la más reciente (o la más avanzada si no hay fecha)
    let best = null;
    for (const tag of current) {
      const i = tagStage.get(tag);
      if (i == null) continue;
      const at = lastAdd.get(tag) || '';
      if (!best || at > best.at || (at === best.at && i > best.i)) best = { i, at };
    }
    if (best) now[best.i] += 1;
    else if (isNew) sinEtapa += 1;
  }

  const ordQ = await pool.query(
    `SELECT COALESCE(payment_type, 'sin_dato') AS tipo, count(*)::int AS n, COALESCE(sum(total_price), 0)::float AS total
       FROM pancake_orders
      WHERE organization_id = $1 AND created_at >= $2 AND created_at < $3
        AND (status IS NULL OR status NOT IN (6, 7))
      GROUP BY 1`,
    [orgId, range.since, range.until],
  );
  const pedidos = { anticipado: { n: 0, total: 0 }, contraEntrega: { n: 0, total: 0 }, sinDato: { n: 0, total: 0 } };
  for (const r of ordQ.rows) {
    const k = r.tipo === 'prepaid' ? 'anticipado' : r.tipo === 'cod' ? 'contraEntrega' : 'sinDato';
    pedidos[k].n += r.n;
    pedidos[k].total += r.total;
  }

  return {
    connected: true,
    configured: Object.keys(config).length > 0,
    config,
    tags,
    nuevos: nuevos.size,
    sinEtapa,
    stages: STAGES.map((s, i) => ({ ...s, tags: config[s.key] || [], pasaron: passed[i].size, ahora: now[i] })),
    pedidos,
  };
}

module.exports = { STAGES, sanitizeStageTags, buildStages };
