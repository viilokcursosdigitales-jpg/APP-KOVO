'use strict';

/**
 * Sincronización con Pancake CRM (prospectos). Las etapas van por el «Estado del Lead», no por etiquetas:
 *  - Cuando el asesor mueve un prospecto, KOVO cuenta esa etapa en el embudo.
 *  - Cuando KOVO detecta un avance en el chat, adelanta el estado en el CRM. Nunca lo devuelve y nunca crea prospectos.
 *
 * Configuración en pancake_connections.crm_config:
 *   { workspace_id, enabled, enabled_at, to_crm, map: { etapa: idEstado que pone KOVO }, detect: { etapa: [idEstado que cuenta] } }
 * La API key se guarda cifrada en crm_api_key_enc. Por conversación, pancake_conversations.crm_state:
 *   { record_id, status, stage, hw (posición más alta ya atendida), history: { etapa: fecha } }
 * El prospecto se une con su chat por el número de teléfono.
 */

const { decryptShopifyToken } = require('../shopifyTokenCrypto');
const { fetchPageTags } = require('./pancakeClient');
const { platformOf } = require('./pancakePlatform');
const { autoReached, loadOrderSignals, isoOf } = require('./pancakeStages');
const { isStageKey, stageConfigOf, isWholesale } = require('./pancakeStageConfig');
const { taggableStages, targetStage } = require('./pancakeAutoTag');
const { tokensFor } = require('./pancakeSignals');

const CRM_BASE = 'https://crm.pancake.vn/api';
const TIMEOUT_MS = 30_000;
const MAX_PAGES = 200;
const MIN_INTERVAL_MS = Number(process.env.PANCAKE_CRM_INTERVAL_MS || 50_000);
const MAX_WRITES = 100;

