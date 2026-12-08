'use strict';

/**
 * Embudo de marketing con datos de Pancake:
 *   anuncios (gasto, impresiones, clics) → conversaciones → pedidos → confirmados → despachados → entregados
 * y un embudo solo WhatsApp desde anuncios (conversación de anuncio → pedido ligado → entregado).
 * Un pedido se liga a una conversación por conversation_id o por teléfono (principal o alternativo),
 * siempre que la conversación empezara antes del pedido (ventana ATTRIBUTION_DAYS).
 */

const { decryptShopifyToken } = require('../shopifyTokenCrypto');
const { fetchAdStats } = require('./pancakeClient');
const { platformOf, PLATFORM_LABELS } = require('./pancakePlatform');

const ATTRIBUTION_DAYS = Number(process.env.PANCAKE_ATTRIBUTION_DAYS || 30);
const AD_STATS_TTL_MS = 10 * 60 * 1000;
const adStatsCache = new Map();

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

async function loadAdStats(conn, sinceSec, untilSec) {
  const key = `${conn.organization_id}|${sinceSec}|${untilSec}`;
  const hit = adStatsCache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.value;
  let value;
  try {
    const rows = await fetchAdStats({
      pageId: conn.page_id,
      token: decryptShopifyToken(conn.page_access_token_enc),
      since: sinceSec,
      until: untilSec,
    });
    value = { ok: true, rows };
  } catch (e) {
    value = { ok: false, error: e.message, rows: [] };
  }
  // Un fallo puntual de Pancake no se guarda 10 min: se reintenta a los 30 s
  adStatsCache.set(key, { value, expiresAt: Date.now() + (value.ok ? AD_STATS_TTL_MS : 30_000) });
  return value;
}

function orderStageCounts(orders) {
  const c = { pedidos: orders.length, confirmados: 0, despachados: 0, entregados: 0, devueltos: 0, cancelados: 0 };
  let valorPedidos = 0;
  let valorEntregado = 0;
  for (const o of orders) {
    valorPedidos += num(o.total_price);
    if (o.confirmed_at) c.confirmados += 1;
    if (o.shipped_at) c.despachados += 1;
    if (o.delivered_at) {
      c.entregados += 1;
      valorEntregado += num(o.total_price);
    }
    if (o.returned_at) c.devueltos += 1;
    if (o.canceled_at) c.cancelados += 1;
  }
  return { ...c, valorPedidos, valorEntregado };
}

/** Etapas de anuncio (impresiones, clics) tienen caídas naturales enormes: no cuentan como fuga. */
const LEAK_IGNORED = new Set(['impresiones', 'clics']);

function biggestLeak(stages) {
  let worst = null;
  for (let i = 1; i < stages.length; i += 1) {
    const prev = stages[i - 1];
    const cur = stages[i];
    if (LEAK_IGNORED.has(prev.key) || LEAK_IGNORED.has(cur.key)) continue;
    // Si la etapa siguiente es mayor (p. ej. pedidos de la web sin chat) no es comparable
    if (!prev.value || prev.value <= 0 || cur.value == null || cur.value > prev.value) continue;
    const lost = 1 - cur.value / prev.value;
    if (!worst || lost > worst.lostRate) {
      worst = { from: prev.key, to: cur.key, fromLabel: prev.label, toLabel: cur.label, lostRate: Math.round(lost * 1000) / 10 };
    }
  }
  return worst;
}

/**
 * @param {import('pg').Pool} pool
 * @param {number} organizationId
 * @param {{ since: Date, until: Date }} range
 */
