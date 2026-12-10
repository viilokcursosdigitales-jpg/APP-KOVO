'use strict';

/**
 * Embudos de venta: un tablero por recorrido completo del cliente, no por canal.
 *
 *  - Meta Ads → Sitio web: impresiones, clics, visitas, carrito y pago iniciado (píxel de Meta)
 *    + compras reales de Shopify que llegaron desde anuncios (utm de Facebook/Instagram o fbclid)
 *    + estado del pedido en Kovo (confirmada, despachada, entregada = pagado).
 *  - Meta Ads → WhatsApp (u otra red de mensajes): impresiones y clics de las campañas de mensajes
 *    + conversaciones de anuncio en Pancake → con datos → pedidos ligados → confirmados → entregados.
 *  - Orgánicos: conversaciones sin anuncio por red (Pancake) y compras de la web sin anuncio (Shopify).
 *
 * Las campañas de Meta se reparten solas entre "web" y "mensajes" según lo que miden
 * (conversaciones iniciadas o visitas/compras del píxel) y el objetivo; el usuario puede corregirlo.
 */

const { platformOf, PLATFORM_LABELS } = require('../pancake/pancakePlatform');
const { normalizeActId, fetchInsightsRowsForTimeRange, FUNNEL_ACTION_GROUPS } = require('../metaMarketingApi');

const DAY_MS = 86400000;
const ATTRIBUTION_DAYS = Number(process.env.PANCAKE_ATTRIBUTION_DAYS || 30);
const CACHE_TTL_MS = 5 * 60 * 1000;
const cache = new Map();

const MESSAGING_ACTIONS = [
  'onsite_conversion.messaging_conversation_started_7d',
  'onsite_conversion.total_messaging_connection',
];
const WEB_OBJECTIVES = new Set(['OUTCOME_SALES', 'CONVERSIONS', 'OUTCOME_TRAFFIC', 'LINK_CLICKS', 'PRODUCT_CATALOG_SALES']);
const MESSAGE_OBJECTIVES = new Set(['MESSAGES', 'OUTCOME_ENGAGEMENT']);

const ESTADO_CONFIRMADA = new Set(['confirmado', 'despachado', 'pagado', 'devolucion']);
const ESTADO_DESPACHADA = new Set(['despachado', 'pagado', 'devolucion']);
const ESTADO_ENTREGADA = new Set(['pagado']);

const CHANNEL_TITLES = {
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  facebook: 'Messenger',
  tiktok: 'TikTok',
  other: 'Otros chats',
};

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/* ---------- fechas en la zona horaria del negocio ---------- */

function ymdInTz(date, tz) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  return p; // YYYY-MM-DD
}

function dowHourInTz(date, tz) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  const wd = (parts.find((p) => p.type === 'weekday') || {}).value;
  const hour = Number((parts.find((p) => p.type === 'hour') || {}).value) % 24;
  const dow = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }[wd];
  return { dow: dow == null ? 0 : dow, hour: Number.isFinite(hour) ? hour : 0 };
}

/** Desfase (ms) de la zona respecto a UTC en un instante. */
function tzOffsetMs(tz, at) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const g = (t) => Number((parts.find((p) => p.type === t) || {}).value);
  const asUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'), g('second'));
  return asUtc - at.getTime();
}

/** Inicio del día YYYY-MM-DD en la zona, como instante UTC. */
function startOfDayInTz(ymd, tz) {
  const guess = new Date(`${ymd}T00:00:00Z`);
  return new Date(guess.getTime() - tzOffsetMs(tz, guess));
}

function addDaysYmd(ymd, delta) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

/**
 * Periodo actual = los últimos `days` días contando hoy; periodo anterior = los `days` días previos.
 * Con `custom` ({ since, until, prevSince, prevUntil }, YYYY-MM-DD) se usa ese rango y esa comparación.
 */
function buildPeriods(days, tz, now = new Date(), custom = null) {
  const today = ymdInTz(now, tz);
  if (custom) {
    const until = custom.until > today ? today : custom.until;
    const dates = [];
    for (let d = custom.since; d <= until; d = addDaysYmd(d, 1)) dates.push(d);
    const endOf = (ymd) => new Date(startOfDayInTz(addDaysYmd(ymd, 1), tz).getTime() - 1);
    return {
      days: dates.length,
      tz,
      today,
      cur: { since: custom.since, until, start: startOfDayInTz(custom.since, tz), end: until === today ? now : endOf(until) },
      prev: {
        since: custom.prevSince,
        until: custom.prevUntil,
        start: startOfDayInTz(custom.prevSince, tz),
        end: startOfDayInTz(addDaysYmd(custom.prevUntil, 1), tz),
      },
      dates,
    };
  }
  const curSince = addDaysYmd(today, -(days - 1));
  const prevSince = addDaysYmd(curSince, -days);
  const prevUntil = addDaysYmd(curSince, -1);
  const dates = [];
  for (let i = 0; i < days; i += 1) dates.push(addDaysYmd(curSince, i));
  return {
    days,
    tz,
    today,
    cur: { since: curSince, until: today, start: startOfDayInTz(curSince, tz), end: now },
    prev: { since: prevSince, until: prevUntil, start: startOfDayInTz(prevSince, tz), end: startOfDayInTz(curSince, tz) },
    dates,
  };
}

