'use strict';

const express = require('express');
const { encryptShopifyToken, decryptShopifyToken } = require('../shopifyTokenCrypto');
const { fetchConversationsPage, fetchPosShops, fetchPosOrdersPage } = require('../pancake/pancakeClient');
const { syncOrganization } = require('../pancake/pancakeSync');
const { buildFunnel } = require('../pancake/pancakeFunnel');
const { buildStages, sanitizeStageTags } = require('../pancake/pancakeStages');
const { stageConfigOf, wordStagesOf } = require('../pancake/pancakeStageConfig');
const { sanitizeStageRules } = require('../pancake/pancakeSignals');
const { sanitizeAutoTag, listWhatsappTags } = require('../pancake/pancakeAutoTag');
const { sanitizeCrmConfig, fetchLeadStatuses, syncCrm } = require('../pancake/pancakeCrm');
const { sanitizeTestPhones, resetTestPhone } = require('../pancake/pancakeTestPhones');
const { platformOf, PLATFORM_LABELS } = require('../pancake/pancakePlatform');

const DAY_MS = 86400000;
/** Redes sociales extra por empresa, además de la principal. */
const MAX_EXTRA_PAGES = 8;
const PAGE_ID_RE = /^([a-z]+_)?\w+$/i;

function maskTail(value) {
  const s = String(value || '');
  return s ? `…${s.slice(-4)}` : null;
}

function channelToJson(row, isMain, conversations) {
  const platform = platformOf(row.page_id);
  return {
    page_id: row.page_id,
    platform,
    platform_label: PLATFORM_LABELS[platform],
    name: row.name || null,
    main: isMain,
    status: row.status,
    last_error: row.last_error,
    last_sync_at: isMain ? row.last_conversations_sync_at || row.last_sync_at : row.last_conversations_sync_at,
    conversations: conversations || 0,
  };
}

function connectionToJson(row, counts, channels) {
  if (!row) return { connected: false };
  return {
    channels: channels || [],
    connected: true,
    page_id: row.page_id,
    page_token_hint: '••••',
    pos_shop_id: row.pos_shop_id,
    pos_connected: Boolean(row.pos_api_key_enc),
    default_country_code: row.default_country_code,
    status: row.status,
    last_error: row.last_error,
    last_sync_at: row.last_sync_at,
    created_at: row.created_at,
    counts: counts || null,
  };
}

/**
 * Rango de fechas desde query: ?days=30 o ?since=YYYY-MM-DD&until=YYYY-MM-DD (until inclusivo).
 * &tz=300 = Date#getTimezoneOffset() del navegador (minutos), para que los días sean los del usuario.
 */
function parseRange(query) {
  const now = new Date();
  if (query.since) {
    const tz = Number(query.tz);
    const offsetMs = Number.isFinite(tz) && Math.abs(tz) <= 14 * 60 ? tz * 60000 : 0;
    const since = new Date(new Date(`${query.since}T00:00:00Z`).getTime() + offsetMs);
    const until = query.until ? new Date(new Date(`${query.until}T00:00:00Z`).getTime() + DAY_MS + offsetMs) : now;
    if (!Number.isNaN(since.getTime()) && !Number.isNaN(until.getTime()) && since < until) {
      return { since, until: until > now ? now : until };
    }
  }
  const days = Math.min(Math.max(Number(query.days) || 30, 1), 365);
  return { since: new Date(now.getTime() - days * DAY_MS), until: now };
}

/**
 * @param {{ pool: import('pg').Pool, verifyToken: Function, scopeToOrganization: Function, requireRole: Function }} deps
 */
