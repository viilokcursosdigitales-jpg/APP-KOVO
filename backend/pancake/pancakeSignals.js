'use strict';

/**
 * Fases automáticas del embudo de WhatsApp, sin etiquetas.
 * Lee los mensajes de cada conversación en Pancake y detecta cuándo:
 *  - offer_at:   la tienda (o el bot) envió un precio u oferta
 *  - link_at:    la tienda envió un link de pago (pasarelas conocidas o configuradas) o los datos de su cuenta bancaria
 *  - capture_at: el cliente mandó una imagen o «ya pagué / comprobante» después del link (o de la oferta)
 *  - cod_at:     se habló de contra entrega y el cliente respondió
 *  - interest_at: el cliente preguntó por un producto, precio o información (palabras de interés)
 *  - data_at:     el cliente envió sus datos de entrega (dirección, barrio, ciudad…)
 * Las señales se acumulan (se queda la fecha más antigua) porque solo se leen los últimos mensajes.
 */

const { decryptShopifyToken } = require('../shopifyTokenCrypto');
const { fetchMessages } = require('./pancakeClient');
const { platformOf } = require('./pancakePlatform');
const { wordStagesOf } = require('./pancakeStageConfig');

const MAX_PER_RUN = Number(process.env.PANCAKE_SIGNALS_PER_RUN || 300);
const LOOKBACK_DAYS = 60;
const CONCURRENCY = 4;

const DEFAULT_RULES = {
  gateways: [
    'mercadopago', 'mpago.la', 'mpago.li', 'wompi', 'bold.co', 'payu', 'stripe', 'paypal', 'epayco', 'addi',
    'sistecredito', 'kushki', 'placetopay', 'conekta', 'openpay', 'clip.mx', 'izipay', 'culqi', 'flow.cl',
    'webpay', 'checkout', 'pke.gg', 'whop.com', 'link de pago', 'linkdepago',
  ],
  bank_words: [
    'cuenta de ahorro', 'cuenta ahorro', 'cta de ahorro', 'cta ahorro', 'cta. ahorro', 'cuenta corriente', 'cta corriente', 'cta. cte',
    'número de cuenta', 'numero de cuenta', 'banco pichincha', 'banco guayaquil', 'produbanco', 'banco del pacífico', 'banco del pacifico',
    'banco bolivariano', 'bancolombia', 'davivienda', 'nequi', 'daviplata', 'clabe', 'cbu', 'cci',
  ],
  offer_words: ['precio', 'promoción', 'promocion', 'oferta', 'descuento', 'envío gratis', 'envio gratis'],
  cod_words: ['contra entrega', 'contraentrega', 'contra-entrega', 'pago contra', 'pagar al recibir', 'pago al recibir', 'pagas al recibir', 'paga al recibir', 'pago en casa'],
  interest_words: [
    'precio', 'cuánto', 'cuanto', 'costo', 'cuesta', 'valor', 'info', 'me interesa', 'quiero', 'quisiera', 'tienen', 'tienes',
    'disponible', 'modelo', 'catálogo', 'catalogo', 'comprar', 'venden', 'cotiza', 'busco',
  ],
  data_words: [
    'dirección', 'direccion', 'barrio', 'ciudad', 'calle', 'carrera', 'cra ', 'avenida', 'av ', 'casa', 'apto', 'apartamento',
    'conjunto', 'edificio', 'sector', 'manzana', 'urbanización', 'urbanizacion', 'provincia', 'cantón', 'canton', 'cédula', 'cedula',
  ],
  capture_words: ['comprobante', 'ya pagu', 'ya transfer', 'transferí', 'ya realicé el pago', 'ya realice el pago', 'pago realizado', 'ya hice el pago', 'captura del pago'],
};
const RULE_KEYS = Object.keys(DEFAULT_RULES);