function periodOf(date, periods) {
  if (!date) return null;
  const t = new Date(date).getTime();
  if (!Number.isFinite(t)) return null;
  if (t >= periods.cur.start.getTime() && t <= periods.cur.end.getTime()) return 'cur';
  if (t >= periods.prev.start.getTime() && t < periods.prev.end.getTime()) return 'prev';
  return null;
}

/* ---------- estructura común de un embudo ---------- */

/**
 * @param {object} def { id, kind, channel, title, source, stages:[{key,label}], leadIndex, orderIndex, heatLabel }
 */
function newFunnel(def, periods) {
  const n = def.stages.length;
  const dayIndex = new Map(periods.dates.map((d, i) => [d, i]));
  return {
    ...def,
    cur: new Array(n).fill(null),
    prev: new Array(n).fill(null),
    spend: { cur: 0, prev: 0 },
    revenue: { cur: 0, prev: 0 },
    orderValue: { cur: 0, prev: 0 },
    post: { pedidos: 0, sinConfirmar: 0, porDespachar: 0, cancelados: 0, devueltos: 0, enCamino: 0, entregados: 0, clientes: 0, recompras: 0 },
    customers: new Set(),
    dailyMap: dayIndex,
    daily: periods.dates.map((date) => ({ date, spend: 0, revenue: 0, values: new Array(n).fill(null) })),
    heat: Array.from({ length: 7 }, () => new Array(24).fill(0)),
    campaigns: [],
    notes: [],
    hasData: false,
  };
}

function bump(f, stageIdx, which, dayYmd, amount = 1) {
  if (stageIdx == null || stageIdx < 0) return;
  const arr = which === 'cur' ? f.cur : f.prev;
  arr[stageIdx] = (arr[stageIdx] || 0) + amount;
  if (amount) f.hasData = true;
  if (which === 'cur' && dayYmd != null) {
    const di = f.dailyMap.get(dayYmd);
    if (di != null) {
      const v = f.daily[di].values;
      v[stageIdx] = (v[stageIdx] || 0) + amount;
    }
  }
}

/** Marca como 0 (no "sin dato") las etapas que sí se miden en este embudo. */
function zeroMeasured(f, idxs) {
  for (const i of idxs) {
    if (f.cur[i] == null) f.cur[i] = 0;
    if (f.prev[i] == null) f.prev[i] = 0;
    for (const d of f.daily) if (d.values[i] == null) d.values[i] = 0;
  }
}

function finishFunnel(f) {
  const stages = f.stages.map((s, i) => ({ key: s.key, label: s.label, value: f.cur[i], prev: f.prev[i] }));
  // Mayor fuga: entre etapas medidas, sin contar impresiones→clics (caída natural enorme)
  let leak = null;
  for (let i = 1; i < stages.length; i += 1) {
    const a = stages[i - 1];
    const b = stages[i];
    if (a.key === 'impresiones' || a.key === 'clics') continue;
    if (!a.value || a.value <= 0 || b.value == null || b.value > a.value) continue;
    const lost = 1 - b.value / a.value;
    if (!leak || lost * 100 > leak.lostRate) {
      leak = { fromIndex: i - 1, toIndex: i, fromLabel: a.label, toLabel: b.label, lostRate: Math.round(lost * 1000) / 10, lost: a.value - b.value };
    }
  }
  return {
    id: f.id,
    kind: f.kind,
    channel: f.channel,
    title: f.title,
    source: f.source,
    leadIndex: f.leadIndex,
    orderIndex: f.orderIndex,
    stages,
    leak,
    spend: f.spend,
    revenue: f.revenue,
    orderValue: f.orderValue,
    post: f.post,
    daily: f.daily,
    heat: f.heat,
    heatLabel: f.heatLabel,
    campaigns: f.campaigns,
    campaignStageCount: f.campaignStageCount || 0,
    notes: f.notes,
    hasData: f.hasData,
  };
}

/* ---------- Meta ---------- */

function sumActions(actions, types) {
  if (!Array.isArray(actions)) return 0;
  const set = new Set(types);
  let n = 0;
  for (const a of actions) if (a && set.has(a.action_type)) n += num(a.value);
  return n;
}

/** Un mismo evento puede venir con varios nombres (purchase, omni_purchase…): nos quedamos con el mayor. */
function maxAction(actions, types) {
  if (!Array.isArray(actions)) return 0;
  let best = 0;
  for (const t of types) best = Math.max(best, sumActions(actions, [t]));
  return best;
}

function metaRowMetrics(row) {
  const actions = row.actions;
  return {
    spend: num(row.spend),
    impressions: num(row.impressions),
    clicks: Math.max(num(row.inline_link_clicks), maxAction(actions, FUNNEL_ACTION_GROUPS.linkEngagement)),
    landing: maxAction(actions, FUNNEL_ACTION_GROUPS.landing),
    addToCart: maxAction(actions, FUNNEL_ACTION_GROUPS.addToCart),
    checkout: maxAction(actions, FUNNEL_ACTION_GROUPS.checkout),
    purchase: maxAction(actions, FUNNEL_ACTION_GROUPS.purchase),
    messages: maxAction(actions, MESSAGING_ACTIONS),
  };
}