module.exports = function createPancakeRouter({ pool, verifyToken, scopeToOrganization, requireRole }) {
  const router = express.Router();
  router.use(verifyToken, scopeToOrganization);

  router.get('/connection', async (req, res) => {
    try {
      const q = await pool.query('SELECT * FROM pancake_connections WHERE organization_id = $1', [req.organizationId]);
      if (!q.rows[0]) return res.json({ connected: false });
      const c = await pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM pancake_conversations WHERE organization_id = $1) AS conversations,
           (SELECT COUNT(*)::int FROM pancake_orders WHERE organization_id = $1) AS orders`,
        [req.organizationId],
      );
      const pages = await pool.query('SELECT * FROM pancake_pages WHERE organization_id = $1 ORDER BY created_at', [req.organizationId]);
      const perPage = await pool.query(
        'SELECT page_id, COUNT(*)::int AS n FROM pancake_conversations WHERE organization_id = $1 GROUP BY page_id',
        [req.organizationId],
      );
      const convByPage = new Map(perPage.rows.map((r) => [String(r.page_id), r.n]));
      const main = q.rows[0];
      const channels = [
        channelToJson(main, true, convByPage.get(String(main.page_id))),
        ...pages.rows.map((p) => channelToJson(p, false, convByPage.get(String(p.page_id)))),
      ];
      res.json(connectionToJson(main, c.rows[0], channels));
    } catch (e) {
      console.error('[pancake] GET connection', e);
      res.status(500).json({ error: 'No se pudo leer la conexión con Pancake' });
    }
  });

  /**
   * Guarda (o reemplaza) la conexión. Antes de guardar, prueba las credenciales contra Pancake.
   * Body: { page_id, page_access_token, pos_api_key?, pos_shop_id?, default_country_code? }
   * Si page_access_token / pos_api_key vienen vacíos y ya hay conexión, se conservan los guardados.
   */
  router.post('/connection', requireRole('owner', 'admin'), async (req, res) => {
    try {
      const body = req.body || {};
      const pageId = String(body.page_id || '').trim();
      let pageToken = String(body.page_access_token || '').trim();
      let posApiKey = String(body.pos_api_key || '').trim();
      let posShopId = String(body.pos_shop_id || '').trim();
      const cc = String(body.default_country_code || '57').replace(/\D/g, '').slice(0, 4) || '57';

      if (!pageId) return res.status(400).json({ error: 'Falta el ID de la página de Pancake (ej. waba_123…).' });
      if (!/^([a-z]+_)?\w+$/i.test(pageId) || pageId.includes('@')) {
        return res.status(400).json({ error: 'El ID de la página no es válido: debe ser como waba_123… (no un correo).' });
      }

      const prevQ = await pool.query('SELECT * FROM pancake_connections WHERE organization_id = $1', [req.organizationId]);
      const prev = prevQ.rows[0];
      if (!pageToken && prev && prev.page_id === pageId) pageToken = decryptShopifyToken(prev.page_access_token_enc);
      if (!posApiKey && prev && prev.pos_api_key_enc) posApiKey = decryptShopifyToken(prev.pos_api_key_enc);
      if (!pageToken) return res.status(400).json({ error: 'Falta el token de la página (Configuración → Herramientas en Pancake).' });

      // 1) Probar chat
      let sampleConversations = 0;
      try {
        const rows = await fetchConversationsPage({ pageId, token: pageToken });
        sampleConversations = rows.length;
      } catch (e) {
        return res.status(400).json({ error: `El token de la página no funciona: ${e.message}` });
      }

      // 2) Probar POS (opcional)
      let shopName = null;
      if (posApiKey) {
        try {
          const shops = await fetchPosShops({ apiKey: posApiKey });
          if (!shops.length) return res.status(400).json({ error: 'La clave de POS no tiene tiendas asociadas.' });
          const shop = posShopId ? shops.find((s) => String(s.id) === posShopId) : shops[0];
          if (!shop) return res.status(400).json({ error: `La clave de POS no tiene acceso a la tienda ${posShopId}.` });
          posShopId = String(shop.id);
          shopName = shop.name || null;
          await fetchPosOrdersPage({ shopId: posShopId, apiKey: posApiKey, pageSize: 1 });
        } catch (e) {
          return res.status(400).json({ error: `La clave de Pancake POS no funciona: ${e.message}` });
        }
      } else {
        posShopId = '';
      }

      let pageTokenEnc;
      let posKeyEnc = null;
      try {
        pageTokenEnc = encryptShopifyToken(pageToken);
        if (posApiKey) posKeyEnc = encryptShopifyToken(posApiKey);
      } catch (e) {
        console.error('[pancake] cifrado', e.message);
        return res.status(500).json({ error: 'El servidor no tiene configurada la clave de cifrado (SHOPIFY_TOKEN_ENCRYPTION_KEY).' });
      }

      const changedPage = prev && prev.page_id !== pageId;
      await pool.query(
        `INSERT INTO pancake_connections
           (organization_id, page_id, page_access_token_enc, pos_shop_id, pos_api_key_enc, default_country_code,
            status, last_error, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,'connected',NULL,now(),now())
         ON CONFLICT (organization_id) DO UPDATE SET
           page_id = EXCLUDED.page_id, page_access_token_enc = EXCLUDED.page_access_token_enc,
           pos_shop_id = EXCLUDED.pos_shop_id, pos_api_key_enc = EXCLUDED.pos_api_key_enc,
           default_country_code = EXCLUDED.default_country_code, status = 'connected', last_error = NULL,
           last_conversations_sync_at = CASE WHEN $7 THEN NULL ELSE pancake_connections.last_conversations_sync_at END,
           last_orders_sync_at = CASE WHEN $7 THEN NULL ELSE pancake_connections.last_orders_sync_at END,
           updated_at = now()`,
        [req.organizationId, pageId, pageTokenEnc, posShopId || null, posKeyEnc, cc, Boolean(changedPage)],
      );

      // Si el CRM se había conectado sin Pancake, su clave pasa a esta conexión.
      await pool.query(
        `UPDATE pancake_connections p SET crm_config = a.crm_config, crm_api_key_enc = a.crm_api_key_enc
           FROM auto_conexiones a
          WHERE p.organization_id = $1 AND a.organization_id = $1 AND p.crm_api_key_enc IS NULL AND a.crm_api_key_enc IS NOT NULL`,
        [req.organizationId],
      );

      // Primera carga en segundo plano (puede tardar unos minutos)
      syncOrganization(pool, req.organizationId).catch((e) => console.error('[pancake] sync inicial', e.message));

      res.json({
        ok: true,
        message: 'Conexión guardada. La primera sincronización corre en segundo plano.',
        test: { conversations_sample: sampleConversations, pos_shop_id: posShopId || null, pos_shop_name: shopName, pos_api_key: maskTail(posApiKey) },
      });
    } catch (e) {
      console.error('[pancake] POST connection', e);
      res.status(500).json({ error: 'No se pudo guardar la conexión con Pancake' });
    }
  });

  router.delete('/connection', requireRole('owner', 'admin'), async (req, res) => {
    try {
      const purge = String(req.query.purge || '') === '1';
      await pool.query('DELETE FROM pancake_connections WHERE organization_id = $1', [req.organizationId]);
      await pool.query('DELETE FROM pancake_pages WHERE organization_id = $1', [req.organizationId]);
      if (purge) {
        await pool.query('DELETE FROM pancake_conversations WHERE organization_id = $1', [req.organizationId]);
        await pool.query('DELETE FROM pancake_orders WHERE organization_id = $1', [req.organizationId]);
      }
      res.json({ ok: true });
    } catch (e) {
      console.error('[pancake] DELETE connection', e);
      res.status(500).json({ error: 'No se pudo desconectar Pancake' });
    }
  });

  /**
   * Añade otra red social de la misma empresa (Facebook, Instagram, TikTok u otro WhatsApp).
   * Body: { page_id, page_access_token, name? }. Se prueba el token antes de guardar.
   */
  router.post('/channels', requireRole('owner', 'admin'), async (req, res) => {
    try {
      const body = req.body || {};
      const pageId = String(body.page_id || '').trim();
      const pageToken = String(body.page_access_token || '').trim();
      const name = String(body.name || '').trim().slice(0, 80) || null;

      const mainQ = await pool.query('SELECT page_id FROM pancake_connections WHERE organization_id = $1', [req.organizationId]);
      if (!mainQ.rows[0]) return res.status(409).json({ error: 'Primero conecta tu página principal de Pancake.' });
      if (!pageId) return res.status(400).json({ error: 'Falta el ID de la página de Pancake.' });
      if (!PAGE_ID_RE.test(pageId) || pageId.includes('@')) {
        return res.status(400).json({ error: 'El ID de la página no es válido: cópialo de Pancake (ej. 1234567890, igo_123…, tt_123…).' });
      }
      if (String(mainQ.rows[0].page_id) === pageId) {
        return res.status(400).json({ error: 'Esa página ya es la principal de esta empresa.' });
      }
      if (!pageToken) return res.status(400).json({ error: 'Falta el token de la página (Configuración → Herramientas en Pancake).' });

      const existing = await pool.query('SELECT page_id FROM pancake_pages WHERE organization_id = $1', [req.organizationId]);
      const already = existing.rows.some((r) => String(r.page_id) === pageId);
      if (!already && existing.rows.length >= MAX_EXTRA_PAGES) {
        return res.status(409).json({ error: `Puedes conectar hasta ${MAX_EXTRA_PAGES + 1} redes sociales por empresa.` });
      }

      let sample = 0;
      try {
        const rows = await fetchConversationsPage({ pageId, token: pageToken });
        sample = rows.length;
      } catch (e) {
        return res.status(400).json({ error: `El token de esa página no funciona: ${e.message}` });
      }

      let tokenEnc;
      try {
        tokenEnc = encryptShopifyToken(pageToken);
      } catch (e) {
        console.error('[pancake] cifrado', e.message);
        return res.status(500).json({ error: 'El servidor no tiene configurada la clave de cifrado (SHOPIFY_TOKEN_ENCRYPTION_KEY).' });
      }

      const platform = platformOf(pageId);
      await pool.query(
        `INSERT INTO pancake_pages (organization_id, page_id, page_access_token_enc, platform, name, status, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,'connected',now(),now())
         ON CONFLICT (organization_id, page_id) DO UPDATE SET
           page_access_token_enc = EXCLUDED.page_access_token_enc, platform = EXCLUDED.platform,
           name = COALESCE(EXCLUDED.name, pancake_pages.name), status = 'connected', last_error = NULL, updated_at = now()`,
        [req.organizationId, pageId, tokenEnc, platform, name],
      );

      syncOrganization(pool, req.organizationId).catch((e) => console.error('[pancake] sync red nueva', e.message));

      res.json({
        ok: true,
        message: `${PLATFORM_LABELS[platform]} conectado. Sus conversaciones se cargan en segundo plano.`,
        channel: { page_id: pageId, platform, platform_label: PLATFORM_LABELS[platform], name },
        test: { conversations_sample: sample },
      });
    } catch (e) {
      console.error('[pancake] POST channels', e);
      res.status(500).json({ error: 'No se pudo conectar esa red social' });
    }
  });

  /** Quita una red social extra. ?purge=1 borra también sus conversaciones guardadas. */
  router.delete('/channels/:pageId', requireRole('owner', 'admin'), async (req, res) => {
    try {
      const pageId = String(req.params.pageId || '');
      const r = await pool.query('DELETE FROM pancake_pages WHERE organization_id = $1 AND page_id = $2', [req.organizationId, pageId]);
      if (!r.rowCount) return res.status(404).json({ error: 'Esa red social no está conectada.' });
      if (String(req.query.purge || '') === '1') {
        await pool.query('DELETE FROM pancake_conversations WHERE organization_id = $1 AND page_id = $2', [req.organizationId, pageId]);
      }
      res.json({ ok: true });
    } catch (e) {
      console.error('[pancake] DELETE channel', e);
      res.status(500).json({ error: 'No se pudo quitar esa red social' });
    }
  });

  /** Sincroniza ahora. ?full=1 recarga todo el histórico configurado. */
  router.post('/sync', requireRole('owner', 'admin'), async (req, res) => {
    try {
      const full = String(req.query.full || '') === '1';
      const r = await syncOrganization(pool, req.organizationId, { full });
      if (r.skipped) return res.status(409).json({ error: r.reason });
      res.json({ ok: true, ...r });
    } catch (e) {
      console.error('[pancake] sync', e.message);
      res.status(502).json({ error: `Error sincronizando con Pancake: ${e.message}` });
    }
  });

  router.get('/etapas', async (req, res) => {
    try {
      // Al mirar el embudo se leen antes los cambios del CRM (sin esperar más de 8 s)
      try {
        const q = await pool.query('SELECT * FROM pancake_connections WHERE organization_id = $1', [req.organizationId]);
        const conn = q.rows[0];
        if (conn && conn.crm_config && conn.crm_config.enabled) {
          let timer;
          await Promise.race([syncCrm(pool, conn, { minMs: 10_000 }), new Promise((resolve) => (timer = setTimeout(resolve, 8000)))]);
          clearTimeout(timer);
        }
      } catch (e) {
        console.error('[pancake] crm antes del embudo', e.message);
      }
      const range = parseRange(req.query);
      res.json(await buildStages(pool, req.organizationId, range, { segment: String(req.query.segment || ''), channel: String(req.query.channel || ''), period: String(req.query.period || ''), tag: String(req.query.tag || '').slice(0, 80) }));
    } catch (e) {
      console.error('[pancake] etapas', e);
      res.status(500).json({ error: 'No se pudo calcular el embudo por etapas' });
    }
  });

  /** Etiquetas que existen en las páginas de WhatsApp de Pancake (para el etiquetado automático). */
  router.get('/etapas/etiquetas', async (req, res) => {
    try {
      const q = await pool.query('SELECT * FROM pancake_connections WHERE organization_id = $1', [req.organizationId]);
      const conn = q.rows[0];
      if (!conn) return res.status(404).json({ error: 'Primero conecta Pancake.' });
      res.json({ tags: await listWhatsappTags(pool, conn, decryptShopifyToken(conn.page_access_token_enc)) });
    } catch (e) {
      console.error('[pancake] etiquetas', e.message);
      res.status(502).json({ error: 'No se pudieron leer las etiquetas de Pancake' });
    }
  });

  /** «Limpiar chat» de un número de prueba: vuelve a empezar como cliente nuevo y sale de las métricas lo anterior. */
  router.post('/etapas/prueba/limpiar', requireRole('owner', 'admin'), async (req, res) => {
    try {
      const q = await pool.query('SELECT * FROM pancake_connections WHERE organization_id = $1', [req.organizationId]);
      const conn = q.rows[0];
      if (!conn) return res.status(404).json({ error: 'Primero conecta Pancake.' });
      const r = await resetTestPhone(pool, conn, decryptShopifyToken(conn.page_access_token_enc), (req.body || {}).phone);
      res.json({ ok: true, ...r });
    } catch (e) {
      if (e.status === 400) return res.status(400).json({ error: e.message });
      console.error('[pancake] limpiar chat de prueba', e);
      res.status(500).json({ error: 'No se pudo limpiar el chat' });
    }
  });

  router.put('/etapas', requireRole('owner', 'admin'), async (req, res) => {
    try {
      const body = req.body || {};
      const stageTags = sanitizeStageTags(body.stage_tags);
      const stageRules = body.stage_rules !== undefined ? sanitizeStageRules(body.stage_rules) : null;
      const prevQ = await pool.query('SELECT stage_autotag, stage_config, test_phones, default_country_code FROM pancake_connections WHERE organization_id = $1', [
        req.organizationId,
      ]);
      const prevRow = prevQ.rows[0] || {};
      const testPhones = body.test_phones !== undefined ? sanitizeTestPhones(body.test_phones, prevRow.test_phones, prevRow.default_country_code) : null;
      const stageConfig = body.stage_config !== undefined ? stageConfigOf(body.stage_config) : null;
      let autotag = null;
      if (body.stage_autotag !== undefined) {
        autotag = sanitizeAutoTag(body.stage_autotag);
        const prev = prevRow.stage_autotag || {};
        // Al activarlo se marca la fecha: solo se etiquetan conversaciones con actividad desde ese momento
        autotag.enabled_at = autotag.enabled ? (prev.enabled && prev.enabled_at) || new Date().toISOString() : null;
      }
      const r = await pool.query(
        `UPDATE pancake_connections
            SET stage_tags = $2::jsonb, stage_rules = COALESCE($3::jsonb, stage_rules),
                stage_autotag = COALESCE($4::jsonb, stage_autotag), test_phones = COALESCE($5::jsonb, test_phones),
                stage_config = COALESCE($6::jsonb, stage_config)
          WHERE organization_id = $1`,
        [
          req.organizationId,
          JSON.stringify(stageTags),
          stageRules ? JSON.stringify(stageRules) : null,
          autotag ? JSON.stringify(autotag) : null,
          testPhones ? JSON.stringify(testPhones) : null,
          stageConfig ? JSON.stringify(stageConfig) : null,
        ],
      );
      if (!r.rowCount) return res.status(404).json({ error: 'Primero conecta Pancake.' });
      // Si cambiaron las reglas, las conversaciones se vuelven a analizar en la próxima sincronización
      if (stageRules) {
        await pool.query(
          `UPDATE pancake_conversations SET signals_conv_updated = NULL, stage_signals = '{}'::jsonb
            WHERE organization_id = $1 AND updated_at >= now() - interval '60 days'`,
          [req.organizationId],
        );
      }
      // Si cambiaron las palabras de las etapas propias, se releen los chats (sin perder lo ya detectado en las demás)
      if (!stageRules && stageConfig && JSON.stringify(wordStagesOf(stageConfig)) !== JSON.stringify(wordStagesOf(prevRow.stage_config))) {
        await pool.query(
          `UPDATE pancake_conversations SET signals_conv_updated = NULL, stage_signals = stage_signals - 'x'
            WHERE organization_id = $1 AND updated_at >= now() - interval '60 days'`,
          [req.organizationId],
        );
      }
      res.json({ ok: true, stage_tags: stageTags, stage_rules: stageRules, stage_autotag: autotag });
    } catch (e) {
      console.error('[pancake] guardar etapas', e);
      res.status(500).json({ error: 'No se pudo guardar la configuración' });
    }
  });

  /* ---------- Pancake CRM ---------- */

  const loadConn = async (req) => (await pool.query('SELECT * FROM pancake_connections WHERE organization_id = $1', [req.organizationId])).rows[0];

  /** Configuración del CRM. La API key nunca sale del servidor. */
  const crmView = async (conn) => {
    const cfg = conn.crm_config || {};
    const stageConfig = stageConfigOf(conn.stage_config);
    const out = {
      // Etapas del embudo que se pueden emparejar
      stages: stageConfig.stages
        .filter((s) => !s.hidden && (stageConfig.use_cod || s.branch !== 'contra_entrega'))
        .map((s) => ({ key: s.key, label: s.label })),
      workspaceId: cfg.workspace_id || '',
      hasKey: Boolean(conn.crm_api_key_enc),
      enabled: Boolean(cfg.enabled),
      toCrm: cfg.to_crm !== false,
      map: cfg.map || {},
      detect: cfg.detect || {},
      status: conn.crm_status || null,
      statuses: [],
      error: '',
    };
    if (out.hasKey && out.workspaceId) {
      try {
        out.statuses = await fetchLeadStatuses({ workspaceId: out.workspaceId, apiKey: decryptShopifyToken(conn.crm_api_key_enc) });
      } catch (e) {
        out.error = e.message;
      }
    }
    return out;
  };

  // CRM sin Pancake: la clave se guarda en auto_conexiones hasta que la empresa conecte su página de Pancake.
  const loadStandalone = async (orgId) => {
    const q = await pool.query('SELECT crm_config, crm_api_key_enc FROM auto_conexiones WHERE organization_id = $1', [orgId]);
    return q.rows[0] || { crm_config: {}, crm_api_key_enc: null };
  };
  const standaloneView = async (row) => {
    const cfg = row.crm_config || {};
    const out = { standalone: true, stages: [], workspaceId: cfg.workspace_id || '', hasKey: Boolean(row.crm_api_key_enc), enabled: false, toCrm: false, map: {}, detect: {}, status: null, statuses: [], error: '' };
    if (out.hasKey && out.workspaceId) {
      try {
        out.statuses = await fetchLeadStatuses({ workspaceId: out.workspaceId, apiKey: decryptShopifyToken(row.crm_api_key_enc) });
      } catch (e) {
        out.error = e.message;
      }
    }
    return out;
  };
  const saveStandalone = async (req, res) => {
    const body = req.body || {};
    const orgId = req.organizationId;
    if (body.remove_key) {
      await pool.query("UPDATE auto_conexiones SET crm_api_key_enc = NULL, crm_config = '{}'::jsonb WHERE organization_id = $1", [orgId]);
      return res.json(await standaloneView({ crm_config: {}, crm_api_key_enc: null }));
    }
    const prev = await loadStandalone(orgId);
    const workspaceId = sanitizeCrmConfig({ workspace_id: body.workspace_id }).workspace_id;
    if (!workspaceId) return res.status(400).json({ error: 'Escribe el ID del espacio de trabajo o pega la dirección del CRM.' });
    const newKey = String(body.api_key || '').trim();
    if (!newKey && !prev.crm_api_key_enc) return res.status(400).json({ error: 'Pega la API key del CRM.' });
    const apiKey = newKey || decryptShopifyToken(prev.crm_api_key_enc);
    try {
      await fetchLeadStatuses({ workspaceId, apiKey });
    } catch (e) {
      return res.status(400).json({ error: e.message });
    }
    const keyEnc = newKey ? encryptShopifyToken(newKey) : prev.crm_api_key_enc;
    const cfg = { workspace_id: workspaceId };
    await pool.query(
      `INSERT INTO auto_conexiones (organization_id, token, crm_config, crm_api_key_enc) VALUES ($1, $2, $3::jsonb, $4)
       ON CONFLICT (organization_id) DO UPDATE SET crm_config = EXCLUDED.crm_config, crm_api_key_enc = EXCLUDED.crm_api_key_enc, updated_at = now()`,
      [orgId, require('crypto').randomBytes(24).toString('base64url'), JSON.stringify(cfg), keyEnc],
    );
    res.json(await standaloneView({ crm_config: cfg, crm_api_key_enc: keyEnc }));
  };

  router.get('/crm', requireRole('owner', 'admin'), async (req, res) => {
    try {
      const conn = await loadConn(req);
      if (!conn) return res.json(await standaloneView(await loadStandalone(req.organizationId)));
      res.json(await crmView(conn));
    } catch (e) {
      console.error('[pancake] crm', e.message);
      res.status(500).json({ error: 'No se pudo leer la configuración del CRM' });
    }
  });

  router.put('/crm', requireRole('owner', 'admin'), async (req, res) => {
    try {
      const conn = await loadConn(req);
      if (!conn) return await saveStandalone(req, res);
      const body = req.body || {};
      const prev = conn.crm_config || {};
      // Integraciones envía solo las credenciales y el embudo solo el emparejamiento: lo que no llega se conserva
      const cfg = sanitizeCrmConfig({ ...prev, ...body });
      if (prev.workspace_id && cfg.workspace_id !== prev.workspace_id && body.map === undefined) Object.assign(cfg, { map: {}, detect: {}, enabled: false });
      const newKey = String(body.api_key || '').trim();
      if (body.remove_key) {
        await pool.query("UPDATE pancake_connections SET crm_api_key_enc = NULL, crm_config = '{}'::jsonb, crm_status = NULL WHERE organization_id = $1", [req.organizationId]);
        await pool.query('DELETE FROM pancake_crm_leads WHERE organization_id = $1', [req.organizationId]);
        return res.json(await crmView({ ...conn, crm_api_key_enc: null, crm_config: {}, crm_status: null }));
      }
      if (!cfg.workspace_id) return res.status(400).json({ error: 'Escribe el ID del espacio de trabajo o pega la dirección del CRM.' });
      if (!newKey && !conn.crm_api_key_enc) return res.status(400).json({ error: 'Pega la API key del CRM.' });
      const apiKey = newKey || decryptShopifyToken(conn.crm_api_key_enc);
      try {
        await fetchLeadStatuses({ workspaceId: cfg.workspace_id, apiKey });
      } catch (e) {
        return res.status(400).json({ error: e.message });
      }
      if (cfg.enabled && !Object.keys(cfg.map).length && !Object.keys(cfg.detect).length) return res.status(400).json({ error: 'Elige al menos un Estado del Lead antes de activar.' });
      // Solo se mueve lo que cambie desde que se activa
      const sameSpace = prev.workspace_id === cfg.workspace_id;
      const startsWriting = cfg.to_crm && prev.to_crm === false;
      cfg.enabled_at = cfg.enabled ? (!startsWriting && sameSpace && prev.enabled && prev.enabled_at) || new Date().toISOString() : null;
      const keyEnc = newKey ? encryptShopifyToken(newKey) : conn.crm_api_key_enc;
      await pool.query('UPDATE pancake_connections SET crm_config = $2::jsonb, crm_api_key_enc = $3, crm_synced_at = NULL WHERE organization_id = $1', [
        req.organizationId,
        JSON.stringify(cfg),
        keyEnc,
      ]);
      if (!sameSpace) {
        await pool.query('UPDATE pancake_conversations SET crm_state = NULL WHERE organization_id = $1', [req.organizationId]);
        await pool.query('DELETE FROM pancake_crm_leads WHERE organization_id = $1', [req.organizationId]);
      }
      res.json(await crmView({ ...conn, crm_config: cfg, crm_api_key_enc: keyEnc }));
    } catch (e) {
      console.error('[pancake] guardar crm', e.message);
      res.status(500).json({ error: 'No se pudo guardar la configuración del CRM' });
    }
  });

  router.post('/crm/sync', requireRole('owner', 'admin'), async (req, res) => {
    try {
      const conn = await loadConn(req);
      if (!conn) return res.status(404).json({ error: 'Primero conecta Pancake.' });
      const r = await syncCrm(pool, conn, { force: true });
      if (r.skipped) return res.status(400).json({ error: 'Activa y guarda la sincronización antes de usarla.' });
      if (r.error) return res.status(502).json({ error: r.error });
      res.json(r);
    } catch (e) {
      console.error('[pancake] sync crm', e.message);
      res.status(500).json({ error: 'No se pudo sincronizar el CRM' });
    }
  });

  router.get('/funnel', async (req, res) => {
    try {
      const range = parseRange(req.query);
      const data = await buildFunnel(pool, req.organizationId, range);
      res.json(data);
    } catch (e) {
      console.error('[pancake] funnel', e);
      res.status(500).json({ error: 'No se pudo calcular el embudo' });
    }
  });

  return router;
};
