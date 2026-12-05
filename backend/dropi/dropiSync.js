'use strict';

/**
 * Sincroniza pedidos de Dropi (vía MCP) en dropi_orders.
 *
 * - Primera vez: BACKFILL_DAYS días hacia atrás, en tramos de 90 días (límite de list_orders).
 * - Después: los últimos RECHECK_DAYS días, porque el estado de un pedido cambia hasta que se entrega o se devuelve.
 * - Productos: list_orders no trae artículos; se piden con get_order para los pedidos que aún no los tienen
 *   (DETAIL_LIMIT por ejecución, para no saturar a Dropi).
 *
 * Lo que el MCP NO trae (y por eso no se guarda): ganancia, flete, costo de devolución, costo del producto, departamento.
 */

const { encryptShopifyToken, decryptShopifyToken } = require('../shopifyTokenCrypto');
const { refreshAccessToken } = require('./dropiOAuth');
const { createDropiMcpClient, DropiAuthError } = require('./dropiMcpClient');

const BACKFILL_DAYS = Number(process.env.DROPI_BACKFILL_DAYS || 180);
const RECHECK_DAYS = Number(process.env.DROPI_RECHECK_DAYS || 45);
const DETAIL_LIMIT = Number(process.env.DROPI_DETAIL_LIMIT || 1000);
const PAGE_SIZE = 100;
const MAX_PAGES_PER_WINDOW = 200; // 20.000 pedidos por tramo de 90 días como tope
const WINDOW_DAYS = 89;
const DAY_MS = 86400000;
const TZ = process.env.DROPI_TZ || 'America/Bogota';

const running = new Map(); // organization_id -> Promise (evita dos sincronizaciones y dos refresh a la vez)