function addMetrics(a, b) {
  for (const k of Object.keys(b)) a[k] = (a[k] || 0) + b[k];
  return a;
}

function classifyCampaign(c) {
  const m = c.total;
  const web = m.landing + m.purchase + m.addToCart;
  if (m.messages > 0 && m.messages >= m.landing) return 'mensajes';
  if (web > 0) return 'web';
  if (MESSAGE_OBJECTIVES.has(c.objective)) return 'mensajes';
  if (WEB_OBJECTIVES.has(c.objective)) return 'web';
  return 'otro';
}

/**
 * Lee de Meta las campañas (día a día, periodo actual y anterior) y el mapa anuncio → campaña.
 * @param {{ actIds: string[], accessToken: string }} meta
 */
async function loadMeta(meta, periods) {
  const campaigns = new Map();
  const adToCampaign = new Map();
  const errors = [];
  for (const raw of meta.actIds) {
    const actId = normalizeActId(raw);
    const daily = await fetchInsightsRowsForTimeRange(actId, meta.accessToken, {
      level: 'campaign',
      fields: 'campaign_id,campaign_name,objective,spend,impressions,clicks,inline_link_clicks,actions,date_start',
      since: periods.prev.since,
      until: periods.cur.until,
      timeIncrement: 1,
    });
    if (!daily.ok) errors.push({ adAccountId: actId, error: daily.error });
    for (const row of daily.rows) {
      const id = String(row.campaign_id || '');
      const date = String(row.date_start || '');
      if (!id || !date) continue;
      if (!campaigns.has(id)) {
        campaigns.set(id, { id, name: row.campaign_name || id, objective: String(row.objective || ''), adAccountId: actId, days: new Map(), cur: {}, prev: {}, total: {} });
      }
      const c = campaigns.get(id);
      const m = metaRowMetrics(row);
      c.days.set(date, addMetrics(c.days.get(date) || {}, m));
      addMetrics(c.total, m);
      if (date >= periods.cur.since && date <= periods.cur.until) addMetrics(c.cur, m);
      else if (date >= periods.prev.since && date <= periods.prev.until) addMetrics(c.prev, m);
    }
    const ads = await fetchInsightsRowsForTimeRange(actId, meta.accessToken, {
      level: 'ad',
      fields: 'ad_id,campaign_id',
      since: periods.prev.since,
      until: periods.cur.until,
    });
    if (!ads.ok) errors.push({ adAccountId: actId, error: ads.error });
    for (const row of ads.rows) if (row.ad_id && row.campaign_id) adToCampaign.set(String(row.ad_id), String(row.campaign_id));
  }
  const empty = { spend: 0, impressions: 0, clicks: 0, landing: 0, addToCart: 0, checkout: 0, purchase: 0, messages: 0 };
  for (const c of campaigns.values()) {
    c.cur = { ...empty, ...c.cur };
    c.prev = { ...empty, ...c.prev };
    c.total = { ...empty, ...c.total };
  }
  return { campaigns, adToCampaign, errors };
}

/* ---------- Pancake ---------- */

function makeLinker(convs) {
  const byConvId = new Map();
  const byPhone = new Map();
  for (const c of convs) {
    byConvId.set(c.conversation_id, c);
    const phones = [c.phone, ...(Array.isArray(c.alt_phones) ? c.alt_phones : [])].filter(Boolean);
    for (const p of phones) {
      const prev = byPhone.get(p);
      if (!prev || new Date(c.first_at) > new Date(prev.first_at)) byPhone.set(p, c);
    }
  }
  return (o) => {
    let c = o.conversation_id ? byConvId.get(o.conversation_id) : null;
    if (!c && o.phone) c = byPhone.get(o.phone) || null;
    if (c && o.created_at && c.first_at && new Date(c.first_at) > new Date(o.created_at)) c = null;
    return c;
  };
}

async function loadPancake(pool, organizationId, periods) {
  const cq = await pool.query('SELECT organization_id, last_sync_at FROM pancake_connections WHERE organization_id = $1', [organizationId]);
  if (!cq.rows[0]) return { connected: false };
  const attribStart = new Date(periods.prev.start.getTime() - ATTRIBUTION_DAYS * DAY_MS).toISOString();
  const [convQ, ordQ] = await Promise.all([
    pool.query(
      `SELECT conversation_id, page_id, phone, alt_phones, ad_id, has_phone, first_at
         FROM pancake_conversations
        WHERE organization_id = $1 AND first_at >= $2 AND first_at <= $3`,
      [organizationId, attribStart, periods.cur.end.toISOString()],
    ),
    pool.query(
      `SELECT order_id, phone, conversation_id, ad_id, total_price, currency,
              confirmed_at, shipped_at, delivered_at, returned_at, canceled_at, created_at
         FROM pancake_orders
        WHERE organization_id = $1 AND created_at >= $2 AND created_at <= $3 AND NOT test_excluded
          AND (status IS NULL OR status <> 7)`,
      [organizationId, periods.prev.start.toISOString(), periods.cur.end.toISOString()],
    ),
  ]);
  return { connected: true, lastSyncAt: cq.rows[0].last_sync_at, convs: convQ.rows, orders: ordQ.rows };
}

