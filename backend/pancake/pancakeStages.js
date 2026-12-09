'use strict';

/**
 * Embudo de WhatsApp por etapas.
 *
 * Cada etapa se mide de una de dos formas:
 *  - Por etiqueta: si la empresa le asignó etiquetas de Pancake (las pone Botcake o el equipo).
 *  - Automática: si no tiene etiqueta, con las señales detectadas leyendo los mensajes (pancakeSignals)
 *    y, para «confirmó contra entrega», con los pedidos contra entrega confirmados en Pancake POS.
 * Se cuentan dos cosas en el rango:
 *  - pasaron: conversaciones que llegaron a la etapa dentro del rango.
 *  - ahora:   etapa actual de cada conversación del rango (la más avanzada a la que llegó).
 * Además: números nuevos (primer mensaje en el rango) y pedidos del POS por forma de pago.
 */

const { platformOf } = require('./pancakePlatform');
const { rulesFor, sanitizeStageRules, DEFAULT_RULES } = require('./pancakeSignals');

// En orden de avance. Tramo común: inicio → interesado → oferta → datos. Luego dos ramas:
// pago anticipado (link_pago → captura_pago) y contra entrega (confirmado_ce, del POS).
const STAGES = [
  { key: 'inicio', label: 'Conversación inicial', branch: 'comun' },
  { key: 'interesado', label: 'Interesado', branch: 'comun' },
  { key: 'oferta', label: 'Oferta enviada', branch: 'comun' },
  { key: 'datos', label: 'Datos enviados', branch: 'comun' },
  { key: 'link_pago', label: 'Link de pago enviado', branch: 'anticipado' },
  { key: 'captura_pago', label: 'Envió comprobante', branch: 'anticipado' },
  { key: 'confirmado_ce', label: 'Confirmó contra entrega', branch: 'contra_entrega' },
];
const STAGE_KEYS = new Set(STAGES.map((s) => s.key));
const IDX = Object.fromEntries(STAGES.map((s, i) => [s.key, i]));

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

/** Configuración del etiquetado automático tal como la ve el cliente. */
function autotagOf(raw) {
  const a = raw && typeof raw === 'object' ? raw : {};
  const tags = {};
  for (const s of STAGES) if (a.tags && typeof a.tags[s.key] === 'string' && a.tags[s.key]) tags[s.key] = a.tags[s.key];
  return { enabled: Boolean(a.enabled), remove_prev: Boolean(a.remove_prev), enabled_at: a.enabled_at || null, tags };
}

function inRange(iso, range) {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return t >= range.since.getTime() && t < range.until.getTime();
}

const isoOf = (v) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const minIso = (...xs) => xs.map(isoOf).filter(Boolean).sort()[0] || null;

/**
 * Fecha en que una conversación llegó a cada etapa según la detección automática (null = no llegó), en el orden de STAGES.
 * El tramo común es acumulativo: llegar a una etapa posterior implica haber pasado por las anteriores.
 * - datos: el cliente mandó sus datos, se le envió el link de pago o tiene un pedido en el POS (orderAt).
 * - confirmó contra entrega: con POS, el pedido contra entrega confirmado (codPos); sin POS, se leyó en el chat.
 */
function autoReached(c, { hasPos, codPos, orderAt }) {
  const sig = c.stage_signals || {};
  const firstAt = isoOf(c.first_at);
  if (!firstAt) return STAGES.map(() => null);
  const after = (at) => (at && at >= firstAt ? at : null);
  const cod = hasPos ? after(isoOf(codPos)) : minIso(sig.cod_at);
  const datos = minIso(sig.data_at, sig.link_at, sig.capture_at, after(isoOf(orderAt)), cod);
  const oferta = minIso(sig.offer_at, datos);
  const interesado = minIso(sig.interest_at, oferta);
  const out = STAGES.map(() => null);
  out[IDX.inicio] = firstAt;
  out[IDX.interesado] = interesado;
  out[IDX.oferta] = oferta;
  out[IDX.datos] = datos;
  out[IDX.link_pago] = minIso(sig.link_at, sig.capture_at);
  out[IDX.captura_pago] = minIso(sig.capture_at);
  out[IDX.confirmado_ce] = cod;
  return out;
}

/**
 * Pedidos del POS por conversación y por teléfono (excluye cancelados y pedidos de números de prueba limpiados):
 *  - order: fecha del primer pedido (cualquier forma de pago)
 *  - cod:   fecha de confirmación del primer pedido contra entrega confirmado
 */
