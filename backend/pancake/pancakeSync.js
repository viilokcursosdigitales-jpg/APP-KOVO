'use strict';

/**
 * Sincroniza conversaciones (chat) y pedidos (POS) de Pancake en Postgres.
 * Incremental: trae lo actualizado desde la última sincronización (con 1 h de margen).
 * Primera vez: backfill de BACKFILL_DAYS días.
 */

const { decryptShopifyToken } = require('../shopifyTokenCrypto');
const { platformOf } = require('./pancakePlatform');
const { fetchConversationsPage, fetchPosOrdersPage } = require('./pancakeClient');
const { analyzePendingConversations } = require('./pancakeSignals');
const { applyAutoTags } = require('./pancakeAutoTag');
const { syncCrm } = require('./pancakeCrm');

const BACKFILL_DAYS = Number(process.env.PANCAKE_BACKFILL_DAYS || 120);
const OVERLAP_SECONDS = 3600;
const MAX_CONV_PAGES = 400; // 60 por página → 24.000 conversaciones como tope de seguridad
const MAX_ORDER_PAGES = 300; // 100 por página

/* Estados de Pancake POS (status numérico). */
const POS_STATUS = {
  NEW: 0,
  SUBMITTED: 1, // confirmado
  SHIPPED: 2,
  DELIVERED: 3,
  RETURNING: 4,
  RETURNED: 5,
  CANCELED: 6,
  DELETED: 7,
  PACKING: 8,
  WAITING_PICKUP: 9,
  PARTIAL_RETURN: 15,
  COLLECTED: 16,
  ORDERED: 20, // pedido al proveedor
};
const CONFIRMED_SET = new Set([1, 2, 3, 4, 5, 8, 9, 15, 16, 20]);
const SHIPPED_SET = new Set([2, 3, 4, 5, 15, 16]);
const DELIVERED_SET = new Set([3, 16]);
const RETURNED_SET = new Set([4, 5, 15]);
const CANCELED_SET = new Set([6, 7]);
// Guía generada: impreso (13), esperando recogida (9) o ya enviado a la transportadora
const GUIDE_SET = new Set([9, 13, 2, 3, 4, 5, 15, 16]);

/** Número de guía de la transportadora, si Pancake lo trae. */
function trackingOf(o) {
  const p = o.partner || {};
  const v = p.extend_code || p.order_number_vtp || p.tracking_number || o.tracking_number || o.tracking_code || null;
  return v != null && String(v).trim() ? String(v).trim() : null;
}