/* ---------- Shopify ---------- */

const AD_SOURCES = /^(fb|facebook|ig|instagram|meta|an|audience_network|messenger)$/i;

function isMetaAdOrder(o) {
  const utm = o.utm || {};
  const src = String(utm.utm_source || '').trim();
  if (src && AD_SOURCES.test(src)) return true;
  const med = String(utm.utm_medium || '').toLowerCase();
  if (/paid|cpc|ads?$/.test(med) && /face|insta|meta|fb|ig/i.test(`${src} ${utm.utm_campaign || ''}`)) return true;
  return /[?&]fbclid=/.test(String(o.landingSite || ''));
}

/* ---------- construcción ---------- */

const MSG_AD_STAGES = [
  { key: 'impresiones', label: 'Impresiones' },
  { key: 'clics', label: 'Clics' },
  { key: 'conversaciones', label: 'Conversaciones' },
  { key: 'con_datos', label: 'Con datos del cliente' },
  { key: 'pedidos', label: 'Pedidos' },
  { key: 'confirmados', label: 'Confirmados' },
  { key: 'despachados', label: 'Despachados' },
  { key: 'entregados', label: 'Entregados' },
];
const MSG_ORG_STAGES = MSG_AD_STAGES.slice(2);
const WEB_AD_STAGES = [
  { key: 'impresiones', label: 'Impresiones' },
  { key: 'clics', label: 'Clics' },
  { key: 'visitas', label: 'Visitas a la página' },
  { key: 'carrito', label: 'Agregar al carrito' },
  { key: 'pago_iniciado', label: 'Pago iniciado' },
  { key: 'compras', label: 'Compras' },
  { key: 'confirmadas', label: 'Confirmadas' },
  { key: 'despachadas', label: 'Despachadas' },
  { key: 'entregadas', label: 'Entregadas' },
];
const WEB_ORG_STAGES = WEB_AD_STAGES.slice(5);

/* ---------- Estado de cada pedido: Kovo / Pancake + Dropi ---------- */

const phoneKey = (p) => {
  const d = String(p || '').replace(/\D/g, '');
  return d.length >= 7 ? d.slice(-10) : '';
};

function normDropiStatus(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/_/g, ' ')
    .trim();
}

/** Estado de Dropi → banderas del embudo. */
function dropiFlags(status) {
  const st = normDropiStatus(status);
  const del = st === 'ENTREGADO';
  const ret = /DEVOLUCI/.test(st);
  const canc = /CANCELAD|RECHAZAD|ANULAD/.test(st);
  const ship = del || ret || /GUIA|TRANSPORTADORA|TRANSITO|REPARTO|NOVEDAD|DESPACH|BODEGA|OFICINA|REEXPEDI|RECOGID|EN CAMINO/.test(st);
  const conf = ship || (!canc && !/PENDIENTE CONFIRMACION|SIN CONFIRMAR/.test(st));
  return { conf, ship, del, ret, canc };
}

/** Índice de pedidos de Dropi por teléfono, para completar el estado de entrega. */
function makeDropiMatcher(dropiOrders) {
  const byPhone = new Map();
  for (const d of dropiOrders || []) {
    const k = phoneKey(d.customer_phone);
    if (!k) continue;
    if (!byPhone.has(k)) byPhone.set(k, []);
    byPhone.get(k).push({ t: new Date(d.order_created_at).getTime(), status: d.status });
  }
  const used = new Set();
  return (phone, createdAt) => {
    const list = byPhone.get(phoneKey(phone));
    if (!list) return null;
    const t = new Date(createdAt).getTime();
    let best = null;
    for (const d of list) {
      if (used.has(d)) continue;
      const diff = d.t - t;
      // Dropi guarda la hora local sin zona: margen de 1 día antes y 7 después
      if (diff < -DAY_MS || diff > 7 * DAY_MS) continue;
      if (!best || Math.abs(diff) < Math.abs(best.t - t)) best = d;
    }
    if (best) used.add(best);
    return best;
  };
}

function mergeFlags(a, b) {
  if (!b) return a;
  const del = a.del || b.del;
  const ret = !del && (a.ret || b.ret);
  const canc = !del && !ret && (a.canc || b.canc);
  const ship = del || ret || a.ship || b.ship;
  const conf = ship || a.conf || b.conf;
  return { conf, ship, del, ret, canc };
}

function pancakeFlags(o) {
  return {
    conf: !!(o.confirmed_at || o.shipped_at || o.delivered_at),
    ship: !!(o.shipped_at || o.delivered_at || o.returned_at),
    del: !!o.delivered_at,
    ret: !!o.returned_at && !o.delivered_at,
    canc: !!o.canceled_at,
  };
}

function kovoFlags(estado) {
  const st = String(estado || '').toLowerCase();
  return {
    conf: ESTADO_CONFIRMADA.has(st),
    ship: ESTADO_DESPACHADA.has(st),
    del: ESTADO_ENTREGADA.has(st),
    ret: st === 'devolucion',
    canc: st === 'cancelado',
  };
}

