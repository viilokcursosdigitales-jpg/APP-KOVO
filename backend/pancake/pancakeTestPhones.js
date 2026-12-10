'use strict';

/**
 * Números de prueba del bot. Cuentan en las métricas como cualquier cliente, y con «Limpiar chat» vuelven a empezar
 * como cliente nuevo:
 *  - Pancake: se le quitan las etiquetas de etapa (las del etiquetado automático y las de «contar por etiqueta").
 *  - KOVO: la conversación queda sin primer mensaje (first_at NULL, reset_at = ahora) y sin etapas; el análisis solo
 *    lee los mensajes posteriores y pone first_at con el primero de ellos.
 *  - Sus pedidos anteriores del POS se marcan test_excluded y salen de todas las métricas.
 * Los mensajes no se borran (la API de Pancake no lo permite) ni la memoria de Botcake.
 */

const { normalizePhone } = require('./pancakeSync');
const { fetchPageTags, setConversationTag } = require('./pancakeClient');
const { platformOf } = require('./pancakePlatform');
const { tokensFor } = require('./pancakeSignals');

const MAX_PHONES = 10;

/**
 * Número de prueba a dígitos con indicativo. Si viene con «+» (p. ej. +57 300…), se respeta tal cual; si no, se usa el
 * indicativo de la empresa y se quita el 0 inicial del formato local (Ecuador 099… → 593 99…).
 */
function testPhoneDigits(raw, countryCode) {
  const s = String(raw || '').trim();
  const digits = s.replace(/\D/g, '');
  if (!digits) return null;
  if (s.startsWith('+') || s.startsWith('00')) return normalizePhone(s.startsWith('00') ? digits : digits, '');
  const local = digits.replace(/^0+/, '');
  return normalizePhone(local.length >= 11 ? local : `${String(countryCode || '57').replace(/\D/g, '')}${local}`, '');
}
const norm = (s) => String(s || '').trim().toUpperCase();

/** Lista guardada: [{ phone, label, reset_at }]. Conserva reset_at de los que ya existían. */
function sanitizeTestPhones(input, prev, countryCode) {
  const before = new Map((Array.isArray(prev) ? prev : []).map((p) => [p.phone, p]));
  const out = [];
  for (const raw of Array.isArray(input) ? input : []) {
    const phone = testPhoneDigits(raw && typeof raw === 'object' ? raw.phone : raw, countryCode);
    if (!phone || out.some((p) => p.phone === phone)) continue;
    const label = String((raw && raw.label) || (before.get(phone) || {}).label || '').trim().slice(0, 40);
    out.push({ phone, label, reset_at: (before.get(phone) || {}).reset_at || null });
    if (out.length >= MAX_PHONES) break;
  }
  return out;
}

/** Nombres de las etiquetas de etapa configuradas (etiquetado automático + contar por etiqueta). */
function stageTagNames(conn) {
  const names = new Set();
  for (const t of Object.values((conn.stage_autotag && conn.stage_autotag.tags) || {})) if (t) names.add(norm(t));
  for (const list of Object.values(conn.stage_tags || {})) for (const t of Array.isArray(list) ? list : []) if (t) names.add(norm(t));
  return names;
}

/**
 * «Limpiar chat» de un número de prueba.
 * @returns {Promise<{ phone: string, conversations: number, tagsRemoved: number, ordersExcluded: number, errors: string[] }>}
 */
async function resetTestPhone(pool, conn, mainToken, rawPhone) {
  const orgId = conn.organization_id;
  const phone = testPhoneDigits(rawPhone, conn.default_country_code);
  if (!phone) throw Object.assign(new Error('Número no válido'), { status: 400 });
  const now = new Date().toISOString();

  const convQ = await pool.query(
    `SELECT conversation_id, page_id, tags FROM pancake_conversations
      WHERE organization_id = $1 AND (phone = $2 OR alt_phones ? $2)`,
    [orgId, phone],
  );

  const names = stageTagNames(conn);
  const tokens = await tokensFor(pool, conn, mainToken);
  const pageTags = new Map();
  const errors = [];
  let tagsRemoved = 0;

  for (const c of convQ.rows) {
    const pageId = String(c.page_id);
    let current = (Array.isArray(c.tags) ? c.tags : []).filter(Boolean);
    const token = tokens.get(pageId);
    if (names.size && token && platformOf(pageId) === 'whatsapp') {
      if (!pageTags.has(pageId)) {
        try {
          pageTags.set(pageId, await fetchPageTags({ pageId, token }));
        } catch (e) {
          pageTags.set(pageId, []);
          errors.push(`No se pudieron leer las etiquetas de la página: ${e.message}`);
        }
      }
      for (const t of pageTags.get(pageId)) {
        if (!names.has(norm(t.text))) continue;
        if (!current.some((x) => String(x.id) === String(t.id) || norm(x.text) === norm(t.text))) continue;
        try {
          await setConversationTag({ pageId, conversationId: c.conversation_id, token, tagId: t.id, action: 'remove' });
          current = current.filter((x) => String(x.id) !== String(t.id) && norm(x.text) !== norm(t.text));
          tagsRemoved += 1;
        } catch (e) {
          errors.push(`No se pudo quitar «${t.text}»: ${e.message}`);
        }
      }
    }
    await pool.query(
      `UPDATE pancake_conversations
          SET reset_at = $3, first_at = NULL, stage_signals = '{}'::jsonb, signals_conv_updated = NULL,
              autotag_stage = NULL, autotag_rank = NULL, autotag_pos = NULL, crm_state = NULL, tags = $4::jsonb
        WHERE organization_id = $1 AND conversation_id = $2`,
      [orgId, c.conversation_id, now, JSON.stringify(current)],
    );
  }

  const ordQ = await pool.query(
    `UPDATE pancake_orders SET test_excluded = true
      WHERE organization_id = $1 AND (phone = $2 OR conversation_id = ANY($4::text[])) AND created_at <= $3 AND NOT test_excluded`,
    [orgId, phone, now, convQ.rows.map((c) => c.conversation_id)],
  );

  // Guarda la fecha de limpieza en la lista (y añade el número si no estaba)
  const list = sanitizeTestPhones(conn.test_phones, conn.test_phones, conn.default_country_code);
  const entry = list.find((p) => p.phone === phone);
  if (entry) entry.reset_at = now;
  else if (list.length < MAX_PHONES) list.push({ phone, label: '', reset_at: now });
  await pool.query('UPDATE pancake_connections SET test_phones = $2::jsonb WHERE organization_id = $1', [orgId, JSON.stringify(list)]);

  return { phone, conversations: convQ.rows.length, tagsRemoved, ordersExcluded: ordQ.rowCount || 0, errors };
}

module.exports = { MAX_PHONES, testPhoneDigits, sanitizeTestPhones, resetTestPhone };