/** Llamada a la API del CRM. Los errores nunca incluyen la URL: lleva la API key. */
async function crmRequest({ workspaceId, apiKey }, path, { params, body, entero = false } = {}) {
  const url = new URL(`${CRM_BASE}/workspaces/${encodeURIComponent(workspaceId)}${path}`);
  for (const [k, v] of Object.entries(params || {})) if (v) url.searchParams.set(k, String(v));
  url.searchParams.set('api_key', apiKey);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(url.toString(), {
      method: body ? 'POST' : 'GET',
      headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
  } catch {
    throw new Error('No se pudo contactar con Pancake CRM');
  } finally {
    clearTimeout(timer);
  }
  const json = await res.json().catch(() => null);
  if (!res.ok || !json || json.success === false) {
    const why = res.status === 401 || res.status === 403 ? 'la API key o el ID del espacio no son válidos' : (json && json.message) || `respuesta ${res.status}`;
    throw new Error(`Pancake CRM: ${why}`);
  }
  return entero ? json : json.data;
}

// Estados propios del CRM, que la API entrega en vietnamita: «Convertido», «Sin potencial» y «Fusionado» no son etapas
// del embudo (no se ofrecen ni se tocan) y «Mới» es «Nuevo».
const SYSTEM_STATUSES = new Map([['Đã chuyển đổi', 'converted'], ['Không tiềm năng', 'lost'], ['Đã gộp', 'merged']].map(([name, kind]) => [name.normalize('NFC'), kind]));
const NEW_STATUS = 'Mới'.normalize('NFC');

/** Estados de la tabla de prospectos, en el orden del tablero. */
async function fetchLeadStatuses(auth, { all = false } = {}) {
  const data = await crmRequest(auth, '/module_statuses', { params: { table_id: 'lead' } });
  const list = Array.isArray(data) ? data : (data && data.lead) || [];
  return list
    .filter((s) => s && s.id != null)
    .map((s) => ({
      id: String(s.id),
      name: String(s.value || s.name || s.id).normalize('NFC'),
      // Tal como llegan: los prospectos guardan su estado por texto, no siempre por id
      value: s.value != null ? String(s.value) : '',
      key: s.name != null ? String(s.name) : '',
      color: s.color || null,
      position: Number(s.position) || 0,
    }))
    .map((s) => ({ ...s, kind: SYSTEM_STATUSES.get(s.name) || null }))
    .filter((s) => all || !s.kind)
    .map((s) => (s.name === NEW_STATUS ? { ...s, name: 'Nuevo' } : s))
    .sort((a, b) => a.position - b.position);
}

/**
 * El estado de un prospecto llega como texto («Interesado») o como id según el espacio de trabajo.
 * idOf lo traduce al id que usa la configuración; rawOf da el texto que hay que escribir en el CRM.
 */
function statusResolver(statuses, leads) {
  const norm = (v) => String(v == null ? '' : v).normalize('NFC').trim().toLowerCase();
  const fields = ['id', 'value', 'key'];
  const byText = new Map();
  for (const field of fields) for (const s of statuses) if (s[field] && !byText.has(norm(s[field]))) byText.set(norm(s[field]), { s, field });
  const seen = new Map();
  const used = { id: 0, value: 0, key: 0 };
  for (const lead of leads) {
    const hit = byText.get(norm(lead.status));
    if (!hit) continue;
    used[hit.field] += 1;
    seen.set(hit.s.id, String(lead.status));
  }
  const usual = fields.reduce((a, b) => (used[b] > used[a] ? b : a), 'value');
  return {
    idOf: (raw) => {
      const hit = byText.get(norm(raw));
      return hit ? hit.s.id : String(raw == null ? '' : raw);
    },
    rawOf: (id) => {
      const s = statuses.find((x) => x.id === id);
      return seen.get(id) || (s && (s[usual] || s.value)) || id;
    },
  };
}

/** Página (red social) de la que llegó el prospecto, según su «cliente Pancake»: <page_id>_<cliente>. */
function leadPageId(lead, pageIds) {
  let v = lead.pancake_customer;
  if (Array.isArray(v)) [v] = v;
  if (v && typeof v === 'object') v = v.id || v.page_id;
  const text = String(v || '');
  const known = pageIds.find((p) => text === p || text.startsWith(`${p}_`));
  if (known) return known;
  const m = text.match(/^((?:waba|wa|igo|ig|tt|tiktok)_\d+|\d+)(?:_|$)/i);
  return m ? m[1] : null;
}

const CHANNELS = [['whatsapp', /whats|waba/i], ['instagram', /insta/i], ['facebook', /facebook|messenger/i], ['tiktok', /tik ?tok/i]];

/** Fuentes del CRM (id → { name, parent }): dan el canal de los prospectos sin chat, p. ej. los creados a mano. */
async function fetchSources(auth) {
  const data = await crmRequest(auth, '/sources');
  const list = Array.isArray(data) ? data : [];
  return new Map(list.map((x) => [String(x.id), { name: String(x.name || ''), parent: x.parent_id == null ? null : String(x.parent_id) }]));
}

/** Canal del prospecto: el de su página y, si no tiene, el de su «Fuente del Cliente». */
function leadChannel(lead, pageId, sources) {
  const platform = pageId ? platformOf(pageId) : 'other';
  if (platform !== 'other') return platform;
  for (let id of [].concat(lead.source || []).map(String)) {
    for (let depth = 0; id && depth < 3; depth += 1) {
      const source = sources.get(id);
      if (!source) break;
      const hit = CHANNELS.find(([, re]) => re.test(source.name));
      if (hit) return hit[0];
      id = source.parent;
    }
  }
  return null;
}

/** Etiquetas del prospecto como [{ text }]: vienen como objetos o como «<page_id>_<id de etiqueta>» (el id se repite entre páginas). */
function leadTags(lead, byId, conv) {
  const out = new Map();
  const add = (text) => {
    const t = String(text || '').trim();
    if (t) out.set(t.toUpperCase(), { text: t });
  };
  for (const t of Array.isArray(lead.pancake_tag) ? lead.pancake_tag : []) {
    if (t && typeof t === 'object') add(t.text || t.name);
    else {
      const ref = String(t);
      // Un código sin nombre conocido no se muestra
      add(byId.get(ref) || (/^(?:.*_)?\d+$/.test(ref) ? '' : ref));
    }
  }
  for (const t of (conv && Array.isArray(conv.tags) && conv.tags) || []) add(t && t.text);
  return [...out.values()];
}

/** Guarda la foto del tablero para que el embudo la cuente. */
async function saveLeads(pool, orgId, rows) {
  if (!rows.length) return; // una respuesta vacía no borra lo que ya había
  await pool.query(
    `INSERT INTO pancake_crm_leads (organization_id, record_id, stage, last_stage, kind, page_id, channel, conversation_id, tags, created_at)
     SELECT $1::int, x.record_id, x.stage, x.stage, x.kind, x.page_id, x.channel, x.conversation_id, x.tags, x.created_at
       FROM jsonb_to_recordset($2::jsonb) AS x(record_id text, stage text, kind text, page_id text, channel text, conversation_id text, tags jsonb, created_at timestamptz)
     ON CONFLICT (organization_id, record_id) DO UPDATE SET
       stage = EXCLUDED.stage, last_stage = COALESCE(EXCLUDED.stage, pancake_crm_leads.last_stage), kind = EXCLUDED.kind,
       page_id = EXCLUDED.page_id, channel = EXCLUDED.channel, conversation_id = EXCLUDED.conversation_id, tags = EXCLUDED.tags, created_at = EXCLUDED.created_at`,
    [orgId, JSON.stringify(rows)],
  );
  await pool.query('DELETE FROM pancake_crm_leads WHERE organization_id = $1 AND record_id <> ALL($2::text[])', [orgId, rows.map((r) => r.record_id)]);
}

async function fetchLeads(auth) {
  const out = [];
  let cursor = '';
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const data = await crmRequest(auth, '/lead/records', { params: { view_id: 'all', cursor } });
    const entries = (data && data.entries) || [];
    out.push(...entries);
    const next = (data && data.cursor) || '';
    if (!entries.length || !next || next === cursor) break;
    cursor = next;
  }
  return out;
}