/**
 * Marca cada pedido con su cliente (teléfono) y si es una recompra: el mismo teléfono
 * ya tenía un pedido al menos 2 días antes (Shopify, Pancake o Dropi, en el rango cargado).
 * El margen de 2 días evita contar como recompra el mismo pedido copiado en dos fuentes.
 */
function markRepeatBuyers(shopifyOrders, pancakeOrders, dropiOrders) {
  const first = new Map();
  const seen = (phone, at) => {
    const k = phoneKey(phone);
    const t = new Date(at).getTime();
    if (!k || !Number.isFinite(t)) return;
    const f = first.get(k);
    if (f == null || t < f) first.set(k, t);
  };
  for (const o of shopifyOrders) seen(o.phone, o.createdAt);
  for (const o of pancakeOrders) seen(o.phone, o.created_at);
  for (const d of dropiOrders || []) seen(d.customer_phone, d.order_created_at);
  const mark = (o, phone, at) => {
    const k = phoneKey(phone);
    o._customer = k || null;
    const f = k ? first.get(k) : null;
    o._repeat = f != null && new Date(at).getTime() - f >= 2 * DAY_MS;
  };
  for (const o of shopifyOrders) mark(o, o.phone, o.createdAt);
  for (const o of pancakeOrders) mark(o, o.phone, o.created_at);
}

/** Suma un pedido (con banderas ya resueltas en o._flags) a partir de la etapa `pedidos` (idx). */
function addOrder(f, o, which, idx, tz, { createdAt, total }) {
  const fl = o._flags;
  const day = ymdInTz(new Date(createdAt), tz);
  bump(f, idx, which, day);
  if (fl.conf) bump(f, idx + 1, which, day);
  if (fl.ship) bump(f, idx + 2, which, day);
  if (fl.del) bump(f, idx + 3, which, day);
  f.orderValue[which] += num(total);
  if (fl.del) f.revenue[which] += num(total);
  if (which === 'cur' && fl.del) {
    // Ventas (entregadas) por día, para el gráfico del tablero de marketing
    const di = f.dailyMap.get(day);
    if (di != null) f.daily[di].revenue += num(total);
  }
  if (which === 'cur') {
    const p = f.post;
    p.pedidos += 1;
    // Ciclo de venta: clientes distintos y pedidos de clientes que ya habían comprado antes
    const ck = o._customer;
    if (ck && !f.customers.has(ck)) {
      f.customers.add(ck);
      p.clientes += 1;
    } else if (!ck) p.clientes += 1;
    if (o._repeat) p.recompras += 1;
    if (fl.del) p.entregados += 1;
    else if (fl.ret) p.devueltos += 1;
    else if (fl.canc) p.cancelados += 1;
    else if (fl.ship) p.enCamino += 1;
    else if (fl.conf) p.porDespachar += 1;
    else p.sinConfirmar += 1;
    if (f.heatFromOrders) {
      const { dow, hour } = dowHourInTz(new Date(createdAt), tz);
      f.heat[dow][hour] += 1;
    }
  }
}

const addPancakeOrder = (f, o, which, idx, tz) => addOrder(f, o, which, idx, tz, { createdAt: o.created_at, total: o.total_price });
const addShopifyOrder = (f, o, which, idx, tz) => addOrder(f, o, which, idx, tz, { createdAt: o.createdAt, total: o.total });

async function loadDropi(pool, organizationId, periods) {
  try {
    const c = await pool.query('SELECT status FROM dropi_connections WHERE organization_id = $1', [organizationId]);
    if (!c.rows[0]) return { connected: false, orders: [] };
    const q = await pool.query(
      `SELECT customer_phone, status, order_created_at FROM dropi_orders
        WHERE organization_id = $1 AND order_created_at >= $2 AND customer_phone IS NOT NULL`,
      [organizationId, new Date(periods.prev.start.getTime() - 2 * DAY_MS).toISOString()],
    );
    return { connected: true, orders: q.rows };
  } catch (e) {
    if (e && e.code === '42P01') return { connected: false, orders: [] };
    return { connected: true, error: e.message, orders: [] };
  }
}

/** Reparte métricas de Meta (impresiones, clics, gasto…) en un embudo con un factor. */
function addMetaToFunnel(f, campaignsList, metricIdx, periods, share = 1) {
  for (const c of campaignsList) {
    f.spend.cur += c.cur.spend * share;
    f.spend.prev += c.prev.spend * share;
    for (const [metric, idx] of Object.entries(metricIdx)) {
      bump(f, idx, 'cur', null, c.cur[metric] * share);
      bump(f, idx, 'prev', null, c.prev[metric] * share);
    }
    for (const [date, m] of c.days) {
      const di = f.dailyMap.get(date);
      if (di == null) continue;
      const d = f.daily[di];
      d.spend += m.spend * share;
      for (const [metric, idx] of Object.entries(metricIdx)) d.values[idx] = (d.values[idx] || 0) + m[metric] * share;
    }
  }
  for (const idx of Object.values(metricIdx)) {
    f.cur[idx] = f.cur[idx] == null ? null : Math.round(f.cur[idx]);
    f.prev[idx] = f.prev[idx] == null ? null : Math.round(f.prev[idx]);
    for (const d of f.daily) if (d.values[idx] != null) d.values[idx] = Math.round(d.values[idx]);
  }
}