function ymd(date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

/** Tramos [from, until] de como mucho 90 días, del más reciente al más antiguo. */
function windows(days) {
  const out = [];
  const today = Date.now();
  let untilMs = today + DAY_MS; // mañana: incluye pedidos de hoy en cualquier zona
  const stopMs = today - days * DAY_MS;
  while (untilMs > stopMs) {
    const fromMs = Math.max(untilMs - WINDOW_DAYS * DAY_MS, stopMs);
    out.push({ from: ymd(new Date(fromMs)), until: ymd(new Date(untilMs)) });
    untilMs = fromMs - DAY_MS;
  }
  return out;
}

function str(v) {
  return v == null ? '' : String(v).trim();
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** "2026-12-04T14:31:10" (hora local de Dropi, sin zona) → se guarda tal cual en TIMESTAMP sin zona. */
function localTs(v) {
  const s = str(v);
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.replace('Z', '') : null;
}

async function saveTokens(pool, orgId, tok, prevRefreshEnc) {
  const accessEnc = encryptShopifyToken(tok.access_token);
  const refreshEnc = tok.refresh_token ? encryptShopifyToken(tok.refresh_token) : prevRefreshEnc;
  const expiresAt = new Date(Date.now() + Math.max(num(tok.expires_in) - 60, 60) * 1000);
  await pool.query(
    `UPDATE dropi_connections SET access_token_enc = $2, refresh_token_enc = $3, token_expires_at = $4,
       status = 'connected', last_error = NULL, updated_at = now()
     WHERE organization_id = $1`,
    [orgId, accessEnc, refreshEnc, expiresAt],
  );
  return tok.access_token;
}

async function markError(pool, orgId, status, message) {
  await pool.query(
    'UPDATE dropi_connections SET status = $2, last_error = $3, updated_at = now() WHERE organization_id = $1',
    [orgId, status, String(message || '').slice(0, 500)],
  );
}

/** Access token vigente; lo renueva con el refresh token si va a caducar. */
async function getValidAccessToken(pool, orgId) {
  const q = await pool.query('SELECT * FROM dropi_connections WHERE organization_id = $1', [orgId]);
  const c = q.rows[0];
  if (!c) throw new DropiAuthError('Esta empresa no tiene Dropi conectado.');
  const expiresAt = c.token_expires_at ? new Date(c.token_expires_at).getTime() : 0;
  if (expiresAt > Date.now() + 30000) return decryptShopifyToken(c.access_token_enc);
  const refresh = decryptShopifyToken(c.refresh_token_enc);
  if (!refresh) throw new DropiAuthError('La sesión de Dropi caducó: vuelve a conectar tu cuenta.');
  try {
    const tok = await refreshAccessToken({ refreshToken: refresh, clientId: c.client_id });
    return await saveTokens(pool, orgId, tok, c.refresh_token_enc);
  } catch (e) {
    if (e.status === 400 || e.status === 401) {
      throw new DropiAuthError(
        'Dropi cerró la sesión (puede pasar si entraste desde otra herramienta: Dropi permite una sola sesión). Vuelve a conectar tu cuenta.',
      );
    }
    throw e;
  }
}

async function upsertOrder(pool, orgId, o) {
  const orderId = str(o.order_id);
  if (!orderId) return;
  await pool.query(
    `INSERT INTO dropi_orders
       (organization_id, order_id, status, customer_name, customer_phone, city, total, currency,
        payment_method, carrier, rate_type, tracking_code, order_created_at, synced_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,now())
     ON CONFLICT (organization_id, order_id) DO UPDATE SET
       status = EXCLUDED.status, customer_name = EXCLUDED.customer_name, customer_phone = EXCLUDED.customer_phone,
       city = EXCLUDED.city, total = EXCLUDED.total, currency = EXCLUDED.currency,
       payment_method = EXCLUDED.payment_method, carrier = EXCLUDED.carrier, rate_type = EXCLUDED.rate_type,
       tracking_code = EXCLUDED.tracking_code, order_created_at = EXCLUDED.order_created_at,
       -- si cambió el total, se vuelven a pedir los artículos
       items = CASE WHEN dropi_orders.total <> EXCLUDED.total THEN NULL ELSE dropi_orders.items END,
       synced_at = now()`,
    [
      orgId,
      orderId,
      str(o.status) || null,
      str(o.customer_name) || null,
      str(o.customer_phone) || null,
      str(o.city) || null,
      num(o.total),
      str(o.currency) || null,
      str(o.payment_method) || null,
      str(o.shipping_company) || null,
      str(o.rate_type) || null,
      str(o.tracking_code) || null,
      localTs(o.created_at),
    ],
  );
}

async function syncOrdersWindow(pool, orgId, mcp, w) {
  let count = 0;
  for (let page = 0; page < MAX_PAGES_PER_WINDOW; page += 1) {
    const res = await mcp.callTool('list_orders', {
      from: w.from,
      until: w.until,
      result_number: PAGE_SIZE,
      start: page * PAGE_SIZE,
    });
    const items = Array.isArray(res && res.items) ? res.items : [];
    for (const o of items) await upsertOrder(pool, orgId, o);
    count += items.length;
    if (items.length < PAGE_SIZE) break;
  }
  return count;
}

async function syncItems(pool, orgId, mcp) {
  const q = await pool.query(
    `SELECT order_id FROM dropi_orders WHERE organization_id = $1 AND items IS NULL
     ORDER BY order_created_at DESC NULLS LAST LIMIT $2`,
    [orgId, DETAIL_LIMIT],
  );
  let done = 0;
  for (const { order_id: orderId } of q.rows) {
    try {
      const d = await mcp.callTool('get_order', { id: String(orderId) });
      const items = (Array.isArray(d && d.items) ? d.items : []).map((it) => ({
        product_id: it.product_id != null ? String(it.product_id) : null,
        name: str(it.product_name) || 'Sin producto',
        qty: num(it.qty) || 1,
        unit_price: num(it.unit_price),
        subtotal: num(it.subtotal),
      }));
      await pool.query(
        'UPDATE dropi_orders SET items = $3::jsonb, order_updated_at = $4 WHERE organization_id = $1 AND order_id = $2',
        [orgId, orderId, JSON.stringify(items), d && d.updated_at ? new Date(d.updated_at) : null],
      );
      done += 1;
    } catch (e) {
      if (e instanceof DropiAuthError) throw e;
      console.warn(`[dropi] detalle del pedido ${orderId}: ${e.message}`);
    }
  }
  return { detailed: done, pending: Math.max(q.rows.length - done, 0) };
}

async function runSync(pool, orgId, { full = false } = {}) {
  const q = await pool.query('SELECT last_sync_at FROM dropi_connections WHERE organization_id = $1', [orgId]);
  if (!q.rows[0]) return { skipped: true, reason: 'Dropi no está conectado en esta empresa.' };
  const firstTime = !q.rows[0].last_sync_at;
  try {
    const token = await getValidAccessToken(pool, orgId);
    const mcp = createDropiMcpClient(token);
    const ws = windows(full || firstTime ? BACKFILL_DAYS : RECHECK_DAYS);
    let orders = 0;
    for (const w of ws) orders += await syncOrdersWindow(pool, orgId, mcp, w);
    const items = await syncItems(pool, orgId, mcp);
    await pool.query(
      `UPDATE dropi_connections SET last_sync_at = now(), status = 'connected', last_error = NULL, updated_at = now()
       WHERE organization_id = $1`,
      [orgId],
    );
    return { ok: true, orders, range: { from: ws[ws.length - 1].from, until: ws[0].until }, ...items };
  } catch (e) {
    await markError(pool, orgId, e instanceof DropiAuthError ? 'reauth' : 'error', e.message);
    throw e;
  }
}

/** Sincroniza una empresa. Si ya hay una sincronización en marcha, espera a esa. */
function syncOrganization(pool, orgId, opts) {
  const key = String(orgId);
  if (running.has(key)) return running.get(key);
  const p = runSync(pool, orgId, opts).finally(() => running.delete(key));
  running.set(key, p);
  return p;
}

async function syncAllOrganizations(pool) {
  const q = await pool.query("SELECT organization_id FROM dropi_connections WHERE status IN ('connected', 'error')");
  for (const { organization_id: orgId } of q.rows) {
    try {
      const r = await syncOrganization(pool, orgId);
      console.log(`[dropi-sync] org ${orgId}: ${r.orders || 0} pedidos, ${r.detailed || 0} con productos nuevos`);
    } catch (e) {
      console.error(`[dropi-sync] org ${orgId}: ${e.message}`);
    }
  }
}

function isSyncing(orgId) {
  return running.has(String(orgId));
}

module.exports = { syncOrganization, syncAllOrganizations, getValidAccessToken, saveTokens, isSyncing };