async function loadOrderSignals(pool, orgId, sinceIso) {
  const q = await pool.query(
    `SELECT phone, conversation_id, payment_type, created_at, confirmed_at
       FROM pancake_orders
      WHERE organization_id = $1 AND NOT test_excluded AND (status IS NULL OR status NOT IN (6, 7))
        AND created_at >= $2::timestamptz - interval '60 days'`,
    [orgId, sinceIso],
  );
  const mk = () => ({ byConv: new Map(), byPhone: new Map() });
  const order = mk();
  const cod = mk();
  const keep = (m, o, at) => {
    if (!at) return;
    for (const [map, k] of [[m.byConv, o.conversation_id], [m.byPhone, o.phone]]) {
      if (k && (!map.has(k) || at < map.get(k))) map.set(k, at);
    }
  };
  for (const o of q.rows) {
    keep(order, o, isoOf(o.created_at));
    if (o.payment_type === 'cod' && o.confirmed_at) keep(cod, o, isoOf(o.confirmed_at));
  }
  const pick = (m, c) => m.byConv.get(c.conversation_id) || (c.phone ? m.byPhone.get(c.phone) : null) || null;
  return { orderAt: (c) => pick(order, c), codAt: (c) => pick(cod, c) };
}

/**
 * @param {import('pg').Pool} pool
 * @param {number} orgId
 * @param {{ since: Date, until: Date }} range
 */
