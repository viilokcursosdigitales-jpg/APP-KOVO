'use strict';

/**
 * Etiquetado automático por etapa: cuando KOVO detecta (leyendo el chat o con el POS) que una conversación de
 * WhatsApp llegó a una etapa, le pone en Pancake la etiqueta que la empresa eligió para esa etapa.
 *
 * Configuración en pancake_connections.stage_autotag:
 *   { enabled, remove_prev, enabled_at, tags: { <etapa base o propia>: etiqueta } }
 * Las etapas son las del negocio (stage_config): no se etiquetan las ocultas ni las que no son de su tipo de cliente;
 * las propias se detectan por sus palabras clave.
 * (las etiquetas se guardan por nombre: cada página de Pancake tiene sus propios IDs).
 *
 * Reglas para no molestar:
 *  - Solo conversaciones con actividad después de activar la función (no reetiqueta el histórico).
 *  - Solo avanza: pancake_conversations.autotag_pos guarda la posición más alta ya etiquetada (ver taggableStages); si alguien
 *    quita la etiqueta a mano, KOVO no la vuelve a poner hasta que la conversación pase a una etapa más avanzada.
 *  - Siempre por detección automática, nunca por etiquetas (así no se alimenta de sus propias etiquetas).
 */

const { fetchPageTags, setConversationTag } = require('./pancakeClient');
const { platformOf } = require('./pancakePlatform');
const { STAGES, autoReached, loadOrderSignals, isoOf } = require('./pancakeStages');
const { isStageKey, stageConfigOf, isWholesale } = require('./pancakeStageConfig');
const { tokensFor } = require('./pancakeSignals');

const MAX_PER_RUN = Number(process.env.PANCAKE_AUTOTAG_PER_RUN || 200);
const LOOKBACK_DAYS = 60;
const CONCURRENCY = 3;
const STAGE_KEYS = STAGES.map((s) => s.key);
const norm = (s) => String(s || '').trim().toUpperCase();

/** Limpia la configuración que llega del cliente. enabled_at lo pone el servidor. */
function sanitizeAutoTag(input) {
  const src = input && typeof input === 'object' ? input : {};
  const tags = {};
  for (const [k, v] of Object.entries(src.tags || {})) {
    const t = String(v || '').trim();
    if (isStageKey(k) && t && t.length <= 80) tags[k] = t;
  }
  return { enabled: Boolean(src.enabled), remove_prev: Boolean(src.remove_prev), tags };
}

/**
 * Etapas del negocio con su posición de avance. La posición no cambia al agregar etapas propias: las base van de 10 en 10
 * (índice × 10) y cada propia queda entre la base anterior y la siguiente.
 */
function taggableStages(config) {
  let base = 0;
  let extra = 0;
  return config.stages.map((s) => {
    if (s.custom) extra += 1;
    else {
      base = STAGE_KEYS.indexOf(s.key);
      extra = 0;
    }
    const off = s.hidden || (s.branch === 'contra_entrega' && !config.use_cod);
    return { key: s.key, segment: s.segment, custom: s.custom, off, pos: base * 10 + extra };
  });
}

/**
 * Etapa objetivo: la más avanzada a la que llegó la conversación que tenga etiqueta configurada.
 * @param reached resultado de autoReached (orden de STAGES)
 * @returns {{ key: string, pos: number } | null}
 */
function targetStage(c, reached, stages, tags, wholesale) {
  let best = null;
  for (const s of stages) {
    if (s.off || !tags[s.key] || (s.segment === 'mayorista' && !wholesale) || (s.segment === 'detal' && wholesale)) continue;
    const at = s.custom ? isoOf(c.first_at) && ((c.stage_signals || {}).x || {})[s.key] : reached[STAGE_KEYS.indexOf(s.key)];
    if (at) best = s;
  }
  return best;
}

/** Etiquetas de todas las páginas de WhatsApp: Map(pageId → Map(NOMBRE → { id, text })). */
async function loadPageTags(tokens) {
  const out = new Map();
  for (const [pageId, token] of tokens) {
    if (platformOf(pageId) !== 'whatsapp') continue;
    try {
      const list = await fetchPageTags({ pageId, token });
      out.set(pageId, new Map(list.map((t) => [norm(t.text), t])));
    } catch (e) {
      console.error(`[pancake-autotag] etiquetas de la página ${pageId}:`, e.message);
    }
  }
  return out;
}

/**
 * Pone en el chat la etiqueta de su etapa y, si removePrev, quita las de las demás etapas.
 * @returns las etiquetas que quedan, o null si la etiqueta no existe en esa página
 */
async function putStageTag({ conv, token, catalog, wanted, stageTags, removePrev }) {
  const tag = catalog.get(norm(wanted));
  if (!tag) return null;
  const pageId = String(conv.page_id);
  let next = (Array.isArray(conv.tags) ? conv.tags : []).filter(Boolean);
  const has = (t) => next.some((x) => String(x.id) === String(t.id) || norm(x.text) === norm(t.text));
  if (!has(tag)) {
    await setConversationTag({ pageId, conversationId: conv.conversation_id, token, tagId: tag.id, action: 'add' });
    next = [...next, { id: tag.id, text: tag.text }];
  }
  if (removePrev) {
    for (const name of stageTags) {
      const other = catalog.get(norm(name));
      if (!other || String(other.id) === String(tag.id) || !has(other)) continue;
      await setConversationTag({ pageId, conversationId: conv.conversation_id, token, tagId: other.id, action: 'remove' });
      next = next.filter((x) => String(x.id) !== String(other.id) && norm(x.text) !== norm(other.text));
    }
  }
  return next;
}