/** Limpia la configuración que llega del cliente. Un estado del CRM solo puede ir en una etapa. */
function sanitizeCrmConfig(input) {
  const src = input && typeof input === 'object' ? input : {};
  const raw = String(src.workspace_id || '').trim();
  const workspaceId = (raw.match(/workspaces?\/(\d+)/) || raw.match(/^(\d+)$/) || [])[1] || '';
  const map = {};
  const used = new Set();
  for (const [k, v] of Object.entries(src.map || {})) {
    const id = String(v || '').trim();
    if (!isStageKey(k) || !id || id.length > 80 || used.has(id)) continue;
    used.add(id);
    map[k] = id;
  }
  const detect = {};
  const counted = new Set();
  for (const [k, list] of Object.entries(src.detect || {})) {
    if (!isStageKey(k) || !Array.isArray(list)) continue;
    const ids = [...new Set(list.map((v) => String(v || '').trim()))].filter((id) => id && id.length <= 80 && !counted.has(id)).slice(0, 10);
    ids.forEach((id) => counted.add(id));
    if (ids.length) detect[k] = ids;
  }
  return { workspace_id: workspaceId, enabled: Boolean(src.enabled), to_crm: src.to_crm !== false, map, detect };
}

/** Estado del CRM → etapa. Cuenta lo elegido en la detección y, si no está ahí, la etapa en la que KOVO lo pone. */
function statusStages(cfg) {
  const out = new Map(Object.entries(cfg.map || {}).map(([k, id]) => [id, k]));
  for (const [k, ids] of Object.entries(cfg.detect || {})) for (const id of ids) out.set(id, k);
  return out;
}