async function buildStages(pool, orgId, range) {
  const connQ = await pool.query('SELECT stage_tags, stage_rules, stage_autotag, stage_autotag_status, last_sync_at, last_conversations_sync_at, test_phones, default_country_code, pos_shop_id FROM pancake_connections WHERE organization_id = $1', [orgId]);
  if (!connQ.rows[0]) {
    return { connected: false, config: {}, tags: [], stages: STAGES.map((s) => ({ ...s, tags: [], source: 'auto', pasaron: 0, ahora: 0 })) };
  }
  const conn = connQ.rows[0];
  const config = sanitizeStageTags(conn.stage_tags || {});
  const hasPos = Boolean(conn.pos_shop_id);

  // Etiqueta (normalizada) → índice de etapa
  const tagStage = new Map();
  STAGES.forEach((s, i) => {
    for (const t of config[s.key] || []) tagStage.set(norm(t), i);
  });
  const byTag = STAGES.map((s) => Boolean((config[s.key] || []).length));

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

  // Pedidos del POS: dan «datos enviados» y «confirmó contra entrega» automáticos
  const orderSig = hasPos ? await loadOrderSignals(pool, orgId, range.since.toISOString()) : { orderAt: () => null, codAt: () => null };

  const convQ = await pool.query(
    `SELECT conversation_id, page_id, phone, first_at, tags, tag_history, stage_signals, signals_conv_updated, reset_at
       FROM pancake_conversations
      WHERE organization_id = $1 AND (first_at >= $2 OR updated_at >= $2) AND first_at < $3`,
    [orgId, range.since, range.until],
  );

  const nuevos = new Set();
  const passed = STAGES.map(() => new Set());
  const now = STAGES.map(() => 0);
  let sinEtapa = 0;
  let analizadas = 0;
  let pendientes = 0;

  for (const c of convQ.rows) {
    if (platformOf(c.page_id) !== 'whatsapp') continue;
    const isNew = inRange(c.first_at, range);
    if (isNew) nuevos.add(c.phone || c.conversation_id);
    const firstAt = isoOf(c.first_at);

    // Fecha en que la conversación llegó a cada etapa (null = no llegó)
    const reached = STAGES.map(() => null);

    // 1) Etapas por etiqueta
    const current = (Array.isArray(c.tags) ? c.tags : []).map((t) => norm(t && t.text));
    let lastTag = null; // { i, at } última etiqueta de etapa puesta (y que sigue puesta)
    const resetIso = c.reset_at ? new Date(c.reset_at).toISOString() : null;
    for (const h of Array.isArray(c.tag_history) ? c.tag_history : []) {
      if (!h || h.action !== 'add') continue;
      if (resetIso && (!isoOf(h.at) || isoOf(h.at) <= resetIso)) continue; // etiquetas de antes de «Limpiar chat»
      const tag = norm(h.text);
      const i = tagStage.get(tag);
      const at = isoOf(h.at);
      if (i == null || !at) continue;
      if (!reached[i] || at < reached[i]) reached[i] = at;
      if (current.includes(tag) && (!lastTag || at > lastTag.at)) lastTag = { i, at };
    }
    for (const tag of current) {
      const i = tagStage.get(tag);
      if (i != null && !reached[i]) reached[i] = firstAt; // etiqueta puesta sin historial
    }

    // 2) Etapas automáticas (las que no tienen etiqueta)
    if (c.signals_conv_updated) analizadas += 1;
    else if (isNew) pendientes += 1;
    const auto = autoReached(c, { hasPos, codPos: orderSig.codAt(c), orderAt: orderSig.orderAt(c) });
    STAGES.forEach((_, i) => {
      if (!byTag[i]) reached[i] = auto[i];
    });

    let touched = false;
    reached.forEach((at, i) => {
      if (at && inRange(at, range)) {
        passed[i].add(c.conversation_id);
        touched = true;
      }
    });

    if (!isNew && !touched) continue;
    // Etapa actual: la más avanzada a la que llegó; con etiquetas, la última etiqueta puesta si va más adelante
    let best = -1;
    reached.forEach((at, i) => {
      if (at) best = i;
    });
    if (lastTag && lastTag.i > best) best = lastTag.i;
    if (best >= 0) now[best] += 1;
    else if (isNew) sinEtapa += 1;
  }

  const ordQ = await pool.query(
    `SELECT COALESCE(payment_type, 'sin_dato') AS tipo, count(*)::int AS n, COALESCE(sum(total_price), 0)::float AS total,
            count(confirmed_at)::int AS confirmados, count(shipped_at)::int AS despachados,
            count(*) FILTER (WHERE guide_at IS NOT NULL OR shipped_at IS NOT NULL OR tracking_code IS NOT NULL
              OR status IN (9, 13)
              OR EXISTS (SELECT 1 FROM jsonb_array_elements(status_history) h WHERE (h->>'status') IN ('9', '13')))::int AS guias,
            count(delivered_at)::int AS entregados, count(returned_at)::int AS devueltos,
            COALESCE(sum(total_price) FILTER (WHERE delivered_at IS NOT NULL), 0)::float AS total_entregado
       FROM pancake_orders
      WHERE organization_id = $1 AND created_at >= $2 AND created_at < $3
        AND (status IS NULL OR status NOT IN (6, 7)) AND NOT test_excluded
      GROUP BY 1`,
    [orgId, range.since, range.until],
  );
  // Posventa por forma de pago (pedidos del POS creados en el rango, sin cancelados)
  const blank = () => ({ n: 0, total: 0, confirmados: 0, guias: 0, despachados: 0, entregados: 0, devueltos: 0, totalEntregado: 0 });
  const pedidos = { anticipado: blank(), contraEntrega: blank(), sinDato: blank() };
  for (const r of ordQ.rows) {
    const k = r.tipo === 'prepaid' ? 'anticipado' : r.tipo === 'cod' ? 'contraEntrega' : 'sinDato';
    const p = pedidos[k];
    p.n += r.n;
    p.total += r.total;
    p.confirmados += r.confirmados;
    p.despachados += r.despachados;
    p.guias += r.guias;
    p.entregados += r.entregados;
    p.devueltos += r.devueltos;
    p.totalEntregado += r.total_entregado;
  }

  const sourceOf = (s, i) => (byTag[i] ? 'etiqueta' : s.key === 'confirmado_ce' && hasPos ? 'pos' : 'auto');
  return {
    connected: true,
    configured: true,
    config,
    rules: rulesFor(conn.stage_rules),
    customRules: sanitizeStageRules(conn.stage_rules || {}),
    defaultRules: DEFAULT_RULES,
    autotag: { ...autotagOf(conn.stage_autotag), status: conn.stage_autotag_status || null },
    lastSyncAt: conn.last_conversations_sync_at || conn.last_sync_at || null,
    testPhones: Array.isArray(conn.test_phones) ? conn.test_phones : [],
    countryCode: conn.default_country_code || '57',
    tags,
    nuevos: nuevos.size,
    sinEtapa,
    analisis: { analizadas, pendientes },
    stages: STAGES.map((s, i) => ({ ...s, tags: config[s.key] || [], source: sourceOf(s, i), pasaron: passed[i].size, ahora: now[i] })),
    pedidos,
  };
}

module.exports = { STAGES, sanitizeStageTags, autoReached, loadOrderSignals, isoOf, buildStages };