/**
 * @param {object} deps
 * @param {import('pg').Pool} deps.pool
 * @param {number} deps.organizationId
 * @param {number} deps.days 7 | 30 | 90
 * @param {string} deps.timezone
 * @param {{ actIds: string[], accessToken: string, run: Function } | null} deps.meta
 * @param {(minIso: string, maxIso: string) => Promise<{ connected: boolean, ok: boolean, error?: string, currency?: string, orders: object[] }>} deps.loadShopifyOrders
 */
async function buildEmbudos({ pool, organizationId, days, timezone, meta, loadShopifyOrders, custom = null }) {
  const tz = timezone || 'America/Bogota';
  const periods = buildPeriods(days, tz, new Date(), custom);

  const overridesQ = await pool.query(
    'SELECT campaign_id, funnel FROM embudo_campaign_overrides WHERE organization_id = $1',
    [organizationId],
  );
  const overrides = new Map(overridesQ.rows.map((r) => [String(r.campaign_id), r.funnel]));

  const [metaRes, pancake, shopify, dropi] = await Promise.all([
    meta
      ? meta.reason
        ? Promise.resolve({ connected: !!meta.connected, ok: false, error: meta.reason, campaigns: new Map(), adToCampaign: new Map() })
        : meta.run(() => loadMeta(meta, periods)).then(
          (r) => ({ connected: true, ok: r.errors.length === 0, error: r.errors[0] ? r.errors[0].error : null, ...r }),
          (e) => ({ connected: true, ok: false, error: e.message, campaigns: new Map(), adToCampaign: new Map() }),
        )
      : Promise.resolve({ connected: false, ok: false, campaigns: new Map(), adToCampaign: new Map() }),
    loadPancake(pool, organizationId, periods).catch((e) => ({ connected: true, error: e.message, convs: [], orders: [] })),
    loadShopifyOrders(periods.prev.start.toISOString(), periods.cur.end.toISOString()).catch((e) => ({
      connected: true,
      ok: false,
      error: e.message,
      orders: [],
    })),
    loadDropi(pool, organizationId, periods),
  ]);
  const matchDropi = makeDropiMatcher(dropi.orders);
  let dropiMatched = 0;
  const resolveFlags = (o, base, phone, createdAt) => {
    const d = dropi.orders.length ? matchDropi(phone, createdAt) : null;
    if (d) dropiMatched += 1;
    o._flags = mergeFlags(base, d ? dropiFlags(d.status) : null);
  };
  for (const o of (shopify.orders || [])) resolveFlags(o, kovoFlags(o.estado), o.phone, o.createdAt);
  for (const o of (pancake.orders || [])) if (!o._flags) resolveFlags(o, pancakeFlags(o), o.phone, o.created_at);
  markRepeatBuyers(shopify.orders || [], pancake.orders || [], dropi.orders);

  // Clasificación de campañas
  const campaignList = [...metaRes.campaigns.values()];
  for (const c of campaignList) {
    c.auto = classifyCampaign(c);
    c.funnel = overrides.get(c.id) || c.auto;
  }
  const webCampaigns = campaignList.filter((c) => c.funnel === 'web');
  const msgCampaigns = campaignList.filter((c) => c.funnel === 'mensajes');

  const funnels = new Map();
  const getFunnel = (id, def) => {
    if (!funnels.has(id)) funnels.set(id, newFunnel({ id, ...def }, periods));
    return funnels.get(id);
  };

  /* --- Embudos de mensajes (Pancake) --- */
  const msgPlatformsWithAds = new Map(); // platform → conversaciones de anuncio en el periodo actual
  if (pancake.connected && pancake.convs) {
    const linker = makeLinker(pancake.convs);
    for (const c of pancake.convs) {
      const which = periodOf(c.first_at, periods);
      if (!which) continue;
      const platform = platformOf(c.page_id);
      const isAd = !!c.ad_id;
      const f = isAd
        ? getFunnel(`meta-${platform}`, {
            kind: 'ads',
            channel: platform,
            title: `Meta Ads → ${CHANNEL_TITLES[platform]}`,
            source: 'Meta + Pancake + estados del pedido',
            stages: MSG_AD_STAGES,
            leadIndex: 2,
            orderIndex: 4,
            heatLabel: 'Conversaciones por día y hora',
          })
        : getFunnel(`org-${platform}`, {
            kind: 'organic',
            channel: platform,
            title: `${CHANNEL_TITLES[platform]} orgánico`,
            source: 'Pancake + estados del pedido',
            stages: MSG_ORG_STAGES,
            leadIndex: 0,
            orderIndex: 2,
            heatLabel: 'Conversaciones por día y hora',
          });
      const base = isAd ? 2 : 0;
      const day = ymdInTz(new Date(c.first_at), tz);
      bump(f, base, which, day);
      if (c.has_phone) bump(f, base + 1, which, day);
      if (which === 'cur') {
        const { dow, hour } = dowHourInTz(new Date(c.first_at), tz);
        f.heat[dow][hour] += 1;
        if (isAd) msgPlatformsWithAds.set(platform, (msgPlatformsWithAds.get(platform) || 0) + 1);
      }
    }
    for (const o of pancake.orders) {
      const which = periodOf(o.created_at, periods);
      if (!which) continue;
      const c = linker(o);
      if (!c) continue; // pedidos sin chat (p. ej. de la web): no entran en embudos de mensajes
      const platform = platformOf(c.page_id);
      const f = funnels.get(c.ad_id ? `meta-${platform}` : `org-${platform}`);
      if (!f) continue;
      addPancakeOrder(f, o, which, c.ad_id ? 4 : 2, tz);
      o._conv = c;
    }
    for (const f of funnels.values()) zeroMeasured(f, f.kind === 'ads' ? [2, 3, 4, 5, 6, 7] : [0, 1, 2, 3, 4, 5]);
  }

  // Campañas de mensajes: impresiones/clics/gasto repartidos entre redes según conversaciones de anuncio
  if (msgCampaigns.length) {
    let totalAdConvs = [...msgPlatformsWithAds.values()].reduce((a, b) => a + b, 0);
    if (!totalAdConvs) {
      msgPlatformsWithAds.set('whatsapp', 1);
      totalAdConvs = 1;
    }
    for (const [platform, n] of msgPlatformsWithAds) {
      const f = getFunnel(`meta-${platform}`, {
        kind: 'ads',
        channel: platform,
        title: `Meta Ads → ${CHANNEL_TITLES[platform]}`,
        source: pancake.connected ? 'Meta + Pancake + estados del pedido' : 'Meta',
        stages: MSG_AD_STAGES,
        leadIndex: 2,
        orderIndex: 4,
        heatLabel: 'Conversaciones por día y hora',
      });
      const share = n / totalAdConvs;
      addMetaToFunnel(f, msgCampaigns, { impressions: 0, clicks: 1 }, periods, share);
      if (!pancake.connected) {
        // Sin Pancake: las conversaciones las cuenta Meta y lo de después no se puede medir
        addMetaToFunnel(f, msgCampaigns, { messages: 2 }, periods, share);
        f.notes.push('Conecta Pancake para ver qué pasa después de la conversación (pedidos, confirmados, entregados).');
      }
      if (msgPlatformsWithAds.size > 1) f.notes.push(`El gasto de las campañas de mensajes se reparte entre redes según sus conversaciones (${Math.round(share * 100)} % aquí).`);
      f.hasData = true;

      // Tabla de campañas: conversaciones y pedidos por campaña vía anuncio → campaña
      const rows = new Map(msgCampaigns.map((c) => [c.id, { id: c.id, name: c.name, funnel: c.funnel, auto: c.auto, spend: c.cur.spend * share, values: [Math.round(c.cur.impressions * share), Math.round(c.cur.clicks * share), 0, 0, 0, 0, 0, 0] }]));
      if (pancake.connected) {
        for (const c of pancake.convs) {
          if (!c.ad_id || platformOf(c.page_id) !== platform || periodOf(c.first_at, periods) !== 'cur') continue;
          const r = rows.get(metaRes.adToCampaign.get(String(c.ad_id)));
          if (!r) continue;
          r.values[2] += 1;
          if (c.has_phone) r.values[3] += 1;
        }
        for (const o of pancake.orders) {
          const c = o._conv;
          if (!c || !c.ad_id || platformOf(c.page_id) !== platform || periodOf(o.created_at, periods) !== 'cur') continue;
          const r = rows.get(metaRes.adToCampaign.get(String(c.ad_id)));
          if (!r) continue;
          r.values[4] += 1;
          if (o._flags.conf) r.values[5] += 1;
          if (o._flags.ship) r.values[6] += 1;
          if (o._flags.del) r.values[7] += 1;
        }
      } else {
        for (const c of msgCampaigns) rows.get(c.id).values[2] = Math.round(c.cur.messages * share);
      }
      f.campaigns = [...rows.values()].filter((r) => r.spend > 0 || r.values[2] > 0);
      f.campaignStageCount = pancake.connected ? 8 : 3;
    }
  }

  /* --- Embudos de la web (Meta + Shopify) --- */
  const shopOrders = (shopify.orders || []).filter((o) => String(o.estado || '').toLowerCase() !== 'prueba');
  const adOrders = shopOrders.filter(isMetaAdOrder);
  const orgOrders = shopOrders.filter((o) => !isMetaAdOrder(o));

  if (webCampaigns.length || adOrders.length) {
    const f = getFunnel('meta-web', {
      kind: 'ads',
      channel: 'web',
      title: 'Meta Ads → Sitio web',
      source: shopify.connected ? 'Meta (píxel) + Shopify + estados del pedido' : 'Meta (píxel)',
      stages: WEB_AD_STAGES,
      leadIndex: 2,
      orderIndex: 5,
      heatLabel: 'Compras por día y hora',
    });
    f.heatFromOrders = true;
    addMetaToFunnel(f, webCampaigns, { impressions: 0, clicks: 1, landing: 2, addToCart: 3, checkout: 4 }, periods);
    if (shopify.connected && shopify.ok !== false) {
      for (const o of adOrders) {
        const which = periodOf(o.createdAt, periods);
        if (which) addShopifyOrder(f, o, which, 5, tz);
      }
      zeroMeasured(f, [5, 6, 7, 8]);
      f.notes.push('Compras = pedidos de Shopify que llegaron desde un anuncio de Meta (utm de Facebook/Instagram o fbclid).');
    } else {
      addMetaToFunnel(f, webCampaigns, { purchase: 5 }, periods);
      f.notes.push('Compras según el píxel de Meta. Conecta Shopify para ver confirmadas y entregadas.');
    }
    f.hasData = true;

    // Tabla de campañas: compras de Shopify ligadas por utm_campaign (id o nombre); si ninguna liga, píxel
    const rows = new Map(webCampaigns.map((c) => [c.id, { id: c.id, name: c.name, funnel: c.funnel, auto: c.auto, spend: c.cur.spend, values: [c.cur.impressions, c.cur.clicks, c.cur.landing, c.cur.addToCart, c.cur.checkout, 0, 0, 0, 0] }]));
    const byName = new Map(webCampaigns.map((c) => [String(c.name).trim().toLowerCase(), c.id]));
    let matched = 0;
    for (const o of adOrders) {
      if (periodOf(o.createdAt, periods) !== 'cur') continue;
      const key = String((o.utm && o.utm.utm_campaign) || '').trim();
      const r = rows.get(key) || rows.get(byName.get(key.toLowerCase()));
      if (!r) continue;
      matched += 1;
      r.values[5] += 1;
      if (o._flags.conf) r.values[6] += 1;
      if (o._flags.ship) r.values[7] += 1;
      if (o._flags.del) r.values[8] += 1;
    }
    if (!matched) {
      for (const c of webCampaigns) rows.get(c.id).values[5] = Math.round(c.cur.purchase);
      f.campaignStageCount = 6;
      f.campaignNote = 'Compras por campaña según el píxel (los pedidos de Shopify no traen el nombre o id de la campaña en utm_campaign).';
      f.notes.push(f.campaignNote);
    } else {
      f.campaignStageCount = 9;
    }
    f.campaigns = [...rows.values()].filter((r) => r.spend > 0 || r.values[5] > 0);
  }

  if (shopify.connected && orgOrders.length) {
    const f = getFunnel('org-web', {
      kind: 'organic',
      channel: 'web',
      title: 'Sitio web orgánico',
      source: 'Shopify + estados del pedido',
      stages: WEB_ORG_STAGES,
      leadIndex: null,
      orderIndex: 0,
      heatLabel: 'Compras por día y hora',
    });
    f.heatFromOrders = true;
    for (const o of orgOrders) {
      const which = periodOf(o.createdAt, periods);
      if (which) addShopifyOrder(f, o, which, 0, tz);
    }
    zeroMeasured(f, [0, 1, 2, 3]);
    f.notes.push('Compras de la web sin rastro de anuncio de Meta (incluye tráfico directo, Google y otras redes).');
  }

  const order = ['meta-web', 'meta-whatsapp', 'meta-instagram', 'meta-facebook', 'meta-tiktok', 'meta-other', 'org-web', 'org-whatsapp', 'org-instagram', 'org-facebook', 'org-tiktok', 'org-other'];
  const list = [...funnels.values()]
    .filter((f) => f.hasData)
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
    .map(finishFunnel);

  const otherCampaigns = campaignList.filter((c) => c.funnel === 'otro' || c.funnel === 'ninguno');

  return {
    range: { days: periods.days, since: periods.cur.since, until: periods.cur.until, prevSince: periods.prev.since, prevUntil: periods.prev.until, timezone: tz },
    currency: shopify.currency || (pancake.orders && pancake.orders[0] && pancake.orders[0].currency) || null,
    sources: {
      meta: { connected: metaRes.connected, ok: metaRes.ok, error: metaRes.error || null, campaigns: campaignList.length },
      pancake: { connected: !!pancake.connected, error: pancake.error || null, lastSyncAt: pancake.lastSyncAt || null },
      shopify: { connected: !!shopify.connected, ok: shopify.ok !== false, error: shopify.error || null },
      dropi: { connected: !!dropi.connected, error: dropi.error || null, matched: dropiMatched },
    },
    funnels: list,
    unassignedCampaigns: otherCampaigns.map((c) => ({ id: c.id, name: c.name, funnel: c.funnel, auto: c.auto, spend: c.cur.spend })),
    generatedAt: new Date().toISOString(),
  };
}

async function buildEmbudosCached(args, { refresh = false } = {}) {
  const c = args.custom;
  const key = `${args.organizationId}|${c ? `${c.since}_${c.until}_${c.prevSince}_${c.prevUntil}` : args.days}`;
  const hit = cache.get(key);
  if (!refresh && hit && hit.expiresAt > Date.now()) return hit.value;
  const value = await buildEmbudos(args);
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
  return value;
}

function clearEmbudosCache(organizationId) {
  for (const k of cache.keys()) if (k.startsWith(`${organizationId}|`)) cache.delete(k);
}

module.exports = { makeLinker, buildEmbudos, buildEmbudosCached, clearEmbudosCache, isMetaAdOrder, classifyCampaign, buildPeriods, PLATFORM_LABELS };