/** Pancake devuelve fechas sin zona; son UTC. */
function toIso(v) {
  if (!v) return null;
  const s = String(v);
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * Normaliza un teléfono a solo dígitos con prefijo de país.
 * 3001234567 → 573001234567 (con país 57); +57 300… → 57300…; 0057… → 57…
 */
function normalizePhone(raw, countryCode = '57') {
  let d = String(raw || '').replace(/\D/g, '');
  if (!d) return null;
  if (d.startsWith('00')) d = d.slice(2);
  const cc = String(countryCode || '').replace(/\D/g, '');
  if (cc && d.length === 10 && !d.startsWith(cc)) d = cc + d;
  if (d.length < 8 || d.length > 15) return null;
  return d;
}

function phoneFromConversation(c, pageId, cc) {
  const fromId = c.from && c.from.id ? String(c.from.id) : '';
  if (/^wa_\d+$/.test(fromId)) return normalizePhone(fromId.slice(3), cc);
  const id = String(c.id || '');
  if (pageId && id.startsWith(`${pageId}_`)) {
    const tail = id.slice(pageId.length + 1);
    if (/^\d{8,15}$/.test(tail)) return normalizePhone(tail, cc);
  }
  return null;
}

function mapConversation(c, pageId, cc) {
  const phone = phoneFromConversation(c, pageId, cc);
  const alt = new Set();
  for (const p of c.recent_phone_numbers || []) {
    const n = normalizePhone(p && (p.phone_number || p.captured), cc);
    if (n && n !== phone) alt.add(n);
  }
  const adIds = Array.isArray(c.ad_ids) ? c.ad_ids.map(String) : [];
  const firstAd =
    (Array.isArray(c.ads) && c.ads.length
      ? [...c.ads].sort((a, b) => String(a.inserted_at || '').localeCompare(String(b.inserted_at || '')))[0].ad_id
      : null) || adIds[0] || null;
  const tags = (c.tags || []).filter(Boolean).map((t) => ({ id: t.id, text: t.text }));
  const tagHistory = (c.tag_histories || [])
    .filter((h) => h && h.payload && h.payload.tag)
    .map((h) => ({ at: toIso(h.inserted_at), action: h.payload.action, tag_id: h.payload.tag.id, text: h.payload.tag.text }));
  return {
    conversation_id: String(c.id),
    from_id: c.from && c.from.id ? String(c.from.id) : null,
    page_id: String(c.page_id || pageId),
    conv_type: c.type || null,
    phone,
    alt_phones: [...alt],
    customer_name: (c.from && c.from.name) || (c.page_customer && c.page_customer.name) || null,
    ad_id: firstAd ? String(firstAd) : null,
    ad_ids: adIds,
    has_phone: Boolean(c.has_phone) || Boolean((c.recent_phone_numbers || []).length),
    message_count: Number(c.message_count) || 0,
    tags,
    tag_history: tagHistory,
    first_at: toIso(c.inserted_at),
    updated_at: toIso(c.updated_at),
  };
}

function firstReached(history, set) {
  let best = null;
  for (const h of history) {
    if (h && set.has(Number(h.status)) && h.updated_at) {
      const iso = toIso(h.updated_at);
      if (iso && (!best || iso < best)) best = iso;
    }
  }
  return best;
}

/**
 * Forma de pago del pedido de Pancake POS. Contra entrega si queda dinero por cobrar al entregar;
 * anticipado si ya se pagó (transferencia, tarjeta, prepago). Se guardan los campos crudos para revisar.
 */
const PAYMENT_KEYS = ['cod', 'money_to_collect', 'prepaid', 'transfer_money', 'charged_by_card', 'charged_by_momo', 'charged_by_qrpay', 'cash', 'is_free_shipping', 'total_price', 'total_price_after_sub_discount'];
function paymentOf(o) {
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const raw = {};
  for (const k of PAYMENT_KEYS) if (o[k] != null && typeof o[k] !== 'object') raw[k] = o[k];
  let bank = 0;
  if (Array.isArray(o.bank_payments)) for (const b of o.bank_payments) bank += n(b && (b.amount ?? b.money));
  else if (o.bank_payments && typeof o.bank_payments === 'object') for (const v of Object.values(o.bank_payments)) bank += n(v);
  if (bank) raw.bank_payments = bank;
  const cod = o.money_to_collect != null ? n(o.money_to_collect) : n(o.cod);
  const prepaid = n(o.prepaid) + n(o.transfer_money) + n(o.charged_by_card) + n(o.charged_by_momo) + n(o.charged_by_qrpay) + bank;
  const type = cod > 0 ? 'cod' : prepaid > 0 ? 'prepaid' : null;
  return { payment_type: type, prepaid_amount: prepaid, cod_amount: cod, payment_raw: raw };
}

/** Productos del pedido: nombre y cantidad. null si Poscake no los mandó (se conserva lo que ya había). */
function orderItems(o) {
  if (!Array.isArray(o.items) || !o.items.length) return null;
  return o.items.slice(0, 50).map((it) => {
    const v = it.variation_info || {};
    return {
      product_id: it.product_id != null ? String(it.product_id) : v.product_id != null ? String(v.product_id) : null,
      name: String(v.name || it.name || v.display_id || 'Sin producto').slice(0, 200),
      qty: Number(it.quantity) || 1,
    };
  });
}

function mapOrder(o, cc) {
  const history = Array.isArray(o.status_history) ? o.status_history : [];
  const status = Number(o.status);
  const reached = (set) => firstReached(history, set) || (set.has(status) ? toIso(o.updated_at) : null);
  const sa = o.shipping_address || {};
  return {
    order_id: String(o.system_id != null ? o.system_id : o.id),
    shop_id: o.shop_id != null ? String(o.shop_id) : null,
    phone: normalizePhone(o.bill_phone_number || sa.phone_number, cc),
    customer_name: o.bill_full_name || sa.full_name || null,
    source_name: o.order_sources_name || null,
    conversation_id: o.conversation_id ? String(o.conversation_id) : null,
    ad_id: o.ad_id ? String(o.ad_id) : null,
    utm_source: o.p_utm_source || null,
    utm_campaign: o.p_utm_campaign || null,
    utm_content: o.p_utm_content || null,
    status: Number.isFinite(status) ? status : null,
    status_name: o.status_name || null,
    total_price: Number(o.total_price_after_sub_discount ?? o.total_price) || 0,
    items: orderItems(o),
    currency: o.order_currency || null,
    status_history: history.map((h) => ({ status: h.status, old_status: h.old_status, at: toIso(h.updated_at) })),
    confirmed_at: reached(CONFIRMED_SET),
    shipped_at: reached(SHIPPED_SET),
    guide_at: reached(GUIDE_SET) || (trackingOf(o) ? toIso(o.updated_at) : null),
    tracking_code: trackingOf(o),
    delivered_at: reached(DELIVERED_SET),
    returned_at: reached(RETURNED_SET),
    canceled_at: CANCELED_SET.has(status) ? firstReached(history, CANCELED_SET) || toIso(o.updated_at) : null,
    created_at: toIso(o.inserted_at),
    updated_at: toIso(o.updated_at),
    ...paymentOf(o),
  };
}

async function upsertConversation(pool, orgId, r) {
  await pool.query(
    `INSERT INTO pancake_conversations
       (organization_id, conversation_id, page_id, conv_type, phone, alt_phones, customer_name, ad_id, ad_ids,
        has_phone, message_count, tags, tag_history, first_at, updated_at, from_id, synced_at)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9::jsonb,$10,$11,$12::jsonb,$13::jsonb,$14,$15,$16,now())
     ON CONFLICT (organization_id, conversation_id) DO UPDATE SET
       page_id = EXCLUDED.page_id, conv_type = EXCLUDED.conv_type, phone = EXCLUDED.phone,
       alt_phones = EXCLUDED.alt_phones, customer_name = EXCLUDED.customer_name,
       ad_id = COALESCE(EXCLUDED.ad_id, pancake_conversations.ad_id),
       ad_ids = EXCLUDED.ad_ids, has_phone = EXCLUDED.has_phone, message_count = EXCLUDED.message_count,
       tags = EXCLUDED.tags, tag_history = EXCLUDED.tag_history,
       first_at = CASE WHEN pancake_conversations.reset_at IS NOT NULL THEN pancake_conversations.first_at
                       ELSE COALESCE(pancake_conversations.first_at, EXCLUDED.first_at) END,
       updated_at = EXCLUDED.updated_at, from_id = COALESCE(EXCLUDED.from_id, pancake_conversations.from_id), synced_at = now()`,
    [
      orgId, r.conversation_id, r.page_id, r.conv_type, r.phone, JSON.stringify(r.alt_phones), r.customer_name,
      r.ad_id, JSON.stringify(r.ad_ids), r.has_phone, r.message_count, JSON.stringify(r.tags),
      JSON.stringify(r.tag_history), r.first_at, r.updated_at, r.from_id,
    ],
  );
}

async function upsertOrder(pool, orgId, r) {
  await pool.query(
    `INSERT INTO pancake_orders
       (organization_id, order_id, shop_id, phone, customer_name, source_name, conversation_id, ad_id,
        utm_source, utm_campaign, utm_content, status, status_name, total_price, currency, status_history,
        confirmed_at, shipped_at, delivered_at, returned_at, canceled_at, created_at, updated_at,
        payment_type, prepaid_amount, cod_amount, payment_raw, guide_at, tracking_code, items, synced_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27::jsonb,$28,$29,$30::jsonb,now())
     ON CONFLICT (organization_id, order_id) DO UPDATE SET
       shop_id = EXCLUDED.shop_id, phone = EXCLUDED.phone, customer_name = EXCLUDED.customer_name,
       source_name = EXCLUDED.source_name, conversation_id = EXCLUDED.conversation_id, ad_id = EXCLUDED.ad_id,
       utm_source = EXCLUDED.utm_source, utm_campaign = EXCLUDED.utm_campaign, utm_content = EXCLUDED.utm_content,
       status = EXCLUDED.status, status_name = EXCLUDED.status_name, total_price = EXCLUDED.total_price,
       currency = EXCLUDED.currency, status_history = EXCLUDED.status_history,
       confirmed_at = EXCLUDED.confirmed_at, shipped_at = EXCLUDED.shipped_at, delivered_at = EXCLUDED.delivered_at,
       returned_at = EXCLUDED.returned_at, canceled_at = EXCLUDED.canceled_at,
       created_at = EXCLUDED.created_at, updated_at = EXCLUDED.updated_at,
       payment_type = EXCLUDED.payment_type, prepaid_amount = EXCLUDED.prepaid_amount,
       cod_amount = EXCLUDED.cod_amount, payment_raw = EXCLUDED.payment_raw,
       guide_at = EXCLUDED.guide_at, tracking_code = EXCLUDED.tracking_code,
       items = COALESCE(EXCLUDED.items, pancake_orders.items), synced_at = now()`,
    [
      orgId, r.order_id, r.shop_id, r.phone, r.customer_name, r.source_name, r.conversation_id, r.ad_id,
      r.utm_source, r.utm_campaign, r.utm_content, r.status, r.status_name, r.total_price, r.currency,
      JSON.stringify(r.status_history), r.confirmed_at, r.shipped_at, r.delivered_at, r.returned_at,
      r.canceled_at, r.created_at, r.updated_at,
      r.payment_type, r.prepaid_amount, r.cod_amount, JSON.stringify(r.payment_raw || {}),
      r.guide_at, r.tracking_code, r.items ? JSON.stringify(r.items) : null,
    ],
  );
}

function sinceFrom(lastSyncAt, { full } = {}) {
  const now = Math.floor(Date.now() / 1000);
  if (full || !lastSyncAt) return now - BACKFILL_DAYS * 86400;
  return Math.floor(new Date(lastSyncAt).getTime() / 1000) - OVERLAP_SECONDS;
}

async function syncConversations(pool, conn, creds, opts = {}) {
  const since = opts.sinceSec || sinceFrom(conn.last_conversations_sync_at, opts);
  const sinceIso = new Date(since * 1000).toISOString();
  const cc = conn.default_country_code || '57';
  let last = null;
  let count = 0;
  for (let page = 0; page < MAX_CONV_PAGES; page += 1) {
    const rows = await fetchConversationsPage({
      pageId: conn.page_id,
      token: creds.pageToken,
      lastConversationId: last,
      orderBy: 'updated_at',
    });
    if (!rows.length) break;
    let reachedOld = false;
    for (const c of rows) {
      const m = mapConversation(c, conn.page_id, cc);
      if (m.updated_at && m.updated_at < sinceIso) {
        reachedOld = true;
        continue;
      }
      await upsertConversation(pool, conn.organization_id, m);
      count += 1;
    }
    // Pancake a veces devuelve menos de 60 aunque haya más: solo se para al llegar a la fecha de corte o sin filas
    const nextLast = rows[rows.length - 1].id;
    if (reachedOld || nextLast === last) break;
    last = nextLast;
  }
  return count;
}

async function syncOrders(pool, conn, creds, opts = {}) {
  if (!conn.pos_shop_id || !creds.posApiKey) return 0;
  const since = sinceFrom(conn.last_orders_sync_at, opts);
  const cc = conn.default_country_code || '57';
  let count = 0;
  for (let p = 1; p <= MAX_ORDER_PAGES; p += 1) {
    const { orders, totalPages } = await fetchPosOrdersPage({
      shopId: conn.pos_shop_id,
      apiKey: creds.posApiKey,
      pageNumber: p,
      updatedSince: since,
    });
    for (const o of orders) {
      await upsertOrder(pool, conn.organization_id, mapOrder(o, cc));
      count += 1;
    }
    if (!orders.length || p >= totalPages) break;
  }
  return count;
}

/**
 * Redes sociales extra (Facebook, Instagram, TikTok…) de la misma empresa.
 * Un fallo en una red se guarda en esa red y no corta la sincronización del resto.
 */
async function syncExtraPages(pool, conn, opts = {}) {
  const q = await pool.query('SELECT * FROM pancake_pages WHERE organization_id = $1 ORDER BY created_at', [conn.organization_id]);
  let total = 0;
  for (const p of q.rows) {
    const startedAt = new Date().toISOString();
    try {
      const pageConn = {
        organization_id: conn.organization_id,
        page_id: p.page_id,
        default_country_code: conn.default_country_code,
        last_conversations_sync_at: p.last_conversations_sync_at,
      };
      total += await syncConversations(pool, pageConn, { pageToken: decryptShopifyToken(p.page_access_token_enc) }, opts);
      await pool.query(
        `UPDATE pancake_pages SET last_conversations_sync_at = $3, status = 'connected', last_error = NULL, updated_at = now()
         WHERE organization_id = $1 AND page_id = $2`,
        [conn.organization_id, p.page_id, startedAt],
      );
    } catch (e) {
      await pool.query(
        `UPDATE pancake_pages SET status = 'error', last_error = $3, updated_at = now() WHERE organization_id = $1 AND page_id = $2`,
        [conn.organization_id, p.page_id, String(e.message || e).slice(0, 500)],
      );
    }
  }
  return total;
}

const runningOrgs = new Set();

/**
 * Sincroniza una organización. Devuelve { conversations, orders } o lanza error.
 * opts.full = true → vuelve a cargar BACKFILL_DAYS días.
 */
async function syncOrganization(pool, organizationId, opts = {}) {
  if (runningOrgs.has(organizationId)) {
    return { skipped: true, reason: 'Ya hay una sincronización en curso' };
  }
  runningOrgs.add(organizationId);
  try {
    const q = await pool.query('SELECT * FROM pancake_connections WHERE organization_id = $1', [organizationId]);
    const conn = q.rows[0];
    if (!conn) return { skipped: true, reason: 'Sin conexión Pancake' };
    const creds = {
      pageToken: decryptShopifyToken(conn.page_access_token_enc),
      posApiKey: conn.pos_api_key_enc ? decryptShopifyToken(conn.pos_api_key_enc) : '',
    };
    const startedAt = new Date().toISOString();
    try {
      const conversations = await syncConversations(pool, conn, creds, opts);
      await pool.query(
        'UPDATE pancake_connections SET last_conversations_sync_at = $2 WHERE organization_id = $1',
        [organizationId, startedAt],
      );
      const extra = await syncExtraPages(pool, conn, opts);
      // Fases automáticas del embudo: lee los mensajes de las conversaciones nuevas o con actividad.
      // Va antes del POS para que un fallo del POS no la frene, y su propio fallo no corta el sync.
      let analyzed = 0;
      try {
        analyzed = await analyzePendingConversations(pool, conn, creds.pageToken);
      } catch (e) {
        console.error(`[pancake-signals] org ${organizationId}:`, e.message);
      }
      // Un fallo del POS (p. ej. api_key vencida) no frena el etiquetado: se guarda el error y se avisa al final
      let orders = 0;
      let posError = null;
      try {
        orders = await syncOrders(pool, conn, creds, opts);
      } catch (e) {
        posError = e;
      }
      // Etiquetas de etapa en Pancake (después del POS, que da «confirmó contra entrega»). Su fallo no corta el sync.
      let autoTagged = 0;
      try {
        autoTagged = (await applyAutoTags(pool, conn, creds.pageToken)).tagged;
      } catch (e) {
        console.error(`[pancake-autotag] org ${organizationId}:`, e.message);
      }
      // Estados del CRM (el asesor manda). Su fallo no corta el sync.
      try {
        await syncCrm(pool, conn);
      } catch (e) {
        console.error(`[pancake-crm] org ${organizationId}:`, e.message);
      }
      if (posError) {
        await pool.query(
          `UPDATE pancake_connections SET status = 'error', last_error = $2, updated_at = now() WHERE organization_id = $1`,
          [organizationId, String(posError.message || posError).slice(0, 500)],
        );
        return { conversations: conversations + extra, orders, analyzed, autoTagged, posError: String(posError.message || posError) };
      }
      await pool.query(
        `UPDATE pancake_connections
           SET last_orders_sync_at = $2, last_sync_at = $2, status = 'connected', last_error = NULL, updated_at = now()
         WHERE organization_id = $1`,
        [organizationId, startedAt],
      );
      return { conversations: conversations + extra, orders, analyzed, autoTagged };
    } catch (e) {
      await pool.query(
        `UPDATE pancake_connections SET status = 'error', last_error = $2, updated_at = now() WHERE organization_id = $1`,
        [organizationId, String(e.message || e).slice(0, 500)],
      );
      throw e;
    }
  } finally {
    runningOrgs.delete(organizationId);
  }
}

const QUICK_OVERLAP_SECONDS = 120;
const QUICK_FIRST_WINDOW_SECONDS = 15 * 60;

/**
 * Revisión rápida para el etiquetado automático: solo chats de WhatsApp actualizados desde la última revisión,
 * su análisis de mensajes y las etiquetas. Sin POS ni otras redes. Se salta si hay una sincronización completa en curso.
 */
async function quickSyncOrganization(pool, organizationId) {
  if (runningOrgs.has(organizationId)) return { skipped: true };
  runningOrgs.add(organizationId);
  try {
    const q = await pool.query('SELECT * FROM pancake_connections WHERE organization_id = $1', [organizationId]);
    const conn = q.rows[0];
    const autotagOn = Boolean(conn && conn.stage_autotag && conn.stage_autotag.enabled);
    if (!autotagOn && !(conn && conn.crm_config && conn.crm_config.enabled)) return { skipped: true };
    const startedAt = new Date().toISOString();
    const nowSec = Math.floor(Date.now() / 1000);
    const lastSec = conn.last_quick_sync_at ? Math.floor(new Date(conn.last_quick_sync_at).getTime() / 1000) : 0;
    const sinceSec = Math.max(lastSec - QUICK_OVERLAP_SECONDS, nowSec - QUICK_FIRST_WINDOW_SECONDS, 0);
    const pageToken = decryptShopifyToken(conn.page_access_token_enc);

    let conversations = 0;
    const pages = [{ page_id: conn.page_id, token: pageToken }];
    const extra = await pool.query('SELECT page_id, page_access_token_enc FROM pancake_pages WHERE organization_id = $1', [organizationId]);
    for (const p of extra.rows) {
      try {
        pages.push({ page_id: p.page_id, token: decryptShopifyToken(p.page_access_token_enc) });
      } catch {
        /* token ilegible: esa página se salta */
      }
    }
    for (const p of pages) {
      if (platformOf(p.page_id) !== 'whatsapp') continue;
      const pageConn = { organization_id: organizationId, page_id: p.page_id, default_country_code: conn.default_country_code };
      conversations += await syncConversations(pool, pageConn, { pageToken: p.token }, { sinceSec });
    }
    const analyzed = conversations ? await analyzePendingConversations(pool, conn, pageToken) : 0;
    const tagged = conversations ? (await applyAutoTags(pool, conn, pageToken)).tagged : 0;
    await pool.query('UPDATE pancake_connections SET last_quick_sync_at = $2 WHERE organization_id = $1', [organizationId, startedAt]);
    // Aunque no haya mensajes nuevos: el asesor puede haber movido prospectos en el CRM
    await syncCrm(pool, conn);
    return { conversations, analyzed, tagged };
  } finally {
    runningOrgs.delete(organizationId);
  }
}

let quickRunning = false;
/** Revisión rápida de todas las empresas con el etiquetado automático activado (cron cada minuto). */
async function quickSyncAllOrganizations(pool) {
  if (quickRunning) return;
  quickRunning = true;
  try {
    const q = await pool.query(
      `SELECT pc.organization_id FROM pancake_connections pc
       JOIN organizations o ON o.id = pc.organization_id
       WHERE o.deleted_at IS NULL AND ((pc.stage_autotag->>'enabled')::boolean IS TRUE OR (pc.crm_config->>'enabled')::boolean IS TRUE)`,
    );
    for (const row of q.rows) {
      try {
        const r = await quickSyncOrganization(pool, row.organization_id);
        if (r.tagged) console.log(`[pancake-quick] org ${row.organization_id}: ${r.tagged} chats etiquetados`);
      } catch (e) {
        console.error(`[pancake-quick] org ${row.organization_id}:`, e.message);
      }
    }
  } finally {
    quickRunning = false;
  }
}

async function syncAllOrganizations(pool) {
  const q = await pool.query(
    `SELECT pc.organization_id FROM pancake_connections pc
     JOIN organizations o ON o.id = pc.organization_id
     WHERE o.deleted_at IS NULL`,
  );
  for (const row of q.rows) {
    try {
      const r = await syncOrganization(pool, row.organization_id);
      if (!r.skipped) {
        console.log(`[pancake-sync] org ${row.organization_id}: ${r.conversations} conversaciones, ${r.orders} pedidos`);
      }
    } catch (e) {
      console.error(`[pancake-sync] org ${row.organization_id}:`, e.message);
    }
  }
}

module.exports = {
  POS_STATUS,
  normalizePhone,
  mapConversation,
  mapOrder,
  syncOrganization,
  syncAllOrganizations,
  quickSyncOrganization,
  quickSyncAllOrganizations,
};
