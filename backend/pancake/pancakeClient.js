'use strict';

/**
 * Cliente mínimo de las APIs públicas de Pancake (lectura, y escritura solo de etiquetas de conversación).
 * - Chat (pages.fm public_api): conversaciones y estadísticas de anuncios. Auth: page_access_token.
 * - Pancake POS (pos.pages.fm): tiendas y pedidos. Auth: api_key.
 * Docs: https://developer.pancake.biz/
 * Ojo: Pancake responde a menudo HTTP 200 con { success: false }, así que se revisa el cuerpo.
 */

const CHAT_V1 = 'https://pages.fm/api/public_api/v1';
const CHAT_V2 = 'https://pages.fm/api/public_api/v2';
const POS_V1 = 'https://pos.pages.fm/api/v1';
const TIMEOUT_MS = 60_000;

class PancakeApiError extends Error {
  constructor(message, { status, code, source } = {}) {
    super(message);
    this.name = 'PancakeApiError';
    this.status = status;
    this.code = code;
    this.source = source;
  }
}

function buildUrl(base, path, params) {
  const u = new URL(base + path);
  for (const [k, v] of Object.entries(params || {})) {
    if (v === undefined || v === null || v === '') continue;
    u.searchParams.set(k, String(v));
  }
  return u.toString();
}

async function getJson(url, source, init) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res;
  try {
    const headers = { Accept: 'application/json', ...(init && init.body ? { 'Content-Type': 'application/json' } : {}) };
    res = await fetch(url, { ...(init || {}), signal: ctrl.signal, headers });
  } catch (e) {
    throw new PancakeApiError(`No se pudo contactar con Pancake (${source}): ${e.message}`, { source });
  } finally {
    clearTimeout(timer);
  }
  let body = null;
  try {
    body = await res.json();
  } catch {
    throw new PancakeApiError(`Respuesta no válida de Pancake (${source}), HTTP ${res.status}`, {
      status: res.status,
      source,
    });
  }
  if (!res.ok || (body && body.success === false)) {
    const msg = (body && (body.message || body.error)) || `HTTP ${res.status}`;
    throw new PancakeApiError(`Pancake (${source}): ${msg}`, {
      status: res.status,
      code: body && body.error_code,
      source,
    });
  }
  return body;
}

/* ---------- Chat ---------- */

/**
 * Una página de conversaciones (máx. 60), de la más reciente a la más antigua según order_by.
 * @returns {Promise<Array<object>>}
 */
async function fetchConversationsPage({ pageId, token, since, until, lastConversationId, orderBy = 'updated_at' }) {
  const url = buildUrl(CHAT_V2, `/pages/${encodeURIComponent(pageId)}/conversations`, {
    page_access_token: token,
    since,
    until,
    order_by: orderBy,
    last_conversation_id: lastConversationId,
  });
  const body = await getJson(url, 'chat');
  return Array.isArray(body.conversations) ? body.conversations : [];
}

/**
 * Mensajes de una conversación: sin currentCount trae los más recientes; con currentCount, los anteriores.
 * @returns {Promise<Array<object>>}
 */
async function fetchMessages({ pageId, conversationId, token, currentCount }) {
  const url = buildUrl(CHAT_V1, `/pages/${encodeURIComponent(pageId)}/conversations/${encodeURIComponent(conversationId)}/messages`, {
    page_access_token: token,
    current_count: currentCount,
  });
  const body = await getJson(url, 'chat');
  if (Array.isArray(body.messages)) return body.messages;
  if (Array.isArray(body.data)) return body.data;
  return [];
}

/** Estadísticas por anuncio en un rango (gasto, impresiones, clics, conversaciones iniciadas…). */
async function fetchAdStats({ pageId, token, since, until }) {
  const url = buildUrl(CHAT_V1, `/pages/${encodeURIComponent(pageId)}/statistics/ads`, {
    page_access_token: token,
    since,
    until,
    type: 'by_id',
  });
  const body = await getJson(url, 'chat');
  if (Array.isArray(body)) return body;
  return Array.isArray(body.data) ? body.data : [];
}

/** Etiquetas de una página: [{ id, text, color }]. */
async function fetchPageTags({ pageId, token }) {
  const url = buildUrl(CHAT_V1, `/pages/${encodeURIComponent(pageId)}/tags`, { page_access_token: token });
  const body = await getJson(url, 'chat');
  const list = Array.isArray(body.tags) ? body.tags : Array.isArray(body.data) ? body.data : [];
  return list.filter((t) => t && t.id != null && t.text).map((t) => ({ id: t.id, text: String(t.text), color: t.color || null }));
}

/** Pone (action 'add') o quita ('remove') una etiqueta de una conversación. */
async function setConversationTag({ pageId, conversationId, token, tagId, action }) {
  const url = buildUrl(CHAT_V1, `/pages/${encodeURIComponent(pageId)}/conversations/${encodeURIComponent(conversationId)}/tags`, {
    page_access_token: token,
  });
  return getJson(url, 'chat', { method: 'POST', body: JSON.stringify({ action, tag_id: String(tagId) }) });
}

/* ---------- POS ---------- */

async function fetchPosShops({ apiKey }) {
  const body = await getJson(buildUrl(POS_V1, '/shops', { api_key: apiKey }), 'pos');
  return Array.isArray(body.shops) ? body.shops : [];
}

/**
 * Una página de pedidos de POS. Con updatedSince filtra por fecha de actualización.
 * @returns {Promise<{ orders: object[], totalPages: number, totalEntries: number }>}
 */
async function fetchPosOrdersPage({ shopId, apiKey, pageNumber = 1, pageSize = 100, updatedSince, updatedUntil }) {
  const params = { api_key: apiKey, page_size: pageSize, page_number: pageNumber };
  if (updatedSince) {
    params.updateStatus = 'updated_at';
    params.startDateTime = updatedSince;
    params.endDateTime = updatedUntil || Math.floor(Date.now() / 1000);
  }
  const body = await getJson(buildUrl(POS_V1, `/shops/${encodeURIComponent(shopId)}/orders`, params), 'pos');
  return {
    orders: Array.isArray(body.data) ? body.data : [],
    totalPages: Number(body.total_pages) || 0,
    totalEntries: Number(body.total_entries) || 0,
  };
}

module.exports = {
  PancakeApiError,
  fetchConversationsPage,
  fetchMessages,
  fetchAdStats,
  fetchPageTags,
  setConversationTag,
  fetchPosShops,
  fetchPosOrdersPage,
};
