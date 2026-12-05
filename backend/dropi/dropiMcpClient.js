'use strict';

/**
 * Cliente mínimo del MCP de Dropi (Streamable HTTP, JSON-RPC 2.0).
 * Las herramientas responden texto en formato TOON; se decodifica con @toon-format/toon.
 *
 * Herramientas que usa Kovo (solo lectura): list_orders, get_order.
 * Kovo NO llama create_order.
 */

const { DROPI_MCP_URL } = require('./dropiOAuth');

const PROTOCOL_VERSION = '2025-06-18';
const READ_ONLY_TOOLS = new Set(['list_orders', 'get_order', 'list_statuses', 'list_carriers', 'list_departments', 'search_cities', 'list_products', 'list_categories']);

let toonDecode = null;
async function decodeToon(text) {
  if (!toonDecode) {
    const mod = await import('@toon-format/toon');
    toonDecode = mod.decode;
  }
  return toonDecode(text);
}

class DropiAuthError extends Error {}

function parseRpcBody(text) {
  const t = String(text || '').trim();
  if (t.startsWith('{') || t.startsWith('[')) return JSON.parse(t);
  // text/event-stream: el último "data:" con id es la respuesta
  const datas = t.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim());
  for (let i = datas.length - 1; i >= 0; i -= 1) {
    try {
      const j = JSON.parse(datas[i]);
      if (j && j.id != null) return j;
    } catch {
      /* sigue */
    }
  }
  throw new Error(`Respuesta del MCP no reconocida: ${t.slice(0, 200)}`);
}

/**
 * @param {string} accessToken
 */
function createDropiMcpClient(accessToken) {
  let sessionId = null;
  let nextId = 0;
  let initialized = false;

  async function post(body) {
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${accessToken}`,
      'MCP-Protocol-Version': PROTOCOL_VERSION,
    };
    if (sessionId) headers['Mcp-Session-Id'] = sessionId;
    const r = await fetch(DROPI_MCP_URL, { method: 'POST', headers, body: JSON.stringify(body) });
    sessionId = r.headers.get('mcp-session-id') || sessionId;
    const text = await r.text();
    if (r.status === 401 || r.status === 403) throw new DropiAuthError('Dropi rechazó el acceso: vuelve a conectar tu cuenta.');
    if (r.status === 404 && sessionId) {
      const e = new Error('Sesión MCP caducada');
      e.sessionExpired = true;
      throw e;
    }
    if (!r.ok) throw new Error(`Dropi MCP HTTP ${r.status}: ${text.slice(0, 200)}`);
    return text;
  }

  async function rpc(method, params) {
    const text = await post({ jsonrpc: '2.0', id: ++nextId, method, params });
    const j = parseRpcBody(text);
    if (j.error) throw new Error(`Dropi MCP ${method}: ${j.error.message || JSON.stringify(j.error)}`);
    return j.result;
  }

  async function init() {
    sessionId = null;
    await rpc('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'kovo', version: '1.0.0' },
    });
    await post({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} });
    initialized = true;
  }

  /** Llama una herramienta de lectura y devuelve el objeto decodificado. */
  async function callTool(name, args = {}) {
    if (!READ_ONLY_TOOLS.has(name)) throw new Error(`Kovo no permite llamar ${name} en Dropi`);
    if (!initialized) await init();
    let result;
    try {
      result = await rpc('tools/call', { name, arguments: args });
    } catch (e) {
      if (!e.sessionExpired) throw e;
      await init();
      result = await rpc('tools/call', { name, arguments: args });
    }
    if (result && result.structuredContent) return result.structuredContent;
    const text = ((result && result.content) || [])
      .filter((c) => c && c.type === 'text')
      .map((c) => c.text)
      .join('\n');
    if (result && result.isError) {
      // Dropi avisa de un token revocado como error de herramienta (HTTP 200), no con 401.
      if (/revoked|sesi[oó]n mcp no v[aá]lida|volver a conectar|unauthori[sz]ed|invalid[_ ]token/i.test(text)) {
        throw new DropiAuthError(
          'Dropi cerró la sesión de Kovo (puede pasar si entraste desde otra herramienta: Dropi permite una sola sesión). Vuelve a conectar tu cuenta.',
        );
      }
      throw new Error(`Dropi (${name}): ${text.slice(0, 300)}`);
    }
    const trimmed = text.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) return JSON.parse(trimmed);
    return decodeToon(trimmed);
  }

  return { callTool };
}

module.exports = { createDropiMcpClient, DropiAuthError, decodeToon };