/** Nombres de etiquetas disponibles en las páginas de WhatsApp (para elegir en la configuración). */
async function listWhatsappTags(pool, conn, mainToken) {
  const tokens = await tokensFor(pool, conn, mainToken);
  const byPage = await loadPageTags(tokens);
  const names = new Map();
  for (const tags of byPage.values()) for (const t of tags.values()) if (!names.has(norm(t.text))) names.set(norm(t.text), t);
  return [...names.values()].map((t) => ({ text: t.text, color: t.color })).sort((a, b) => a.text.localeCompare(b.text, 'es'));
}

/**
 * Pone las etiquetas de etapa pendientes y guarda el resultado en stage_autotag_status (se ve en la configuración).
 * @returns {Promise<{ tagged: number, missing: string[] }>}
 */
async function applyAutoTags(pool, conn, mainToken, opts = {}) {
  let r;
  try {
    r = await runAutoTags(pool, conn, mainToken, opts);
  } catch (e) {
    r = { tagged: 0, pending: 0, missing: [], failed: 0, error: String(e.message || e).slice(0, 300) };
  }
  if (r.skipped) return r;
  await pool.query('UPDATE pancake_connections SET stage_autotag_status = $2::jsonb WHERE organization_id = $1', [
    conn.organization_id,
    JSON.stringify({ at: new Date().toISOString(), ...r }),
  ]);
  if (r.error) throw new Error(r.error);
  return r;
}

async function runAutoTags(pool, conn, mainToken, { limit = MAX_PER_RUN } = {}) {
  const cfg = sanitizeAutoTag(conn.stage_autotag);
  const enabledAt = conn.stage_autotag && conn.stage_autotag.enabled_at;
  // Con el CRM sincronizado las etapas van por el Estado del Lead: no se ponen etiquetas
  if (conn.crm_api_key_enc && conn.crm_config && conn.crm_config.enabled) return { skipped: true, tagged: 0, missing: [] };
  if (!cfg.enabled || !enabledAt || !Object.keys(cfg.tags).length) return { skipped: true, tagged: 0, missing: [] };
  const orgId = conn.organization_id;
  const hasPos = Boolean(conn.pos_shop_id);
  const config = stageConfigOf(conn.stage_config);
  const stages = taggableStages(config);
  // Etiquetas de etapas que ya no existen no cuentan
  cfg.tags = Object.fromEntries(Object.entries(cfg.tags).filter(([k]) => stages.some((s) => s.key === k)));

  const q = await pool.query(
    `SELECT conversation_id, page_id, phone, first_at, tags, stage_signals, autotag_rank, autotag_pos
       FROM pancake_conversations
      WHERE organization_id = $1 AND updated_at >= now() - ($2 || ' days')::interval
        AND updated_at >= $3 AND signals_conv_updated IS NOT NULL
        AND (page_id ILIKE 'waba\\_%' OR page_id ILIKE 'wa\\_%')
      ORDER BY updated_at DESC NULLS LAST`,
    [orgId, String(LOOKBACK_DAYS), enabledAt],
  );
  const orderSig = hasPos
    ? await loadOrderSignals(pool, orgId, new Date(Date.now() - LOOKBACK_DAYS * 86400000).toISOString())
    : { orderAt: () => null, codAt: () => null };

  const todo = [];
  for (const c of q.rows) {
    if (platformOf(c.page_id) !== 'whatsapp') continue;
    const reached = autoReached(c, { hasPos, codPos: orderSig.codAt(c), orderAt: orderSig.orderAt(c) });
    const target = targetStage(c, reached, stages, cfg.tags, isWholesale(c.tags, config.wholesale_tags));
    // autotag_rank es el registro anterior (índice de etapa base)
    const done = c.autotag_pos != null ? Number(c.autotag_pos) : c.autotag_rank != null ? Number(c.autotag_rank) * 10 : -1;
    if (target && target.pos > done) todo.push({ c, target });
    if (todo.length >= limit) break;
  }
  if (!todo.length) return { tagged: 0, pending: 0, missing: [], failed: 0 };

  const tokens = await tokensFor(pool, conn, mainToken);
  const pageTags = await loadPageTags(tokens);
  const missing = new Set();
  const noPage = new Set();
  let tagged = 0;
  let failures = 0;
  let idx = 0;

  const one = async ({ c, target }) => {
    const pageId = String(c.page_id);
    const token = tokens.get(pageId);
    const tags = pageTags.get(pageId);
    if (!token || !tags) {
      noPage.add(pageId);
      return;
    }
    const wanted = cfg.tags[target.key];
    const next = await putStageTag({ conv: c, token, catalog: tags, wanted, stageTags: Object.values(cfg.tags), removePrev: cfg.remove_prev });
    if (!next) {
      missing.add(wanted);
      return;
    }
    await pool.query(
      `UPDATE pancake_conversations SET autotag_pos = $3, tags = $4::jsonb
        WHERE organization_id = $1 AND conversation_id = $2`,
      [orgId, c.conversation_id, target.pos, JSON.stringify(next)],
    );
    tagged += 1;
  };

  const worker = async () => {
    while (idx < todo.length) {
      const item = todo[idx++];
      try {
        await one(item);
      } catch (e) {
        failures += 1;
        if (failures === 1) console.error(`[pancake-autotag] org ${orgId} conv ${item.c.conversation_id}:`, e.message);
        if (failures >= 10) idx = todo.length; // la API está fallando: se reintenta en la próxima sincronización
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, todo.length) }, worker));
  if (missing.size) console.warn(`[pancake-autotag] org ${orgId}: etiquetas que no existen en Pancake: ${[...missing].join(', ')}`);
  return { tagged, pending: todo.length, missing: [...missing], failed: failures, pagesWithoutTags: [...noPage] };
}

module.exports = { sanitizeAutoTag, taggableStages, targetStage, loadPageTags, putStageTag, listWhatsappTags, applyAutoTags };