const PRICE_RE = /(\$\s?\d[\d.,]*|\b\d[\d.,]{2,}\s?(cop|usd|mxn|pesos|soles|d[oó]lares|clp|pen|ars|eur)\b)/i;
const URL_RE = /https?:\/\/[^\s"'<>]+/gi;

/** Limpia las reglas que guarda la empresa: { gateways, offer_words, cod_words, capture_words } (solo las que cambió). */
function sanitizeStageRules(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  for (const k of RULE_KEYS) {
    if (!Array.isArray(input[k])) continue;
    const list = [...new Set(input[k].map((w) => String(w || '').trim().toLowerCase()).filter((w) => w && w.length <= 60))].slice(0, 40);
    out[k] = list;
  }
  return out;
}

function rulesFor(stored) {
  const r = sanitizeStageRules(stored || {});
  const out = {};
  for (const k of RULE_KEYS) out[k] = r[k] && r[k].length ? r[k] : DEFAULT_RULES[k];
  // Los links de pago del propio Pancake (pke.gg) cuentan siempre, aunque la empresa tenga su propia lista
  if (!out.gateways.includes('pke.gg')) out.gateways = [...out.gateways, 'pke.gg'];
  return out;
}

function toIso(v) {
  if (!v) return null;
  const s = String(v);
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

const stripHtml = (s) =>
  String(s || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');

function textOf(m) {
  const parts = [m.original_message, stripHtml(m.message)];
  const urls = [];
  const html = String(m.message || '');
  for (const mm of html.matchAll(/href="([^"]+)"/gi)) urls.push(mm[1]);
  for (const a of Array.isArray(m.attachments) ? m.attachments : []) {
    if (!a) continue;
    if (a.url && a.type !== 'photo' && a.type !== 'image') urls.push(String(a.url));
    if (a.title) parts.push(String(a.title));
    if (a.description) parts.push(String(a.description));
  }
  const text = parts.filter(Boolean).join(' ');
  for (const u of text.match(URL_RE) || []) urls.push(u);
  return { text: text.toLowerCase(), urls: urls.map((u) => u.toLowerCase()) };
}

function hasImage(m) {
  for (const a of Array.isArray(m.attachments) ? m.attachments : []) {
    if (!a) continue;
    const t = String(a.type || '').toLowerCase();
    const mime = String(a.mime_type || a.mimeType || '').toLowerCase();
    const url = String(a.url || '').toLowerCase();
    if (t === 'photo' || t === 'image' || mime.startsWith('image/') || /\.(jpe?g|png|webp|heic)(\?|$)/.test(url)) return true;
    if (t === 'document' && (mime === 'application/pdf' || /\.pdf(\?|$)/.test(url))) return true; // comprobante en PDF
  }
  return false;
}

const anyWord = (text, words) => words.some((w) => text.includes(w));
const countWords = (text, words) => words.filter((w) => text.includes(w)).length;
/** Datos de entrega: 2 o más palabras de dirección, o 1 en un mensaje largo con números (dirección o teléfono). */
const looksLikeData = (text, words) => {
  const n = countWords(text, words);
  return n >= 2 || (n >= 1 && text.length >= 30 && /\d/.test(text));
};
/** Datos de una cuenta para transferir: nombre de banco o tipo de cuenta junto a un número de 6 cifras o más. */
const looksLikeBankAccount = (text, words) => /\d{6,}/.test(text) && words.some((w) => new RegExp(`(^|[^a-záéíóúñ])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(text));
const SIGNALS_VERSION = '3';

/**
 * Analiza una lista de mensajes de una conversación.
 * @returns {{ offer_at?: string, link_at?: string, capture_at?: string, cod_at?: string, customer_msgs: number, page_msgs: number }}
 */
function analyzeMessages(messages, { pageId, customerId, rules, after, wordStages = [] }) {
  const msgs = (messages || [])
    .map((m) => ({ m, at: toIso(m.inserted_at || m.created_at) }))
    .filter((x) => x.at && (!after || x.at > after))
    .sort((a, b) => a.at.localeCompare(b.at));
  const sig = { customer_msgs: 0, page_msgs: 0 };
  if (msgs.length) sig.first_msg_at = msgs[0].at; // primer mensaje leído (tras «Limpiar chat», el primero después)
  let codMention = null;
  for (const { m, at } of msgs) {
    const fromId = m.from && m.from.id != null ? String(m.from.id) : '';
    const isCustomer = customerId ? fromId === customerId : fromId !== String(pageId) && !m.is_page && !m.from_page;
    const { text, urls } = textOf(m);
    if (isCustomer) sig.customer_msgs += 1;
    else sig.page_msgs += 1;

    if (anyWord(text, rules.cod_words) && !codMention) codMention = at;

    // Etapas propias del negocio: palabras que escribe la tienda, el cliente o cualquiera de los dos
    for (const s of wordStages) {
      if ((sig.x || {})[s.key] || (s.by === 'cliente' && !isCustomer) || (s.by === 'tienda' && isCustomer)) continue;
      if (anyWord(text, s.words)) sig.x = { ...sig.x, [s.key]: at };
    }

    if (!isCustomer) {
      if (!sig.offer_at && (PRICE_RE.test(text) || anyWord(text, rules.offer_words))) sig.offer_at = at;
      const linkHit = urls.some((u) => rules.gateways.some((g) => u.includes(g))) || anyWord(text, rules.gateways.filter((g) => g.includes(' ')));
      if (!sig.link_at && (linkHit || looksLikeBankAccount(text, rules.bank_words))) sig.link_at = at;
    } else {
      const after = sig.link_at || sig.offer_at;
      const paidWords = anyWord(text, rules.capture_words);
      if (!sig.capture_at && ((after && at >= after && (hasImage(m) || paidWords)) || (!after && paidWords))) sig.capture_at = at;
      if (!sig.cod_at && codMention && at >= codMention) sig.cod_at = at;
      if (!sig.interest_at && anyWord(text, rules.interest_words)) sig.interest_at = at;
      if (!sig.data_at && looksLikeData(text, rules.data_words)) sig.data_at = at;
    }
  }
  return sig;
}

const SIGNAL_KEYS = ['offer_at', 'link_at', 'capture_at', 'cod_at', 'first_msg_at', 'interest_at', 'data_at'];
function mergeSignals(prev, next) {
  const out = { ...(prev || {}) };
  for (const k of SIGNAL_KEYS) {
    const a = out[k];
    const b = next[k];
    if (b && (!a || b < a)) out[k] = b;
  }
  for (const [k, b] of Object.entries(next.x || {})) {
    if (!(out.x || {})[k] || b < out.x[k]) out.x = { ...out.x, [k]: b };
  }
  out.customer_msgs = Math.max(Number(out.customer_msgs) || 0, next.customer_msgs || 0);
  out.page_msgs = Math.max(Number(out.page_msgs) || 0, next.page_msgs || 0);
  return out;
}

async function tokensFor(pool, conn, mainToken) {
  const map = new Map([[String(conn.page_id), mainToken]]);
  const q = await pool.query('SELECT page_id, page_access_token_enc FROM pancake_pages WHERE organization_id = $1', [conn.organization_id]);
  for (const p of q.rows) {
    try {
      map.set(String(p.page_id), decryptShopifyToken(p.page_access_token_enc));
    } catch {
      /* token ilegible: esa red se salta */
    }
  }
  return map;
}

async function analyzeOne(pool, orgId, row, token, rules, wordStages) {
  const after = row.reset_at ? new Date(row.reset_at).toISOString() : null;
  const ctx = { pageId: row.page_id, customerId: row.from_id, rules, after, wordStages };
  let messages = await fetchMessages({ pageId: row.page_id, conversationId: row.conversation_id, token });
  // Conversación larga sin oferta detectada en los últimos mensajes: una página más hacia atrás
  if (messages.length && (row.message_count || 0) > messages.length && !(row.stage_signals || {}).offer_at) {
    const first = analyzeMessages(messages, ctx);
    if (!first.offer_at && !first.link_at) {
      const older = await fetchMessages({ pageId: row.page_id, conversationId: row.conversation_id, token, currentCount: messages.length });
      messages = older.concat(messages);
    }
  }
  const sig = mergeSignals(row.stage_signals, analyzeMessages(messages, ctx));
  sig.v = SIGNALS_VERSION;
  await pool.query(
    `UPDATE pancake_conversations SET stage_signals = $3::jsonb, signals_conv_updated = $4,
            first_at = CASE WHEN reset_at IS NOT NULL AND first_at IS NULL THEN $5::timestamptz ELSE first_at END
      WHERE organization_id = $1 AND conversation_id = $2`,
    [orgId, row.conversation_id, JSON.stringify(sig), row.updated_at || new Date().toISOString(), (after && sig.first_msg_at) || null],
  );
}

/**
 * Analiza las conversaciones de WhatsApp de los últimos LOOKBACK_DAYS días que son nuevas o tuvieron actividad
 * desde el último análisis. Va por tandas (MAX_PER_RUN por sincronización) para no saturar la API.
 * @returns {Promise<number>} conversaciones analizadas
 */
async function analyzePendingConversations(pool, conn, mainToken, { limit = MAX_PER_RUN } = {}) {
  const orgId = conn.organization_id;
  const rules = rulesFor(conn.stage_rules);
  const wordStages = wordStagesOf(conn.stage_config);
  const tokens = await tokensFor(pool, conn, mainToken);
  const q = await pool.query(
    `SELECT conversation_id, page_id, from_id, updated_at, stage_signals, message_count, reset_at
       FROM pancake_conversations
      WHERE organization_id = $1 AND updated_at >= now() - ($2 || ' days')::interval
        AND (page_id ILIKE 'waba\\_%' OR page_id ILIKE 'wa\\_%')
        AND (signals_conv_updated IS NULL OR updated_at > signals_conv_updated
             OR COALESCE(stage_signals->>'v', '') <> '${SIGNALS_VERSION}')
      ORDER BY updated_at DESC NULLS LAST
      LIMIT $3`,
    [orgId, String(LOOKBACK_DAYS), limit],
  );
  const rows = q.rows.filter((r) => platformOf(r.page_id) === 'whatsapp' && tokens.has(String(r.page_id)));
  let done = 0;
  let failures = 0;
  let idx = 0;
  const worker = async () => {
    while (idx < rows.length) {
      const row = rows[idx++];
      try {
        await analyzeOne(pool, orgId, row, tokens.get(String(row.page_id)), rules, wordStages);
        done += 1;
      } catch (e) {
        failures += 1;
        if (failures === 1) console.error(`[pancake-signals] org ${orgId} conv ${row.conversation_id}:`, e.message);
        if (failures >= 15) idx = rows.length; // la API está fallando: se reintenta en la próxima sincronización
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, rows.length) }, worker));
  return done;
}

module.exports = {
  DEFAULT_RULES,
  sanitizeStageRules,
  rulesFor,
  analyzeMessages,
  mergeSignals,
  analyzePendingConversations,
  tokensFor,
};