/** Fecha del CRM: viene sin zona horaria y está en UTC. */
function crmDate(v) {
  const s = String(v || '');
  return s ? isoOf(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`) : null;
}

/** Une cada prospecto con su chat de WhatsApp por teléfono. Devuelve Map(conversation_id → prospecto). */
function matchLeads(leads, conversations, countryCode) {
  const cc = String(countryCode || '').replace(/\D/g, '');
  const byPhone = new Map();
  const bySuffix = new Map();
  const newest = (a, b) => String(b.updated_at && new Date(b.updated_at).toISOString()).localeCompare(String(a.updated_at && new Date(a.updated_at).toISOString()));
  for (const c of [...conversations].sort(newest)) {
    for (const p of [c.phone, ...(Array.isArray(c.alt_phones) ? c.alt_phones : [])]) {
      if (!p) continue;
      if (!byPhone.has(p)) byPhone.set(p, c);
      const tail = String(p).slice(-9);
      if (!bySuffix.has(tail)) bySuffix.set(tail, new Set());
      bySuffix.get(tail).add(p);
    }
  }
  const out = new Map();
  const ordered = [...leads].sort((a, b) => String(crmDate(b.modified_on)).localeCompare(String(crmDate(a.modified_on))));
  for (const lead of ordered) {
    const digits = String(lead.phone_number || '').replace(/\D/g, '').replace(/^00/, '');
    if (digits.length < 8) continue;
    let conv = byPhone.get(digits) || byPhone.get(cc + digits.replace(/^0+/, ''));
    if (!conv) {
      // Número local sin indicativo: se acepta solo si un único teléfono termina igual
      const same = bySuffix.get(digits.slice(-9));
      if (digits.length >= 9 && same && same.size === 1) conv = byPhone.get([...same][0]);
    }
    if (conv && !out.has(conv.conversation_id)) out.set(conv.conversation_id, lead);
  }
  return out;
}

/**
 * Qué hacer con un prospecto y su chat. No toca nada: devuelve el estado nuevo y las acciones.
 * @returns {{ state: object, push: { key: string, status: string } | null }}
 */
function decide({ conv, lead, cfg, stages, statuses, detected, enabledAt, now }) {
  const reverse = statusStages(cfg);
  const posOf = (key) => {
    const s = stages.find((x) => x.key === key);
    return s ? s.pos : -1;
  };
  const status = lead.status == null ? '' : String(lead.status);
  const stage = reverse.get(status) || null;
  const crmPos = stage ? posOf(stage) : -1;
  const prev = conv.crm_state && conv.crm_state.record_id === String(lead.id) ? conv.crm_state : null;
  const modified = crmDate(lead.modified_on);
  const resetAt = isoOf(conv.reset_at);
  // Tras «Limpiar chat», lo que el prospecto tenía de antes no cuenta
  const old = Boolean(resetAt && (!modified || modified <= resetAt) && !prev);
  const moved = prev ? prev.status !== status : Boolean(!old && modified && enabledAt && modified >= enabledAt);

  const history = { ...((prev && prev.history) || {}) };
  if (stage && !old) {
    // Si el asesor lo devolvió, las etapas posteriores que venían del CRM dejan de contar
    for (const k of Object.keys(history)) if (posOf(k) > crmPos) delete history[k];
    if (!history[stage]) history[stage] = modified || now;
  }
  // Devuelto al primer estado: lo que venía del CRM deja de contar
  if (!stage && statuses.length && status === statuses[0].id) for (const k of Object.keys(history)) delete history[k];
  let hw = Math.max(prev ? Number(prev.hw) : -1, old ? -1 : crmPos);
  const state = { record_id: String(lead.id), status, stage: old ? null : stage, hw, history };

  if (moved && stage) {
    // Manda el asesor: lo detectado hasta ahora no vuelve a mover el prospecto
    state.hw = Math.max(hw, detected ? detected.pos : -1);
    return { state, push: null };
  }

  const initial = statuses.length ? statuses[0].id : '';
  const canMove = Boolean(stage) || status === '' || status === initial;
  const activeSinceOn = Boolean(enabledAt && conv.updated_at && new Date(conv.updated_at).toISOString() >= enabledAt);
  if (cfg.to_crm && detected && canMove && activeSinceOn && detected.pos > Math.max(hw, crmPos) && cfg.map[detected.key] !== status) {
    hw = detected.pos;
    return { state: { ...state, hw }, push: { key: detected.key, status: cfg.map[detected.key] } };
  }
  return { state, push: null };
}

/** Una pasada de sincronización. */
async function runCrmSync(pool, conn) {
  const cfg = { ...sanitizeCrmConfig(conn.crm_config), enabled_at: conn.crm_config && conn.crm_config.enabled_at };
  const orgId = conn.organization_id;
  const auth = { workspaceId: cfg.workspace_id, apiKey: decryptShopifyToken(conn.crm_api_key_enc) };
  const config = stageConfigOf(conn.stage_config);
  const stages = taggableStages(config);
  const [allStatuses, leads] = [await fetchLeadStatuses(auth, { all: true }), await fetchLeads(auth)];
  const statuses = allStatuses.filter((s) => !s.kind);

  const q = await pool.query(
    `SELECT conversation_id, page_id, phone, alt_phones, first_at, updated_at, reset_at, tags, stage_signals, crm_state
       FROM pancake_conversations
      WHERE organization_id = $1 AND (page_id ILIKE 'waba\\_%' OR page_id ILIKE 'wa\\_%')`,
    [orgId],
  );
  const conversations = q.rows.filter((c) => platformOf(c.page_id) === 'whatsapp' && c.first_at);
  const matches = matchLeads(leads, conversations, conn.default_country_code);
  const resolver = statusResolver(allStatuses, leads);

  // Foto del tablero. Los nombres de las etiquetas por id se leen de las páginas de Pancake.
  let pageIds = [String(conn.page_id || '')];
  const byTagId = new Map();
  try {
    const tokens = await tokensFor(pool, conn, decryptShopifyToken(conn.page_access_token_enc));
    pageIds = [...tokens.keys()].map(String);
    for (const [pageId, token] of tokens) {
      try {
        for (const t of await fetchPageTags({ pageId, token })) byTagId.set(`${pageId}_${t.id}`, t.text);
      } catch (e) {
        console.error(`[pancake-crm] org ${orgId} etiquetas de la página ${pageId}:`, e.message);
      }
    }
  } catch (e) {
    console.error(`[pancake-crm] org ${orgId} etiquetas:`, e.message);
  }
  let sources = new Map();
  try {
    sources = await fetchSources(auth);
  } catch (e) {
    console.error(`[pancake-crm] org ${orgId} fuentes:`, e.message);
  }
  const stageOf = statusStages(cfg);
  const kindOf = new Map(allStatuses.map((s) => [s.id, s.kind]));
  const convOfLead = new Map();
  for (const conv of conversations) {
    const lead = matches.get(conv.conversation_id);
    if (lead) convOfLead.set(String(lead.id), conv);
  }
  const board = new Map();
  for (const lead of leads) {
    const status = resolver.idOf(lead.status);
    const conv = convOfLead.get(String(lead.id));
    const pageId = leadPageId(lead, pageIds) || (conv && String(conv.page_id)) || null;
    board.set(String(lead.id), {
      record_id: String(lead.id),
      stage: stageOf.get(status) || null,
      kind: kindOf.get(status) || null,
      page_id: pageId,
      channel: leadChannel(lead, pageId, sources),
      conversation_id: conv ? conv.conversation_id : null,
      tags: leadTags(lead, byTagId, conv),
      created_at: crmDate(lead.created_on || lead.inserted_at || lead.modified_on),
    });
  }

  const hasPos = Boolean(conn.pos_shop_id);
  const orderSig = hasPos
    ? await loadOrderSignals(pool, orgId, new Date(Date.now() - 60 * 86400000).toISOString())
    : { orderAt: () => null, codAt: () => null };

  const out = { leads: leads.length, linked: matches.size, moved: 0, failed: 0 };
  const now = new Date().toISOString();
  let writes = 0;

  for (const conv of conversations) {
    const lead = matches.get(conv.conversation_id);
    if (!lead) continue;
    const reached = autoReached(conv, { hasPos, codPos: orderSig.codAt(conv), orderAt: orderSig.orderAt(conv) });
    const detected = targetStage(conv, reached, stages, cfg.map, isWholesale(conv.tags, config.wholesale_tags));
    const plan = decide({ conv, lead: { ...lead, status: resolver.idOf(lead.status) }, cfg, stages, statuses, detected, enabledAt: cfg.enabled_at, now });
    if (writes >= MAX_WRITES && plan.push) continue; // el resto, en la próxima pasada

    if (plan.push) {
      writes += 1;
      try {
        await crmRequest(auth, '/lead/records', { body: { id: lead.id, name: lead.name, status: resolver.rawOf(plan.push.status) } });
      } catch (e) {
        // No se guarda el estado nuevo: se reintenta en la próxima pasada
        out.failed += 1;
        if (out.failed === 1) console.error(`[pancake-crm] org ${orgId} conv ${conv.conversation_id}:`, e.message);
        if (out.failed >= 10) break;
        continue;
      }
      plan.state.status = plan.push.status;
      plan.state.stage = plan.push.key;
      board.get(String(lead.id)).stage = plan.push.key;
      plan.state.history[plan.push.key] = plan.state.history[plan.push.key] || now;
      out.moved += 1;
    }

    if (JSON.stringify(plan.state) === JSON.stringify(conv.crm_state)) continue;
    await pool.query('UPDATE pancake_conversations SET crm_state = $3::jsonb WHERE organization_id = $1 AND conversation_id = $2', [
      orgId,
      conv.conversation_id,
      JSON.stringify(plan.state),
    ]);
  }
  await saveLeads(pool, orgId, [...board.values()]);
  return out;
}

const running = new Set();

/**
 * Sincroniza el CRM de una empresa si está activado (como mucho cada minuto, salvo force) y guarda el resultado.
 */
async function syncCrm(pool, conn, { force = false, minMs = MIN_INTERVAL_MS } = {}) {
  const cfg = conn.crm_config || {};
  if (!cfg.enabled || !cfg.workspace_id || !conn.crm_api_key_enc) return { skipped: true };
  if (!force && conn.crm_synced_at && Date.now() - new Date(conn.crm_synced_at).getTime() < minMs) return { skipped: true };
  if (running.has(conn.organization_id)) return { skipped: true };
  running.add(conn.organization_id);
  try {
    let result;
    try {
      result = await runCrmSync(pool, conn);
    } catch (e) {
      result = { error: String(e.message || e).slice(0, 300) };
    }
    await pool.query('UPDATE pancake_connections SET crm_synced_at = now(), crm_status = $2::jsonb WHERE organization_id = $1', [
      conn.organization_id,
      JSON.stringify({ at: new Date().toISOString(), ...result }),
    ]);
    return result;
  } finally {
    running.delete(conn.organization_id);
  }
}

module.exports = { crmRequest, fetchLeads, leadChannel, leadPageId, leadTags, sanitizeCrmConfig, statusStages, statusResolver, fetchLeadStatuses, matchLeads, decide, syncCrm };
