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
 * Además: números nuevos (primer mensaje en el rango) y, por forma de pago, los pedidos del POS ligados a un chat
 * de WhatsApp que empezó antes del pedido (misma regla que las tarjetas de arriba del tablero).
 */

const { platformOf } = require('./pancakePlatform');
const { loadCrmLeads, countCrmLeads } = require('./pancakeCrmFunnel');
const { rulesFor, sanitizeStageRules, DEFAULT_RULES } = require('./pancakeSignals');
const { makeLinker } = require('../embudos/embudosService');
const { isStageKey, stageConfigOf, isWholesale } = require('./pancakeStageConfig');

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
const IDX = Object.fromEntries(STAGES.map((s, i) => [s.key, i]));

const norm = (s) => String(s || '').trim().toUpperCase();

/** Limpia la configuración que llega del cliente: { etapa: [etiquetas] }. */
function sanitizeStageTags(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  for (const [k, v] of Object.entries(input)) {
    if (!isStageKey(k) || !Array.isArray(v)) continue;
    const tags = [...new Set(v.map((t) => String(t || '').trim()).filter((t) => t && t.length <= 80))].slice(0, 10);
    if (tags.length) out[k] = tags;
  }
  return out;
}

/** Configuración del etiquetado automático tal como la ve el cliente. */
function autotagOf(raw) {
  const a = raw && typeof raw === 'object' ? raw : {};
  const tags = {};
  for (const [k, v] of Object.entries(a.tags || {})) if (isStageKey(k) && typeof v === 'string' && v) tags[k] = v;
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
 * @param {{ segment?: 'todos' | 'mayorista' | 'detal', tag?: string }} [opts] tag: solo los chats que tienen esa etiqueta
 */
async function buildStages(pool, orgId, range, opts = {}) {
  const segment = opts.segment === 'mayorista' || opts.segment === 'detal' ? opts.segment : 'todos';
  const connQ = await pool.query('SELECT stage_tags, stage_rules, stage_config, stage_autotag, stage_autotag_status, last_sync_at, last_conversations_sync_at, test_phones, default_country_code, pos_shop_id, crm_config, crm_api_key_enc FROM pancake_connections WHERE organization_id = $1', [orgId]);
  if (!connQ.rows[0]) {
    return { connected: false, config: {}, tags: [], stages: [] };
  }
  const conn = connQ.rows[0];
  // Con el CRM sincronizado las etapas van por el Estado del Lead y las etiquetas dejan de contar
  const crmCfg = conn.crm_config || {};
  const crmOn = Boolean(conn.crm_api_key_enc && crmCfg.enabled);
  const crmHas = (key) => crmOn && Boolean((crmCfg.map || {})[key] || ((crmCfg.detect || {})[key] || []).length);
  const config = crmOn ? {} : sanitizeStageTags(conn.stage_tags || {});
  const stageConfig = stageConfigOf(conn.stage_config);
  const defs = stageConfig.stages;
  const hasPos = Boolean(conn.pos_shop_id);
  const tag = norm(opts.tag);
  const hasTag = (tags) => !tag || (Array.isArray(tags) ? tags : []).some((t) => t && norm(t.text) === tag);
  const inSegment = (tags) => segment === 'todos' || isWholesale(tags, stageConfig.wholesale_tags) === (segment === 'mayorista');

  // Etiqueta (normalizada) → índice de etapa (en la lista del negocio)
  const tagStage = new Map();
  defs.forEach((s, i) => {
    for (const t of config[s.key] || []) tagStage.set(norm(t), i);
  });
  const byTag = defs.map((s) => Boolean((config[s.key] || []).length));
  const at = Object.fromEntries(defs.map((s, i) => [s.key, i]));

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

  // Pedidos del rango ligados a un chat de WhatsApp (sin los borrados en el POS)
  const linkStart = new Date(range.since.getTime() - (range.until.getTime() - range.since.getTime()) - 30 * 86400000);
  const linkQ = await pool.query(
    `SELECT conversation_id, page_id, phone, alt_phones, first_at, tags
       FROM pancake_conversations
      WHERE organization_id = $1 AND first_at >= $2 AND first_at < $3`,
    [orgId, linkStart, range.until],
  );
  const ordQ = await pool.query(
    `SELECT phone, conversation_id, payment_type, total_price, created_at, confirmed_at, shipped_at, delivered_at, returned_at,
            (guide_at IS NOT NULL OR shipped_at IS NOT NULL OR tracking_code IS NOT NULL OR status IN (9, 13)
              OR EXISTS (SELECT 1 FROM jsonb_array_elements(status_history) h WHERE (h->>'status') IN ('9', '13'))) AS guia
       FROM pancake_orders
      WHERE organization_id = $1 AND created_at >= $2 AND created_at < $3
        AND (status IS NULL OR status <> 7) AND NOT test_excluded`,
    [orgId, range.since, range.until],
  );
  const linker = makeLinker(linkQ.rows);
  const waOrders = [];
  let sinChat = 0;
  const firstOrderByConv = new Map();
  for (const o of ordQ.rows) {
    const c = linker(o);
    if (!c || platformOf(c.page_id) !== 'whatsapp') {
      sinChat += 1;
      continue;
    }
    if (!hasTag(c.tags) || !inSegment(c.tags)) continue;
    waOrders.push(o);
    const when = isoOf(o.created_at);
    const prevAt = firstOrderByConv.get(c.conversation_id);
    if (!prevAt || when < prevAt) firstOrderByConv.set(c.conversation_id, when);
  }

  const convQ = await pool.query(
    `SELECT conversation_id, page_id, phone, first_at, tags, tag_history, stage_signals, signals_conv_updated, reset_at, crm_state
       FROM pancake_conversations
      WHERE organization_id = $1 AND (first_at >= $2 OR updated_at >= $2) AND first_at < $3`,
    [orgId, range.since, range.until],
  );

  const nuevos = new Set();
  const nuevosConPedido = new Set();
  const mayoristas = new Set();
  const detal = new Set();
  const passed = defs.map(() => new Set());
  const now = defs.map(() => 0);
  // Etapas que se muestran en esta vista
  const shown = defs.map((s) => !s.hidden && (s.segment === 'todos' || s.segment === segment) && (stageConfig.use_cod || s.branch !== 'contra_entrega'));
  let sinEtapa = 0;
  let analizadas = 0;
  let pendientes = 0;

  for (const c of convQ.rows) {
    if (platformOf(c.page_id) !== 'whatsapp' || !hasTag(c.tags)) continue;
    const isNew = inRange(c.first_at, range);
    const person = c.phone || c.conversation_id;
    if (isNew) (isWholesale(c.tags, stageConfig.wholesale_tags) ? mayoristas : detal).add(person);
    if (!inSegment(c.tags)) continue;
    if (isNew) {
      nuevos.add(person);
      if (firstOrderByConv.has(c.conversation_id)) nuevosConPedido.add(person);
    }
    const firstAt = isoOf(c.first_at);

    // Fecha en que la conversación llegó a cada etapa (null = no llegó)
    const reached = defs.map(() => null);

    // 1) Etapas por etiqueta
    const current = (Array.isArray(c.tags) ? c.tags : []).map((t) => norm(t && t.text));
    let lastTag = null; // { i, at } última etiqueta de etapa puesta (y que sigue puesta)
    const resetIso = c.reset_at ? new Date(c.reset_at).toISOString() : null;
    for (const h of Array.isArray(c.tag_history) ? c.tag_history : []) {
      if (!h || h.action !== 'add') continue;
      if (resetIso && (!isoOf(h.at) || isoOf(h.at) <= resetIso)) continue; // etiquetas de antes de «Limpiar chat»
      const tag = norm(h.text);
      const i = tagStage.get(tag);
      const when = isoOf(h.at);
      if (i == null || !when) continue;
      if (!reached[i] || when < reached[i]) reached[i] = when;
      if (current.includes(tag) && (!lastTag || when > lastTag.at)) lastTag = { i, at: when };
    }
    for (const tag of current) {
      const i = tagStage.get(tag);
      if (i != null && !reached[i]) reached[i] = firstAt; // etiqueta puesta sin historial
    }

    // 2) Etapas automáticas (las base que no tienen etiqueta)
    if (c.signals_conv_updated) analizadas += 1;
    else if (isNew) pendientes += 1;
    const orderAt = minIso(orderSig.orderAt(c), firstOrderByConv.get(c.conversation_id));
    const auto = autoReached(c, { hasPos, codPos: orderSig.codAt(c), orderAt });
    STAGES.forEach((s, i) => {
      if (!byTag[at[s.key]]) reached[at[s.key]] = auto[i];
    });
    defs.forEach((s, i) => {
      if (s.custom && !byTag[i]) reached[i] = (firstAt && s.words.length && isoOf(((c.stage_signals || {}).x || {})[s.key])) || null;
    });
    // 3) Estado en Pancake CRM: lo que movió el asesor también cuenta
    const crm = c.crm_state || {};
    for (const [key, when] of Object.entries(crm.history || {})) {
      const i = at[key];
      if (i == null || !isoOf(when) || !firstAt) continue;
      reached[i] = minIso(reached[i], when);
      if (defs[i].branch !== 'comun') reached[at.datos] = minIso(reached[at.datos], when); // pagar implica haber dado los datos
    }
    // El CRM manda: con el prospecto en un estado del embudo, cuenta hasta ahí y nada más adelante
    const crmAt = crmOn && firstAt && crm.stage ? at[crm.stage] : null;
    if (crmAt != null) {
      const target = defs[crmAt];
      const when = isoOf((crm.history || {})[crm.stage]) || firstAt;
      defs.forEach((s, i) => {
        const upTo = s.branch === 'comun' ? target.branch !== 'comun' || i <= crmAt : s.branch === target.branch && i <= crmAt;
        reached[i] = upTo ? reached[i] || when : null;
      });
    }
    // Si llegó a una etapa propia posterior de la conversación, también pasó por las etapas base anteriores
    let later = null;
    for (let i = defs.length - 1; i >= 0; i -= 1) {
      if (defs[i].branch !== 'comun') continue;
      if (!defs[i].custom && firstAt && later) reached[i] = minIso(reached[i], later);
      later = minIso(later, reached[i]);
    }

    let touched = false;
    reached.forEach((when, i) => {
      if (when && inRange(when, range)) {
        passed[i].add(c.conversation_id);
        touched = true;
      }
    });

    if (!isNew && !touched) continue;
    // Etapa actual: la más avanzada a la que llegó; con etiquetas, la última etiqueta puesta si va más adelante
    let best = -1;
    reached.forEach((when, i) => {
      if (when && shown[i]) best = i;
    });
    if (lastTag && shown[lastTag.i] && lastTag.i > best) best = lastTag.i;
    // Con prospecto en el CRM, la etapa actual es la del tablero
    if (crm.stage && at[crm.stage] != null && shown[at[crm.stage]]) best = at[crm.stage];
    if (best >= 0) now[best] += 1;
    else if (isNew) sinEtapa += 1;
  }

  // Posventa por forma de pago (pedidos ligados a WhatsApp creados en el rango, cancelados incluidos)
  const blank = () => ({ n: 0, total: 0, confirmados: 0, guias: 0, despachados: 0, entregados: 0, devueltos: 0, totalEntregado: 0 });
  const pedidos = { anticipado: blank(), contraEntrega: blank(), sinDato: blank() };
  for (const o of waOrders) {
    const p = pedidos[o.payment_type === 'prepaid' ? 'anticipado' : o.payment_type === 'cod' ? 'contraEntrega' : 'sinDato'];
    const total = Number(o.total_price) || 0;
    p.n += 1;
    p.total += total;
    if (o.confirmed_at) p.confirmados += 1;
    if (o.shipped_at) p.despachados += 1;
    if (o.guia) p.guias += 1;
    if (o.returned_at) p.devueltos += 1;
    if (o.delivered_at) {
      p.entregados += 1;
      p.totalEntregado += total;
    }
  }

  let datosConPedido = [...passed[at.datos]].filter((id) => firstOrderByConv.has(id)).length;

  // Con el CRM sincronizado, las etapas se cuentan sobre sus prospectos y no sobre los chats
  const leads = crmOn ? await loadCrmLeads(pool, orgId) : [];
  const board = leads.length > 0;
  let totalNuevos = nuevos;
  let conPedido = nuevosConPedido;
  let segmentos = { mayorista: mayoristas.size, detal: detal.size };
  let tagList = tags;
  if (board) {
    const channel = ['whatsapp', 'instagram', 'facebook', 'tiktok'].includes(opts.channel) ? opts.channel : '';
    const r = countCrmLeads(leads, {
      defs,
      shown,
      range,
      hasTag,
      inSegment,
      isWholesale: (t) => isWholesale(t, stageConfig.wholesale_tags),
      channel,
      onlyRange: opts.period === 'rango',
      ordered: firstOrderByConv,
    });
    r.passed.forEach((set, i) => (passed[i] = set));
    r.now.forEach((n, i) => (now[i] = n));
    totalNuevos = r.nuevos;
    conPedido = r.nuevosConPedido;
    sinEtapa = r.sinEtapa;
    datosConPedido = r.datosConPedido;
    segmentos = { mayorista: r.mayoristas.size, detal: r.detal.size };
    tagList = [...r.tags.entries()].map(([text, count]) => ({ text, count })).sort((a, b) => b.count - a.count);
  }

  // Pasos entre etapas seguidas de la conversación y del pago: de quienes llegaron a una, cuántos a la siguiente
  const pairs = [];
  for (const branch of ['comun', 'anticipado']) {
    const list = defs.map((s, i) => ({ s, i })).filter(({ s, i }) => s.branch === branch && shown[i]);
    for (let k = 1; k < list.length; k += 1) {
      const a = list[k - 1];
      const b = list[k];
      pairs.push({
        from: a.s.key,
        to: b.s.key,
        branch,
        fromLabel: a.s.key === 'inicio' ? 'Nuevos' : a.s.label,
        toLabel: b.s.label,
        num: [...passed[b.i]].filter((id) => passed[a.i].has(id)).length,
        den: passed[a.i].size,
        goal: b.s.goal,
      });
    }
  }
  const sourceOf = (s, i) => (byTag[i] ? 'etiqueta' : crmHas(s.key) ? 'crm' : s.custom && !s.words.length ? 'sin_etiqueta' : s.key === 'confirmado_ce' && hasPos ? 'pos' : 'auto');
  const full = (s, i) => ({ ...s, tags: config[s.key] || [], source: sourceOf(s, i), pasaron: passed[i].size, ahora: now[i] });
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
    tags: tagList,
    crmOn,
    crmBoard: board,
    segment,
    segmentos,
    wholesaleTags: stageConfig.wholesale_tags,
    useCod: stageConfig.use_cod,
    kpiGoals: stageConfig.kpi_goals,
    nuevos: totalNuevos.size,
    sinEtapa,
    analisis: { analizadas, pendientes },
    stages: defs.map(full).filter((_, i) => shown[i]),
    allStages: defs.map(full),
    pairs,
    pedidos,
    // Sin chat no hay etiqueta con la que filtrar
    pedidosSinChat: tag ? 0 : sinChat,
    datosConPedido,
    nuevosConPedido: conPedido.size,
  };
}

module.exports = { STAGES, sanitizeStageTags, autoReached, loadOrderSignals, isoOf, buildStages };