async function buildFunnel(pool, organizationId, { since, until }) {
  const cq = await pool.query('SELECT * FROM pancake_connections WHERE organization_id = $1', [organizationId]);
  const conn = cq.rows[0];
  if (!conn) return { connected: false };

  const sinceIso = since.toISOString();
  const untilIso = until.toISOString();
  const attribStart = new Date(since.getTime() - ATTRIBUTION_DAYS * 86400000).toISOString();

  const [convQ, ordQ, adConvQ, ads, pagesQ] = await Promise.all([
    pool.query(
      `SELECT conversation_id, page_id, phone, alt_phones, ad_id, has_phone, first_at, tags
         FROM pancake_conversations
        WHERE organization_id = $1 AND first_at >= $2 AND first_at < $3`,
      [organizationId, attribStart, untilIso],
    ),
    pool.query(
      `SELECT order_id, phone, source_name, conversation_id, ad_id, utm_campaign, utm_content, status, status_name,
              total_price, currency, confirmed_at, shipped_at, delivered_at, returned_at, canceled_at, created_at
         FROM pancake_orders
        WHERE organization_id = $1 AND created_at >= $2 AND created_at < $3 AND NOT test_excluded`,
      [organizationId, sinceIso, untilIso],
    ),
    pool.query(
      `SELECT ad_id, COUNT(*)::int AS n FROM pancake_conversations
        WHERE organization_id = $1 AND first_at >= $2 AND first_at < $3 AND ad_id IS NOT NULL
        GROUP BY ad_id`,
      [organizationId, sinceIso, untilIso],
    ),
    loadAdStats(conn, Math.floor(since.getTime() / 1000), Math.floor(until.getTime() / 1000)),
    pool.query('SELECT page_id FROM pancake_pages WHERE organization_id = $1', [organizationId]),
  ]);

  const allConvs = convQ.rows;
  const convsInRange = allConvs.filter((c) => c.first_at && new Date(c.first_at) >= since);
  const orders = ordQ.rows;

  // Índices para ligar pedido → conversación
  const byConvId = new Map();
  const byPhone = new Map();
  for (const c of allConvs) {
    byConvId.set(c.conversation_id, c);
    const phones = [c.phone, ...(Array.isArray(c.alt_phones) ? c.alt_phones : [])].filter(Boolean);
    for (const p of phones) {
      const prev = byPhone.get(p);
      // si hay varias, nos quedamos con la más reciente
      if (!prev || new Date(c.first_at) > new Date(prev.first_at)) byPhone.set(p, c);
    }
  }
  const linkOrder = (o) => {
    let c = o.conversation_id ? byConvId.get(o.conversation_id) : null;
    if (!c && o.phone) c = byPhone.get(o.phone) || null;
    if (c && o.created_at && c.first_at && new Date(c.first_at) > new Date(o.created_at)) c = null;
    return c;
  };

  const linked = orders.map((o) => ({ o, c: linkOrder(o) }));

  // Totales de anuncios (Pancake statistics/ads)
  const adRows = ads.rows || [];
  const adTotals = adRows.reduce(
    (t, a) => {
      t.spend += num(a.spend);
      t.impressions += num(a.impressions);
      t.reach += num(a.reach);
      t.clicks += num(a.clicks);
      t.messagingStarted += num(a.messaging_conversation_started_7d);
      return t;
    },
    { spend: 0, impressions: 0, reach: 0, clicks: 0, messagingStarted: 0 },
  );
  const currency = (adRows[0] && adRows[0].currency) || (orders[0] && orders[0].currency) || null;

  // Embudo global
  const oc = orderStageCounts(orders);
  const globalStages = [
    { key: 'impresiones', label: 'Impresiones', value: ads.ok ? adTotals.impressions : null },
    { key: 'clics', label: 'Clics en anuncios', value: ads.ok ? adTotals.clicks : null },
    { key: 'conversaciones', label: 'Conversaciones nuevas', value: convsInRange.length },
    { key: 'pedidos', label: 'Pedidos', value: oc.pedidos },
    { key: 'confirmados', label: 'Confirmados', value: oc.confirmados },
    { key: 'despachados', label: 'Despachados', value: oc.despachados },
    { key: 'entregados', label: 'Entregados', value: oc.entregados },
  ];

  // Embudo WhatsApp desde anuncios
  const adConvs = convsInRange.filter((c) => c.ad_id);
  const adConvIds = new Set(adConvs.map((c) => c.conversation_id));
  const adLinkedOrders = linked.filter((x) => x.c && x.c.ad_id).map((x) => x.o);
  const ac = orderStageCounts(adLinkedOrders);
  const whatsappStages = [
    { key: 'conversaciones_anuncio', label: 'Conversaciones desde anuncio', value: adConvs.length },
    { key: 'pedidos', label: 'Pedidos', value: ac.pedidos },
    { key: 'confirmados', label: 'Confirmados', value: ac.confirmados },
    { key: 'despachados', label: 'Despachados', value: ac.despachados },
    { key: 'entregados', label: 'Entregados', value: ac.entregados },
  ];

  // Por anuncio
  const convByAd = new Map(adConvQ.rows.map((r) => [String(r.ad_id), r.n]));
  const ordersByAd = new Map();
  for (const { o, c } of linked) {
    const adId = (c && c.ad_id) || o.ad_id;
    if (!adId) continue;
    const k = String(adId);
    if (!ordersByAd.has(k)) ordersByAd.set(k, []);
    ordersByAd.get(k).push(o);
  }
  const adIds = new Set([...adRows.map((a) => String(a.ad_id)), ...convByAd.keys(), ...ordersByAd.keys()]);
  const byAd = [...adIds].map((id) => {
    const a = adRows.find((r) => String(r.ad_id) === id) || {};
    const s = orderStageCounts(ordersByAd.get(id) || []);
    const spend = num(a.spend);
    return {
      ad_id: id,
      name: a.name || null,
      status: a.ad_status || a.status || null,
      spend,
      impressions: num(a.impressions),
      clicks: num(a.clicks),
      ctr: a.ctr != null ? Math.round(num(a.ctr) * 100) / 100 : null,
      conversations: convByAd.get(id) || 0,
      pedidos: s.pedidos,
      confirmados: s.confirmados,
      entregados: s.entregados,
      devueltos: s.devueltos,
      valorEntregado: s.valorEntregado,
      costoPorConversacion: (convByAd.get(id) || 0) > 0 ? spend / convByAd.get(id) : null,
      costoPorEntregado: s.entregados > 0 ? spend / s.entregados : null,
    };
  });
  byAd.sort((x, y) => y.spend - x.spend || y.conversations - x.conversations);

  // Por campaña UTM (pedidos de la web)
  const utmMap = new Map();
  for (const o of orders) {
    const k = o.utm_campaign || '(sin campaña)';
    if (!utmMap.has(k)) utmMap.set(k, []);
    utmMap.get(k).push(o);
  }
  const byCampaign = [...utmMap.entries()]
    .map(([campaign, list]) => ({ campaign, ...orderStageCounts(list) }))
    .sort((a, b) => b.pedidos - a.pedidos);

  // Por canal
  const srcMap = new Map();
  for (const o of orders) {
    const k = o.source_name || 'Otro';
    if (!srcMap.has(k)) srcMap.set(k, []);
    srcMap.get(k).push(o);
  }
  const bySource = [...srcMap.entries()].map(([source, list]) => ({ source, ...orderStageCounts(list) }));

  // Por red social (WhatsApp, Facebook, Instagram, TikTok): conversación → pedido → entregado
  const channelOrder = ['whatsapp', 'facebook', 'instagram', 'tiktok', 'other'];
  const chan = new Map();
  const chanRow = (platform) => {
    if (!chan.has(platform)) chan.set(platform, { conversations: 0, fromAds: 0, orders: [] });
    return chan.get(platform);
  };
  for (const id of [conn.page_id, ...pagesQ.rows.map((r) => r.page_id)]) chanRow(platformOf(id));
  for (const c of convsInRange) {
    const r = chanRow(platformOf(c.page_id));
    r.conversations += 1;
    if (c.ad_id) r.fromAds += 1;
  }
  for (const { o, c } of linked) if (c) chanRow(platformOf(c.page_id)).orders.push(o);
  const byChannel = [...chan.entries()]
    .sort((a, b) => channelOrder.indexOf(a[0]) - channelOrder.indexOf(b[0]))
    .map(([platform, r]) => {
      const s = orderStageCounts(r.orders);
      return {
        platform,
        label: PLATFORM_LABELS[platform],
        conversations: r.conversations,
        fromAds: r.fromAds,
        pedidos: s.pedidos,
        confirmados: s.confirmados,
        entregados: s.entregados,
        valorEntregado: s.valorEntregado,
        tasaPedido: pct(s.pedidos, r.conversations),
      };
    });

  const ordersWithUtm = orders.filter((o) => o.utm_campaign).length;

  return {
    connected: true,
    range: { since: sinceIso, until: untilIso },
    currency,
    lastSyncAt: conn.last_sync_at,
    adsStatsOk: ads.ok,
    adsStatsError: ads.ok ? null : ads.error,
    kpis: {
      gasto: ads.ok ? adTotals.spend : null,
      conversaciones: convsInRange.length,
      conversacionesAnuncio: adConvIds.size,
      pedidos: oc.pedidos,
      entregados: oc.entregados,
      devueltos: oc.devueltos,
      cancelados: oc.cancelados,
      valorPedidos: oc.valorPedidos,
      valorEntregado: oc.valorEntregado,
      tasaEntrega: pct(oc.entregados, oc.despachados),
      tasaConfirmacion: pct(oc.confirmados, oc.pedidos),
      costoPorConversacion: ads.ok && convsInRange.length ? adTotals.spend / convsInRange.length : null,
      costoPorPedido: ads.ok && oc.pedidos ? adTotals.spend / oc.pedidos : null,
      costoPorEntregado: ads.ok && oc.entregados ? adTotals.spend / oc.entregados : null,
      roasEntregado: ads.ok && adTotals.spend ? Math.round((oc.valorEntregado / adTotals.spend) * 100) / 100 : null,
      pedidosConUtmPct: pct(ordersWithUtm, oc.pedidos),
      pedidosLigadosAChatPct: pct(linked.filter((x) => x.c).length, oc.pedidos),
    },
    funnel: { stages: globalStages, leak: biggestLeak(globalStages) },
    whatsappFunnel: { stages: whatsappStages, leak: biggestLeak(whatsappStages) },
    byAd,
    byCampaign,
    bySource,
    byChannel,
    attributionDays: ATTRIBUTION_DAYS,
  };
}

module.exports = { buildFunnel };
