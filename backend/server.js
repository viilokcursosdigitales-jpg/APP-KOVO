require('./loadEnv').loadEnv();
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { createPool } = require('./db/pool');
const { initDb, uniqueSlug } = require('./db/initDb');
const { ORG_CURRENCIES, parseOrgCountryCurrency } = require('./orgCountries');
const totp = require('./totp');
const userTz = require('./userTimezone');
const QRCode = require('qrcode');
const {
  loadCommissionDespachadosInRange,
  computeOrganizationCommissionPeriodTotals,
  findMinDespachadoCommissionUpdatedAtMs,
  buildClosedCommissionCutSpecs,
} = require('./comisionVentasPeriod');
const { createMoticoManualOrderFromBody } = require('./moticoManualOrderCreate');
const { rowToApi: adSpendRowToApi, validateAdSpendBody } = require('./marketingAdSpend');
const {
  resolveOrganizationIdByIngestToken,
  rotateOrganizationIngestToken,
} = require('./shopifyFormIngestToken');
const {
  syncOrganizationShopifyDomain,
  resolveOrganizationByShopDomain,
  isShopifyProxyTimestampValid,
  shopDomainFromProxyRequest,
} = require('./shopifyAppProxy');
const {
  normalizeActId,
  datePresetFromDashboardPeriod,
  listAdAccounts,
  verifySystemUserMetaToken,
  fetchInsightsForAdAccount,
  fetchCampaignCatalogForAdAccounts,
  filterValidAdAccountIds,
  fetchFunnelForAdAccounts,
  fetchAccountTotalsForAdAccountsPreset,
  fetchMergedDailyInsightsForAdAccounts,
  fetchTotalSpendForAdAccountsTimeRange,
  fetchDailySpendByDayForAdAccountsTimeRange,
  fetchCampaignDailySpendForAdAccountsTimeRange,
  buildProductSpendByDayFromCampaignRows,
  fetchDailyInsightsByDayForAdAccountsTimeRange,
  runWithMetaApiContext,
  getGraphVersion,
} = require('./metaMarketingApi');
const { respondMetaStaleFirst } = require('./metaInsightsRespond');
const cron = require('node-cron');
const {
  ensureValidMetaTokenForOrg,
  exchangeAndPersistLongLivedForConnection,
  runEvaluatorTokenRefreshCron,
  exchangeFbUserToken,
  getMetaConnectionConnectedForOrg,
  encryptToken,
  decryptToken,
} = require('./metaTokenService');
const { purgeMetaForOrganization, removeMetaConnection } = require('./metaDataPurge');
const { signMetaOAuthState, verifyMetaOAuthState, exchangeMetaOAuthCode } = require('./metaOAuth');
const {
  sanitizeShopDomain,
  verifyShopifyOAuthHmac,
  verifyShopifyAppProxySignature,
  verifyShopifyWebhookHmac,
  shopifyRequest,
  encodeShopifyBasicCredentialsRecord,
  registerUninstallWebhook,
  normalizeShopifyOrdersForApp,
  mapFinancialToBadge,
  shopifyOrderCreatedRangeForMetaPeriod,
  shopifyOrderCreatedRangeForCalendarDate,
  shopCalendarYmdFromInstant,
  parseIsoDateYmd,
  shopifyFetchAllOrders,
  shopifyInformativeOrdersRangeYearToDate,
  shopifyClampInformativeCreatedAtRange,
  compareYmd,
  shopifyTodayYmd,
  phoneWithoutColombia57,
  extractUtmParamsFromUrl,
  utmFromNoteAttributes,
} = require('./shopifyService');
const {
  resolveShopifyOAuthAppFromAuthQuery,
  resolveShopifyOAuthAppByClientId,
  verifyShopifyOAuthCallbackAndResolveApp,
  shopifyOAuthApp1Credentials,
  shopifyApp2Configured,
  logShopifyOAuthAppsStatus,
} = require('./shopifyOAuthApps');
const {
  getPublicAppUrl,
  sendInvitationEmail,
  isMailConfigured,
  sendPasswordResetEmail,
  sendWelcomeEmail,
  getMailTransportInfo,
} = require('./mailService');
const shopifyComplianceRoutes = require('./routes/shopify-compliance');
const createShopifyV2Router = require('./routes/shopifyV2');
const createPancakeRouter = require('./routes/pancake');
const createDropiRouter = require('./routes/dropi');
const createEmbudosRouter = require('./routes/embudos');
const whopBilling = require('./billing/whop');
const accessProof = require('./accessProof');
const { runIntegrationPurge } = require('./accessProof/integrationPurge');
const { deleteBlockReason, deleteWarning, deleteUnpaidUser } = require('./adminDeleteUsers');
const { syncAllOrganizations: syncAllPancakeOrganizations, quickSyncAllOrganizations: quickSyncPancake } = require('./pancake/pancakeSync');
const { syncAllOrganizations: syncAllDropiOrganizations } = require('./dropi/dropiSync');
const { getActiveShopifyConnection } = require('./shopifyActiveConnection');
const { protectShopifyToken } = require('./shopifyTokenCrypto');
const { encryptStoredTokens } = require('./db/encryptStoredTokens');
const staticDir = process.env.STATIC_DIR || path.join(__dirname, '..', 'frontend', 'dist');
const hasFrontendDist = fs.existsSync(staticDir);

const COMMISSION_PAYMENT_PROOFS_DIR = path.join(__dirname, 'uploads', 'commission-payment-proofs');
function ensureCommissionPaymentProofsDir() {
  try {
    fs.mkdirSync(COMMISSION_PAYMENT_PROOFS_DIR, { recursive: true });
  } catch (e) {
    console.warn('[commission-payment-proof] mkdir:', e && e.message);
  }
}

function parseCommissionCutsAsOfDate(raw) {
  const s = String(raw ?? '')
    .trim()
    .slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  if (Number.isNaN(Date.parse(`${s}T12:00:00Z`))) return null;
  return s;
}

function decodeBase64ImagePayload(raw) {
  let s = String(raw || '').trim();
  const dataIdx = s.indexOf('base64,');
  if (s.startsWith('data:') && dataIdx >= 0) s = s.slice(dataIdx + 7);
  s = s.replace(/\s/g, '');
  if (!s) return null;
  try {
    return Buffer.from(s, 'base64');
  } catch {
    return null;
  }
}

function detectImageMimeFromBuffer(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { mime: 'image/png', ext: 'png' };
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }
  return null;
}

const JWT_SECRET = process.env.JWT_SECRET || 'kovo-dev-secret-change-in-production';
const JWT_EXPIRES = '7d';
const BCRYPT_ROUNDS = 10;
const RESET_TOKEN_HOURS = 1;
const INVITE_DAYS = 7;
const TRIAL_DAYS = 5;
const SUBSCRIPTION_DAYS = 30;
const SUBSCRIPTION_BYPASS_EMAIL = 'cavimo25@gmail.com';
const ADMIN_USERS_EMAIL = 'cavimo25@gmail.com';
const DASHBOARD_CONTENT_TYPES = new Set(['banner', 'alert', 'news']);
const DASHBOARD_ALERT_COLORS = new Set(['green', 'yellow', 'red', 'blue']);

/**
 * Oferta Kovo «por empresa»: usuarios ilimitados y 1 BM de Meta (cuentas publicitarias ilimitadas dentro de él).
 * 1 tienda de Shopify y 1 conexión de Pancake por empresa (ver otherShopifyStoreConnected / pancake_connections).
 */
const PLAN_LIMITS = {
  free: { users: Infinity, metaConnections: 1 },
  pro: { users: Infinity, metaConnections: 1 },
  enterprise: { users: Infinity, metaConnections: Infinity },
};
const ONE_STORE_PER_COMPANY_MSG =
  'Tu plan incluye 1 tienda de Shopify por empresa. Para conectar otra tienda, crea otra empresa en Kovo (20 USD/mes).';

/** Devuelve el dominio de otra tienda Shopify ya conectada en la empresa (o null). */
async function otherShopifyStoreConnected(organizationId, shopDomain) {
  const r = await pool.query(
    `SELECT shop_domain FROM shopify_connections
      WHERE organization_id = $1 AND status = 'connected' AND lower(shop_domain) <> lower($2)
      LIMIT 1`,
    [organizationId, String(shopDomain || '')],
  );
  return r.rows[0] ? r.rows[0].shop_domain : null;
}
const META_SNAPSHOT_TIMEZONE =
  String(process.env.META_SNAPSHOT_TZ || process.env.CRON_TZ || 'Europe/Madrid').trim() || 'Europe/Madrid';

/** Slugs de módulos configurables (sidebar); perfil y configuración no se restringen aquí. */
const CONFIGURABLE_MODULE_IDS = [
  'dashboard',
  'analisis_producto',
  'pedidos',
  'relacion_pagos_motico',
  'inventario',
  'meta_ads',
  'ads_funnel',
  'finanza',
  'indicadores_marketing',
  'gasto_publicitario',
  'canales',
  'ganancia_diaria',
  'calculadora_cod',
  'planeacion_ventas',
  'comision_ventas',
  'estado_resultado_motico',
  'kips',
  'gasto_publicitario_por_mes',
  'gasto_publicitario_por_producto',
  'reporte_2_dropi',
  'embudo_whatsapp',
  'embudos_venta',
];

const MODULE_CATALOG_FOR_API = [
  { id: 'dashboard', label: 'Inicio', group: 'Principal' },
  { id: 'analisis_producto', label: 'Analisis de productos', group: 'Principal' },
  { id: 'pedidos', label: 'Pedidos', group: 'Principal' },
  { id: 'relacion_pagos_motico', label: 'Relación de Pagos Motico', group: 'Principal' },
  { id: 'inventario', label: 'Inventario', group: 'Principal' },
  { id: 'meta_ads', label: 'Meta Ads', group: 'Marketing' },
  { id: 'ads_funnel', label: 'Ads Funnel', group: 'Marketing' },
  { id: 'finanza', label: 'Finanza', group: 'Marketing' },
  { id: 'indicadores_marketing', label: 'Indicadores', group: 'Marketing' },
  { id: 'gasto_publicitario', label: 'Gasto publicitario', group: 'Marketing' },
  { id: 'canales', label: 'Canales', group: 'Marketing' },
  { id: 'ganancia_diaria', label: 'Utilidad diaria estimada', group: 'Marketing' },
  { id: 'calculadora_cod', label: 'Calculadora COD', group: 'Marketing' },
  { id: 'planeacion_ventas', label: 'Planeación de Ventas', group: 'Marketing' },
  { id: 'comision_ventas', label: 'Comisión por Ventas', group: 'Marketing' },
  { id: 'estado_resultado_motico', label: 'Estado de resultado Motico', group: 'Marketing' },
  { id: 'kips', label: 'Análisis de Campaña', group: 'Marketing' },
  { id: 'gasto_publicitario_por_mes', label: 'Gasto publicitario por mes', group: 'Marketing' },
  { id: 'gasto_publicitario_por_producto', label: 'Gasto publicitario por producto', group: 'Marketing' },
  { id: 'reporte_2_dropi', label: 'Reporte 2 Dropi', group: 'Logística' },
  { id: 'embudo_whatsapp', label: 'Embudo WhatsApp (Pancake)', group: 'Marketing' },
  { id: 'embudos_venta', label: 'Embudos de venta', group: 'Marketing' },
];

const pool = createPool();
const RESPONSE_CACHE_TTL_MS_DEFAULT = Number(process.env.RESPONSE_CACHE_TTL_MS || 45_000);
const responseCacheStore = new Map();

function cacheTtlMs(valueMs) {
  const n = Number(valueMs);
  return Number.isFinite(n) && n > 0 ? n : RESPONSE_CACHE_TTL_MS_DEFAULT;
}

function cacheKeyForRequest(req, scope) {
  const org = Number(req.organizationId) || 0;
  const role = String(req.userRole || '');
  const url = String(req.originalUrl || req.url || '');
  return `${String(scope || 'default')}|org:${org}|role:${role}|${url}`;
}

function readCachedJsonResponse(key) {
  const now = Date.now();
  const hit = responseCacheStore.get(String(key));
  if (!hit) return null;
  if (!Number.isFinite(hit.expiresAt) || hit.expiresAt <= now) {
    responseCacheStore.delete(String(key));
    return null;
  }
  return hit.payload;
}

function writeCachedJsonResponse(key, payload, ttlMs) {
  const ttl = cacheTtlMs(ttlMs);
  responseCacheStore.set(String(key), {
    payload,
    expiresAt: Date.now() + ttl,
  });
}

/** Invalida respuestas cacheadas del servidor para una org (p. ej. tras editar pedidos). */
function invalidateOrganizationResponseCacheByScope(organizationId, scope) {
  const prefix = `${String(scope || '')}|org:${Number(organizationId) || 0}|`;
  for (const key of [...responseCacheStore.keys()]) {
    if (key.startsWith(prefix)) responseCacheStore.delete(key);
  }
}

function invalidateGananciaDiariaCaches(organizationId) {
  invalidateOrganizationResponseCacheByScope(organizationId, 'ganancia_diaria_series');
}

function cleanupExpiredResponseCache() {
  const now = Date.now();
  for (const [key, value] of responseCacheStore) {
    if (!value || !Number.isFinite(value.expiresAt) || value.expiresAt <= now) {
      responseCacheStore.delete(key);
    }
  }
}
const responseCacheGcTimer = setInterval(cleanupExpiredResponseCache, 60_000);
if (typeof responseCacheGcTimer.unref === 'function') responseCacheGcTimer.unref();

function parseCorsOrigins() {
  const devDefaults = ['http://localhost:5173', 'http://127.0.0.1:5173'];
  const raw = process.env.CORS_ORIGINS;
  const fromEnv =
    raw && String(raw).trim()
      ? String(raw)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
  const fromShopifyEnv = [];
  for (const u of [process.env.SHOPIFY_APP_URL, process.env.SHOPIFY_REDIRECT_URI, process.env.PUBLIC_APP_URL]) {
    const s = String(u || '').trim();
    if (!s.startsWith('http')) continue;
    try {
      fromShopifyEnv.push(new URL(s).origin);
    } catch {
      /* ignore */
    }
  }
  return [...new Set([...devDefaults, ...fromEnv, ...fromShopifyEnv])];
}

const app = express();
if (process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true') {
  app.set('trust proxy', 1);
}

const corsAllowed = parseCorsOrigins();
app.use(
  cors({
    origin(origin, callback) {
      if (!origin) {
        return callback(null, true);
      }
      if (corsAllowed.includes(origin)) {
        return callback(null, true);
      }
      callback(null, false);
    },
    credentials: true,
    exposedHeaders: ['Location', 'X-Data-Source', 'X-Data-Fresh'],
  }),
);
app.use(
  '/webhooks',
  express.raw({
    type: 'application/json',
    limit: '1mb',
  }),
);
app.use('/webhooks', (req, res, next) => {
  if (Buffer.isBuffer(req.body)) {
    req.rawBody = req.body;
  }
  next();
});
app.use('/webhooks', shopifyComplianceRoutes({ pool }));
app.use(
  express.json({
    limit: '6mb',
    verify(req, res, buf) {
      if (
        req.method === 'POST' &&
        (String(req.originalUrl || '').startsWith('/api/shopify/webhooks/') ||
          String(req.originalUrl || '').startsWith('/api/whop/webhook'))
      ) {
        req.rawBody = Buffer.from(buf);
      }
    },
  }),
);

// PDF de Archivos compartidos con link público (antes que las presentaciones: también vale en el dominio propio).
app.use(require('./routes/pdfPublico').createSharedPdfMiddleware({ pool }));

// Presentaciones públicas: por dominio propio (presentaciones.raizko.com/<slug>/) o por /p/<public_id>/.
app.use(require('./sites/raizkoSite').raizkoSite);
const presentacionesModule = require('./routes/presentaciones');
const presentationDomainCache = presentacionesModule.createDomainCache(pool);
app.use(presentacionesModule.createPresentationHostMiddleware({ pool, domainCache: presentationDomainCache }));

const SHOPIFY_API_KEY = String(process.env.SHOPIFY_API_KEY || '').trim();
const SHOPIFY_API_SECRET = String(process.env.SHOPIFY_API_SECRET || '').trim();
const SHOPIFY_APP_URL = String(process.env.SHOPIFY_APP_URL || '').replace(/\/$/, '');
const SHOPIFY_REDIRECT_URI =
  String(process.env.SHOPIFY_REDIRECT_URI || '').trim() ||
  (SHOPIFY_APP_URL ? `${SHOPIFY_APP_URL}/api/shopify/callback` : '');
const SHOPIFY_SCOPES = String(process.env.SHOPIFY_SCOPES || '')
  .split(/[\s,]+/)
  .filter(Boolean)
  .join(',');

function getPlanLimits(plan) {
  return PLAN_LIMITS[plan] || PLAN_LIMITS.free;
}

async function countActiveUsers(organizationId) {
  const r = await pool.query(
    `SELECT COUNT(*)::int AS c FROM organization_members m JOIN users u ON u.id = m.user_id
     WHERE m.organization_id = $1 AND m.is_active = true AND u.is_active = true`,
    [organizationId],
  );
  return r.rows[0].c;
}

async function countPendingInvites(organizationId) {
  const r = await pool.query(
    `SELECT COUNT(*)::int AS c FROM invitations
     WHERE organization_id = $1 AND accepted_at IS NULL AND expires_at > now()`,
    [organizationId],
  );
  return r.rows[0].c;
}

async function countConnectedMeta(organizationId) {
  const r = await pool.query(
    `SELECT COUNT(*)::int AS c FROM meta_connections
     WHERE organization_id = $1 AND status = 'connected'`,
    [organizationId],
  );
  return r.rows[0].c;
}

async function getOrgPlan(organizationId) {
  const r = await pool.query('SELECT plan FROM organizations WHERE id = $1', [organizationId]);
  return r.rows[0]?.plan || 'free';
}

/** @returns {Promise<{ users: { used: number, max: number | null }, meta: { used: number, max: number | null } }>} */
async function getUsageSnapshot(organizationId) {
  const plan = await getOrgPlan(organizationId);
  const lim = getPlanLimits(plan);
  const usedUsers = await countActiveUsers(organizationId);
  const pending = await countPendingInvites(organizationId);
  const usedMeta = await countConnectedMeta(organizationId);
  const maxU = lim.users === Infinity ? null : lim.users;
  const maxM = lim.metaConnections === Infinity ? null : lim.metaConnections;
  return {
    users: { used: usedUsers + pending, max: maxU },
    meta: { used: usedMeta, max: maxM },
  };
}

/**
 * @param {number} organizationId
 * @param {'invite_user'|'meta_connection'} feature
 */
function normalizeConfigurableModulesList(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const x of raw) {
    let id = String(x || '').trim();
    if (id === 'motico') id = 'pedidos';
    if (!id || seen.has(id) || !CONFIGURABLE_MODULE_IDS.includes(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/**
 * Guarda auditoría de cambios sobre pedidos (Shopify y manuales Motico).
 * No rompe el flujo principal si el log falla.
 */
async function appendOrderChangeLog(req, params) {
  const p = params && typeof params === 'object' ? params : {};
  const source = String(p.orderSource || '').trim();
  const orderId = Number(p.orderId);
  const action = String(p.action || '').trim();
  if (!source || !Number.isFinite(orderId) || !action) return;
  const payload =
    p.payload && typeof p.payload === 'object' ? p.payload : {};
  try {
    await pool.query(
      `INSERT INTO order_change_logs
       (organization_id, order_source, order_id, action, user_id, user_name, user_email, user_role, payload)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
      [
        req.organizationId,
        source,
        orderId,
        action,
        req.user?.userId || null,
        String(req.user?.name || ''),
        String(req.user?.email || ''),
        String(req.user?.role || ''),
        JSON.stringify(payload),
      ],
    );
  } catch (e) {
    if (e && e.code === '42P01') {
      console.warn('[order-change-log] tabla faltante order_change_logs');
      return;
    }
    console.warn('[order-change-log] no se pudo registrar auditoría:', e && e.message);
  }
}

async function listOrganizationRoleRows(organizationId) {
  let custom = [];
  try {
    const cr = await pool.query(
      `SELECT slug, label, base_role FROM organization_custom_roles WHERE organization_id = $1 ORDER BY label`,
      [organizationId],
    );
    custom = cr.rows;
  } catch (e) {
    if (e && e.code !== '42P01') throw e;
  }
  return [
    { slug: 'owner', label: 'Propietario', editable: true },
    { slug: 'admin', label: 'Administrador', editable: true },
    { slug: 'member', label: 'Miembro', editable: true },
    ...custom.map((c) => ({
      slug: c.slug,
      label: `${c.label} (${c.base_role === 'admin' ? 'como admin' : 'como miembro'})`,
      editable: true,
    })),
  ];
}

async function fetchShopifyTotalsByOrderIds(organizationId, orderIds) {
  const out = new Map();
  const ids = Array.isArray(orderIds)
    ? [...new Set(orderIds.map((x) => Number(x)).filter((x) => Number.isFinite(x) && x > 0))]
    : [];
  if (!ids.length) return out;
  const shop = await getActiveShopifyConnection(pool,organizationId);
  if (!shop) return out;
  const CHUNK = 100;
  for (let i = 0; i < ids.length; i += CHUNK) {
    const slice = ids.slice(i, i + CHUNK);
    try {
      // limit explícito: sin él Shopify devuelve solo 50 pedidos por llamada y el resto quedaba en 0.
      const endpoint = `orders.json?status=any&limit=250&ids=${encodeURIComponent(slice.join(','))}&fields=id,total_price`;
      const r = await shopifyRequest(shop.shop_domain, shop.access_token, endpoint);
      const rows =
        r && r.ok && r.data && Array.isArray(r.data.orders)
          ? r.data.orders
          : [];
      for (const o of rows) {
        const id = Number(o?.id);
        const total = Number.parseFloat(String(o?.total_price ?? '0').replace(',', '.'));
        if (!Number.isFinite(id) || id <= 0) continue;
        out.set(id, Number.isFinite(total) && total > 0 ? total : 0);
      }
    } catch (e) {
      console.warn('[comision-ventas] fetchShopifyTotalsByOrderIds chunk error:', e && e.message);
    }
  }
  return out;
}

/**
 * null = acceso a todos los módulos configurables (comportamiento por defecto).
 * array = solo esos ids.
 * Con userId, los permisos personales del usuario (pantalla Permisos) mandan sobre los de su rol.
 */
async function resolveModuleAccessForSession(organizationId, roleSlug, roleTier, userId) {
  if (roleSlug === 'owner' || roleTier === 'owner') {
    return null;
  }
  if (userId) {
    try {
      const p = await pool.query(
        `SELECT full_access, modules FROM organization_member_modules
         WHERE organization_id = $1 AND user_id = $2`,
        [organizationId, userId],
      );
      if (p.rows[0]) return p.rows[0].full_access ? null : normalizeConfigurableModulesList(p.rows[0].modules);
    } catch (e) {
      if (!e || e.code !== '42P01') throw e;
    }
  }
  let row;
  try {
    const r = await pool.query(
      `SELECT full_access, modules FROM organization_role_modules
       WHERE organization_id = $1 AND role_slug = $2`,
      [organizationId, roleSlug],
    );
    row = r.rows[0];
  } catch (e) {
    if (e && e.code === '42P01') return null;
    throw e;
  }
  if (!row) return null;
  if (row.full_access) return null;
  return normalizeConfigurableModulesList(row.modules);
}

async function checkPlanLimit(organizationId, feature) {
  const plan = await getOrgPlan(organizationId);
  const lim = getPlanLimits(plan);
  if (feature === 'invite_user') {
    const used = (await countActiveUsers(organizationId)) + (await countPendingInvites(organizationId));
    if (used >= lim.users) {
      return {
        ok: false,
        message:
          plan === 'free'
            ? `El plan gratuito permite hasta ${lim.users} usuarios (activos e invitaciones pendientes). Mejora tu plan para ampliar el equipo.`
            : `Has alcanzado el límite de ${lim.users} usuarios de tu plan ${plan}.`,
      };
    }
  }
  if (feature === 'meta_connection') {
    const used = await countConnectedMeta(organizationId);
    if (used >= lim.metaConnections) {
      return {
        ok: false,
        message:
          lim.metaConnections === 1
            ? 'Tu plan incluye 1 BM de Facebook por empresa (con cuentas publicitarias ilimitadas). Para otro BM, crea otra empresa en Kovo.'
            : `Has alcanzado el límite de ${lim.metaConnections} conexiones Meta en el plan ${plan}.`,
      };
    }
  }
  return { ok: true };
}

/**
 * @param {string} accessToken JWT sin prefijo Bearer
 * @returns {Promise<true|'jwt'|'user'>}
 */
async function loadSessionFromAccessToken(accessToken, req) {
  let decoded;
  try {
    decoded = jwt.verify(accessToken, JWT_SECRET);
  } catch {
    return 'jwt';
  }

  const { rows } = await pool.query(
    `SELECT u.id as "userId", u.email, u.name, u.created_at, u.organization_id, u.role, u.is_active
     FROM users u
     WHERE u.id = $1`,
    [decoded.userId],
  );
  const row = rows[0];

  if (!row || !row.is_active || !row.organization_id) {
    return 'user';
  }

  // Empresa activa: la del token (cada pestaña/dispositivo puede estar en una distinta);
  // los tokens antiguos sin empresa usan la última empresa del usuario.
  const tokenOrg = Number(decoded.o);
  const orgId = Number.isInteger(tokenOrg) && tokenOrg > 0 ? tokenOrg : row.organization_id;
  const membership = await getMembership(row.userId, orgId);
  if (!membership || !membership.is_active) {
    return 'user';
  }

  req.user = {
    userId: row.userId,
    email: row.email,
    name: row.name,
    created_at: row.created_at,
    organizationId: orgId,
    role: membership.role,
  };
  req.organizationId = orgId;
  return true;
}

/**
 * Rol y estado de un usuario en una empresa. Usa organization_members y, si aún no tiene la fila,
 * su empresa guardada en users (cuentas creadas antes de las varias empresas).
 * @returns {Promise<{ role: string, is_active: boolean } | null>}
 */
async function getMembership(userId, organizationId) {
  const m = await pool.query(
    `SELECT role, is_active FROM organization_members WHERE user_id = $1 AND organization_id = $2`,
    [userId, organizationId],
  );
  if (m.rows[0]) {
    const u = await pool.query(`SELECT is_active FROM users WHERE id = $1`, [userId]);
    return { role: m.rows[0].role || 'member', is_active: !!m.rows[0].is_active && !!u.rows[0]?.is_active };
  }
  const u = await pool.query(
    `SELECT role, is_active FROM users WHERE id = $1 AND organization_id = $2`,
    [userId, organizationId],
  );
  if (!u.rows[0]) return null;
  return { role: u.rows[0].role || 'member', is_active: !!u.rows[0].is_active };
}

/**
 * Saca a un usuario de una empresa. Si no le queda ninguna otra empresa activa, la cuenta queda
 * desactivada (como antes); si le queda otra y esta era su última empresa usada, pasa a esa otra.
 */
async function removeMemberFromOrganization(userId, organizationId) {
  await pool.query(
    'UPDATE organization_members SET is_active = false WHERE user_id = $1 AND organization_id = $2',
    [userId, organizationId],
  );
  // Si vuelve a entrar, empieza con los permisos de su rol, no con los personales de antes.
  await pool
    .query('DELETE FROM organization_member_modules WHERE user_id = $1 AND organization_id = $2', [userId, organizationId])
    .catch((e) => {
      if (!e || e.code !== '42P01') throw e;
    });
  const other = (
    await pool.query(
      `SELECT organization_id, role FROM organization_members
       WHERE user_id = $1 AND organization_id <> $2 AND is_active = true
       ORDER BY created_at ASC LIMIT 1`,
      [userId, organizationId],
    )
  ).rows[0];
  if (!other) {
    await pool.query('UPDATE users SET is_active = false WHERE id = $1 AND organization_id = $2', [
      userId,
      organizationId,
    ]);
    return;
  }
  await pool.query(
    'UPDATE users SET organization_id = $1, role = $2 WHERE id = $3 AND organization_id = $4',
    [other.organization_id, other.role, userId, organizationId],
  );
}

/**
 * Mete en una empresa a un usuario que ya tiene cuenta (invitación por correo o código de conexión).
 * Si la cuenta quedó desactivada al sacarla de su última empresa, se reactiva en esta.
 */
async function addUserToOrganization(userId, organizationId, role) {
  await pool.query(
    `INSERT INTO organization_members (user_id, organization_id, role, is_active)
     VALUES ($1, $2, $3, true)
     ON CONFLICT (user_id, organization_id) DO UPDATE SET role = EXCLUDED.role, is_active = true`,
    [userId, organizationId, role],
  );
  await pool.query(
    `UPDATE users SET is_active = true, organization_id = $2, role = $3
     WHERE id = $1 AND (is_active = false OR organization_id IS NULL)`,
    [userId, organizationId, role],
  );
}

/** Permiso efectivo: owner | admin | member (roles personalizados heredan admin o member). */
/**
 * Rango elegido en el calendario (?since=YYYY-MM-DD&until=YYYY-MM-DD).
 * Devuelve null si no viene o no es válido. `until` no pasa de `todayKey`; `since` no pasa de `until`.
 */
function parseCalendarRangeQuery(query, todayKey, maxDays = 400) {
  const re = /^(\d{4})-(\d{2})-(\d{2})$/;
  const a = String(query?.since || '').trim();
  const b = String(query?.until || '').trim();
  const ma = re.exec(a);
  const mb = re.exec(b);
  if (!ma || !mb) return null;
  const norm = (m) => {
    const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    if (dt.getUTCMonth() !== Number(m[2]) - 1) return null;
    return dt.toISOString().slice(0, 10);
  };
  let since = norm(ma);
  let until = norm(mb);
  if (!since || !until) return null;
  if (since > until) [since, until] = [until, since];
  if (todayKey && until > todayKey) until = todayKey;
  if (since > until) since = until;
  const spanDays = Math.round((Date.parse(`${until}T00:00:00Z`) - Date.parse(`${since}T00:00:00Z`)) / 86400000) + 1;
  if (spanDays > maxDays) {
    const d = new Date(Date.parse(`${until}T00:00:00Z`) - (maxDays - 1) * 86400000);
    since = d.toISOString().slice(0, 10);
  }
  return { since, until };
}

/** Zona horaria efectiva de un usuario (la suya, o la del país de la empresa). */
async function resolveUserTimezone(userId, organizationId) {
  let tz = null;
  let country = null;
  try {
    const r = await pool.query(
      `SELECT u.timezone, o.country_code FROM users u LEFT JOIN organizations o ON o.id = $2 WHERE u.id = $1`,
      [userId, organizationId],
    );
    tz = r.rows[0]?.timezone || null;
    country = r.rows[0]?.country_code || null;
  } catch (e) {
    if (!(e && e.code === '42703')) throw e;
  }
  return userTz.effectiveTimezone(tz, country);
}

/** Zona horaria de los cortes de pago de la empresa: la del dueño (así no cambia según quién los abra). */
async function resolveOrganizationCutsTimezone(organizationId) {
  let tz = null;
  let country = null;
  try {
    const r = await pool.query(
      `SELECT u.timezone, o.country_code
       FROM organizations o
       LEFT JOIN organization_members m ON m.organization_id = o.id AND m.role = 'owner' AND m.is_active = true
       LEFT JOIN users u ON u.id = m.user_id
       WHERE o.id = $1
       ORDER BY m.created_at ASC NULLS LAST
       LIMIT 1`,
      [organizationId],
    );
    tz = r.rows[0]?.timezone || null;
    country = r.rows[0]?.country_code || null;
  } catch (e) {
    if (!(e && (e.code === '42703' || e.code === '42P01'))) throw e;
  }
  return userTz.effectiveTimezone(tz, country);
}

async function getRoleTier(userId, organizationId) {
  const membership = await getMembership(userId, organizationId);
  const r = membership && membership.is_active ? membership.role : null;
  if (r == null) return null;
  if (r === 'owner') return 'owner';
  if (r === 'admin') return 'admin';
  if (r === 'member') return 'member';
  const cr = await pool.query(
    `SELECT base_role FROM organization_custom_roles WHERE organization_id = $1 AND slug = $2`,
    [organizationId, r],
  );
  if (cr.rows[0]) return cr.rows[0].base_role;
  return 'member';
}

function slugifyRoleLabel(label) {
  return (
    String(label || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48) || 'rol'
  );
}

async function uniqueCustomRoleSlug(organizationId, label) {
  const base = slugifyRoleLabel(label);
  let n = 0;
  for (;;) {
    const slug = n === 0 ? base : `${base}_${n}`;
    if (slug === 'owner' || slug === 'admin' || slug === 'member') {
      n += 1;
      continue;
    }
    const clash = await pool.query(
      `SELECT 1 FROM organization_custom_roles WHERE organization_id = $1 AND slug = $2
       UNION ALL SELECT 1 FROM organization_members WHERE organization_id = $1 AND role = $2 LIMIT 1`,
      [organizationId, slug],
    );
    if (clash.rowCount === 0) return String(slug).slice(0, 64);
    n += 1;
  }
}

async function isAssignableOrgRole(organizationId, role) {
  if (role === 'owner' || role === 'admin' || role === 'member') return true;
  const { rows } = await pool.query(
    `SELECT 1 FROM organization_custom_roles WHERE organization_id = $1 AND slug = $2`,
    [organizationId, role],
  );
  return rows.length > 0;
}

async function invitationRoleLabel(organizationId, roleSlug) {
  const r = String(roleSlug || '');
  if (r === 'admin') return 'Administrador';
  if (r === 'member') return 'Miembro';
  const { rows } = await pool.query(
    `SELECT label, base_role FROM organization_custom_roles WHERE organization_id = $1 AND slug = $2`,
    [organizationId, r],
  );
  const row = rows[0];
  if (row) {
    return `${row.label} (${row.base_role === 'admin' ? 'como administrador' : 'como miembro'})`;
  }
  return r || 'miembro';
}

/** Envía el correo de invitación (mismo enlace mientras el token no cambie). */
async function sendInvitationNotification(organizationId, email, role, token, inviterUserId) {
  const orgR = await pool.query(`SELECT name FROM organizations WHERE id = $1`, [organizationId]);
  const organizationName = orgR.rows[0]?.name || 'KOVO';
  const inviterR = await pool.query(`SELECT name FROM users WHERE id = $1`, [inviterUserId]);
  const inviterName = inviterR.rows[0]?.name || 'Un administrador';
  const roleLabel = await invitationRoleLabel(organizationId, role);
  const acceptUrl = `${getPublicAppUrl()}/aceptar-invitacion?token=${encodeURIComponent(token)}`;
  const sendRes = await sendInvitationEmail({
    to: email,
    organizationName,
    inviterName,
    roleLabel,
    acceptUrl,
  });
  return { sendRes, acceptUrl };
}

function logInvitationSmtp(email, acceptUrl, sendRes) {
  if (!isMailConfigured()) {
    console.warn(`[invite] Correo no configurado (Resend/SMTP). Enlace invitación ${email}: ${acceptUrl}`);
  } else if (!sendRes.ok && !sendRes.skipped) {
    console.error(`[invite] Fallo envío correo para ${email}:`, sendRes.error);
  } else if (process.env.NODE_ENV !== 'production' && sendRes.ok) {
    console.log(`[invite] Correo enviado a ${email} · ${acceptUrl}`);
  }
}

/** Mensaje para la UI según resultado de Resend/SMTP (incluye pistas de Resend “solo tu email” / dominio). */
function inviteEmailUserMessage(sendRes, invitedEmail, opts = {}) {
  const resent = Boolean(opts.resent);
  const fromResend = sendRes && sendRes.resend_status != null;
  if (sendRes.ok) {
    return {
      email_sent: true,
      message: resent
        ? `Se reenvió el correo a ${invitedEmail} con el mismo enlace de invitación.`
        : `Se envió un correo a ${invitedEmail} con el enlace para aceptar la invitación.`,
    };
  }
  if (sendRes.skipped) {
    return {
      email_sent: false,
      message: resent
        ? 'No hay Resend ni SMTP configurado. Copia el enlace y envíalo tú (es el mismo de siempre).'
        : 'Invitación creada. No hay Resend ni SMTP configurado en el servidor; copia el enlace que muestra la app y envíalo tú.',
    };
  }
  const err = String(sendRes.error || '');
  let message = resent
    ? `No se pudo reenviar el correo (${err || 'error de envío'}). Copia el enlace y envíalo tú.`
    : `Invitación creada, pero no se pudo enviar el correo (${err || 'error de envío'}). Copia el enlace y envíalo tú.`;
  if (/only send testing emails|your own email address/i.test(err)) {
    message +=
      ' En Resend, con remitente de prueba (p. ej. onboarding@resend.dev) solo se entrega a tu propio correo. Verifica un dominio en https://resend.com/domains y usa RESEND_FROM del tipo «Nombre <noreply@tudominio.com>» para invitar a cualquier dirección.';
  } else if (/domain is not verified|not verified/i.test(err)) {
    message +=
      ' El dominio del remitente no está verificado en Resend: completa SPF/DKIM en el panel de Resend.';
  } else if (/invalid_api_key|API key is invalid|Missing API key|restricted_api_key/i.test(err)) {
    message +=
      ' Revisa RESEND_API_KEY en Render (clave de envío, sin comillas ni espacios al inicio/final).';
  } else if (!fromResend && err) {
    message += ' Si usas SMTP, comprueba usuario, contraseña y puerto.';
  }
  return { email_sent: false, message };
}

async function verifyToken(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No autorizado' });
  }
  const r = await loadSessionFromAccessToken(auth.slice(7), req);
  if (r === 'jwt') {
    return res.status(401).json({ error: 'Token inválido o expirado' });
  }
  if (r === 'user') {
    return res.status(401).json({ error: 'Usuario no válido' });
  }
  accessProof.trackActivity(pool, req);
  next();
}

function normalizeEmailAddress(email) {
  return String(email || '')
    .trim()
    .toLowerCase();
}

function hasSubscriptionBypass(email) {
  return normalizeEmailAddress(email) === SUBSCRIPTION_BYPASS_EMAIL;
}

/** Cuentas que nunca se pueden borrar desde «Registrados sin pagar». */
function deleteOptions(req) {
  return {
    protectedEmails: [SUBSCRIPTION_BYPASS_EMAIL, ADMIN_USERS_EMAIL, 'carlitos.viilok@gmail.com'],
    selfId: req.user.userId,
  };
}

function canAccessRegisteredUsersModule(email) {
  return normalizeEmailAddress(email) === ADMIN_USERS_EMAIL;
}

function canManageDashboardContent(email) {
  return normalizeEmailAddress(email) === ADMIN_USERS_EMAIL;
}

function sanitizeDashboardContentPayload(body) {
  const type = String(body?.type || '')
    .trim()
    .toLowerCase();
  if (!DASHBOARD_CONTENT_TYPES.has(type)) {
    return { ok: false, error: 'Tipo inválido. Usa banner, alert o news.' };
  }
  const title = String(body?.title || '').trim();
  const description = String(body?.description || '').trim();
  const image_url = String(body?.image_url || '').trim();
  const link_url = String(body?.link_url || '').trim();
  const link_text = String(body?.link_text || '').trim();
  const colorRaw = String(body?.color || '').trim().toLowerCase();
  const color = DASHBOARD_ALERT_COLORS.has(colorRaw) ? colorRaw : 'blue';
  const active = body?.active == null ? true : Boolean(body.active);
  const order_index = Number.isFinite(Number(body?.order_index)) ? Math.trunc(Number(body.order_index)) : 0;

  if (title.length < 2) return { ok: false, error: 'El título debe tener al menos 2 caracteres.' };
  if (description.length < 2) return { ok: false, error: 'La descripción debe tener al menos 2 caracteres.' };
  if (type === 'alert' && !DASHBOARD_ALERT_COLORS.has(colorRaw)) {
    return { ok: false, error: 'Color inválido para alerta. Usa green, yellow, red o blue.' };
  }
  return {
    ok: true,
    value: { type, title, description, image_url: image_url || null, link_url: link_url || null, link_text: link_text || null, color, active, order_index },
  };
}

function buildSubscriptionBypassAccess() {
  return {
    status: 'active',
    daysLeft: 9999,
    trialEndsAt: null,
    subscriptionExpiresAt: null,
    canAccess: true,
  };
}

function addUtcDays(dateInput, days) {
  const base = new Date(dateInput);
  if (Number.isNaN(base.getTime())) return null;
  const next = new Date(base.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function daysLeftUntil(futureDate, now = new Date()) {
  if (!(futureDate instanceof Date) || Number.isNaN(futureDate.getTime())) return 0;
  const diffMs = futureDate.getTime() - now.getTime();
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / (24 * 60 * 60 * 1000));
}

/**
 * La prueba gratis es solo para la primera empresa de cada dueño.
 * true si algún dueño de esta empresa ya tenía otra empresa creada antes (aunque la haya eliminado).
 */
const OWNER_HAD_EARLIER_ORG_SQL = `(EXISTS (
  SELECT 1 FROM organization_members a
  JOIN organization_members b ON b.user_id = a.user_id AND b.role = 'owner' AND b.organization_id < a.organization_id
  WHERE a.organization_id = $1 AND a.role = 'owner'
) OR EXISTS (
  SELECT 1 FROM organization_members a JOIN users u ON u.id = a.user_id
  WHERE a.organization_id = $1 AND a.role = 'owner' AND u.purged_organizations > 0
))`;

/** Empresas que el dueño de la herramienta puede tener gratis (el espacio personal no cuenta). */
const FOUNDER_FREE_ORGANIZATIONS = 10;

async function founderLimitReason(userId) {
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS c
       FROM organization_members m
       JOIN organizations o ON o.id = m.organization_id
      WHERE m.user_id = $1 AND m.role = 'owner' AND m.is_active = true
        AND o.deleted_at IS NULL AND o.business_model IS DISTINCT FROM 'personal'`,
    [userId],
  );
  if (rows[0].c < FOUNDER_FREE_ORGANIZATIONS) return null;
  return `Ya tienes tus ${FOUNDER_FREE_ORGANIZATIONS} empresas gratis. Archiva o elimina una para crear otra.`;
}

/** Motivo por el que el dueño aún no puede abrir otra empresa (alguna en prueba o sin pagar), o null. */
async function newOrganizationBlockReason(userId, email) {
  if (hasSubscriptionBypass(email)) return founderLimitReason(userId);
  const { rows } = await pool.query(
    `SELECT o.id, o.name, o.whop_membership_id, o.last_payment_at
       FROM organization_members m
       JOIN organizations o ON o.id = m.organization_id
      WHERE m.user_id = $1 AND m.role = 'owner' AND o.deleted_at IS NULL
      ORDER BY o.id`,
    [userId],
  );
  for (const o of rows) {
    const access = await computeSubscriptionAccess(o.id, email);
    // Con membresía de Whop y sin ningún cobro: prueba en curso (aunque ya esté cancelada).
    const neverCharged = Boolean(o.whop_membership_id) && !o.last_payment_at;
    if (access.status === 'trial' || (neverCharged && access.canAccess)) {
      return `«${o.name}» está en periodo de prueba. Podrás abrir otra empresa cuando se cobre su primer pago.`;
    }
    if (access.status !== 'active' || access.paymentIssue) {
      return `«${o.name}» tiene el pago pendiente. Págalo para poder abrir otra empresa.`;
    }
  }
  return null;
}

/** true si el usuario ya es dueño de alguna empresa (activa o eliminada): la siguiente se paga desde el inicio. */
async function userOwnsAnyOrganization(userId) {
  const { rows } = await pool.query(
    `SELECT (EXISTS (SELECT 1 FROM organization_members WHERE user_id = $1 AND role = 'owner')
             OR EXISTS (SELECT 1 FROM users WHERE id = $1 AND purged_organizations > 0)) AS owns`,
    [userId],
  );
  return Boolean(rows[0] && rows[0].owns);
}

/**
 * Cupo libre: empresa eliminada del usuario cuyo plan de Whop sigue vigente y aún no pasó a otra empresa.
 * El plan es por empresa: al eliminar una, su pago puede activar la siguiente empresa que cree.
 */
async function findFreeSlots(db, userId, { lock = false } = {}) {
  const { rows } = await db.query(
    `SELECT o.id, o.name, o.subscription_expires_at, o.whop_status
     FROM organizations o
     JOIN organization_members m ON m.organization_id = o.id AND m.user_id = $1 AND m.role = 'owner'
     WHERE o.deleted_at IS NOT NULL
       AND o.whop_membership_id IS NOT NULL
       AND o.whop_transferred_to IS NULL
       AND o.subscription_status = 'active'
       AND o.subscription_expires_at > now()
       AND COALESCE(o.whop_status, '') NOT IN ('canceled', 'cancelled', 'expired')
     ORDER BY o.subscription_expires_at DESC
     ${lock ? 'FOR UPDATE OF o' : ''}`,
    [userId],
  );
  return rows;
}

/** Pasa el plan de la empresa eliminada `fromId` a la empresa nueva `toId` (dentro de una transacción). */
async function transferSlot(client, fromId, toId) {
  await client.query(
    `UPDATE organizations n
        SET plan = s.plan,
            subscription_status = s.subscription_status,
            subscription_expires_at = s.subscription_expires_at,
            plan_activated_at = s.plan_activated_at,
            trial_started_at = COALESCE(s.trial_started_at, now()),
            last_payment_at = s.last_payment_at,
            whop_membership_id = s.whop_membership_id,
            whop_plan_id = s.whop_plan_id,
            whop_status = s.whop_status
       FROM organizations s
      WHERE n.id = $1 AND s.id = $2`,
    [toId, fromId],
  );
  await client.query(
    `UPDATE organizations
        SET whop_transferred_to = $2, whop_membership_id = NULL, whop_status = 'transferred',
            plan = 'free', subscription_status = 'expired', subscription_expires_at = now()
      WHERE id = $1`,
    [fromId, toId],
  );
}

const PURGE_AFTER_DAYS = 30;

/**
 * Oculta una empresa y desconecta sus integraciones (dentro de una transacción).
 * kind 'archived': se puede reactivar tal como estaba. kind 'deleted': definitivo; sus datos se borran
 * a los PURGE_AFTER_DAYS días (hasta entonces el dueño de KOVO puede recuperarla a mano).
 */
async function softDeleteOrganization(client, orgId, reason, userId, kind = 'archived') {
  const k = kind === 'deleted' ? 'deleted' : 'archived';
  await client.query(
    `UPDATE organizations
     SET deleted_at = now(), deleted_reason = $2, deleted_by = $3, shopify_shop_domain = NULL,
         deletion_kind = $4::varchar,
         purge_after = CASE WHEN $4::varchar = 'deleted' THEN now() + ($5::text || ' days')::interval ELSE NULL END
     WHERE id = $1`,
    [orgId, String(reason || '').slice(0, 1000), userId, k, String(PURGE_AFTER_DAYS)],
  );
  await client.query(
    `UPDATE shopify_connections SET status = 'disconnected', updated_at = now() WHERE organization_id = $1`,
    [orgId],
  );
  await purgeMetaForOrganization(client, orgId, { permanent: k === 'deleted' });
  await client.query(`DELETE FROM invitations WHERE organization_id = $1 AND accepted_at IS NULL`, [orgId]);
}

/**
 * Saca a todos los miembros de una empresa archivada o eliminada (pasan a otra empresa suya o su cuenta
 * queda inactiva). Al archivar se marcan para que vuelvan si se reactiva.
 */
async function removeAllMembers(orgId, { archive = false } = {}) {
  const members = (
    await pool.query(`SELECT user_id FROM organization_members WHERE organization_id = $1 AND is_active = true`, [orgId])
  ).rows;
  if (archive) {
    await pool.query(
      `UPDATE organization_members SET archived_active = true WHERE organization_id = $1 AND is_active = true`,
      [orgId],
    );
  }
  for (const m of members) {
    await removeMemberFromOrganization(m.user_id, orgId);
  }
}

/** Borra del todo las empresas eliminadas hace más de PURGE_AFTER_DAYS días (las tablas van en cascada). */
async function purgeDeletedOrganizations() {
  const { rows } = await pool.query(
    `SELECT id FROM organizations
     WHERE deletion_kind = 'deleted' AND purge_after IS NOT NULL AND purge_after < now()
       -- Si su plan sigue libre y vigente, se espera a que se use en otra empresa, se cancele o venza.
       AND NOT (whop_membership_id IS NOT NULL AND whop_transferred_to IS NULL
                AND subscription_status = 'active' AND subscription_expires_at > now())
     ORDER BY id LIMIT 50`,
  );
  let purged = 0;
  for (const r of rows) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE users SET purged_organizations = purged_organizations + 1
         WHERE id IN (SELECT user_id FROM organization_members WHERE organization_id = $1 AND role = 'owner')`,
        [r.id],
      );
      await client.query('UPDATE organizations SET whop_transferred_to = NULL WHERE whop_transferred_to = $1', [r.id]);
      await client.query('DELETE FROM organizations WHERE id = $1', [r.id]);
      await client.query('COMMIT');
      purged += 1;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      console.error(`[purge-orgs] no se pudo borrar la empresa ${r.id}:`, e.message);
    } finally {
      client.release();
    }
  }
  if (rows.length) console.log(`[purge-orgs] ${purged}/${rows.length} empresas eliminadas borradas del todo`);
  return purged;
}

async function computeSubscriptionAccess(organizationId, userEmail = '') {
  if (hasSubscriptionBypass(userEmail)) {
    return buildSubscriptionBypassAccess();
  }
  const { rows } = await pool.query(
    `SELECT trial_started_at, subscription_status, subscription_expires_at, whop_status, whop_plan_id, whop_membership_id,
            payment_failed_at, payment_failure_reason,
            ${OWNER_HAD_EARLIER_ORG_SQL} AS owner_had_earlier_org
     FROM organizations
     WHERE id = $1`,
    [organizationId],
  );
  const org = rows[0] || {};
  const now = new Date();
  const trialStartedAt = org.trial_started_at ? new Date(org.trial_started_at) : null;
  let trialEndsAt = trialStartedAt ? addUtcDays(trialStartedAt, TRIAL_DAYS) : null;
  const subscriptionExpiresAt = org.subscription_expires_at ? new Date(org.subscription_expires_at) : null;

  const hasActiveSubscription =
    String(org.subscription_status || '').toLowerCase() === 'active' &&
    subscriptionExpiresAt instanceof Date &&
    !Number.isNaN(subscriptionExpiresAt.getTime()) &&
    subscriptionExpiresAt > now;
  const hasActiveTrial = trialEndsAt instanceof Date && !Number.isNaN(trialEndsAt.getTime()) && trialEndsAt > now;
  // Prueba gratis de Whop (3 días con tarjeta): da acceso, pero aún no ha pagado
  const inWhopTrial = hasActiveSubscription && String(org.whop_status || '').toLowerCase() === 'trialing';

  let status = 'expired';
  let daysLeft = 0;
  if (inWhopTrial) {
    status = 'trial';
    trialEndsAt = subscriptionExpiresAt;
    daysLeft = daysLeftUntil(subscriptionExpiresAt, now);
  } else if (hasActiveSubscription) {
    status = 'active';
    daysLeft = daysLeftUntil(subscriptionExpiresAt, now);
  } else if (hasActiveTrial) {
    status = 'trial';
    daysLeft = daysLeftUntil(trialEndsAt, now);
  }

  return {
    status,
    daysLeft,
    trialEndsAt: trialEndsAt ? trialEndsAt.toISOString() : null,
    subscriptionExpiresAt: subscriptionExpiresAt ? subscriptionExpiresAt.toISOString() : null,
    canAccess: hasActiveSubscription || hasActiveTrial,
    /** Plan pagado actual (monthly, quarterly…); null en prueba o sin plan. */
    // Con un cobro fallido no hay plan vigente que cambiar: puede volver a pagar el mismo plan.
    currentPlan:
      status === 'active' && String(org.whop_status || '').toLowerCase() !== 'past_due'
        ? whopBilling.planKeyForPlanId(org.whop_plan_id)
        : null,
    /**
     * Nunca usó la prueba gratis (ni la de Kovo ni la de Whop) y es la primera empresa de su dueño:
     * el mensual empieza con 3 días gratis. De la segunda empresa en adelante se paga desde el inicio.
     */
    trialAvailable: !org.trial_started_at && !org.whop_membership_id && !org.owner_had_earlier_org,
    /** Empresa adicional del dueño: no tiene prueba gratis. */
    extraOrganization: Boolean(org.owner_had_earlier_org),
    /**
     * Último cobro fallido sin resolver: motivo de Whop y hasta cuándo puede pagar sin perder el acceso.
     * Se borra al cobrarse un pago.
     */
    paymentIssue: org.payment_failed_at
      ? {
          failedAt: new Date(org.payment_failed_at).toISOString(),
          reason: org.payment_failure_reason || null,
          graceEndsAt: addUtcDays(new Date(org.payment_failed_at), whopBilling.PAST_DUE_GRACE_DAYS).toISOString(),
        }
      : null,
  };
}

async function requireAccess(req, res, next) {
  try {
    const access = await computeSubscriptionAccess(req.organizationId, req.user?.email);
    if (!access.canAccess) {
      return res.status(403).json({
        error: access.trialAvailable
          ? 'Activa tu plan para usar Kovo.'
          : 'Tu periodo de prueba finalizo y tu suscripcion no esta activa. Activa o renueva tu plan para continuar.',
        code: 'subscription_required',
      });
    }
    req.subscriptionAccess = access;
    return next();
  } catch (e) {
    console.error('[requireAccess]', e);
    return res.status(500).json({ error: 'No se pudo validar el acceso de la suscripcion' });
  }
}

function requireRole(...allowed) {
  return (req, res, next) => {
    (async () => {
      try {
        const tier = await getRoleTier(req.user.userId, req.user.organizationId);
        if (!tier || !allowed.includes(tier)) {
          return res.status(403).json({ error: 'No tienes permisos para esta acción' });
        }
        next();
      } catch (e) {
        console.error('[requireRole]', e);
        return res.status(500).json({ error: 'Error de autorización' });
      }
    })();
  };
}

function scopeToOrganization(req, res, next) {
  req.organizationId = req.user.organizationId;
  return requireAccess(req, res, next);
}

app.use(
  '/api/shopify-v2',
  createShopifyV2Router({ pool, verifyToken, scopeToOrganization, requireRole }),
);

app.use(
  '/api/pancake',
  createPancakeRouter({ pool, verifyToken, scopeToOrganization, requireRole }),
);

app.use(
  '/api/dropi',
  createDropiRouter({ pool, verifyToken, scopeToOrganization, requireRole }),
);

// Plataformas: Whop del cliente como fuente de suscripciones e ingresos.
app.use(
  '/api/whop-data',
  require('./routes/whopData')({ pool, verifyToken, scopeToOrganization, requireRole }),
);

// Archivos por carpetas (privados). Mismo acceso que Presentaciones.
app.use(
  '/api/drive',
  require('./routes/drive').createDriveRouter({ pool, verifyToken, scopeToOrganization, requireRole, guard: presentacionesModule.founderOnly }),
);

app.use(
  '/api/archivos',
  require('./routes/archivos').createArchivosRouter({ pool, verifyToken, scopeToOrganization, guard: presentacionesModule.founderOnly }),
);

// Espacio personal (Finanzas): solo el dueño de la herramienta y solo dentro de su espacio personal.
app.use('/api/personal', require('./routes/personal')({ pool, verifyToken, scopeToOrganization }));

// Presentaciones (HTML propios para compartir) y dominio propio para sus enlaces.
app.use(
  '/api/presentaciones',
  presentacionesModule.createPresentacionesRouter({ pool, verifyToken, scopeToOrganization }),
);
app.use(
  '/api/dominio-propio',
  presentacionesModule.createDominioRouter({
    pool,
    verifyToken,
    scopeToOrganization,
    requireRole,
    domainCache: presentationDomainCache,
  }),
);

// Estado del sistema (capacidad y alertas): solo el dueño, en su empresa Kovo.
app.use(
  '/api/sistema',
  require('./routes/sistema').createSistemaRouter({
    pool,
    verifyToken,
    scopeToOrganization,
    proofsDir: COMMISSION_PAYMENT_PROOFS_DIR,
    getMailTransportInfo,
    shopifyApiVersion: process.env.SHOPIFY_API_VERSION || process.env.SHOPIFY_API_VERSTON || '2026-04',
    metaGraphVersion: process.env.META_GRAPH_VERSION || 'v26.0',
  }),
);

// Finanzas de ecommerce: cascada P&G con pedidos reales de Dropi, ajustes de costos y emparejado de productos.
app.use(
  '/api/fisico/finanzas',
  require('./routes/finanzasEcommerce')({ pool, verifyToken, scopeToOrganization, requireRole }),
);

// Control de gestión: costeos guardados, reglas y base de pedidos.
app.use(
  '/api/control-gestion',
  require('./routes/controlGestion')({ pool, verifyToken, scopeToOrganization, requireRole, fetchCampaignSpend: controlCampaignSpend }),
);

// Marketing para empresas de servicios: estrategia, producción, leads, pruebas y resultados.
app.use(
  '/api/marketing',
  require('./routes/marketing')({ pool, verifyToken, scopeToOrganization, requireRole, fetchCampaignSpend: controlCampaignSpend }),
);

// Venta para empresas de servicios: pipeline, seguimiento, propuestas, objeciones y resultados.
app.use(
  '/api/venta',
  require('./routes/venta')({ pool, verifyToken, scopeToOrganization, requireRole, fetchCampaignSpend: controlCampaignSpend }),
);

// Motor creativo para empresas de servicios y su conector de Claude (OAuth + MCP en /mcp).
const motorCreativo = require('./motor/datos').createMotor({ pool, fetchCampaignSpend: controlCampaignSpend });
app.use(
  '/api/motor-creativo',
  require('./routes/motorCreativo')({ pool, motor: motorCreativo, verifyToken, scopeToOrganization, requireRole }),
);
const cerebroMarketing = require('./motor/cerebro').createCerebro({ pool });
const baseMarketing = require('./motor/base').createBase({ pool });
const agentesMarketing = require('./motor/agentes').createAgentes({ pool });
app.use(
  '/api/agentes',
  require('./routes/agentes')({ pool, agentes: agentesMarketing, verifyToken, scopeToOrganization, requireRole }),
);
// Automatización de procesos (servicios): reservas de Cal.com → prospectos del CRM de Pancake.
const automatizacionProcesos = require('./automatizacion/calcomCrm').createAutomatizacion({ pool });
const correosAutomaticos = require('./automatizacion/correos').createCorreos({ pool });
{
  const { createAutomatizacionRouter, createAutomatizacionWebhook } = require('./routes/automatizacion');
  app.use('/api/auto', createAutomatizacionWebhook({ automatizacion: automatizacionProcesos, correos: correosAutomaticos }));
  app.use('/api/automatizacion', createAutomatizacionRouter({ pool, automatizacion: automatizacionProcesos, correos: correosAutomaticos, verifyToken, scopeToOrganization, requireRole }));
}
const iaMarketing = require('./motor/ia').createIa({ pool });
app.use(
  '/api/cerebro',
  require('./routes/cerebro')({ pool, cerebro: cerebroMarketing, base: baseMarketing, verifyToken, scopeToOrganization, requireRole }),
);
const creativosIa = require('./motor/creativos').createCreativos({ pool, ia: iaMarketing, cerebro: cerebroMarketing });
app.use('/api/ia', require('./routes/ia')({ pool, ia: iaMarketing, creativos: creativosIa, verifyToken, scopeToOrganization, requireRole }));
app.use('/api/kie', require('./routes/kie')({ pool, kie: require('./motor/kie').createKie({ pool }), verifyToken, scopeToOrganization, requireRole }));
app.use(require('./routes/claudeConector')({ pool, motor: motorCreativo, cerebro: cerebroMarketing, base: baseMarketing, agentes: agentesMarketing, verifyToken, getRoleTier, computeSubscriptionAccess }));

// Proyectos en curso para empresas de servicios: etapas, entregas, tareas y horas.
app.use('/api/proyectos', require('./routes/proyectos')({ pool, verifyToken, scopeToOrganization, requireRole }));
app.use('/api/organigrama', require('./routes/organigrama')({ pool, verifyToken, scopeToOrganization, requireRole }));

// Productos físicos: gastos fijos, logística manual y complementaria, resumen para Panel CEO.
app.use(
  '/api/fisico',
  require('./routes/negocioFisico')({ pool, verifyToken, scopeToOrganization, requireRole }),
);

/** Embudos de venta: contexto de Shopify (zona horaria, moneda, pedidos con estado Kovo) para el cálculo. */
async function embudosShopContext(organizationId) {
  const row = await getActiveShopifyConnection(pool, organizationId);
  if (!row) return { connected: false };
  const sr = await shopifyRequest(row.shop_domain, row.access_token, 'shop.json?fields=iana_timezone,currency');
  const shop = (sr.ok && sr.data && sr.data.shop) || {};
  return {
    connected: true,
    timezone: shop.iana_timezone ? String(shop.iana_timezone) : 'America/Bogota',
    currency: shop.currency ? String(shop.currency) : null,
    async loadOrders(minIso, maxIso) {
      const qs = new URLSearchParams();
      qs.set('status', 'any');
      qs.set('fields', 'id,created_at,total_price,currency,landing_site,referring_site,source_name,note_attributes,phone,shipping_address,billing_address');
      qs.set('created_at_min', minIso);
      qs.set('created_at_max', maxIso);
      const r = await shopifyFetchAllOrders(row.shop_domain, row.access_token, qs);
      if (!r.ok) return { ok: false, error: r.error || 'Error leyendo pedidos de Shopify', orders: [] };
      const ids = r.orders.map((o) => Number(o.id)).filter((n) => Number.isFinite(n));
      let local = new Map();
      try {
        local = await loadLocalFieldsMap(organizationId, ids);
      } catch (e) {
        if (!(e && e.code === '42P01')) throw e;
      }
      const orders = r.orders.map((o) => {
        const lf = local.get(Number(o.id));
        const landingSite = o.landing_site != null ? String(o.landing_site) : '';
        const utm = {
          ...extractUtmParamsFromUrl(o.referring_site != null ? String(o.referring_site) : ''),
          ...extractUtmParamsFromUrl(landingSite),
          ...utmFromNoteAttributes(o.note_attributes),
        };
        return {
          id: o.id,
          createdAt: o.created_at,
          total: Number(o.total_price) || 0,
          landingSite,
          sourceName: o.source_name || '',
          phone: (o.shipping_address && o.shipping_address.phone) || o.phone || (o.billing_address && o.billing_address.phone) || '',
          utm,
          estado: mergeDisplayedOrderEstado(lf?.internal_status, lf?.motico_status),
        };
      });
      return { ok: true, orders };
    },
  };
}

/** Embudos de venta: cuentas publicitarias y token de Meta, o null si no hay conexión. */
async function embudosMetaContext(organizationId) {
  let row;
  try {
    row = await ensureValidMetaTokenForOrg(pool, META_GRAPH_VERSION, organizationId);
  } catch (e) {
    return { connected: true, reason: `No se pudo validar el acceso a Meta: ${e.message}` };
  }
  if (!row) return null;
  if (!String(row.access_token || '').trim()) {
    return { connected: true, reason: 'La conexión de Meta no tiene un token válido: vuelve a conectarla en Conexión Meta ADS.' };
  }
  const resolved = resolveAdAccountIdsForRequest(undefined, row.selected_ad_account_ids);
  if (!resolved.ok || !resolved.actIds.length) {
    return { connected: true, reason: 'No hay cuentas publicitarias seleccionadas: elígelas en Conexión Meta ADS.' };
  }
  return {
    connected: true,
    actIds: resolved.actIds,
    accessToken: row.access_token,
    run: (fn) => runWithMetaApiContext(metaApiCtxFromRow(row, organizationId), fn),
  };
}

app.use(
  '/api/embudos',
  createEmbudosRouter({
    pool,
    verifyToken,
    scopeToOrganization,
    requireModuleAccess,
    requireRole,
    getShopContext: embudosShopContext,
    getMetaContext: embudosMetaContext,
  }),
);

/** Nombre de producto estable para guardar y buscar (minúsculas, sin acentos, espacios colapsados). */
function normalizeCalculadoraProductName(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function calculadoraCalculoRowToJson(r) {
  return {
    id: r.id,
    created_at: r.created_at ? new Date(r.created_at).toISOString() : null,
    updated_at: r.updated_at != null ? new Date(r.updated_at).toISOString() : null,
    inputs_json: r.inputs_json,
    kpis_json: r.kpis_json,
    currency: r.currency,
    notes: r.notes,
  };
}

/** KPIs de mezcla al guardar (CPA / ROAS “objetivo” ponderados, nivel embudo generado). */
function mixObjetivoPonderadoFromKpisJson(kpisJson) {
  try {
    const o = kpisJson && typeof kpisJson === 'object' && !Array.isArray(kpisJson) ? kpisJson : {};
    const mix = o.mix && typeof o.mix === 'object' && !Array.isArray(o.mix) ? o.mix : {};
    const cpa = Number(mix.cpaPonderado);
    const roasRaw = mix.roasPonderado;
    const roas = roasRaw == null || roasRaw === '' ? NaN : Number(roasRaw);
    return {
      cpa_objetivo_ponderado: Number.isFinite(cpa) && cpa > 0 ? cpa : null,
      roas_objetivo_ponderado: Number.isFinite(roas) && roas > 0 ? roas : null,
    };
  } catch {
    return { cpa_objetivo_ponderado: null, roas_objetivo_ponderado: null };
  }
}

/** Acceso por módulo (misma lógica que module_access en sesión). null = acceso total. */
function requireModuleAccess(moduleId) {
  const mid = String(moduleId || '').trim();
  return (req, res, next) => {
    (async () => {
      try {
        if (!mid) {
          return res.status(500).json({ error: 'Módulo no configurado' });
        }
        const roleTier = await getRoleTier(req.user.userId, req.user.organizationId);
        const access = await resolveModuleAccessForSession(
          req.user.organizationId,
          req.user.role,
          roleTier,
          req.user.userId,
        );
        if (access === null) return next();
        if (Array.isArray(access) && access.includes(mid)) return next();
        return res.status(403).json({ error: 'No tienes acceso a este módulo' });
      } catch (e) {
        console.error('[requireModuleAccess]', e);
        return res.status(500).json({ error: 'Error de autorización' });
      }
    })();
  };
}

function normalizeEmail(email) {
  return String(email || '')
    .trim()
    .toLowerCase();
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/** El token lleva la empresa activa (o) para que cada pestaña o dispositivo trabaje en su empresa. */
function issueToken(userId, organizationId) {
  const payload = organizationId ? { userId, o: Number(organizationId) } : { userId };
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES });
}

/** Modelos de negocio: deciden qué módulos ve la empresa en el menú (frontend/src/businessModels.ts). */
const BUSINESS_MODELS = ['fisico', 'servicio', 'plataforma', 'coaching'];
/** Variantes de productos físicos: cambia el grupo Inventario y compras del menú. */
const PHYSICAL_VARIANTS = ['dropshipping', 'propio'];
/** Espacio personal del dueño de la herramienta (Finanzas, más adelante Salud): no es una empresa ni se elige al crear una. */
const PERSONAL_MODEL = 'personal';

/** Lee modelo y variante del body. Sin modelo: productos físicos con producto propio (lo de siempre). */
function parseBusinessModel(body) {
  const rawModel = String(body?.business_model || '').trim();
  const model = rawModel || 'fisico';
  if (!BUSINESS_MODELS.includes(model)) return { error: 'Modelo de negocio no válido' };
  if (model !== 'fisico') return { model, variant: null };
  const rawVariant = String(body?.physical_variant || '').trim();
  const variant = rawVariant || 'propio';
  if (!PHYSICAL_VARIANTS.includes(variant)) return { error: 'Elige dropshipping o producto propio' };
  return { model, variant };
}

/** Sesión del usuario en una empresa; sin organizationId, la última empresa que usó. */
/** Foto de usuario: vacía (sin foto) o imagen pequeña en data URL. */
function parseUserPhoto(raw) {
  if (raw === null || raw === undefined || raw === '') return { photo: null };
  if (typeof raw !== 'string' || raw.length > 600000) return { error: 'La foto es demasiado grande (máx. ~450 KB).' };
  if (!/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(raw)) return { error: 'Formato no válido: usa PNG, JPG o WebP.' };
  return { photo: raw };
}

async function buildSessionPayload(userId, organizationId) {
  const uq = await pool.query(
    `SELECT u.id, u.name, u.email, u.created_at, u.organization_id, u.role, u.timezone, u.timezone_auto, u.photo_data_url
     FROM users u WHERE u.id = $1 AND u.is_active = true`,
    [userId],
  );
  const u = uq.rows[0];
  if (!u) return null;
  const orgId = organizationId || u.organization_id;
  const membership = orgId ? await getMembership(u.id, orgId) : null;
  if (!membership || !membership.is_active) return null;
  u.role = membership.role;
  const oq = await pool.query(
    'SELECT id, name, slug, plan, country_code, currency_code, business_model, physical_variant, needs_setup, model_chosen FROM organizations WHERE id = $1',
    [orgId],
  );
  const org = oq.rows[0];
  if (!org) return null;
  const limits = await getUsageSnapshot(org.id);
  const role_tier = (await getRoleTier(u.id, org.id)) || 'member';
  const module_access = await resolveModuleAccessForSession(org.id, u.role, role_tier, u.id);
  return {
    user: {
      id: u.id,
      name: u.name,
      email: u.email,
      photo_data_url: u.photo_data_url || null,
      created_at: u.created_at,
      timezone: userTz.isValidTimeZone(u.timezone) ? String(u.timezone) : null,
      timezone_auto: u.timezone_auto !== false,
      timezone_effective: userTz.effectiveTimezone(u.timezone, org.country_code),
    },
    organization: {
      id: org.id,
      name: org.name,
      slug: org.slug,
      plan: org.plan,
      country_code: org.country_code || null,
      currency_code: org.currency_code || 'COP',
      business_model:
        BUSINESS_MODELS.includes(org.business_model) || org.business_model === PERSONAL_MODEL ? org.business_model : 'fisico',
      physical_variant: PHYSICAL_VARIANTS.includes(org.physical_variant) ? org.physical_variant : null,
      needs_setup: org.needs_setup === true,
      model_chosen: org.model_chosen === true,
    },
    role: u.role,
    role_tier,
    limits,
    module_access,
  };
}

const META_GRAPH_VERSION = process.env.META_GRAPH_VERSION || 'v26.0';
const META_APP_ID_ENV = String(process.env.META_APP_ID || '').replace(/\s/g, '');
const META_APP_SECRET_ENV = String(process.env.META_APP_SECRET || '').trim();
const META_REDIRECT_URI_ENV = String(process.env.META_REDIRECT_URI || '').trim();

/** @returns {string} base del frontend para redirigir tras OAuth Meta */
function metaOAuthPublicBaseUrl() {
  const b = String(process.env.PUBLIC_APP_URL || '').trim().replace(/\/$/, '');
  if (b) return b;
  return 'http://localhost:5173';
}

/** @param {Record<string, string | undefined>} params query (meta_oauth, reason, …) */
function redirectMetaOAuthBrowser(res, params) {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v != null && String(v).length > 0) q.set(k, String(v));
  });
  const qs = q.toString();
  res.redirect(302, `${metaOAuthPublicBaseUrl()}/conexion-meta${qs ? `?${qs}` : ''}`);
}

async function fetchMetaGraphUserDisplayName(graphVersion, userAccessToken) {
  try {
    const meUrl = new URL(`https://graph.facebook.com/${graphVersion}/me`);
    meUrl.searchParams.set('fields', 'name');
    meUrl.searchParams.set('access_token', userAccessToken);
    const meRes = await fetch(meUrl);
    const me = await meRes.json().catch(() => ({}));
    if (meRes.ok && me.name && String(me.name).trim()) return String(me.name).trim();
  } catch {
    /* ignore */
  }
  return null;
}

/**
 * Valida App ID + App Secret contra la Graph API (client_credentials).
 * Si se envía accessToken, valida con debug_token (mismo flujo para token de
 * usuario de corta/larga duración y para System User Token de Business Manager).
 * El nombre mostrado se intenta leer con GET /me; si falla (p. ej. algunos
 * tokens de sistema), se usa un valor por defecto.
 */
async function verifyMetaWithGraphApi(appId, appSecret, accessToken) {
  const id = String(appId || '').replace(/\s/g, '');
  const secret = String(appSecret || '').trim();
  const userToken = accessToken ? String(accessToken).trim() : '';

  if (!/^\d+$/.test(id) || id.length < 8 || id.length > 22) {
    const e = new Error('invalid');
    e.code = 'invalid_credentials';
    throw e;
  }
  if (secret.length < 8) {
    const e = new Error('invalid');
    e.code = 'invalid_credentials';
    throw e;
  }

  const tokenUrl = new URL(`https://graph.facebook.com/${META_GRAPH_VERSION}/oauth/access_token`);
  tokenUrl.searchParams.set('client_id', id);
  tokenUrl.searchParams.set('client_secret', secret);
  tokenUrl.searchParams.set('grant_type', 'client_credentials');

  let tokenRes;
  try {
    tokenRes = await fetch(tokenUrl);
  } catch {
    const e = new Error('network');
    e.code = 'network';
    throw e;
  }

  const tokenBody = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokenBody.access_token) {
    const e = new Error('invalid');
    e.code = 'invalid_credentials';
    throw e;
  }

  let accountName = `Cuenta publicitaria · App ${id.slice(-4)}`;

  if (userToken.length > 0) {
    if (userToken.length < 30) {
      const e = new Error('token');
      e.code = 'token_expired';
      throw e;
    }
    const debugUrl = new URL(`https://graph.facebook.com/${META_GRAPH_VERSION}/debug_token`);
    debugUrl.searchParams.set('input_token', userToken);
    /** Meta admite token de app (OAuth) o app_id|app_secret; este último suele ser el más fiable para debug_token. */
    debugUrl.searchParams.set('access_token', `${id}|${secret}`);

    let debugRes;
    try {
      debugRes = await fetch(debugUrl);
    } catch {
      const e = new Error('network');
      e.code = 'network';
      throw e;
    }

    const debugBody = await debugRes.json().catch(() => ({}));
    const d = debugBody.data;
    /** Meta puede devolver OAuthException en la raíz ({ error }) o dentro de data ({ data.error }). */
    const fbErr = debugBody.error || (d && d.error);
    const errCode = fbErr && fbErr.code;
    const tokenOk = debugRes.ok && d && d.is_valid === true;

    if (!tokenOk) {
      const e = new Error('token');
      if (errCode === 190) {
        e.code = 'token_expired';
      } else if (errCode === 200) {
        e.code = 'permissions';
      } else if (
        d &&
        d.is_valid === false &&
        d.app_id != null &&
        String(d.app_id) !== String(id)
      ) {
        e.code = 'permissions';
      } else {
        e.code = 'invalid_credentials';
      }
      throw e;
    }

    const graphTokenType = d && d.type != null ? String(d.type).toUpperCase() : '';
    if (graphTokenType === 'SYSTEM_USER') {
      accountName = `Usuario del sistema · App ${id.slice(-4)}`;
    }

    try {
      const meUrl = new URL(`https://graph.facebook.com/${META_GRAPH_VERSION}/me`);
      meUrl.searchParams.set('fields', 'name');
      meUrl.searchParams.set('access_token', userToken);
      const meRes = await fetch(meUrl);
      const me = await meRes.json().catch(() => ({}));
      if (meRes.ok && me.name && String(me.name).trim()) {
        accountName = String(me.name).trim();
      }
    } catch {
      /* mantener nombre por defecto (p. ej. System User sin /me como usuario) */
    }
  }

  return { accountName };
}

function parseAdAccountIdsFromDb(val) {
  if (val == null) return [];
  if (Array.isArray(val)) return val.map((x) => String(x)).filter(Boolean);
  if (typeof val === 'string') {
    try {
      const j = JSON.parse(val);
      return Array.isArray(j) ? j.map((x) => String(x)).filter(Boolean) : [];
    } catch {
      return [];
    }
  }
  return [];
}

/** Log estructurado de errores Graph API (Meta Marketing). */
function logMetaGraphApiError(context, details = {}) {
  const fb = details.fb && typeof details.fb === 'object' ? details.fb : null;
  console.error(`[meta-graph] ${context}`, {
    httpStatus: details.httpStatus ?? null,
    code: fb?.code ?? details.code ?? null,
    message: fb?.message ?? details.message ?? null,
    error_subcode: fb?.error_subcode ?? details.error_subcode ?? null,
    type: fb?.type ?? null,
    fbtrace_id: fb?.fbtrace_id ?? null,
    ...details,
    fb: fb || undefined,
  });
}

/** @param {string | undefined} queryAdAccountId */
function resolveAdAccountIdsForRequest(queryAdAccountId, storedRawIds) {
  const all = parseAdAccountIdsFromDb(storedRawIds)
    .map((id) => normalizeActId(id))
    .filter(Boolean);
  const allowed = new Set(all);
  const q = queryAdAccountId != null ? String(queryAdAccountId).trim() : '';
  if (!q) {
    return { ok: true, actIds: all };
  }
  const one = normalizeActId(q);
  if (!one || !allowed.has(one)) {
    return { ok: false, actIds: [], code: 'invalid_ad_account' };
  }
  return { ok: true, actIds: [one] };
}

function shiftYmdString(ymdStr, deltaDays) {
  const parsed = parseIsoDateYmd(ymdStr);
  if (!parsed || !Number.isFinite(deltaDays)) return ymdStr;
  const dt = new Date(Date.UTC(parsed.y, parsed.m - 1, parsed.d, 12, 0, 0, 0));
  dt.setUTCDate(dt.getUTCDate() + Math.trunc(deltaDays));
  return `${String(dt.getUTCFullYear()).padStart(4, '0')}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate(),
  ).padStart(2, '0')}`;
}

function metaSnapshotTodayYmd(timezone) {
  const ymd = shopCalendarYmdFromInstant(Date.now(), timezone || META_SNAPSHOT_TIMEZONE);
  return gananciaDiariaYmdKey(ymd);
}

function metaSnapshotTargetYmd(timezone) {
  return shiftYmdString(metaSnapshotTodayYmd(timezone), -1);
}

function metaSnapshotRollingDaysForPeriod(periodRaw) {
  const period = String(periodRaw || '').trim().toLowerCase();
  if (period === 'hoy' || period === 'ayer') return 1;
  if (period === '3d') return 3;
  if (period === '7d' || period === 'custom') return 7;
  if (period === '14d') return 14;
  if (period === '30d') return 30;
  return 7;
}

function normalizeMetaSnapshotTotals(raw) {
  const impressions = Number(raw?.impressions) || 0;
  const clicks = Number(raw?.clicks) || 0;
  const spend = Number(raw?.spend) || 0;
  const purchases = Number(raw?.purchases) || 0;
  const revenue = Number(raw?.revenue) || 0;
  const cpm = impressions > 0 ? (spend / impressions) * 1000 : 0;
  const cpc = clicks > 0 ? spend / clicks : 0;
  const ctr = impressions > 0 ? (clicks / impressions) * 100 : 0;
  const roas = spend > 0 && revenue > 0 ? revenue / spend : 0;
  const cpa = purchases > 0 ? spend / purchases : 0;
  return { impressions, clicks, spend, purchases, revenue, cpm, cpc, ctr, roas, cpa };
}

function aggregateMetaSnapshotRows(rows) {
  const base = { impressions: 0, clicks: 0, spend: 0, purchases: 0, revenue: 0 };
  for (const row of rows || []) {
    base.impressions += Number(row?.impressions) || 0;
    base.clicks += Number(row?.clicks) || 0;
    base.spend += Number(row?.spend) || 0;
    base.purchases += Number(row?.purchases) || 0;
    base.revenue += Number(row?.revenue) || 0;
  }
  return normalizeMetaSnapshotTotals(base);
}

async function upsertMetaDailySnapshotRow(organizationId, snapshotDate, payload) {
  try {
    const totals = normalizeMetaSnapshotTotals(payload);
    await pool.query(
      `INSERT INTO meta_daily_snapshots (
         organization_id, snapshot_date, impressions, clicks, spend, purchases, revenue, cpm, cpc, ctr, roas, cpa,
         currency, ad_account_ids, partial_errors, source, fetched_at, updated_at
       ) VALUES (
         $1, $2::date, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
         $13, $14::jsonb, $15::jsonb, $16, now(), now()
       )
       ON CONFLICT (organization_id, snapshot_date) DO UPDATE SET
         impressions = EXCLUDED.impressions,
         clicks = EXCLUDED.clicks,
         spend = EXCLUDED.spend,
         purchases = EXCLUDED.purchases,
         revenue = EXCLUDED.revenue,
         cpm = EXCLUDED.cpm,
         cpc = EXCLUDED.cpc,
         ctr = EXCLUDED.ctr,
         roas = EXCLUDED.roas,
         cpa = EXCLUDED.cpa,
         currency = EXCLUDED.currency,
         ad_account_ids = EXCLUDED.ad_account_ids,
         partial_errors = EXCLUDED.partial_errors,
         source = EXCLUDED.source,
         fetched_at = EXCLUDED.fetched_at,
         updated_at = now()`,
      [
        organizationId,
        String(snapshotDate),
        totals.impressions,
        totals.clicks,
        totals.spend,
        totals.purchases,
        totals.revenue,
        totals.cpm,
        totals.cpc,
        totals.ctr,
        totals.roas,
        totals.cpa,
        payload?.currency ? String(payload.currency) : null,
        JSON.stringify(Array.isArray(payload?.ad_account_ids) ? payload.ad_account_ids : []),
        JSON.stringify(Array.isArray(payload?.partial_errors) ? payload.partial_errors : []),
        payload?.source ? String(payload.source) : 'meta_cron',
      ],
    );
    return true;
  } catch (e) {
    if (e && e.code === '42P01') {
      console.warn('[meta-snapshot] Tabla meta_daily_snapshots no existe. Reinicia para ejecutar initDb.');
      return false;
    }
    throw e;
  }
}

async function loadMetaDailySnapshotsForRange(organizationId, sinceYmd, untilYmd) {
  try {
    const { rows } = await pool.query(
      `SELECT snapshot_date, impressions, clicks, spend, purchases, revenue, cpm, cpc, ctr, roas, cpa, currency, fetched_at
       FROM meta_daily_snapshots
       WHERE organization_id = $1
         AND snapshot_date >= $2::date
         AND snapshot_date <= $3::date
       ORDER BY snapshot_date ASC`,
      [organizationId, String(sinceYmd), String(untilYmd)],
    );
    return rows.map((r) => ({
      snapshot_date: String(r.snapshot_date).slice(0, 10),
      impressions: Number(r.impressions) || 0,
      clicks: Number(r.clicks) || 0,
      spend: Number(r.spend) || 0,
      purchases: Number(r.purchases) || 0,
      revenue: Number(r.revenue) || 0,
      cpm: Number(r.cpm) || 0,
      cpc: Number(r.cpc) || 0,
      ctr: Number(r.ctr) || 0,
      roas: Number(r.roas) || 0,
      cpa: Number(r.cpa) || 0,
      currency: r.currency ? String(r.currency) : '',
      fetched_at: r.fetched_at ? new Date(r.fetched_at).toISOString() : null,
    }));
  } catch (e) {
    if (e && e.code === '42P01') return [];
    throw e;
  }
}

async function loadMetaLatestDailySnapshot(organizationId) {
  try {
    const { rows } = await pool.query(
      `SELECT snapshot_date, impressions, clicks, spend, purchases, revenue, cpm, cpc, ctr, roas, cpa, currency, fetched_at
       FROM meta_daily_snapshots
       WHERE organization_id = $1
       ORDER BY snapshot_date DESC
       LIMIT 1`,
      [organizationId],
    );
    if (!rows.length) return null;
    const r = rows[0];
    return {
      snapshot_date: String(r.snapshot_date).slice(0, 10),
      impressions: Number(r.impressions) || 0,
      clicks: Number(r.clicks) || 0,
      spend: Number(r.spend) || 0,
      purchases: Number(r.purchases) || 0,
      revenue: Number(r.revenue) || 0,
      cpm: Number(r.cpm) || 0,
      cpc: Number(r.cpc) || 0,
      ctr: Number(r.ctr) || 0,
      roas: Number(r.roas) || 0,
      cpa: Number(r.cpa) || 0,
      currency: r.currency ? String(r.currency) : '',
      fetched_at: r.fetched_at ? new Date(r.fetched_at).toISOString() : null,
    };
  } catch (e) {
    if (e && e.code === '42P01') return null;
    throw e;
  }
}

async function buildMetaSnapshotFallbackForPeriod(organizationId, period) {
  const periodNorm = String(period || '').trim().toLowerCase();
  const todayYmd = metaSnapshotTodayYmd(META_SNAPSHOT_TIMEZONE);
  let untilYmd = shiftYmdString(todayYmd, -1);
  let sinceYmd;
  if (periodNorm === 'este_ano') {
    sinceYmd = `${todayYmd.slice(0, 4)}-01-01`;
  } else {
    const days = metaSnapshotRollingDaysForPeriod(period);
    sinceYmd = shiftYmdString(untilYmd, -(days - 1));
  }
  let rows = await loadMetaDailySnapshotsForRange(organizationId, sinceYmd, untilYmd);
  let usedLatestFallback = false;
  if (!rows.length) {
    const latest = await loadMetaLatestDailySnapshot(organizationId);
    if (latest) {
      rows = [latest];
      sinceYmd = latest.snapshot_date;
      untilYmd = latest.snapshot_date;
      usedLatestFallback = true;
    }
  }
  const totals = aggregateMetaSnapshotRows(rows);
  const fetchedAt = rows.length
    ? rows
        .map((r) => Date.parse(String(r.fetched_at || '')))
        .filter((n) => Number.isFinite(n))
        .sort((a, b) => b - a)[0]
    : null;
  return {
    ok: rows.length > 0,
    rows,
    totals,
    sinceYmd,
    untilYmd,
    usedLatestFallback,
    fetchedAt: Number.isFinite(fetchedAt) ? new Date(fetchedAt).toISOString() : null,
  };
}

function metaApiCtxFromRow(row, organizationId) {
  return {
    pool,
    connectionId: row && row.id,
    organizationId,
    accessToken: row && row.access_token,
  };
}

function insightsPayloadFromSnapshot(snap, level, period, datePreset, actIds) {
  return {
    live: false,
    snapshot: true,
    level,
    datePreset,
    period,
    adAccountId: actIds && actIds.length === 1 ? actIds[0] : null,
    fetchedAt: snap.fetchedAt || new Date().toISOString(),
    totals: snap.totals,
    accountTotals: snap.totals,
    rows: [],
    partialErrors: [
      {
        source: 'meta_snapshot',
        error: 'Datos de respaldo; actualización live en curso.',
      },
    ],
    snapshot_window: {
      since: snap.sinceYmd,
      until: snap.untilYmd,
      used_latest_fallback: snap.usedLatestFallback,
    },
    snapshot_rows: snap.rows.length,
  };
}

function funnelPayloadFromSnapshot(snap, period, datePreset, actIds) {
  const t = snap.totals;
  const linkClicks = Math.round(t.clicks);
  const purchases = Math.round(t.purchases);
  const stages = [
    { key: 'imp', label: 'Impresiones', people: Math.round(t.impressions) },
    { key: 'clk', label: 'Clics', people: linkClicks },
    { key: 'pur', label: 'Compras', people: purchases },
  ];
  return {
    live: false,
    snapshot: true,
    datePreset,
    period,
    adAccountId: actIds && actIds.length === 1 ? actIds[0] : null,
    fetchedAt: snap.fetchedAt || new Date().toISOString(),
    stages,
    drops: [],
    spend: t.spend,
    revenue: t.revenue,
    impressions: t.impressions,
    purchases,
    linkClicks,
    convRate: linkClicks > 0 ? (purchases / linkClicks) * 100 : 0,
    cpa: t.cpa,
    roas: t.roas,
    partialErrors: [{ source: 'meta_snapshot', error: 'Embudo desde respaldo; actualización en curso.' }],
  };
}

function adsFunnelPanelPayloadFromSnapshot(snap, period, datePreset, actIds) {
  const funnel = funnelPayloadFromSnapshot(snap, period, datePreset, actIds);
  const t = snap.totals;
  const totals = {
    impressions: t.impressions,
    clicks: t.clicks,
    spend: t.spend,
    purchases: t.purchases,
    revenue: t.revenue,
    cpm: t.cpm,
    cpc: t.cpc,
    ctr: t.ctr,
    roas: t.roas,
    cpa: t.cpa,
  };
  const daily = (snap.rows || []).map((r) => ({
    date_start: r.snapshot_date,
    impressions: r.impressions,
    clicks: r.clicks,
    spend: r.spend,
    purchases: r.purchases,
    revenue: r.revenue,
    cpc: r.cpc,
    cpm: r.cpm,
    ctr: r.ctr,
    roas: r.roas,
    convPct: r.clicks > 0 ? (r.purchases / r.clicks) * 100 : 0,
  }));
  return {
    live: false,
    snapshot: true,
    period,
    datePreset,
    adAccountId: actIds && actIds.length === 1 ? actIds[0] : null,
    fetchedAt: funnel.fetchedAt,
    funnel: {
      stages: funnel.stages,
      drops: funnel.drops,
      spend: funnel.spend,
      revenue: funnel.revenue,
      impressions: funnel.impressions,
      purchases: funnel.purchases,
      linkClicks: funnel.linkClicks,
      convRate: funnel.convRate,
      cpa: funnel.cpa,
      roas: funnel.roas,
    },
    totals,
    adsRows: [],
    daily,
    kpi: {
      ctr: totals.ctr,
      cpc: totals.cpc,
      convRate: totals.clicks > 0 ? (totals.purchases / totals.clicks) * 100 : 0,
    },
    partialErrors: funnel.partialErrors,
  };
}

async function fetchLiveMetaInsightsPayload(organizationId, row, level, period, datePreset, actIds) {
  return runWithMetaApiContext(metaApiCtxFromRow(row, organizationId), async () => {
    const allRows = [];
    const partialErrors = [];
    const fetchCatalog = level === 'campaigns';
    const [accountTotalsRes, catalogRes] = await Promise.all([
      fetchAccountTotalsForAdAccountsPreset(actIds, row.access_token, datePreset),
      fetchCatalog
        ? fetchCampaignCatalogForAdAccounts(actIds, row.access_token)
        : Promise.resolve({ ok: true, rows: [], partialErrors: [] }),
    ]);
    for (const pe of accountTotalsRes.partialErrors || []) partialErrors.push(pe);
    for (const pe of catalogRes.partialErrors || []) partialErrors.push(pe);

    for (const actId of actIds) {
      const norm = normalizeActId(actId);
      const r = await fetchInsightsForAdAccount(norm, row.access_token, level, datePreset);
      if (!r.ok) {
        partialErrors.push({ adAccountId: norm, error: r.error || 'Error desconocido' });
        continue;
      }
      allRows.push(...r.rows);
    }

    if (fetchCatalog && Array.isArray(catalogRes.rows) && catalogRes.rows.length && allRows.length) {
      const catalogById = new Map(catalogRes.rows.map((c) => [String(c.id), c]));
      for (const insightRow of allRows) {
        const cat = catalogById.get(String(insightRow.id));
        if (!cat) continue;
        if (cat.status) insightRow.status = cat.status;
        if (cat.name && (!insightRow.name || insightRow.name === '(sin nombre)')) {
          insightRow.name = cat.name;
        }
      }
    }

    const totals = allRows.reduce(
      (acc, x) => ({
        impressions: acc.impressions + x.impressions,
        clicks: acc.clicks + x.clicks,
        spend: acc.spend + x.spend,
        purchases: acc.purchases + x.purchases,
        revenue: acc.revenue + x.revenue,
      }),
      { impressions: 0, clicks: 0, spend: 0, purchases: 0, revenue: 0 },
    );
    totals.cpm = totals.impressions > 0 ? (totals.spend / totals.impressions) * 1000 : 0;
    totals.cpc = totals.clicks > 0 ? totals.spend / totals.clicks : 0;
    totals.ctr = totals.impressions > 0 ? (totals.clicks / totals.impressions) * 100 : 0;
    totals.roas = totals.spend > 0 && totals.revenue > 0 ? totals.revenue / totals.spend : 0;
    totals.cpa = totals.purchases > 0 ? totals.spend / totals.purchases : 0;

    const accountTotals =
      accountTotalsRes.ok && accountTotalsRes.totals ? accountTotalsRes.totals : null;

    if (allRows.length === 0) {
      const snap = await buildMetaSnapshotFallbackForPeriod(organizationId, period);
      if (snap.ok) {
        const payload = insightsPayloadFromSnapshot(snap, level, period, datePreset, actIds);
        if (accountTotals) payload.accountTotals = accountTotals;
        if (fetchCatalog && Array.isArray(catalogRes.rows) && catalogRes.rows.length) {
          payload.allCampaignRows = catalogRes.rows;
        }
        return payload;
      }
    }

    return {
      live: true,
      snapshot: false,
      level,
      datePreset,
      period,
      adAccountId: actIds.length === 1 ? actIds[0] : null,
      fetchedAt: new Date().toISOString(),
      totals,
      accountTotals,
      rows: allRows,
      allCampaignRows: fetchCatalog && Array.isArray(catalogRes.rows) ? catalogRes.rows : [],
      partialErrors,
    };
  });
}

async function fetchLiveMetaFunnelPayload(organizationId, row, period, datePreset, actIds) {
  return runWithMetaApiContext(metaApiCtxFromRow(row, organizationId), async () => {
    const { merged, partialErrors, ok } = await fetchFunnelForAdAccounts(actIds, row.access_token, datePreset);
    if (!ok || !merged) {
      const snap = await buildMetaSnapshotFallbackForPeriod(organizationId, period);
      if (snap.ok) return funnelPayloadFromSnapshot(snap, period, datePreset, actIds);
      throw new Error('funnel_empty');
    }
    const drops = [];
    for (let i = 0; i < merged.stages.length - 1; i++) {
      const from = merged.stages[i].people;
      const to = merged.stages[i + 1].people;
      drops.push(from > 0 ? ((from - to) / from) * 100 : 0);
    }
    const linkClicks = merged.stages[1] ? merged.stages[1].people : 0;
    const purchases = merged.stages[merged.stages.length - 1]
      ? merged.stages[merged.stages.length - 1].people
      : 0;
    return {
      live: true,
      snapshot: false,
      datePreset,
      period,
      adAccountId: actIds.length === 1 ? actIds[0] : null,
      fetchedAt: new Date().toISOString(),
      stages: merged.stages,
      drops,
      spend: merged.spend,
      revenue: merged.revenue,
      impressions: merged.impressions,
      purchases,
      linkClicks,
      convRate: linkClicks > 0 ? (purchases / linkClicks) * 100 : 0,
      cpa: purchases > 0 ? merged.spend / purchases : 0,
      roas: merged.spend > 0 && merged.revenue > 0 ? merged.revenue / merged.spend : 0,
      partialErrors,
    };
  });
}

async function resolveMetaAdsQueryContext(req) {
  const organizationId = req.organizationId;
  const row = await ensureValidMetaTokenForOrg(pool, META_GRAPH_VERSION, organizationId);
  if (!row || !String(row.access_token || '').trim()) {
    return { ok: true, organizationId, row: null, actIds: [], hasToken: false };
  }
  const resolved = resolveAdAccountIdsForRequest(req.query.adAccountId, row.selected_ad_account_ids);
  if (!resolved.ok) {
    return {
      ok: false,
      status: 400,
      body: {
        error: 'Esa cuenta no está entre las vinculadas en la conexión Meta.',
        code: resolved.code || 'invalid_ad_account',
      },
    };
  }
  if (resolved.actIds.length === 0) {
    return {
      ok: false,
      status: 400,
      body: {
        error: 'No hay cuentas publicitarias seleccionadas. Configúralas en Conexión Meta ADS.',
        code: 'no_ad_accounts',
      },
    };
  }
  return { ok: true, organizationId, row, actIds: resolved.actIds, hasToken: true };
}

async function fetchLiveMetaAdsFunnelPanelPayload(organizationId, row, period, datePreset, actIds) {
  return runWithMetaApiContext(metaApiCtxFromRow(row, organizationId), async () => {
    const partialErrors = [];
    const { merged, partialErrors: funnelPartial, ok: funnelOk } = await fetchFunnelForAdAccounts(
      actIds,
      row.access_token,
      datePreset,
    );
    if (Array.isArray(funnelPartial)) {
      for (const e of funnelPartial) {
        partialErrors.push({ source: 'funnel', adAccountId: e.adAccountId, error: e.error });
      }
    }
    if (!funnelOk || !merged) {
      const snap = await buildMetaSnapshotFallbackForPeriod(organizationId, period);
      if (snap.ok) return adsFunnelPanelPayloadFromSnapshot(snap, period, datePreset, actIds);
      throw new Error('funnel_empty');
    }

    const drops = [];
    for (let i = 0; i < merged.stages.length - 1; i++) {
      const from = merged.stages[i].people;
      const to = merged.stages[i + 1].people;
      drops.push(from > 0 ? ((from - to) / from) * 100 : 0);
    }
    const linkClicks = merged.stages[1] ? merged.stages[1].people : 0;
    const purchases = merged.stages[merged.stages.length - 1]
      ? merged.stages[merged.stages.length - 1].people
      : 0;
    const convRate = linkClicks > 0 ? (purchases / linkClicks) * 100 : 0;
    const cpa = purchases > 0 ? merged.spend / purchases : 0;
    const roas = merged.spend > 0 && merged.revenue > 0 ? merged.revenue / merged.spend : 0;

    const funnelPayload = {
      stages: merged.stages,
      drops,
      spend: merged.spend,
      revenue: merged.revenue,
      impressions: merged.impressions,
      purchases,
      linkClicks,
      convRate,
      cpa,
      roas,
    };

    const allRows = [];
    for (const actId of actIds) {
      const norm = normalizeActId(actId);
      const r = await fetchInsightsForAdAccount(norm, row.access_token, 'ads', datePreset);
      if (!r.ok) {
        partialErrors.push({ source: 'ads', adAccountId: norm, error: r.error || 'Error al leer anuncios' });
        continue;
      }
      allRows.push(...r.rows);
    }

    const totals = allRows.reduce(
      (acc, x) => ({
        impressions: acc.impressions + x.impressions,
        clicks: acc.clicks + x.clicks,
        spend: acc.spend + x.spend,
        purchases: acc.purchases + x.purchases,
        revenue: acc.revenue + x.revenue,
      }),
      { impressions: 0, clicks: 0, spend: 0, purchases: 0, revenue: 0 },
    );
    totals.cpm = totals.impressions > 0 ? (totals.spend / totals.impressions) * 1000 : 0;
    totals.cpc = totals.clicks > 0 ? totals.spend / totals.clicks : 0;
    totals.ctr = totals.impressions > 0 ? (totals.clicks / totals.impressions) * 100 : 0;
    totals.roas = totals.spend > 0 && totals.revenue > 0 ? totals.revenue / totals.spend : 0;
    totals.cpa = totals.purchases > 0 ? totals.spend / totals.purchases : 0;

    const adsSorted = [...allRows].sort((a, b) => b.spend - a.spend).slice(0, 25);
    const { series: daily, partialErrors: dailyPartial } = await fetchMergedDailyInsightsForAdAccounts(
      actIds,
      row.access_token,
      datePreset,
    );
    if (Array.isArray(dailyPartial)) {
      for (const e of dailyPartial) {
        partialErrors.push({ source: 'daily', adAccountId: e.adAccountId, error: e.error });
      }
    }

    const convSitePct = totals.clicks > 0 ? (totals.purchases / totals.clicks) * 100 : 0;

    return {
      live: true,
      snapshot: false,
      period,
      datePreset,
      adAccountId: actIds.length === 1 ? actIds[0] : null,
      fetchedAt: new Date().toISOString(),
      funnel: funnelPayload,
      totals,
      adsRows: adsSorted,
      daily,
      kpi: {
        ctr: totals.ctr,
        cpc: totals.cpc,
        convRate: convSitePct,
      },
      partialErrors,
    };
  });
}

function spendByDayFromMetaSnapshotRows(rows) {
  const byDay = {};
  for (const row of rows || []) {
    const d = String(row?.snapshot_date || '').slice(0, 10);
    if (!d) continue;
    byDay[d] = Number(row?.spend) || 0;
  }
  return byDay;
}

function ctrFromSnapshotRows(rows) {
  let clicks = 0;
  let impressions = 0;
  for (const row of rows || []) {
    clicks += Number(row?.clicks) || 0;
    impressions += Number(row?.impressions) || 0;
  }
  if (!(impressions > 0)) return null;
  return (clicks / impressions) * 100;
}

function metaCtrCompareWindows(periodRaw, timezone) {
  const period = String(periodRaw || '').trim().toLowerCase();
  const today = metaSnapshotTodayYmd(timezone || META_SNAPSHOT_TIMEZONE);
  if (period === 'hoy') {
    return {
      current: { since: today, until: today },
      previous: { since: shiftYmdString(today, -1), until: shiftYmdString(today, -1) },
    };
  }
  if (period === 'ayer') {
    const yesterday = shiftYmdString(today, -1);
    const prev = shiftYmdString(today, -2);
    return {
      current: { since: yesterday, until: yesterday },
      previous: { since: prev, until: prev },
    };
  }
  // default 7d vs 7d anteriores
  const currentUntil = today;
  const currentSince = shiftYmdString(today, -6);
  return {
    current: { since: currentSince, until: currentUntil },
    previous: { since: shiftYmdString(currentSince, -7), until: shiftYmdString(currentUntil, -7) },
  };
}

async function runMetaDailySnapshotCron(poolArg, graphVersion, timezone) {
  const tz = String(timezone || META_SNAPSHOT_TIMEZONE || 'Europe/Madrid');
  const targetYmd = metaSnapshotTargetYmd(tz);
  const { rows: orgRows } = await poolArg.query(
    `SELECT DISTINCT organization_id
     FROM meta_connections
     WHERE status = 'connected'`,
  );
  let saved = 0;
  let attempted = 0;
  for (const orgRow of orgRows) {
    const organizationId = Number(orgRow.organization_id);
    if (!Number.isFinite(organizationId) || organizationId <= 0) continue;
    attempted += 1;
    try {
      const metaRow = await ensureValidMetaTokenForOrg(poolArg, graphVersion, organizationId);
      if (!metaRow || !String(metaRow.access_token || '').trim()) continue;
      const resolved = resolveAdAccountIdsForRequest(undefined, metaRow.selected_ad_account_ids);
      if (!resolved.ok || resolved.actIds.length === 0) continue;

      const [dailyRes, accountList] = await Promise.all([
        fetchMergedDailyInsightsForAdAccounts(resolved.actIds, metaRow.access_token, 'yesterday'),
        listAdAccounts(metaRow.access_token),
      ]);
      const targetSeriesRow = Array.isArray(dailyRes.series)
        ? dailyRes.series.find((r) => String(r.date_start || '') === targetYmd)
        : null;
      const snapshotBase = targetSeriesRow || aggregateMetaSnapshotRows(dailyRes.series || []);
      const totals = normalizeMetaSnapshotTotals(snapshotBase);
      const hasData =
        totals.impressions > 0 ||
        totals.clicks > 0 ||
        totals.spend > 0 ||
        totals.purchases > 0 ||
        totals.revenue > 0 ||
        (Array.isArray(dailyRes.series) && dailyRes.series.length > 0);
      if (!hasData) continue;

      let currency = '';
      if (accountList.ok && Array.isArray(accountList.accounts)) {
        const curSet = new Set();
        for (const aid of resolved.actIds) {
          const n = normalizeActId(aid);
          const hit = accountList.accounts.find((a) => normalizeActId(a.id) === n);
          if (hit && hit.currency) curSet.add(String(hit.currency).trim());
        }
        if (curSet.size === 1) currency = [...curSet][0];
        else if (curSet.size > 1) currency = [...curSet].join(', ');
      }

      const ok = await upsertMetaDailySnapshotRow(organizationId, targetYmd, {
        ...totals,
        currency,
        ad_account_ids: resolved.actIds,
        partial_errors: Array.isArray(dailyRes.partialErrors) ? dailyRes.partialErrors : [],
        source: 'meta_cron_7am',
      });
      if (ok) saved += 1;
    } catch (e) {
      console.error(`[meta-snapshot-cron] org ${organizationId}`, e && e.message ? e.message : e);
    }
  }
  console.log(`[meta-snapshot-cron] ${targetYmd} guardado para ${saved}/${attempted} organizaciones (${tz})`);
}

async function runMetaHistoricalSnapshotBackfill(poolArg, graphVersion, timezone) {
  const tz = String(timezone || META_SNAPSHOT_TIMEZONE || 'Europe/Madrid');
  const todayYmd = metaSnapshotTodayYmd(tz);
  const yesterdayYmd = shiftYmdString(todayYmd, -1);
  const parsedToday = parseIsoDateYmd(todayYmd);
  const defaultStartYmd =
    parsedToday != null ? `${String(parsedToday.y).padStart(4, '0')}-01-01` : shiftYmdString(yesterdayYmd, -30);
  const envStartRaw = String(process.env.META_SNAPSHOT_BACKFILL_FROM || '').trim();
  const envStart = parseIsoDateYmd(envStartRaw) ? envStartRaw : null;
  const globalStartYmd = envStart || defaultStartYmd;
  const { rows: orgRows } = await poolArg.query(
    `SELECT DISTINCT organization_id
     FROM meta_connections
     WHERE status = 'connected'`,
  );
  let updatedDays = 0;
  let orgsTouched = 0;
  for (const orgRow of orgRows) {
    const organizationId = Number(orgRow.organization_id);
    if (!Number.isFinite(organizationId) || organizationId <= 0) continue;
    try {
      const metaRow = await ensureValidMetaTokenForOrg(poolArg, graphVersion, organizationId);
      if (!metaRow || !String(metaRow.access_token || '').trim()) continue;
      const resolved = resolveAdAccountIdsForRequest(undefined, metaRow.selected_ad_account_ids);
      if (!resolved.ok || resolved.actIds.length === 0) continue;

      let startYmd = globalStartYmd;
      try {
        const latestRes = await poolArg.query(
          `SELECT MAX(snapshot_date) AS max_date
           FROM meta_daily_snapshots
           WHERE organization_id = $1`,
          [organizationId],
        );
        const maxDateRaw = latestRes.rows[0]?.max_date;
        const maxDate = maxDateRaw ? String(maxDateRaw).slice(0, 10) : '';
        if (parseIsoDateYmd(maxDate)) {
          const nextDate = shiftYmdString(maxDate, 1);
          if (nextDate > startYmd) startYmd = nextDate;
        }
      } catch (e) {
        if (!(e && e.code === '42P01')) throw e;
      }
      if (startYmd > yesterdayYmd) continue;

      const [dailyRes, accountList] = await Promise.all([
        fetchDailyInsightsByDayForAdAccountsTimeRange(resolved.actIds, metaRow.access_token, startYmd, yesterdayYmd),
        listAdAccounts(metaRow.access_token),
      ]);
      if (!Array.isArray(dailyRes.series) || !dailyRes.series.length) continue;

      let currency = '';
      if (accountList.ok && Array.isArray(accountList.accounts)) {
        const curSet = new Set();
        for (const aid of resolved.actIds) {
          const n = normalizeActId(aid);
          const hit = accountList.accounts.find((a) => normalizeActId(a.id) === n);
          if (hit && hit.currency) curSet.add(String(hit.currency).trim());
        }
        if (curSet.size === 1) currency = [...curSet][0];
        else if (curSet.size > 1) currency = [...curSet].join(', ');
      }

      let orgSaved = 0;
      for (const day of dailyRes.series) {
        const snapshotDate = String(day?.date_start || '').slice(0, 10);
        if (!parseIsoDateYmd(snapshotDate)) continue;
        const ok = await upsertMetaDailySnapshotRow(organizationId, snapshotDate, {
          impressions: Number(day.impressions) || 0,
          clicks: Number(day.clicks) || 0,
          spend: Number(day.spend) || 0,
          purchases: Number(day.purchases) || 0,
          revenue: Number(day.revenue) || 0,
          cpm: Number(day.cpm) || 0,
          cpc: Number(day.cpc) || 0,
          ctr: Number(day.ctr) || 0,
          roas: Number(day.roas) || 0,
          cpa: Number(day.cpa) || 0,
          currency,
          ad_account_ids: resolved.actIds,
          partial_errors: Array.isArray(dailyRes.partialErrors) ? dailyRes.partialErrors : [],
          source: 'meta_backfill',
        });
        if (ok) {
          updatedDays += 1;
          orgSaved += 1;
        }
      }
      if (orgSaved > 0) orgsTouched += 1;
    } catch (e) {
      console.error(`[meta-snapshot-backfill] org ${organizationId}`, e && e.message ? e.message : e);
    }
  }
  console.log(
    `[meta-snapshot-backfill] completado (${tz}) start=${globalStartYmd} end=${yesterdayYmd}, orgs=${orgsTouched}, days=${updatedDays}`,
  );
}

if (!hasFrontendDist) {
  app.get('/', (req, res) => {
    res.send('Backend funcionando 🚀 (PostgreSQL / multi-tenant)');
  });
}

app.get('/api/cookies', (req, res) => {
  res.json({
    ok: true,
    message: 'Backend respondiendo. Estado de base de datos: GET /api/health',
  });
});

/** Comprueba que el proceso responde y que el pool puede ejecutar SQL (Supabase / Postgres). */
app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1 AS ok');
    res.json({ ok: true, database: true });
  } catch (err) {
    console.error('[api/health] DB:', err.code || '', err.message);
    res.status(503).json({
      ok: false,
      database: false,
      code: err.code || '',
      message: err.message ? String(err.message).slice(0, 240) : 'unknown',
    });
  }
});

app.get('/orders', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT id, cliente, total, estado FROM orders WHERE organization_id = $1 ORDER BY id',
      [req.organizationId],
    );
    res.json(rows);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al listar pedidos' });
  }
});

app.post('/api/auth/register', async (req, res) => {
  try {
    // El registro solo pide datos de la persona; la empresa se configura al entrar.
    const sentOrgName = String(req.body?.organizationName || '').trim();
    const needsSetup = !sentOrgName;
    const organizationName = sentOrgName || 'Mi tienda';
    const phone = String(req.body?.phone || '').replace(/[\s()-]/g, '');
    const { name, email, password } = req.body;
    const n = String(name || '').trim();
    const em = normalizeEmail(email);
    const pw = String(password || '');

    if (organizationName.length < 2) {
      return res.status(400).json({ error: 'El nombre de la empresa debe tener al menos 2 caracteres' });
    }
    if (phone && !/^\+\d{8,15}$/.test(phone)) {
      return res.status(400).json({ error: 'Teléfono no válido' });
    }
    if (!n || n.length < 2) {
      return res.status(400).json({ error: 'El nombre debe tener al menos 2 caracteres' });
    }
    if (!isValidEmail(em)) {
      return res.status(400).json({ error: 'Email no válido' });
    }
    if (pw.length < 8) {
      return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres' });
    }
    // En el registro el tipo de negocio es obligatorio (y en físicos, dropshipping o producto propio).
    if (needsSetup && (!req.body?.business_model || (req.body.business_model === 'fisico' && !req.body?.physical_variant))) {
      return res.status(400).json({ error: 'Elige qué tipo de negocio tienes' });
    }
    if (needsSetup && req.body?.accept_terms !== true) {
      return res.status(400).json({ error: 'Para crear tu cuenta acepta los términos y la política de reembolsos' });
    }
    const bm = parseBusinessModel(req.body);
    if (bm.error) return res.status(400).json({ error: bm.error });
    const pic = parseUserPhoto(req.body?.photo_data_url);
    if (pic.error) return res.status(400).json({ error: pic.error });

    const ex = await pool.query('SELECT id FROM users WHERE lower(email) = lower($1)', [em]);
    if (ex.rowCount > 0) {
      return res.status(409).json({ error: 'Ya existe una cuenta con este email' });
    }

    const password_hash = bcrypt.hashSync(pw, BCRYPT_ROUNDS);
    const slug = await uniqueSlug(pool, organizationName);

    // Con Whop configurado, la prueba gratis (3 días, con tarjeta) empieza al pagar en Whop:
    // la empresa nace sin acceso hasta que Whop confirma la membresía.
    const orgIns = whopBilling.whopConfigured()
      ? await pool.query(
          `INSERT INTO organizations (name, slug, plan, trial_started_at, subscription_status, business_model, physical_variant, needs_setup, model_chosen)
           VALUES ($1, $2, 'free', NULL, 'expired', $3, $4, $5, $5)
           RETURNING id`,
          [organizationName, slug, bm.model, bm.variant, needsSetup],
        )
      : await pool.query(
          `INSERT INTO organizations (name, slug, plan, trial_started_at, subscription_status, business_model, physical_variant, needs_setup, model_chosen)
           VALUES ($1, $2, 'free', now(), 'trial', $3, $4, $5, $5)
           RETURNING id`,
          [organizationName, slug, bm.model, bm.variant, needsSetup],
        );
    const orgId = orgIns.rows[0].id;

    const userIns = await pool.query(
      `INSERT INTO users (name, email, password_hash, organization_id, role, is_active, photo_data_url, phone, marketing_consent_at)
       VALUES ($1, $2, $3, $4, 'owner', true, $5, $6, CASE WHEN $7::boolean THEN now() END) RETURNING id`,
      [n, em, password_hash, orgId, pic.photo, phone || null, req.body?.marketing_consent === true],
    );
    await pool.query(
      `INSERT INTO organization_members (user_id, organization_id, role, is_active)
       VALUES ($1, $2, 'owner', true) ON CONFLICT (user_id, organization_id) DO NOTHING`,
      [userIns.rows[0].id, orgId],
    );

    if (req.body?.accept_terms === true) {
      await accessProof
        .recordTerms(pool, userIns.rows[0].id, req)
        .catch((e) => console.warn('[comprobantes] términos no registrados:', e.message));
    }

    // Sin esperar: si el correo falla, la cuenta queda creada igual.
    sendWelcomeEmail({ to: em, name: n })
      .then((r) => {
        if (!r.ok) console.warn('[mail] bienvenida no enviada:', r.error || 'correo sin configurar');
      })
      .catch((e) => console.warn('[mail] bienvenida:', e.message));

    const session = await buildSessionPayload(userIns.rows[0].id);
    return res.status(201).json(session);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Error al registrar' });
  }
});

app.get('/api/invitations/accept-info', async (req, res) => {
  try {
    const token = String(req.query.token || '').trim();
    if (!token) {
      return res.status(400).json({ error: 'Falta el token de invitación' });
    }
    const { rows } = await pool.query(
      `SELECT i.email, i.role, i.expires_at, i.organization_id, o.name AS organization_name
       FROM invitations i
       JOIN organizations o ON o.id = i.organization_id
       WHERE i.token = $1 AND i.accepted_at IS NULL AND i.expires_at > now()`,
      [token],
    );
    const row = rows[0];
    if (!row) {
      return res.status(404).json({ error: 'Invitación no válida o caducada' });
    }
    const role_label = await invitationRoleLabel(row.organization_id, row.role);
    res.json({
      email: row.email,
      role: row.role,
      role_label,
      organization_name: row.organization_name,
      expires_at: row.expires_at,
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al leer la invitación' });
  }
});

app.post('/api/auth/accept-invitation', async (req, res) => {
  const token = String(req.body?.token || '').trim();
  const name = String(req.body?.name || '').trim();
  const em = normalizeEmail(req.body?.email);
  const pw = String(req.body?.password || '');

  if (!token) {
    return res.status(400).json({ error: 'Falta el token de invitación' });
  }
  if (!name || name.length < 2) {
    return res.status(400).json({ error: 'El nombre debe tener al menos 2 caracteres' });
  }
  if (!isValidEmail(em)) {
    return res.status(400).json({ error: 'Email no válido' });
  }
  if (pw.length < 8) {
    return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const invQ = await client.query(
      `SELECT id, email, role, organization_id
       FROM invitations
       WHERE token = $1 AND accepted_at IS NULL AND expires_at > now()
       FOR UPDATE`,
      [token],
    );
    const invRow = invQ.rows[0];
    if (!invRow) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Invitación no válida o caducada' });
    }
    if (em !== normalizeEmail(invRow.email)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'El email debe ser el de la invitación' });
    }
    const ex = await client.query('SELECT id FROM users WHERE lower(email) = lower($1)', [em]);
    if (ex.rowCount > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Ya existe una cuenta con este email' });
    }
    const password_hash = bcrypt.hashSync(pw, BCRYPT_ROUNDS);
    const userIns = await client.query(
      `INSERT INTO users (name, email, password_hash, organization_id, role, is_active)
       VALUES ($1, $2, $3, $4, $5, true) RETURNING id`,
      [name, em, password_hash, invRow.organization_id, invRow.role],
    );
    await client.query(
      `INSERT INTO organization_members (user_id, organization_id, role, is_active)
       VALUES ($1, $2, $3, true)
       ON CONFLICT (user_id, organization_id) DO UPDATE SET role = EXCLUDED.role, is_active = true`,
      [userIns.rows[0].id, invRow.organization_id, invRow.role],
    );
    await client.query(`UPDATE invitations SET accepted_at = now() WHERE id = $1`, [invRow.id]);
    await client.query('COMMIT');
    const uid = userIns.rows[0].id;
    const session = await buildSessionPayload(uid);
    if (!session) {
      return res.status(500).json({ error: 'Cuenta creada pero no se pudo iniciar sesión' });
    }
    return res.status(201).json({ token: issueToken(uid, invRow.organization_id), ...session });
  } catch (e) {
    try {
      await client.query('ROLLBACK');
    } catch (rbErr) {
      /* ignore */
    }
    console.error(e);
    return res.status(500).json({ error: 'Error al aceptar la invitación' });
  } finally {
    client.release();
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const em = normalizeEmail(req.body?.email);
    const pw = String(req.body?.password || '');

    if (!em || !pw) {
      return res.status(400).json({ error: 'Email y contraseña son obligatorios' });
    }

    const { rows } = await pool.query('SELECT * FROM users WHERE lower(email) = lower($1)', [em]);
    const row = rows[0];
    if (!row || !row.is_active || !bcrypt.compareSync(pw, row.password_hash)) {
      return res.status(401).json({ error: 'Email o contraseña incorrectos' });
    }

    // Verificación en dos pasos: la contraseña es correcta, falta el código de la app.
    if (row.totp_enabled_at && row.totp_secret_enc) {
      return res.json({ two_factor_required: true, challenge: issueTwoFactorChallenge(row.id) });
    }

    const token = issueToken(row.id, row.organization_id);
    const session = await buildSessionPayload(row.id, row.organization_id);
    if (!session) {
      return res.status(401).json({ error: 'Cuenta no disponible' });
    }

    return res.json({ token, ...session });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Error al iniciar sesión' });
  }
});

/* ───────────── Verificación en dos pasos (app de autenticación) ───────────── */

const TWO_FACTOR_SECRET = `${JWT_SECRET}:2fa`;
const TWO_FACTOR_MAX_FAILS = 5;
const TWO_FACTOR_LOCK_MS = 10 * 60 * 1000;
/** Intentos fallidos por usuario (en memoria): 5 fallos bloquean 10 minutos. */
const twoFactorFails = new Map();

/** Pase temporal (5 min) entre la contraseña y el código; no sirve como sesión. */
function issueTwoFactorChallenge(userId) {
  return jwt.sign({ mfa: userId }, TWO_FACTOR_SECRET, { expiresIn: '5m' });
}

function twoFactorLocked(userId) {
  const f = twoFactorFails.get(userId);
  if (!f) return false;
  if (Date.now() - f.first > TWO_FACTOR_LOCK_MS) {
    twoFactorFails.delete(userId);
    return false;
  }
  return f.count >= TWO_FACTOR_MAX_FAILS;
}

function twoFactorFail(userId) {
  const f = twoFactorFails.get(userId);
  if (!f || Date.now() - f.first > TWO_FACTOR_LOCK_MS) twoFactorFails.set(userId, { count: 1, first: Date.now() });
  else f.count += 1;
}

/**
 * Comprueba un código de la app (6 dígitos) o uno de respaldo. Un mismo código de la app
 * no vale dos veces y cada código de respaldo se gasta al usarlo.
 * @returns {Promise<'totp'|'recovery'|null>}
 */
async function checkSecondFactor(row, rawCode) {
  const code = String(rawCode || '').trim();
  const secret = totp.decryptSecret(row.totp_secret_enc, JWT_SECRET);
  if (/^\d[\d\s]{5,7}$/.test(code) && secret) {
    const step = totp.verifyTotp(secret, code);
    if (step !== null && (row.totp_last_step == null || step > Number(row.totp_last_step))) {
      await pool.query('UPDATE users SET totp_last_step = $2 WHERE id = $1', [row.id, step]);
      return 'totp';
    }
    return null;
  }
  if (totp.normalizeRecoveryCode(code).length === 8) {
    const hash = totp.hashRecoveryCode(code);
    const r = await pool.query(
      `UPDATE users SET totp_recovery_hashes = array_remove(totp_recovery_hashes, $2)
       WHERE id = $1 AND $2 = ANY(totp_recovery_hashes) RETURNING id`,
      [row.id, hash],
    );
    if (r.rowCount) return 'recovery';
  }
  return null;
}

/** Segundo paso del inicio de sesión: código de la app o de respaldo. */
app.post('/api/auth/login/2fa', async (req, res) => {
  try {
    let decoded;
    try {
      decoded = jwt.verify(String(req.body?.challenge || ''), TWO_FACTOR_SECRET);
    } catch {
      return res.status(401).json({ error: 'El tiempo para escribir el código terminó. Vuelve a iniciar sesión.', restart: true });
    }
    const userId = Number(decoded.mfa);
    if (twoFactorLocked(userId)) {
      return res.status(429).json({ error: 'Demasiados intentos. Espera 10 minutos y vuelve a intentarlo.' });
    }
    const { rows } = await pool.query('SELECT * FROM users WHERE id = $1', [userId]);
    const row = rows[0];
    if (!row || !row.is_active || !row.totp_enabled_at) {
      return res.status(401).json({ error: 'Cuenta no disponible', restart: true });
    }
    const used = await checkSecondFactor(row, req.body?.code);
    if (!used) {
      twoFactorFail(userId);
      return res.status(401).json({ error: 'Código incorrecto o ya usado. Revisa la app de autenticación.' });
    }
    twoFactorFails.delete(userId);
    const session = await buildSessionPayload(row.id, row.organization_id);
    if (!session) return res.status(401).json({ error: 'Cuenta no disponible', restart: true });
    let recoveryLeft;
    if (used === 'recovery') {
      const left = await pool.query('SELECT COALESCE(array_length(totp_recovery_hashes, 1), 0) AS n FROM users WHERE id = $1', [row.id]);
      recoveryLeft = left.rows[0].n;
    }
    return res.json({ token: issueToken(row.id, row.organization_id), ...session, recovery_codes_left: recoveryLeft });
  } catch (e) {
    console.error('[auth/login/2fa]', e);
    return res.status(500).json({ error: 'Error al verificar el código' });
  }
});

/**
 * Zona horaria de mi cuenta. auto=true: el navegador manda la del dispositivo al entrar.
 * auto=false: zona fija elegida a mano en Cuenta.
 */
app.put('/api/auth/timezone', verifyToken, async (req, res) => {
  try {
    const auto = req.body?.auto !== false;
    const tz = String(req.body?.timezone || '').trim();
    if (!userTz.isValidTimeZone(tz)) {
      return res.status(400).json({ error: 'Zona horaria no válida' });
    }
    await pool.query('UPDATE users SET timezone = $1, timezone_auto = $2 WHERE id = $3', [
      tz,
      auto,
      req.user.userId,
    ]);
    return res.json({ ok: true, timezone: tz, timezone_auto: auto, timezone_effective: tz });
  } catch (e) {
    if (e && e.code === '42703') {
      return res.status(503).json({ error: 'Faltan columnas de zona horaria. Reinicia el backend para ejecutar initDb.' });
    }
    console.error('[auth/timezone PUT]', e);
    return res.status(500).json({ error: 'No se pudo guardar la zona horaria' });
  }
});

/** Estado de la verificación en dos pasos de mi cuenta. */
app.get('/api/auth/2fa', verifyToken, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT totp_enabled_at, COALESCE(array_length(totp_recovery_hashes, 1), 0) AS recovery_left
       FROM users WHERE id = $1`,
      [req.user.userId],
    );
    const r = rows[0] || {};
    res.set('Cache-Control', 'private, no-store');
    return res.json({
      enabled: Boolean(r.totp_enabled_at),
      enabled_at: r.totp_enabled_at || null,
      recovery_codes_left: r.recovery_left || 0,
    });
  } catch (e) {
    console.error('[auth/2fa]', e);
    return res.status(500).json({ error: 'No se pudo leer la verificación en dos pasos' });
  }
});

/** Paso 1 para vincular: secreto nuevo + QR para escanear con la app. */
app.post('/api/auth/2fa/setup', verifyToken, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT email, totp_enabled_at FROM users WHERE id = $1', [req.user.userId]);
    const u = rows[0];
    if (!u) return res.status(404).json({ error: 'Usuario no encontrado' });
    if (u.totp_enabled_at) {
      return res.status(400).json({ error: 'Ya tienes un autenticador vinculado. Desvincúlalo primero para cambiarlo.' });
    }
    const secret = totp.generateSecret();
    await pool.query('UPDATE users SET totp_pending_enc = $2 WHERE id = $1', [
      req.user.userId,
      totp.encryptSecret(secret, JWT_SECRET),
    ]);
    const url = totp.otpauthUrl(secret, u.email, 'Kovo');
    const qr = await QRCode.toDataURL(url, { margin: 1, width: 220, errorCorrectionLevel: 'M' });
    res.set('Cache-Control', 'private, no-store');
    return res.json({ secret, otpauth_url: url, qr_data_url: qr });
  } catch (e) {
    console.error('[auth/2fa/setup]', e);
    return res.status(500).json({ error: 'No se pudo preparar el autenticador' });
  }
});

/** Paso 2 para vincular: el primer código de la app confirma que quedó bien escaneado. */
app.post('/api/auth/2fa/enable', verifyToken, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT totp_pending_enc, totp_enabled_at FROM users WHERE id = $1', [req.user.userId]);
    const u = rows[0];
    if (!u) return res.status(404).json({ error: 'Usuario no encontrado' });
    if (u.totp_enabled_at) return res.status(400).json({ error: 'El autenticador ya está vinculado' });
    const secret = totp.decryptSecret(u.totp_pending_enc, JWT_SECRET);
    if (!secret) return res.status(400).json({ error: 'Vuelve a empezar: pulsa «Vincular autenticador».' });
    const step = totp.verifyTotp(secret, req.body?.code);
    if (step === null) {
      return res.status(400).json({ error: 'Código incorrecto. Escribe el código de 6 dígitos que muestra la app ahora.' });
    }
    const codes = totp.generateRecoveryCodes();
    await pool.query(
      `UPDATE users SET totp_secret_enc = totp_pending_enc, totp_pending_enc = NULL, totp_enabled_at = now(),
         totp_last_step = $2, totp_recovery_hashes = $3
       WHERE id = $1`,
      [req.user.userId, step, codes.map(totp.hashRecoveryCode)],
    );
    return res.json({ ok: true, recovery_codes: codes });
  } catch (e) {
    console.error('[auth/2fa/enable]', e);
    return res.status(500).json({ error: 'No se pudo vincular el autenticador' });
  }
});

/** Desvincular: pide la contraseña y un código (de la app o de respaldo). */
app.post('/api/auth/2fa/disable', verifyToken, async (req, res) => {
  try {
    const userId = req.user.userId;
    if (twoFactorLocked(userId)) {
      return res.status(429).json({ error: 'Demasiados intentos. Espera 10 minutos y vuelve a intentarlo.' });
    }
    const { rows } = await pool.query('SELECT * FROM users WHERE id = $1', [userId]);
    const row = rows[0];
    if (!row) return res.status(404).json({ error: 'Usuario no encontrado' });
    if (!row.totp_enabled_at) return res.json({ ok: true });
    if (!bcrypt.compareSync(String(req.body?.password || ''), row.password_hash)) {
      twoFactorFail(userId);
      return res.status(401).json({ error: 'Contraseña incorrecta' });
    }
    if (!(await checkSecondFactor(row, req.body?.code))) {
      twoFactorFail(userId);
      return res.status(401).json({ error: 'Código incorrecto o ya usado' });
    }
    twoFactorFails.delete(userId);
    await pool.query(
      `UPDATE users SET totp_secret_enc = NULL, totp_pending_enc = NULL, totp_enabled_at = NULL,
         totp_last_step = NULL, totp_recovery_hashes = NULL
       WHERE id = $1`,
      [userId],
    );
    return res.json({ ok: true });
  } catch (e) {
    console.error('[auth/2fa/disable]', e);
    return res.status(500).json({ error: 'No se pudo desvincular el autenticador' });
  }
});

/** Códigos de respaldo nuevos (los anteriores dejan de valer). Pide un código de la app. */
app.post('/api/auth/2fa/recovery-codes', verifyToken, async (req, res) => {
  try {
    const userId = req.user.userId;
    if (twoFactorLocked(userId)) {
      return res.status(429).json({ error: 'Demasiados intentos. Espera 10 minutos y vuelve a intentarlo.' });
    }
    const { rows } = await pool.query('SELECT * FROM users WHERE id = $1', [userId]);
    const row = rows[0];
    if (!row || !row.totp_enabled_at) return res.status(400).json({ error: 'No tienes un autenticador vinculado' });
    if ((await checkSecondFactor(row, req.body?.code)) !== 'totp') {
      twoFactorFail(userId);
      return res.status(401).json({ error: 'Código incorrecto. Usa el código de 6 dígitos de la app.' });
    }
    twoFactorFails.delete(userId);
    const codes = totp.generateRecoveryCodes();
    await pool.query('UPDATE users SET totp_recovery_hashes = $2 WHERE id = $1', [userId, codes.map(totp.hashRecoveryCode)]);
    return res.json({ ok: true, recovery_codes: codes });
  } catch (e) {
    console.error('[auth/2fa/recovery-codes]', e);
    return res.status(500).json({ error: 'No se pudieron generar los códigos' });
  }
});

app.post('/api/auth/forgot-password', async (req, res) => {
  try {
    const em = normalizeEmail(req.body?.email);
    const generic = {
      ok: true,
      message: 'Si el email existe en nuestro sistema, recibirás las instrucciones para restablecer tu contraseña.',
    };

    if (!em || !isValidEmail(em)) {
      return res.json(generic);
    }

    const { rows } = await pool.query('SELECT id FROM users WHERE lower(email) = lower($1)', [em]);
    const row = rows[0];
    if (row) {
      const token = crypto.randomBytes(32).toString('hex');
      const expires = new Date(Date.now() + RESET_TOKEN_HOURS * 60 * 60 * 1000);
      await pool.query('UPDATE users SET reset_token = $1, reset_token_expires = $2 WHERE id = $3', [
        token,
        expires,
        row.id,
      ]);

      const resetUrl = `${getPublicAppUrl()}/reset-password?token=${encodeURIComponent(token)}`;
      const sendRes = await sendPasswordResetEmail({ to: em, resetUrl });
      if (!sendRes.ok && !sendRes.skipped) {
        console.error('[auth] No se pudo enviar correo de recuperación:', sendRes.error);
      }
      if (process.env.NODE_ENV !== 'production') {
        console.log(`[dev] Recuperación contraseña ${em}: ${resetUrl}`);
      }
    }

    return res.json(generic);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Error al procesar la solicitud' });
  }
});

app.post('/api/auth/reset-password', async (req, res) => {
  try {
    const token = String(req.body?.token || '').trim();
    const password = String(req.body?.password || '');

    if (!token) {
      return res.status(400).json({ error: 'Token requerido' });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres' });
    }

    const { rows } = await pool.query('SELECT id, reset_token_expires FROM users WHERE reset_token = $1', [
      token,
    ]);
    const row = rows[0];
    if (!row) {
      return res.status(400).json({ error: 'Token inválido o ya utilizado' });
    }
    if (!row.reset_token_expires || new Date(row.reset_token_expires) < new Date()) {
      return res.status(400).json({ error: 'El enlace ha expirado. Solicita uno nuevo.' });
    }

    const password_hash = bcrypt.hashSync(password, BCRYPT_ROUNDS);
    await pool.query(
      'UPDATE users SET password_hash = $1, reset_token = NULL, reset_token_expires = NULL WHERE id = $2',
      [password_hash, row.id],
    );

    return res.json({ ok: true, message: 'Contraseña actualizada. Ya puedes iniciar sesión.' });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Error al restablecer la contraseña' });
  }
});

/* ---------- Varias empresas por cuenta (como Whop) ---------- */

const MAX_ORGANIZATIONS_PER_USER = 25;

/** Empresas de la cuenta, para el selector del menú lateral. */
app.get('/api/organizations', verifyToken, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT o.id, o.name, o.logo_data_url, o.country_code, o.currency_code, o.needs_setup, o.business_model, m.role
       FROM organization_members m
       JOIN organizations o ON o.id = m.organization_id
       WHERE m.user_id = $1 AND m.is_active = true AND o.deleted_at IS NULL
       ORDER BY m.created_at ASC, o.id ASC`,
      [req.user.userId],
    );
    const organizations = [];
    for (const r of rows) {
      const access = await computeSubscriptionAccess(r.id, req.user.email);
      organizations.push({
        id: r.id,
        name: r.name,
        logo_data_url: r.logo_data_url || null,
        country_code: r.country_code || null,
        currency_code: r.currency_code || 'COP',
        role: r.role,
        needs_setup: r.needs_setup === true,
        is_personal: r.business_model === PERSONAL_MODEL,
        can_access: !!access.canAccess,
        status: access.status || null,
      });
    }
    const freeSlots = await findFreeSlots(pool, req.user.userId);
    // Empresas archivadas del usuario: se pueden reactivar tal como estaban.
    const archivedRows = (
      await pool.query(
        `SELECT o.id, o.name, o.logo_data_url, o.deleted_at, o.business_model, o.physical_variant
         FROM organizations o
         JOIN organization_members m ON m.organization_id = o.id AND m.user_id = $1 AND m.role = 'owner'
         WHERE o.deleted_at IS NOT NULL AND COALESCE(o.deletion_kind, 'archived') = 'archived'
         ORDER BY o.deleted_at DESC`,
        [req.user.userId],
      )
    ).rows;
    const slotIds = new Set(freeSlots.map((s) => s.id));
    return res.json({
      archived: archivedRows.map((a) => ({
        id: a.id,
        name: a.name,
        logo_data_url: a.logo_data_url || null,
        archived_at: a.deleted_at,
        business_model: a.business_model,
        physical_variant: a.physical_variant,
        // Su propio plan sigue vigente y libre: vuelve sin pagar.
        has_own_plan: slotIds.has(a.id),
      })),
      organizations,
      current_organization_id: req.organizationId,
      create_blocked: await newOrganizationBlockReason(req.user.userId, req.user.email),
      // Planes de empresas eliminadas que siguen vigentes: activan la próxima empresa sin pagar de nuevo.
      free_slots: freeSlots.map((s) => ({
        id: s.id,
        name: s.name,
        until: s.subscription_expires_at,
        cancel_scheduled: String(s.whop_status || '').toLowerCase() === 'cancel_at_period_end',
      })),
      // La prueba gratis es solo para la primera empresa; sin cupo libre, la siguiente se activa pagando su plan.
      new_organization_requires_payment:
        !hasSubscriptionBypass(req.user.email) &&
        freeSlots.length === 0 &&
        (await userOwnsAnyOrganization(req.user.userId)),
    });
  } catch (e) {
    console.error('[organizations list]', e);
    return res.status(500).json({ error: 'No se pudieron cargar tus empresas' });
  }
});

/** Crea otra empresa con su nombre y logo; quien la crea es su propietario y entra en ella. */
app.post('/api/organizations', verifyToken, async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    if (name.length < 2 || name.length > 80) {
      return res.status(400).json({ error: 'El nombre de la empresa debe tener entre 2 y 80 caracteres' });
    }
    const rawLogo = req.body ? req.body.logo_data_url : undefined;
    let logo = null;
    if (rawLogo !== null && rawLogo !== undefined && rawLogo !== '') {
      if (typeof rawLogo !== 'string' || rawLogo.length > 600000) {
        return res.status(400).json({ error: 'El logo es demasiado grande (máx. ~450 KB).' });
      }
      if (!/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(rawLogo)) {
        return res.status(400).json({ error: 'Formato no válido: usa PNG, JPG o WebP.' });
      }
      logo = rawLogo;
    }
    // Desde el panel de empresas no se pide país: se usa el de la empresa actual (o Colombia).
    let rawPlace = { country: req.body?.country_code, currency: req.body?.currency_code };
    if (req.body?.pending === true && !rawPlace.country) {
      const cur = (await pool.query('SELECT country_code, currency_code FROM organizations WHERE id = $1', [req.organizationId])).rows[0];
      rawPlace = cur?.country_code ? { country: cur.country_code, currency: cur.currency_code } : { country: 'CO' };
    }
    let place = parseOrgCountryCurrency(rawPlace.country, rawPlace.currency);
    // Empresas antiguas pueden tener una moneda que ya no corresponde a su país.
    if (place.error && req.body?.pending === true) place = parseOrgCountryCurrency('CO');
    if (place.error) return res.status(400).json({ error: place.error });
    const bm = parseBusinessModel(req.body);
    if (bm.error) return res.status(400).json({ error: bm.error });
    const count = (
      await pool.query(
        `SELECT COUNT(*)::int AS c FROM organization_members WHERE user_id = $1 AND is_active = true`,
        [req.user.userId],
      )
    ).rows[0].c;
    // Reemplazar empresa: la nueva ocupa el lugar (y el plan) de otra del mismo dueño, que se elimina.
    const replaceRaw = req.body?.replace_organization_id;
    const replaceId = replaceRaw == null || replaceRaw === '' ? null : parseInt(String(replaceRaw), 10);
    const replaceReason = String(req.body?.replace_reason || '').trim();
    const replaceKind = req.body?.replace_mode === 'delete' ? 'deleted' : 'archived';
    if (replaceRaw != null && replaceRaw !== '') {
      if (!Number.isFinite(replaceId) || replaceId <= 0) return res.status(400).json({ error: 'Empresa a reemplazar no válida' });
      if (replaceReason.length < 5) {
        return res.status(400).json({ error: 'Escribe el motivo para reemplazar la empresa (mínimo 5 caracteres).' });
      }
      const mem = await getMembership(req.user.userId, replaceId);
      if (!mem || !mem.is_active || mem.role !== 'owner') {
        return res.status(403).json({ error: 'Solo el propietario puede reemplazar la empresa' });
      }
    }

    if (!replaceId && count >= MAX_ORGANIZATIONS_PER_USER) {
      return res.status(400).json({ error: `Puedes tener hasta ${MAX_ORGANIZATIONS_PER_USER} empresas por cuenta.` });
    }

    // Con una empresa en prueba o sin pagar no se abre otra (reemplazar no suma empresas).
    if (!replaceId) {
      const blocked = await newOrganizationBlockReason(req.user.userId, req.user.email);
      if (blocked) return res.status(403).json({ error: blocked, code: 'new_organization_blocked' });
    }

    // La prueba gratis es solo para la primera empresa del dueño.
    const extraOrganization = await userOwnsAnyOrganization(req.user.userId);
    let usedSlot = null;
    const slug = await uniqueSlug(pool, name);
    const client = await pool.connect();
    let orgId;
    try {
      await client.query('BEGIN');
      if (replaceId) {
        const old = (
          await client.query('SELECT id, name, deleted_at FROM organizations WHERE id = $1 FOR UPDATE', [replaceId])
        ).rows[0];
        if (!old || old.deleted_at) {
          const err = new Error('La empresa a reemplazar ya no existe');
          err.status = 404;
          throw err;
        }
        if (replaceKind === 'deleted' && !sameOrgName(req.body?.confirm_name, old.name)) {
          const err = new Error(`Escribe el nombre exacto de la empresa («${old.name}») para eliminarla.`);
          err.status = 400;
          throw err;
        }
      }
      // Igual que al registrarse: con Whop, la empresa empieza sin acceso hasta activar
      // su prueba de 3 días o su plan en Whop. Cada empresa tiene su propia suscripción.
      const orgIns = whopBilling.whopConfigured() || extraOrganization
        ? await client.query(
            `INSERT INTO organizations
               (name, slug, plan, trial_started_at, subscription_status, logo_data_url, country_code, currency_code,
                business_model, physical_variant)
             VALUES ($1, $2, 'free', NULL, 'expired', $3, $4, $5, $6, $7) RETURNING id`,
            [name, slug, logo, place.country, place.currency, bm.model, bm.variant],
          )
        : await client.query(
            `INSERT INTO organizations
               (name, slug, plan, trial_started_at, subscription_status, logo_data_url, country_code, currency_code,
                business_model, physical_variant)
             VALUES ($1, $2, 'free', now(), 'trial', $3, $4, $5, $6, $7) RETURNING id`,
            [name, slug, logo, place.country, place.currency, bm.model, bm.variant],
          );
      orgId = orgIns.rows[0].id;
      // Desde el panel de empresas: primero se paga y después se escriben nombre y modelo.
      if (req.body?.pending === true && !replaceId) {
        await client.query('UPDATE organizations SET needs_setup = true WHERE id = $1', [orgId]);
      }
      // La moneda de la empresa también es la de sus plantillas y pedidos manuales.
      await client.query(
        `INSERT INTO motico_org_settings (organization_id, default_currency, updated_at)
         VALUES ($1, $2, now())
         ON CONFLICT (organization_id) DO UPDATE SET default_currency = EXCLUDED.default_currency, updated_at = now()`,
        [orgId, place.currency],
      );
      await client.query(
        `INSERT INTO organization_members (user_id, organization_id, role, is_active)
         VALUES ($1, $2, 'owner', true)`,
        [req.user.userId, orgId],
      );
      await client.query(`UPDATE users SET organization_id = $1, role = 'owner' WHERE id = $2`, [
        orgId,
        req.user.userId,
      ]);
      if (replaceId) {
        // Reemplazo: la nueva recibe el plan (o la prueba) de la anterior, y la anterior se elimina.
        await transferSlot(client, replaceId, orgId);
        await softDeleteOrganization(
          client,
          replaceId,
          `Reemplazada por «${name}»: ${replaceReason}`,
          req.user.userId,
          replaceKind,
        );
        usedSlot = { from_organization_id: replaceId, replaced: true };
      } else if (extraOrganization) {
        // Si eliminó una empresa con su plan vigente, la nueva se activa con ese pago (el plan es por empresa).
        const slots = await findFreeSlots(client, req.user.userId, { lock: true });
        if (slots[0]) {
          await transferSlot(client, slots[0].id, orgId);
          usedSlot = { from_organization_id: slots[0].id, until: slots[0].subscription_expires_at };
        }
      }
      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK').catch(() => {});
      throw txErr;
    } finally {
      client.release();
    }

    if (replaceId) await removeAllMembers(replaceId, { archive: replaceKind === 'archived' });
    if (usedSlot) console.log(`[organizations create] empresa ${orgId} activada con el plan de la empresa ${usedSlot.from_organization_id}${replaceId ? ' (reemplazo)' : ''}`);
    const session = await buildSessionPayload(req.user.userId, orgId);
    return res.status(201).json({ token: issueToken(req.user.userId, orgId), ...session, used_slot: usedSlot });
  } catch (e) {
    if (e && (e.status === 404 || e.status === 400)) return res.status(e.status).json({ error: e.message });
    console.error('[organizations create]', e);
    return res.status(500).json({ error: 'No se pudo crear la empresa' });
  }
});

/**
 * Espacio personal del dueño de la herramienta: una organización con business_model = 'personal'
 * (sin plan, sin integraciones de empresa). Es uno solo; si ya existe, simplemente entra en él.
 */
app.post('/api/personal-space', verifyToken, async (req, res) => {
  try {
    if (normalizeEmail(req.user.email) !== ADMIN_USERS_EMAIL) {
      return res.status(403).json({ error: 'Este espacio aún no está disponible para tu cuenta.' });
    }
    const existing = (
      await pool.query(
        `SELECT o.id FROM organizations o
           JOIN organization_members m ON m.organization_id = o.id AND m.user_id = $1 AND m.role = 'owner' AND m.is_active = true
          WHERE o.business_model = $2 AND o.deleted_at IS NULL
          ORDER BY o.id LIMIT 1`,
        [req.user.userId, PERSONAL_MODEL],
      )
    ).rows[0];
    let orgId = existing ? existing.id : null;
    if (!orgId) {
      const name = String(req.body?.name || '').trim() || 'Carlos Viloria';
      if (name.length < 2 || name.length > 80) {
        return res.status(400).json({ error: 'El nombre debe tener entre 2 y 80 caracteres' });
      }
      const slug = await uniqueSlug(pool, name);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const ins = await client.query(
          `INSERT INTO organizations
             (name, slug, plan, trial_started_at, subscription_status, country_code, currency_code,
              business_model, physical_variant, model_chosen, needs_setup)
           VALUES ($1, $2, 'free', NULL, 'expired', 'CO', 'COP', $3, NULL, true, false) RETURNING id`,
          [name, slug, PERSONAL_MODEL],
        );
        orgId = ins.rows[0].id;
        await client.query(
          `INSERT INTO organization_members (user_id, organization_id, role, is_active) VALUES ($1, $2, 'owner', true)`,
          [req.user.userId, orgId],
        );
        await client.query('COMMIT');
      } catch (txErr) {
        await client.query('ROLLBACK').catch(() => {});
        throw txErr;
      } finally {
        client.release();
      }
    }
    const session = await buildSessionPayload(req.user.userId, orgId);
    return res.status(existing ? 200 : 201).json({ token: issueToken(req.user.userId, orgId), ...session });
  } catch (e) {
    console.error('[personal-space create]', e);
    return res.status(500).json({ error: 'No se pudo crear tu espacio personal' });
  }
});

/**
 * Elimina una empresa (solo su propietario, con motivo de mínimo 5 caracteres).
 * La empresa se oculta y se desconectan sus integraciones; los datos no se borran.
 * Su suscripción de Whop se cancela al final del periodo pagado.
 */
app.delete('/api/organizations/:id', verifyToken, async (req, res) => {
  try {
    const orgId = parseInt(String(req.params.id), 10);
    if (!Number.isFinite(orgId) || orgId <= 0) {
      return res.status(400).json({ error: 'Empresa no válida' });
    }
    const reason = String(req.body?.reason || '').trim();
    if (reason.length < 5) {
      return res.status(400).json({ error: 'Escribe el motivo (mínimo 5 caracteres).' });
    }
    // archive (por defecto): se puede reactivar. delete: definitivo, pide escribir el nombre de la empresa.
    const kind = req.body?.mode === 'delete' ? 'deleted' : 'archived';
    const membership = await getMembership(req.user.userId, orgId);
    if (!membership || !membership.is_active || membership.role !== 'owner') {
      return res.status(403).json({ error: 'Solo el propietario puede eliminar la empresa' });
    }
    const org = (
      await pool.query('SELECT id, name, deleted_at, whop_membership_id, whop_status FROM organizations WHERE id = $1', [orgId])
    ).rows[0];
    if (!org || org.deleted_at) {
      return res.status(404).json({ error: 'La empresa no existe' });
    }
    if (kind === 'deleted' && !sameOrgName(req.body?.confirm_name, org.name)) {
      return res.status(400).json({ error: `Escribe el nombre exacto de la empresa («${org.name}») para eliminarla.` });
    }
    const otherOrg = (
      await pool.query(
        `SELECT m.organization_id, m.role FROM organization_members m
         JOIN organizations o ON o.id = m.organization_id
         WHERE m.user_id = $1 AND m.organization_id <> $2 AND m.is_active = true AND o.deleted_at IS NULL
         ORDER BY m.created_at ASC LIMIT 1`,
        [req.user.userId, orgId],
      )
    ).rows[0];
    if (!otherOrg) {
      return res.status(400).json({ error: 'No puedes eliminar tu única empresa. Crea otra antes.' });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await softDeleteOrganization(client, orgId, reason, req.user.userId, kind);
      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK').catch(() => {});
      throw txErr;
    } finally {
      client.release();
    }

    // Saca a todos los miembros (pasan a otra empresa suya o su cuenta queda inactiva, como al quitar un miembro)
    await removeAllMembers(orgId, { archive: kind === 'archived' });

    // El plan es por empresa: por defecto queda libre para activar la próxima empresa que cree.
    // Solo se cancela en Whop si el dueño lo pide (cancel_plan).
    const cancelPlan = req.body?.cancel_plan === true;
    if (org.whop_membership_id && cancelPlan) {
      // En prueba se cancela ya (no se cobra); con plan pagado, al final del periodo pagado
      const cancelMode = String(org.whop_status || '').toLowerCase() === 'trialing' ? 'immediate' : 'at_period_end';
      whopBilling
        .cancelWhopMembership(org.whop_membership_id, cancelMode)
        .then((r) => {
          if (!r.ok) console.error(`[organizations delete] no se pudo cancelar Whop ${org.whop_membership_id} (HTTP ${r.status}); cancélala a mano`);
        })
        .catch((e) => console.error('[organizations delete] Whop:', e.message));
    }
    console.log(`[organizations delete] empresa ${orgId} ${kind === 'deleted' ? 'eliminada' : 'archivada'} por usuario ${req.user.userId}`);

    // Si borró la empresa abierta, entra en otra de sus empresas
    if (orgId === req.organizationId) {
      await pool.query('UPDATE users SET organization_id = $1, role = $2 WHERE id = $3', [
        otherOrg.organization_id,
        otherOrg.role,
        req.user.userId,
      ]);
      const session = await buildSessionPayload(req.user.userId, otherOrg.organization_id);
      return res.json({ ok: true, token: issueToken(req.user.userId, otherOrg.organization_id), ...session });
    }
    return res.json({ ok: true });
  } catch (e) {
    console.error('[organizations delete]', e);
    return res.status(500).json({ error: 'No se pudo eliminar la empresa' });
  }
});

/**
 * Cancela el plan libre de una empresa eliminada (que no se usó para otra empresa).
 * En prueba se cancela ya; con plan pagado, al final del periodo pagado.
 */
app.post('/api/organizations/:id/cancel-plan', verifyToken, async (req, res) => {
  try {
    const orgId = parseInt(String(req.params.id), 10);
    if (!Number.isFinite(orgId) || orgId <= 0) return res.status(400).json({ error: 'Empresa no válida' });
    const slot = (await findFreeSlots(pool, req.user.userId)).find((s) => s.id === orgId);
    if (!slot) return res.status(404).json({ error: 'No hay un plan libre de esa empresa' });
    const org = (await pool.query('SELECT whop_membership_id, whop_status FROM organizations WHERE id = $1', [orgId])).rows[0];
    const mode = String(org.whop_status || '').toLowerCase() === 'trialing' ? 'immediate' : 'at_period_end';
    const r = await whopBilling.cancelWhopMembership(org.whop_membership_id, mode);
    if (!r.ok) {
      console.error(`[cancel-plan] Whop ${org.whop_membership_id} HTTP ${r.status}`);
      return res.status(502).json({ error: 'No se pudo cancelar el plan en Whop. Inténtalo de nuevo en un momento.' });
    }
    if (mode === 'immediate') {
      await pool.query(
        `UPDATE organizations SET whop_status = 'canceled', subscription_status = 'expired', subscription_expires_at = now(), plan = 'free'
         WHERE id = $1`,
        [orgId],
      );
    } else {
      await pool.query(`UPDATE organizations SET whop_status = 'cancel_at_period_end' WHERE id = $1`, [orgId]);
    }
    return res.json({ ok: true, mode });
  } catch (e) {
    console.error('[cancel-plan]', e);
    return res.status(500).json({ error: 'No se pudo cancelar el plan' });
  }
});

function sameOrgName(a, b) {
  const norm = (v) => String(v || '').trim().replace(/\s+/g, ' ').toLowerCase();
  return norm(a) !== '' && norm(a) === norm(b);
}

/**
 * Reactiva una empresa archivada tal como estaba (datos, configuración y equipo; las integraciones se vuelven a conectar).
 * Plan: el suyo si sigue libre; si no, un plan libre de otra empresa; si no, el de la empresa indicada en
 * swap_with_organization_id (que se archiva); si no, queda sin plan y hay que pagar (sin prueba gratis).
 */
/**
 * Elimina para siempre una empresa archivada: deja de poder reactivarse y sus datos se borran a los
 * PURGE_AFTER_DAYS días. Pide el motivo y el nombre exacto. Su plan, si sigue libre, se mantiene salvo cancel_plan.
 */
app.post('/api/organizations/:id/delete-archived', verifyToken, async (req, res) => {
  try {
    const orgId = parseInt(String(req.params.id), 10);
    if (!Number.isFinite(orgId) || orgId <= 0) return res.status(400).json({ error: 'Empresa no válida' });
    const reason = String(req.body?.reason || '').trim();
    if (reason.length < 5) return res.status(400).json({ error: 'Escribe el motivo (mínimo 5 caracteres).' });
    const org = (
      await pool.query(
        `SELECT o.id, o.name, o.deleted_at, o.deletion_kind, o.whop_membership_id, o.whop_status, m.role
         FROM organization_members m
         JOIN organizations o ON o.id = m.organization_id
         WHERE m.user_id = $1 AND m.organization_id = $2`,
        [req.user.userId, orgId],
      )
    ).rows[0];
    if (!org || org.role !== 'owner') return res.status(403).json({ error: 'Solo el propietario puede eliminar la empresa' });
    if (!org.deleted_at || (org.deletion_kind && org.deletion_kind !== 'archived')) {
      return res.status(400).json({ error: 'Esa empresa no está archivada' });
    }
    if (!sameOrgName(req.body?.confirm_name, org.name)) {
      return res.status(400).json({ error: `Escribe el nombre exacto de la empresa («${org.name}») para eliminarla.` });
    }
    await pool.query(
      `UPDATE organizations
       SET deletion_kind = 'deleted', deleted_reason = $2, deleted_by = $3,
           purge_after = now() + ($4::text || ' days')::interval
       WHERE id = $1`,
      [orgId, reason.slice(0, 1000), req.user.userId, String(PURGE_AFTER_DAYS)],
    );
    // Ya no vuelve: su equipo no se restaura
    await pool.query(`UPDATE organization_members SET archived_active = false WHERE organization_id = $1`, [orgId]);

    if (req.body?.cancel_plan === true) {
      const slot = (await findFreeSlots(pool, req.user.userId)).find((s) => s.id === orgId);
      if (slot && org.whop_membership_id) {
        const cancelMode = String(org.whop_status || '').toLowerCase() === 'trialing' ? 'immediate' : 'at_period_end';
        whopBilling
          .cancelWhopMembership(org.whop_membership_id, cancelMode)
          .then((r) => {
            if (!r.ok) console.error(`[organizations delete-archived] no se pudo cancelar Whop ${org.whop_membership_id} (HTTP ${r.status}); cancélala a mano`);
          })
          .catch((e) => console.error('[organizations delete-archived] Whop:', e.message));
      }
    }
    console.log(`[organizations delete-archived] empresa ${orgId} eliminada por usuario ${req.user.userId}`);
    return res.json({ ok: true });
  } catch (e) {
    console.error('[organizations delete-archived]', e);
    return res.status(500).json({ error: 'No se pudo eliminar la empresa' });
  }
});

app.post('/api/organizations/:id/reactivate', verifyToken, async (req, res) => {
  try {
    const orgId = parseInt(String(req.params.id), 10);
    if (!Number.isFinite(orgId) || orgId <= 0) return res.status(400).json({ error: 'Empresa no válida' });
    const own = (
      await pool.query(
        `SELECT m.role, o.deleted_at, o.deletion_kind FROM organization_members m
         JOIN organizations o ON o.id = m.organization_id
         WHERE m.user_id = $1 AND m.organization_id = $2`,
        [req.user.userId, orgId],
      )
    ).rows[0];
    if (!own || own.role !== 'owner') return res.status(403).json({ error: 'Solo el propietario puede reactivar la empresa' });
    if (!own.deleted_at || (own.deletion_kind && own.deletion_kind !== 'archived')) {
      return res.status(400).json({ error: 'Esa empresa no está archivada' });
    }
    const swapRaw = req.body?.swap_with_organization_id;
    const swapId = swapRaw == null || swapRaw === '' ? null : parseInt(String(swapRaw), 10);
    if (swapId != null) {
      const mem = await getMembership(req.user.userId, swapId);
      if (!Number.isFinite(swapId) || !mem || !mem.is_active || mem.role !== 'owner') {
        return res.status(403).json({ error: 'Solo puedes cambiarla por una empresa tuya' });
      }
    } else {
      const count = (
        await pool.query(
          `SELECT COUNT(*)::int AS c FROM organization_members WHERE user_id = $1 AND is_active = true`,
          [req.user.userId],
        )
      ).rows[0].c;
      if (count >= MAX_ORGANIZATIONS_PER_USER) {
        return res.status(400).json({ error: `Puedes tener hasta ${MAX_ORGANIZATIONS_PER_USER} empresas por cuenta.` });
      }
      const limit = hasSubscriptionBypass(req.user.email) ? await founderLimitReason(req.user.userId) : null;
      if (limit) return res.status(403).json({ error: limit, code: 'new_organization_blocked' });
    }

    let planSource = 'none';
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM organizations WHERE id = $1 FOR UPDATE', [orgId]);
      const slots = await findFreeSlots(client, req.user.userId, { lock: true });
      if (slots.some((s) => s.id === orgId)) {
        planSource = 'own';
      } else if (swapId) {
        const cur = (await client.query('SELECT id, name, deleted_at FROM organizations WHERE id = $1 FOR UPDATE', [swapId])).rows[0];
        if (!cur || cur.deleted_at) {
          const err = new Error('La empresa para el cambio ya no existe');
          err.status = 404;
          throw err;
        }
        await transferSlot(client, swapId, orgId);
        await softDeleteOrganization(client, swapId, 'Cambiada al reactivar otra empresa', req.user.userId, 'archived');
        planSource = 'swap';
      } else if (slots[0]) {
        await transferSlot(client, slots[0].id, orgId);
        planSource = 'free_slot';
      }
      await client.query(
        `UPDATE organizations
            SET deleted_at = NULL, deleted_reason = NULL, deleted_by = NULL, deletion_kind = NULL, purge_after = NULL,
                whop_transferred_to = NULL,
                -- Reactivar nunca da otra prueba gratis
                trial_started_at = COALESCE(trial_started_at, now())
          WHERE id = $1`,
        [orgId],
      );
      // Vuelve el equipo que estaba activo al archivarla (y el dueño)
      const restored = (
        await client.query(
          `UPDATE organization_members SET is_active = true, archived_active = false
           WHERE organization_id = $1 AND (archived_active = true OR user_id = $2)
           RETURNING user_id, role`,
          [orgId, req.user.userId],
        )
      ).rows;
      for (const m of restored) {
        if (m.user_id === req.user.userId) continue;
        // Si su cuenta quedó inactiva al archivar (no tenía otra empresa), se reactiva en esta
        await client.query(
          `UPDATE users SET is_active = true, organization_id = $2, role = $3
           WHERE id = $1 AND is_active = false
             AND NOT EXISTS (SELECT 1 FROM organization_members x JOIN organizations o ON o.id = x.organization_id
                             WHERE x.user_id = $1 AND x.is_active = true AND x.organization_id <> $2 AND o.deleted_at IS NULL)`,
          [m.user_id, orgId, m.role],
        );
      }
      await client.query(`UPDATE users SET organization_id = $1, role = 'owner' WHERE id = $2`, [orgId, req.user.userId]);
      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK').catch(() => {});
      throw txErr;
    } finally {
      client.release();
    }
    if (swapId && planSource === 'swap') await removeAllMembers(swapId, { archive: true });

    const access = await computeSubscriptionAccess(orgId, req.user.email);
    console.log(`[organizations reactivate] empresa ${orgId} reactivada (plan: ${planSource})`);
    const session = await buildSessionPayload(req.user.userId, orgId);
    return res.json({
      token: issueToken(req.user.userId, orgId),
      ...session,
      plan_source: planSource,
      requires_payment: !access.canAccess,
    });
  } catch (e) {
    if (e && e.status === 404) return res.status(404).json({ error: e.message });
    console.error('[organizations reactivate]', e);
    return res.status(500).json({ error: 'No se pudo reactivar la empresa' });
  }
});

/** Cambia la empresa activa: devuelve un token nuevo para esa empresa. */
app.post('/api/auth/switch-organization', verifyToken, async (req, res) => {
  try {
    const orgId = parseInt(String(req.body?.organizationId ?? ''), 10);
    if (!Number.isFinite(orgId) || orgId <= 0) {
      return res.status(400).json({ error: 'Empresa no válida' });
    }
    const membership = await getMembership(req.user.userId, orgId);
    if (!membership || !membership.is_active) {
      return res.status(403).json({ error: 'No perteneces a esa empresa' });
    }
    // La última empresa usada es la que se abre la próxima vez que inicie sesión.
    await pool.query('UPDATE users SET organization_id = $1, role = $2 WHERE id = $3', [
      orgId,
      membership.role,
      req.user.userId,
    ]);
    const session = await buildSessionPayload(req.user.userId, orgId);
    if (!session) {
      return res.status(403).json({ error: 'No perteneces a esa empresa' });
    }
    return res.json({ token: issueToken(req.user.userId, orgId), ...session });
  } catch (e) {
    console.error('[switch-organization]', e);
    return res.status(500).json({ error: 'No se pudo cambiar de empresa' });
  }
});

app.get('/api/auth/me', verifyToken, async (req, res) => {
  try {
    const session = await buildSessionPayload(req.user.userId, req.organizationId);
    if (!session) {
      return res.status(401).json({ error: 'Usuario no encontrado' });
    }
    return res.json(session);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Error al obtener el usuario' });
  }
});

app.get('/api/subscription/status', verifyToken, async (req, res) => {
  try {
    const access = await computeSubscriptionAccess(req.user.organizationId, req.user?.email);
    // Empresa nueva sin pagar: pasa por el pago aunque la cuenta tenga acceso libre.
    const org = (
      await pool.query(
        'SELECT needs_setup, trial_started_at, whop_membership_id, subscription_expires_at FROM organizations WHERE id = $1',
        [req.user.organizationId],
      )
    ).rows[0];
    const paymentPending = Boolean(
      whopBilling.whopConfigured() &&
        org?.needs_setup &&
        !org.trial_started_at &&
        !org.whop_membership_id &&
        !org.subscription_expires_at,
    );
    return res.json({ ...access, paymentPending });
  } catch (e) {
    console.error('[subscription/status]', e);
    return res.status(500).json({ error: 'No se pudo consultar el estado de suscripcion' });
  }
});

app.get('/api/dashboard-content', verifyToken, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, type, title, description, image_url, link_url, link_text, color, active, order_index, created_at, updated_at
       FROM dashboard_content
       WHERE active = true
       ORDER BY order_index ASC, id ASC`,
    );
    const banners = [];
    const alerts = [];
    const news = [];
    for (const row of rows) {
      if (row.type === 'banner') banners.push(row);
      else if (row.type === 'alert') alerts.push(row);
      else if (row.type === 'news') news.push(row);
    }
    return res.json({ banners, alerts, news });
  } catch (e) {
    if (e && e.code === '42P01') {
      return res.json({ banners: [], alerts: [], news: [] });
    }
    console.error('[dashboard-content]', e);
    return res.status(500).json({ error: 'No se pudo consultar el contenido de Inicio' });
  }
});

/** Intentos fallidos de contraseña actual por usuario (en memoria): 5 cada 15 minutos. */
const passwordFails = new Map();

/** Comprueba la contraseña actual; si falla responde y devuelve null. */
async function requireCurrentPassword(req, res) {
  const id = req.user.userId;
  const now = Date.now();
  const recent = (passwordFails.get(id) || []).filter((t) => now - t < 15 * 60 * 1000);
  if (recent.length >= 5) {
    res.status(429).json({ error: 'Demasiados intentos. Espera 15 minutos.' });
    return null;
  }
  const { rows } = await pool.query('SELECT email, password_hash FROM users WHERE id = $1', [id]);
  const user = rows[0];
  if (!user || !bcrypt.compareSync(String(req.body?.current_password || ''), user.password_hash)) {
    passwordFails.set(id, [...recent, now]);
    // 400 y no 401: un 401 cerraría la sesión en el navegador.
    res.status(400).json({ error: 'La contraseña actual no es correcta' });
    return null;
  }
  passwordFails.delete(id);
  return user;
}

app.put('/api/auth/password', verifyToken, async (req, res) => {
  try {
    const next = String(req.body?.new_password || '');
    if (next.length < 8) return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres' });
    const user = await requireCurrentPassword(req, res);
    if (!user) return undefined;
    await pool.query('UPDATE users SET password_hash = $1, reset_token = NULL, reset_token_expires = NULL WHERE id = $2', [
      bcrypt.hashSync(next, BCRYPT_ROUNDS),
      req.user.userId,
    ]);
    return res.json({ ok: true });
  } catch (e) {
    console.error('[auth/password]', e);
    return res.status(500).json({ error: 'No se pudo cambiar la contraseña' });
  }
});

app.put('/api/auth/profile', verifyToken, async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    if (!name || name.length < 2) {
      return res.status(400).json({ error: 'El nombre debe tener al menos 2 caracteres' });
    }

    // La foto solo cambia si viene en la petición.
    const changesPhoto = req.body?.photo_data_url !== undefined;
    const pic = parseUserPhoto(req.body?.photo_data_url);
    if (pic.error) return res.status(400).json({ error: pic.error });

    const result = await pool.query(
      changesPhoto ? 'UPDATE users SET name = $1, photo_data_url = $3 WHERE id = $2' : 'UPDATE users SET name = $1 WHERE id = $2',
      changesPhoto ? [name, req.user.userId, pic.photo] : [name, req.user.userId],
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }

    const session = await buildSessionPayload(req.user.userId, req.organizationId);
    return res.json({
      user: session.user,
      organization: session.organization,
      role: session.role,
      role_tier: session.role_tier,
      limits: session.limits,
      module_access: session.module_access,
    });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Error al actualizar el perfil' });
  }
});

app.use(
  '/api/admin/comprobantes',
  accessProof.router({
    pool,
    verifyToken,
    isAdminEmail: canAccessRegisteredUsersModule,
    ownEmails: [ADMIN_USERS_EMAIL, SUBSCRIPTION_BYPASS_EMAIL, 'carlitos.viilok@gmail.com'],
    planLabel: (planId) => {
      const entry = whopBilling.PLAN_CATALOG.find((p) => p.key === whopBilling.planKeyForPlanId(planId));
      return entry ? `${entry.label} · ${entry.price} USD` : 'Suscripción en Whop';
    },
  }),
);

app.get('/api/admin/users', verifyToken, async (req, res) => {
  try {
    if (!canAccessRegisteredUsersModule(req.user?.email)) {
      return res.status(403).json({ error: 'No tienes permisos para ver usuarios registrados' });
    }

    const { rows } = await pool.query(
      `SELECT
         u.id,
         u.name,
         u.email,
         u.created_at,
         u.organization_id,
         o.name AS organization_name,
         o.plan,
         o.trial_started_at,
         o.subscription_status,
         o.subscription_expires_at,
         o.business_model,
         o.physical_variant,
         o.model_chosen,
         o.whop_membership_id,
         o.whop_plan_id,
         o.whop_transferred_to,
         u.marketing_consent_at,
         -- Dueño que nunca ha pagado ni activado ninguna de sus empresas.
         (u.role = 'owner' AND NOT EXISTS (
            SELECT 1 FROM organization_members m
              JOIN organizations x ON x.id = m.organization_id
             WHERE m.user_id = u.id AND m.role = 'owner'
               AND (x.whop_membership_id IS NOT NULL OR x.subscription_expires_at IS NOT NULL)
         )) AS never_paid
       FROM users u
       LEFT JOIN organizations o ON o.id = u.organization_id
       ORDER BY u.created_at DESC, u.id DESC`,
    );

    const nowMs = Date.now();
    const DAY_MS = 24 * 60 * 60 * 1000;
    const users = rows.map((r) => {
      const trialStartedAt = r.trial_started_at ? new Date(r.trial_started_at) : null;
      const trialEndsAt =
        trialStartedAt && !Number.isNaN(trialStartedAt.getTime())
          ? addUtcDays(trialStartedAt, TRIAL_DAYS)
          : null;
      const subscriptionExpiresAt = r.subscription_expires_at ? new Date(r.subscription_expires_at) : null;
      const rawStatus = String(r.subscription_status || '').toLowerCase();
      const hasActiveSubscription =
        rawStatus === 'active' &&
        subscriptionExpiresAt instanceof Date &&
        !Number.isNaN(subscriptionExpiresAt.getTime()) &&
        subscriptionExpiresAt.getTime() > nowMs;
      const hasActiveTrial =
        trialEndsAt instanceof Date && !Number.isNaN(trialEndsAt.getTime()) && trialEndsAt.getTime() > nowMs;

      let status = 'expired';
      let daysLeft = 0;
      if (hasActiveSubscription) {
        status = 'active';
        daysLeft = Math.ceil((subscriptionExpiresAt.getTime() - nowMs) / DAY_MS);
      } else if (hasActiveTrial) {
        status = 'trial';
        daysLeft = Math.ceil((trialEndsAt.getTime() - nowMs) / DAY_MS);
      }

      return {
        id: r.id,
        name: r.name,
        email: r.email,
        organization_id: r.organization_id,
        organization_name: r.organization_name,
        created_at: r.created_at,
        subscription_status: status,
        subscription_expires_at:
          subscriptionExpiresAt instanceof Date && !Number.isNaN(subscriptionExpiresAt.getTime())
            ? subscriptionExpiresAt.toISOString()
            : null,
        trial_started_at:
          trialStartedAt instanceof Date && !Number.isNaN(trialStartedAt.getTime()) ? trialStartedAt.toISOString() : null,
        days_left: daysLeft,
        plan: r.plan === 'pro' ? 'pro' : 'free',
        whop_membership_id: r.whop_transferred_to ? null : r.whop_membership_id,
        whop_plan_id: r.whop_plan_id,
        business_model: r.model_chosen ? r.business_model : null,
        physical_variant: r.model_chosen ? r.physical_variant : null,
        marketing_consent_at: r.marketing_consent_at,
        never_paid: r.never_paid === true && status === 'expired' && normalizeEmail(r.email) !== SUBSCRIPTION_BYPASS_EMAIL,
      };
    });

    const kpis = users.reduce(
      (acc, u) => {
        acc.total_users += 1;
        if (u.subscription_status === 'trial') acc.total_trial += 1;
        if (u.subscription_status === 'active') acc.total_active += 1;
        if (u.subscription_status === 'expired') acc.total_expired += 1;
        if (u.plan === 'pro') acc.total_pro += 1;
        return acc;
      },
      { total_users: 0, total_trial: 0, total_active: 0, total_expired: 0, total_pro: 0 },
    );

    // Equipo: personas invitadas a la empresa de otro que no pagan una empresa propia.
    const team = await pool.query(
      `SELECT m.user_id, o.name AS organization, m.role,
              (SELECT string_agg(COALESCE(NULLIF(ou.name, ''), ou.email), ', ')
                 FROM organization_members om JOIN users ou ON ou.id = om.user_id
                WHERE om.organization_id = o.id AND om.role = 'owner' AND om.is_active) AS owners
         FROM organization_members m
         JOIN organizations o ON o.id = m.organization_id
        WHERE m.is_active AND m.role <> 'owner' AND o.deleted_at IS NULL
        ORDER BY o.name`,
    );
    const paying = await pool.query(
      `SELECT DISTINCT m.user_id FROM organization_members m
         JOIN organizations o ON o.id = m.organization_id
        WHERE m.role = 'owner'
          AND ((o.whop_membership_id IS NOT NULL AND o.whop_transferred_to IS NULL)
               OR (o.plan = 'pro' AND o.subscription_expires_at > now()))`,
    );
    const payingIds = new Set(paying.rows.map((r) => r.user_id));
    for (const u of users) {
      const memberships = team.rows.filter((r) => r.user_id === u.id);
      u.team =
        memberships.length && !payingIds.has(u.id) && normalizeEmail(u.email) !== SUBSCRIPTION_BYPASS_EMAIL
          ? memberships.map((r) => ({ organization: r.organization, role: r.role, owners: r.owners }))
          : null;
    }

    // Oferta y cupón de quienes tienen acceso.
    await Promise.all(
      users
        .filter((u) => !u.team && u.subscription_status === 'active' && u.plan === 'pro')
        .map(async (u) => {
          const entry = whopBilling.PLAN_CATALOG.find((p) => p.key === whopBilling.planKeyForPlanId(u.whop_plan_id));
          u.offer = u.whop_membership_id
            ? entry
              ? `${entry.label} · US$ ${entry.price}`
              : 'Suscripción en Whop'
            : 'Cortesía (sin pago)';
          u.discount = await whopBilling.membershipDiscount(u.whop_membership_id);
        }),
    );
    for (const u of users) {
      delete u.whop_membership_id;
      delete u.whop_plan_id;
    }

    // A las de «sin pagar» y «equipo» se les indica si se pueden borrar y, si no, por qué.
    for (const u of users) {
      if (u.team || u.never_paid || (u.subscription_status === 'active' && u.plan === 'free')) {
        u.delete_block = await deleteBlockReason(pool, u, deleteOptions(req));
        u.delete_warning = u.delete_block ? null : await deleteWarning(pool, u.id);
      }
    }

    return res.json({ users, kpis });
  } catch (e) {
    console.error('[admin/users]', e);
    return res.status(500).json({ error: 'No se pudieron consultar los usuarios registrados' });
  }
});

app.post('/api/admin/users/delete', verifyToken, async (req, res) => {
  try {
    if (!canAccessRegisteredUsersModule(req.user?.email)) {
      return res.status(403).json({ error: 'No tienes permisos para borrar cuentas' });
    }
    const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number))].filter(
      (id) => Number.isInteger(id) && id > 0,
    );
    if (!ids.length || ids.length > 50) return res.status(400).json({ error: 'Elige entre 1 y 50 cuentas' });
    const results = [];
    for (const id of ids) results.push(await deleteUnpaidUser(pool, id, deleteOptions(req)));
    const deleted = results.filter((r) => r.deleted);
    console.log(`[admin/users delete] ${req.user.email} borró las cuentas: ${deleted.map((r) => r.id).join(', ') || 'ninguna'}`);
    return res.json({ deleted: deleted.length, skipped: results.filter((r) => !r.deleted) });
  } catch (e) {
    console.error('[admin/users delete]', e);
    return res.status(500).json({ error: 'No se pudieron borrar las cuentas' });
  }
});

app.post('/api/admin/dashboard-content', verifyToken, async (req, res) => {
  try {
    if (!canManageDashboardContent(req.user?.email)) {
      return res.status(403).json({ error: 'No tienes permisos para administrar contenido' });
    }
    const parsed = sanitizeDashboardContentPayload(req.body);
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });
    const v = parsed.value;
    const ins = await pool.query(
      `INSERT INTO dashboard_content (type, title, description, image_url, link_url, link_text, color, active, order_index, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now())
       RETURNING *`,
      [v.type, v.title, v.description, v.image_url, v.link_url, v.link_text, v.color, v.active, v.order_index],
    );
    return res.status(201).json(ins.rows[0]);
  } catch (e) {
    console.error('[admin/dashboard-content][create]', e);
    return res.status(500).json({ error: 'No se pudo crear el contenido' });
  }
});

app.get('/api/admin/dashboard-content', verifyToken, async (req, res) => {
  try {
    if (!canManageDashboardContent(req.user?.email)) {
      return res.status(403).json({ error: 'No tienes permisos para administrar contenido' });
    }
    const { rows } = await pool.query(
      `SELECT id, type, title, description, image_url, link_url, link_text, color, active, order_index, created_at, updated_at
       FROM dashboard_content
       ORDER BY type ASC, order_index ASC, id ASC`,
    );
    return res.json({ items: rows });
  } catch (e) {
    console.error('[admin/dashboard-content][list]', e);
    return res.status(500).json({ error: 'No se pudo cargar el contenido editable' });
  }
});

app.put('/api/admin/dashboard-content/:id', verifyToken, async (req, res) => {
  try {
    if (!canManageDashboardContent(req.user?.email)) {
      return res.status(403).json({ error: 'No tienes permisos para administrar contenido' });
    }
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'ID inválido' });
    const parsed = sanitizeDashboardContentPayload(req.body);
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });
    const v = parsed.value;
    const upd = await pool.query(
      `UPDATE dashboard_content
       SET type = $2, title = $3, description = $4, image_url = $5, link_url = $6, link_text = $7, color = $8, active = $9, order_index = $10, updated_at = now()
       WHERE id = $1
       RETURNING *`,
      [id, v.type, v.title, v.description, v.image_url, v.link_url, v.link_text, v.color, v.active, v.order_index],
    );
    if (!upd.rows[0]) return res.status(404).json({ error: 'Contenido no encontrado' });
    return res.json(upd.rows[0]);
  } catch (e) {
    console.error('[admin/dashboard-content][update]', e);
    return res.status(500).json({ error: 'No se pudo editar el contenido' });
  }
});

app.delete('/api/admin/dashboard-content/:id', verifyToken, async (req, res) => {
  try {
    if (!canManageDashboardContent(req.user?.email)) {
      return res.status(403).json({ error: 'No tienes permisos para administrar contenido' });
    }
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'ID inválido' });
    const del = await pool.query(`DELETE FROM dashboard_content WHERE id = $1 RETURNING id`, [id]);
    if (!del.rows[0]) return res.status(404).json({ error: 'Contenido no encontrado' });
    return res.json({ ok: true });
  } catch (e) {
    console.error('[admin/dashboard-content][delete]', e);
    return res.status(500).json({ error: 'No se pudo eliminar el contenido' });
  }
});

app.patch('/api/admin/dashboard-content/:id/toggle', verifyToken, async (req, res) => {
  try {
    if (!canManageDashboardContent(req.user?.email)) {
      return res.status(403).json({ error: 'No tienes permisos para administrar contenido' });
    }
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'ID inválido' });
    const active = Boolean(req.body?.active);
    const upd = await pool.query(`UPDATE dashboard_content SET active = $2, updated_at = now() WHERE id = $1 RETURNING *`, [id, active]);
    if (!upd.rows[0]) return res.status(404).json({ error: 'Contenido no encontrado' });
    return res.json(upd.rows[0]);
  } catch (e) {
    console.error('[admin/dashboard-content][toggle]', e);
    return res.status(500).json({ error: 'No se pudo cambiar el estado' });
  }
});

app.patch('/api/admin/dashboard-content/reorder', verifyToken, async (req, res) => {
  try {
    if (!canManageDashboardContent(req.user?.email)) {
      return res.status(403).json({ error: 'No tienes permisos para administrar contenido' });
    }
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const valid = items
      .map((x) => ({ id: Number(x?.id), order_index: Number(x?.order_index) }))
      .filter((x) => Number.isFinite(x.id) && x.id > 0 && Number.isFinite(x.order_index));
    if (!valid.length) return res.status(400).json({ error: 'Debes enviar items válidos para reordenar' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const item of valid) {
        await client.query(`UPDATE dashboard_content SET order_index = $2, updated_at = now() WHERE id = $1`, [
          item.id,
          Math.trunc(item.order_index),
        ]);
      }
      await client.query('COMMIT');
    } catch (e) {
      try {
        await client.query('ROLLBACK');
      } catch {
        /* ignore */
      }
      throw e;
    } finally {
      client.release();
    }
    return res.json({ ok: true });
  } catch (e) {
    console.error('[admin/dashboard-content][reorder]', e);
    return res.status(500).json({ error: 'No se pudo reordenar el contenido' });
  }
});

app.get('/api/organization', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT id, name, slug, plan, created_at FROM organizations WHERE id = $1',
      [req.organizationId],
    );
    const org = rows[0];
    if (!org) return res.status(404).json({ error: 'Organización no encontrada' });
    res.json({ organization: org, limits: await getUsageSnapshot(req.organizationId) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al obtener la organización' });
  }
});

/** Marca de la empresa para el menú lateral: nombre + logo (propio o, si no hay, el de Motico). */
/** Primer paso tras registrarse: qué vende, nombre y logo de la empresa. Solo se puede una vez. */
// Sin requireAccess: una cuenta recién creada todavía no activó la prueba y debe poder configurarse.
app.put('/api/organization/setup', verifyToken, requireRole('owner'), async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    if (name.length < 2 || name.length > 80) {
      return res.status(400).json({ error: 'El nombre de la empresa debe tener entre 2 y 80 caracteres' });
    }
    const bm = parseBusinessModel(req.body);
    if (bm.error) return res.status(400).json({ error: bm.error });
    const logo = req.body?.logo_data_url || null;
    if (logo && (typeof logo !== 'string' || logo.length > 600000 || !/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(logo))) {
      return res.status(400).json({ error: 'El logo no es válido: usa PNG, JPG o WebP de máximo 450 KB.' });
    }
    const place = parseOrgCountryCurrency(req.body?.country_code, req.body?.currency_code);
    if (place.error) return res.status(400).json({ error: place.error });
    const r = await pool.query(
      `UPDATE organizations SET name = $2, business_model = $3, physical_variant = $4, needs_setup = false,
              logo_data_url = COALESCE($5, logo_data_url), country_code = $6, currency_code = $7
       WHERE id = $1 AND needs_setup = true`,
      [req.user.organizationId, name, bm.model, bm.variant, logo, place.country, place.currency],
    );
    if (r.rowCount === 0) return res.status(409).json({ error: 'Esta empresa ya está configurada' });
    // La moneda de la empresa también es la de sus plantillas y pedidos manuales.
    await pool.query(
      `INSERT INTO motico_org_settings (organization_id, default_currency, updated_at)
       VALUES ($1, $2, now())
       ON CONFLICT (organization_id) DO UPDATE SET default_currency = EXCLUDED.default_currency, updated_at = now()`,
      [req.user.organizationId, place.currency],
    );
    return res.json({ ok: true });
  } catch (e) {
    console.error('[organization setup]', e);
    return res.status(500).json({ error: 'No se pudo guardar tu empresa' });
  }
});

app.get('/api/organization/branding', verifyToken, async (req, res) => {
  try {
    const orgId = req.user && req.user.organizationId;
    if (!orgId) return res.json({ name: null, logo_data_url: null, has_own_logo: false });
    const { rows } = await pool.query(
      `SELECT o.name, o.logo_data_url AS own_logo, m.logo_data_url AS motico_logo
         FROM organizations o
         LEFT JOIN motico_org_settings m ON m.organization_id = o.id
        WHERE o.id = $1`,
      [orgId],
    );
    const r = rows[0] || {};
    res.set('Cache-Control', 'private, no-store');
    res.json({
      name: r.name || null,
      logo_data_url: r.own_logo || r.motico_logo || null,
      has_own_logo: Boolean(r.own_logo),
    });
  } catch (e) {
    console.error('[organization/branding]', e.message);
    res.json({ name: null, logo_data_url: null, has_own_logo: false });
  }
});

app.put('/api/organization/logo', verifyToken, scopeToOrganization, requireRole('owner', 'admin'), async (req, res) => {
  try {
    const raw = req.body ? req.body.logo_data_url : undefined;
    let logo = null;
    if (raw !== null && raw !== undefined && raw !== '') {
      if (typeof raw !== 'string' || raw.length > 600000) {
        return res.status(400).json({ error: 'El logo es demasiado grande (máx. ~450 KB).' });
      }
      if (!/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(raw)) {
        return res.status(400).json({ error: 'Formato no válido: usa PNG, JPG o WebP.' });
      }
      logo = raw;
    }
    await pool.query('UPDATE organizations SET logo_data_url = $2 WHERE id = $1', [req.organizationId, logo]);
    res.json({ ok: true, logo_data_url: logo });
  } catch (e) {
    console.error('[organization/logo]', e.message);
    res.status(500).json({ error: 'No se pudo guardar el logo' });
  }
});

/** País y moneda de la empresa abierta: la moneda se usa en toda la app (informes, pedidos, plantillas). */
app.put(
  '/api/organization/country',
  verifyToken,
  scopeToOrganization,
  requireRole('owner', 'admin'),
  async (req, res) => {
    try {
      const place = parseOrgCountryCurrency(req.body?.country_code, req.body?.currency_code);
      if (place.error) return res.status(400).json({ error: place.error });
      await pool.query('UPDATE organizations SET country_code = $2, currency_code = $3 WHERE id = $1', [
        req.organizationId,
        place.country,
        place.currency,
      ]);
      await pool.query(
        `INSERT INTO motico_org_settings (organization_id, default_currency, updated_at)
         VALUES ($1, $2, now())
         ON CONFLICT (organization_id) DO UPDATE SET default_currency = EXCLUDED.default_currency, updated_at = now()`,
        [req.organizationId, place.currency],
      );
      res.json({ ok: true, country_code: place.country, currency_code: place.currency });
    } catch (e) {
      console.error('[organization/country]', e.message);
      res.status(500).json({ error: 'No se pudo guardar el país de la empresa' });
    }
  },
);

/**
 * Modelo de negocio: se elige al crear la empresa y ya no se cambia (define los módulos del menú).
 * Si se pide el mismo que ya tiene responde ok; cualquier cambio se rechaza.
 */
app.put(
  '/api/organization/business-model',
  verifyToken,
  scopeToOrganization,
  requireRole('owner', 'admin'),
  async (req, res) => {
    try {
      const cur = (
        await pool.query('SELECT business_model, physical_variant FROM organizations WHERE id = $1', [req.organizationId])
      ).rows[0];
      const wanted = parseBusinessModel(req.body);
      if (cur && !wanted.error && cur.business_model === wanted.model && (cur.physical_variant || null) === (wanted.variant || null)) {
        return res.json({ ok: true, business_model: cur.business_model, physical_variant: cur.physical_variant });
      }
      return res.status(403).json({
        error: 'El modelo de negocio se elige al crear la empresa y no se puede cambiar. Crea otra empresa con el modelo que necesitas.',
        code: 'business_model_locked',
      });
    } catch (e) {
      console.error('[organization/business-model]', e.message);
      res.status(500).json({ error: 'No se pudo guardar el modelo de negocio' });
    }
  },
);

app.post(
  '/api/organizations/:id/ingest-token',
  verifyToken,
  scopeToOrganization,
  requireRole('owner', 'admin'),
  async (req, res) => {
    try {
      const orgId = parseInt(String(req.params.id), 10);
      if (!Number.isFinite(orgId) || orgId <= 0) {
        return res.status(400).json({ error: 'ID de organización inválido' });
      }
      if (orgId !== req.organizationId) {
        return res.status(403).json({ error: 'No puedes rotar el token de otra organización' });
      }
      const rotated = await rotateOrganizationIngestToken(pool, orgId);
      if (!rotated) {
        return res.status(404).json({ error: 'Organización no encontrada' });
      }
      return res.status(201).json({
        ok: true,
        ingest_token: rotated.ingest_token,
        rotated_at: rotated.rotated_at,
        ingest_url_path: '/api/ingest/shopify-form',
        ingest_header: 'x-kovo-ingest-token',
      });
    } catch (e) {
      if (e && e.code === '42703') {
        return res.status(503).json({
          error: 'Falta la columna shopify_form_ingest_token_hash. Reinicia el backend para ejecutar initDb.',
          code: 'schema_missing',
        });
      }
      console.error('[organizations/ingest-token]', e);
      return res.status(500).json({ error: 'No se pudo generar el token de ingesta' });
    }
  },
);

app.put(
  '/api/organization',
  verifyToken,
  scopeToOrganization,
  requireRole('owner', 'admin'),
  async (req, res) => {
    try {
      const name = String(req.body?.name || '').trim();
      if (!name || name.length < 2) {
        return res.status(400).json({ error: 'El nombre debe tener al menos 2 caracteres' });
      }
      await pool.query('UPDATE organizations SET name = $1 WHERE id = $2', [name, req.organizationId]);
      const { rows } = await pool.query(
        'SELECT id, name, slug, plan, created_at FROM organizations WHERE id = $1',
        [req.organizationId],
      );
      res.json({ organization: rows[0], limits: await getUsageSnapshot(req.organizationId) });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Error al actualizar la organización' });
    }
  },
);

app.post(
  '/api/organization/custom-roles',
  verifyToken,
  scopeToOrganization,
  requireRole('owner'),
  async (req, res) => {
    try {
      const label = String(req.body?.label || '').trim();
      const base_role = String(req.body?.base_role || '').toLowerCase();
      if (label.length < 2 || label.length > 120) {
        return res.status(400).json({ error: 'El nombre del rol debe tener entre 2 y 120 caracteres' });
      }
      if (base_role !== 'admin' && base_role !== 'member') {
        return res.status(400).json({ error: 'El nivel debe ser administrador (admin) o miembro (member).' });
      }
      const slug = await uniqueCustomRoleSlug(req.organizationId, label);
      const ins = await pool.query(
        `INSERT INTO organization_custom_roles (organization_id, slug, label, base_role)
         VALUES ($1, $2, $3, $4) RETURNING id, slug, label, base_role, created_at`,
        [req.organizationId, slug, label, base_role],
      );
      res.status(201).json({ ok: true, role: ins.rows[0] });
    } catch (e) {
      if (e && e.code === '23505') {
        return res.status(409).json({ error: 'Ya existe un rol con ese identificador' });
      }
      if (e && e.code === '42P01') {
        return res.status(503).json({
          error: 'Falta la tabla organization_custom_roles. Reinicia el backend para ejecutar initDb.',
        });
      }
      console.error(e);
      res.status(500).json({ error: 'Error al crear el rol' });
    }
  },
);

app.delete(
  '/api/organization/custom-roles/:id',
  verifyToken,
  scopeToOrganization,
  requireRole('owner'),
  async (req, res) => {
    try {
      const id = parseInt(String(req.params.id), 10);
      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ error: 'ID inválido' });
      }
      const row = (
        await pool.query(
          `SELECT id, slug FROM organization_custom_roles WHERE id = $1 AND organization_id = $2`,
          [id, req.organizationId],
        )
      ).rows[0];
      if (!row) return res.status(404).json({ error: 'Rol no encontrado' });
      const uCount = await pool.query(
        `SELECT COUNT(*)::int AS c FROM organization_members m JOIN users u ON u.id = m.user_id
         WHERE m.organization_id = $1 AND m.role = $2 AND m.is_active = true AND u.is_active = true`,
        [req.organizationId, row.slug],
      );
      if (uCount.rows[0].c > 0) {
        return res.status(400).json({ error: 'Hay miembros con este rol; reasígnalos antes de borrar' });
      }
      const iCount = await pool.query(
        `SELECT COUNT(*)::int AS c FROM invitations WHERE organization_id = $1 AND role = $2 AND accepted_at IS NULL`,
        [req.organizationId, row.slug],
      );
      if (iCount.rows[0].c > 0) {
        return res.status(400).json({ error: 'Hay invitaciones pendientes con este rol' });
      }
      await pool.query(`DELETE FROM organization_custom_roles WHERE id = $1 AND organization_id = $2`, [
        id,
        req.organizationId,
      ]);
      try {
        await pool.query(
          `DELETE FROM organization_role_modules WHERE organization_id = $1 AND role_slug = $2`,
          [req.organizationId, row.slug],
        );
      } catch (e) {
        if (e && e.code !== '42P01') throw e;
      }
      res.json({ ok: true });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Error al eliminar el rol' });
    }
  },
);

app.get(
  '/api/organization/role-modules',
  verifyToken,
  scopeToOrganization,
  requireRole('owner', 'admin'),
  async (req, res) => {
    try {
      let rows = [];
      try {
        const r = await pool.query(
          `SELECT role_slug, full_access, modules FROM organization_role_modules WHERE organization_id = $1`,
          [req.organizationId],
        );
        rows = r.rows;
      } catch (e) {
        if (e && e.code !== '42P01') throw e;
      }
      const bySlug = new Map(rows.map((x) => [x.role_slug, x]));

      let custom = [];
      try {
        const cr = await pool.query(
          `SELECT slug, label, base_role FROM organization_custom_roles WHERE organization_id = $1 ORDER BY label`,
          [req.organizationId],
        );
        custom = cr.rows;
      } catch (e) {
        if (e && e.code !== '42P01') throw e;
      }

      const roleRows = [
        { slug: 'owner', label: 'Propietario', locked: true },
        { slug: 'admin', label: 'Administrador', locked: false },
        { slug: 'member', label: 'Miembro', locked: false },
        ...custom.map((c) => ({
          slug: c.slug,
          label: `${c.label} (${c.base_role === 'admin' ? 'como admin' : 'como miembro'})`,
          locked: false,
        })),
      ];

      const roles = roleRows.map((meta) => {
        if (meta.slug === 'owner') {
          return { slug: meta.slug, label: meta.label, full_access: true, modules: [], locked: true };
        }
        const db = bySlug.get(meta.slug);
        if (!db) {
          return { slug: meta.slug, label: meta.label, full_access: true, modules: [], locked: false };
        }
        const full = Boolean(db.full_access);
        const mods = full ? [] : normalizeConfigurableModulesList(db.modules);
        return {
          slug: meta.slug,
          label: meta.label,
          full_access: full,
          modules: mods,
          locked: false,
        };
      });

      res.json({ module_catalog: MODULE_CATALOG_FOR_API, roles });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Error al leer permisos por módulo' });
    }
  },
);

app.put(
  '/api/organization/role-modules',
  verifyToken,
  scopeToOrganization,
  requireRole('owner', 'admin'),
  async (req, res) => {
    try {
      const entries = req.body?.entries;
      if (!Array.isArray(entries)) {
        return res.status(400).json({ error: 'Se esperaba una lista bajo la clave JSON «entries».' });
      }

      let customSlugs = new Set();
      try {
        const cr = await pool.query(`SELECT slug FROM organization_custom_roles WHERE organization_id = $1`, [
          req.organizationId,
        ]);
        customSlugs = new Set(cr.rows.map((r) => r.slug));
      } catch (e) {
        if (e && e.code !== '42P01') throw e;
      }

      const allowedSlugs = new Set(['admin', 'member', ...customSlugs]);

      for (const ent of entries) {
        const slug = String(ent?.role_slug || '').trim();
        if (!slug || slug === 'owner' || !allowedSlugs.has(slug)) {
          return res.status(400).json({ error: `Rol no válido en la lista enviada: ${slug || '(vacío)'}` });
        }
        const full_access = Boolean(ent?.full_access);
        const modules = normalizeConfigurableModulesList(ent?.modules);
        if (!full_access && modules.length === 0) {
          /* permitido: solo Cuenta / Configuración según tier */
        }
        await pool.query(
          `INSERT INTO organization_role_modules (organization_id, role_slug, full_access, modules, updated_at)
           VALUES ($1, $2, $3, $4::jsonb, now())
           ON CONFLICT (organization_id, role_slug) DO UPDATE SET
             full_access = EXCLUDED.full_access,
             modules = EXCLUDED.modules,
             updated_at = now()`,
          [req.organizationId, slug, full_access, JSON.stringify(modules)],
        );
      }

      res.json({ ok: true });
    } catch (e) {
      if (e && e.code === '42P01') {
        return res.status(503).json({
          error: 'Falta la tabla organization_role_modules. Reinicia el backend o ejecuta initDb.',
        });
      }
      console.error(e);
      res.status(500).json({ error: 'Error al guardar permisos por módulo' });
    }
  },
);

app.get(
  '/api/comision-ventas/roles',
  verifyToken,
  scopeToOrganization,
  requireModuleAccess('comision_ventas'),
  async (req, res) => {
    try {
      const periodRaw = String(req.query.period || '30d')
        .trim()
        .toLowerCase();
      const periodApplied = ['hoy', '7d', 'mes'].includes(periodRaw) ? periodRaw : '30d';

      // Cuenta por FECHA DE DESPACHO (no de creación): un pedido del 25 de noviembre despachado
      // el 1 de diciembre suma el 1 de diciembre. Los días van en la zona horaria del usuario.
      const timezone = await resolveUserTimezone(req.user.userId, req.organizationId);
      const nowMs = Date.now();
      const today = userTz.ymdInZone(nowMs, timezone);
      let sinceDay = today.d;
      if (periodApplied === 'mes') sinceDay = 1;
      else if (periodApplied === '7d') sinceDay = today.d - 6;
      else if (periodApplied === '30d') sinceDay = today.d - 29;
      let rangeSince = { y: today.y, m: today.m, d: sinceDay };
      let rangeUntil = { y: today.y, m: today.m, d: today.d };
      // Rango libre elegido en el calendario (días en la zona horaria del usuario).
      const custom = parseCalendarRangeQuery(
        req.query,
        userTz.ymdString(today.y, today.m, today.d),
        3660,
      );
      if (custom) {
        const [sy, sm, sd] = custom.since.split('-').map(Number);
        const [uy, um, ud] = custom.until.split('-').map(Number);
        rangeSince = { y: sy, m: sm, d: sd };
        rangeUntil = { y: uy, m: um, d: ud };
      }
      const sinceMs = userTz.zonedDayStartMs(rangeSince.y, rangeSince.m, rangeSince.d, timezone);
      const untilExclusiveMs = userTz.zonedDayStartMs(rangeUntil.y, rangeUntil.m, rangeUntil.d + 1, timezone);
      const despachados = await loadCommissionDespachadosInRange(
        pool,
        req.organizationId,
        sinceMs,
        untilExclusiveMs,
        normalizeLegacyMoticoEstadoToUnified,
      );

      const roleRows = await listOrganizationRoleRows(req.organizationId);
      const roleLabelBySlug = new Map(roleRows.map((r) => [String(r.slug), String(r.label || r.slug)]));

      const commissionBySlug = new Map();
      try {
        const cRows = await pool.query(
          `SELECT role_slug, commission_percent FROM organization_role_commissions WHERE organization_id = $1`,
          [req.organizationId],
        );
        for (const r of cRows.rows) {
          const slug = String(r.role_slug || '').trim();
          const pct = Number(r.commission_percent);
          if (!slug) continue;
          commissionBySlug.set(slug, Number.isFinite(pct) && pct >= 0 ? pct : 0);
        }
      } catch (e) {
        if (e && e.code !== '42P01') throw e;
      }

      const shopifyDespachados = despachados.shopify;
      const manualDespachados = despachados.manual;
      const missingShopifyTotals = shopifyDespachados.filter((x) => x.amount == null).map((x) => x.orderId);
      const shopifyFetchedTotals = await fetchShopifyTotalsByOrderIds(req.organizationId, missingShopifyTotals);

      const queryLatestActorMap = async (orderSource, orderIds) => {
        const out = new Map();
        if (!orderIds.length) return out;
        try {
          const q = await pool.query(
            `SELECT DISTINCT ON (order_id) order_id, user_id, user_name, user_email, user_role
             FROM order_change_logs
             WHERE organization_id = $1 AND order_source = $2 AND order_id = ANY($3::bigint[])
             ORDER BY order_id, created_at DESC, id DESC`,
            [req.organizationId, orderSource, orderIds],
          );
          for (const r of q.rows) {
            const id = Number(r.order_id);
            if (!Number.isFinite(id) || id <= 0) continue;
            const roleSlug = String(r.user_role || '').trim() || 'sin_asignar';
            const userId = Number(r.user_id);
            out.set(id, {
              role_slug: roleSlug,
              user_id: Number.isFinite(userId) && userId > 0 ? userId : null,
              user_name: String(r.user_name || '').trim(),
              user_email: String(r.user_email || '').trim(),
            });
          }
        } catch (e) {
          if (e && e.code === '42P01') return out;
          throw e;
        }
        return out;
      };

      const shopActorMap = await queryLatestActorMap(
        'shopify',
        shopifyDespachados.map((x) => x.orderId),
      );
      const manualActorMap = await queryLatestActorMap(
        'motico_manual',
        manualDespachados.map((x) => x.orderId),
      );


      const ventasByRole = new Map();
      const membersByKey = new Map();
      const unassignedMember = {
        member_id: null,
        member_name: 'Sin usuario asignado',
        member_email: '',
        role_slug: 'sin_asignar',
        role_label: 'Sin rol asignado',
        pedidos_despachados: 0,
        ventas_despachadas_total: 0,
      };

      try {
        const mRows = await pool.query(
          `SELECT u.id, u.name, u.email, m.role
           FROM organization_members m JOIN users u ON u.id = m.user_id
           WHERE m.organization_id = $1 AND m.is_active = true AND u.is_active = true
           ORDER BY u.name ASC, u.email ASC`,
          [req.organizationId],
        );
        for (const m of mRows.rows) {
          const id = Number(m.id);
          if (!Number.isFinite(id) || id <= 0) continue;
          const roleSlug = String(m.role || '').trim() || 'member';
          membersByKey.set(`uid:${id}`, {
            member_id: id,
            member_name: String(m.name || '').trim() || String(m.email || '').trim() || `Usuario ${id}`,
            member_email: String(m.email || '').trim(),
            role_slug: roleSlug,
            role_label: String(roleLabelBySlug.get(roleSlug) || roleSlug || 'Sin rol'),
            pedidos_despachados: 0,
            ventas_despachadas_total: 0,
          });
        }
      } catch (e) {
        if (e && e.code !== '42P01') throw e;
      }

      const trackMember = (actor, amountRaw) => {
        const amount = Number(amountRaw);
        if (!Number.isFinite(amount) || amount <= 0) return;
        const userId = Number(actor?.user_id);
        if (Number.isFinite(userId) && userId > 0) {
          const key = `uid:${userId}`;
          let row = membersByKey.get(key);
          if (!row) {
            const roleSlug = String(actor?.role_slug || '').trim() || 'sin_asignar';
            row = {
              member_id: userId,
              member_name: String(actor?.user_name || '').trim() || String(actor?.user_email || '').trim() || `Usuario ${userId}`,
              member_email: String(actor?.user_email || '').trim(),
              role_slug: roleSlug,
              role_label: String(roleLabelBySlug.get(roleSlug) || roleSlug || 'Sin rol'),
              pedidos_despachados: 0,
              ventas_despachadas_total: 0,
            };
            membersByKey.set(key, row);
          }
          row.pedidos_despachados += 1;
          row.ventas_despachadas_total += amount;
          return;
        }
        unassignedMember.pedidos_despachados += 1;
        unassignedMember.ventas_despachadas_total += amount;
      };

      const resolveActor = (actorRaw, fallbackUserIdRaw) => {
        const actor = actorRaw && typeof actorRaw === 'object' ? actorRaw : {};
        const actorUserIdRaw = Number(actor.user_id);
        const fallbackUserId = Number(fallbackUserIdRaw);
        const userId =
          Number.isFinite(actorUserIdRaw) && actorUserIdRaw > 0
            ? actorUserIdRaw
            : Number.isFinite(fallbackUserId) && fallbackUserId > 0
              ? fallbackUserId
              : null;
        let roleSlug = String(actor.role_slug || '').trim();
        let userName = String(actor.user_name || '').trim();
        let userEmail = String(actor.user_email || '').trim();
        if (userId != null) {
          const seeded = membersByKey.get(`uid:${userId}`);
          if (seeded) {
            if (!roleSlug) roleSlug = String(seeded.role_slug || '').trim();
            if (!userName) userName = String(seeded.member_name || '').trim();
            if (!userEmail) userEmail = String(seeded.member_email || '').trim();
          }
        }
        if (!roleSlug) roleSlug = 'sin_asignar';
        return {
          user_id: userId,
          role_slug: roleSlug,
          user_name: userName,
          user_email: userEmail,
        };
      };

      const addToRole = (slugRaw, amountRaw) => {
        const amount = Number(amountRaw);
        if (!Number.isFinite(amount) || amount <= 0) return;
        const slug = String(slugRaw || '').trim() || 'sin_asignar';
        ventasByRole.set(slug, Number(ventasByRole.get(slug) || 0) + amount);
      };

      for (const o of shopifyDespachados) {
        const actor = resolveActor(shopActorMap.get(o.orderId), o.fallback_user_id);
        const roleSlug = String(actor.role_slug || 'sin_asignar');
        const amount = o.amount != null ? Number(o.amount) : Number(shopifyFetchedTotals.get(o.orderId) || 0);
        addToRole(roleSlug, amount);
        trackMember(actor, amount);
      }
      for (const o of manualDespachados) {
        const actor = resolveActor(manualActorMap.get(o.orderId), o.fallback_user_id);
        const roleSlug = String(actor.role_slug || 'sin_asignar');
        addToRole(roleSlug, o.amount);
        trackMember(actor, o.amount);
      }

      const baseRows = roleRows.map((r) => {
        const slug = String(r.slug);
        const ventas = Number(ventasByRole.get(slug) || 0);
        const percent = Number(commissionBySlug.get(slug) || 0);
        const gain = ventas * (percent / 100);
        return {
          role_slug: slug,
          role_label: String(r.label || slug),
          ventas_despachadas_total: ventas,
          commission_percent: percent,
          gain,
          editable: Boolean(r.editable),
        };
      });

      if (ventasByRole.has('sin_asignar')) {
        baseRows.push({
          role_slug: 'sin_asignar',
          role_label: 'Sin rol asignado',
          ventas_despachadas_total: Number(ventasByRole.get('sin_asignar') || 0),
          commission_percent: 0,
          gain: 0,
          editable: false,
        });
      }

      const totals = baseRows.reduce(
        (acc, r) => {
          acc.ventas_despachadas_total += Number(r.ventas_despachadas_total || 0);
          acc.commission_percent_total += Number(r.commission_percent || 0);
          acc.gain_total += Number(r.gain || 0);
          return acc;
        },
        { ventas_despachadas_total: 0, commission_percent_total: 0, gain_total: 0 },
      );

      const roleTier = await getRoleTier(req.user.userId, req.organizationId);
      const memberRows = [...membersByKey.values()];
      if (unassignedMember.pedidos_despachados > 0 || unassignedMember.ventas_despachadas_total > 0) {
        memberRows.push(unassignedMember);
      }
      memberRows.sort((a, b) => {
        const va = Number(a.ventas_despachadas_total || 0);
        const vb = Number(b.ventas_despachadas_total || 0);
        if (vb !== va) return vb - va;
        const pa = Number(a.pedidos_despachados || 0);
        const pb = Number(b.pedidos_despachados || 0);
        if (pb !== pa) return pb - pa;
        return String(a.member_name || '').localeCompare(String(b.member_name || ''), 'es');
      });

      const mapMemberRow = (m) => ({
        member_id: m.member_id,
        member_name: m.member_name,
        member_email: m.member_email,
        role_slug: m.role_slug,
        role_label: m.role_label,
        pedidos_despachados: Number(m.pedidos_despachados || 0),
        ventas_despachadas_total: Number(m.ventas_despachadas_total || 0),
      });

      let responseRows = baseRows;
      let responseMemberRows = memberRows.map(mapMemberRow);
      let responseTotals = totals;
      const viewScope = roleTier === 'owner' ? 'full' : 'self';

      if (roleTier !== 'owner') {
        const uid = Number(req.user.userId);
        const selfKey = `uid:${uid}`;
        let selfAgg = membersByKey.get(selfKey);
        if (!selfAgg) {
          const ur = String(req.user.role || 'member').trim() || 'member';
          selfAgg = {
            member_id: uid,
            member_name: String(req.user.name || '').trim() || String(req.user.email || '').trim() || `Usuario ${uid}`,
            member_email: String(req.user.email || '').trim(),
            role_slug: ur,
            role_label: String(roleLabelBySlug.get(ur) || ur),
            pedidos_despachados: 0,
            ventas_despachadas_total: 0,
          };
        }
        const mySlug = String(selfAgg.role_slug || 'member').trim() || 'member';
        const myLabel = String(selfAgg.role_label || roleLabelBySlug.get(mySlug) || mySlug);
        const myVentas = Number(selfAgg.ventas_despachadas_total || 0);
        const myPct = Number(commissionBySlug.get(mySlug) || 0);
        const myGain = myVentas * (myPct / 100);
        responseRows = [
          {
            role_slug: mySlug,
            role_label: myLabel,
            ventas_despachadas_total: myVentas,
            commission_percent: myPct,
            gain: myGain,
            editable: false,
          },
        ];
        responseMemberRows = [
          mapMemberRow({
            ...selfAgg,
            role_slug: mySlug,
            role_label: myLabel,
          }),
        ];
        responseTotals = {
          ventas_despachadas_total: myVentas,
          commission_percent_total: myPct,
          gain_total: myGain,
        };
      }

      return res.json({
        view_scope: viewScope,
        can_edit_percent: roleTier === 'owner',
        period_applied: custom ? 'custom' : periodApplied,
        timezone,
        range: {
          since: userTz.ymdString(rangeSince.y, rangeSince.m, rangeSince.d),
          until: userTz.ymdString(rangeUntil.y, rangeUntil.m, rangeUntil.d),
        },
        rows: responseRows,
        member_rows: responseMemberRows,
        totals: responseTotals,
      });
    } catch (e) {
      console.error('[comision-ventas GET]', e);
      return res.status(500).json({ error: 'Error al cargar comisión por ventas' });
    }
  },
);

app.put(
  '/api/comision-ventas/roles',
  verifyToken,
  scopeToOrganization,
  requireModuleAccess('comision_ventas'),
  requireRole('owner'),
  async (req, res) => {
    try {
      const entries = Array.isArray(req.body?.entries) ? req.body.entries : null;
      if (!entries) return res.status(400).json({ error: 'Se esperaba una lista bajo la clave JSON «entries».' });
      const roleRows = await listOrganizationRoleRows(req.organizationId);
      const allowed = new Set(roleRows.map((r) => String(r.slug)));
      for (const ent of entries) {
        const slug = String(ent?.role_slug || '').trim();
        if (!slug || !allowed.has(slug)) {
          return res.status(400).json({ error: `Rol no válido: ${slug || '(vacío)'}` });
        }
        const pct = Number(ent?.commission_percent);
        if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
          return res.status(400).json({ error: `Porcentaje no válido para ${slug}` });
        }
        await pool.query(
          `INSERT INTO organization_role_commissions (organization_id, role_slug, commission_percent, updated_by, updated_at)
           VALUES ($1, $2, $3, $4, now())
           ON CONFLICT (organization_id, role_slug) DO UPDATE SET
             commission_percent = EXCLUDED.commission_percent,
             updated_by = EXCLUDED.updated_by,
             updated_at = now()`,
          [req.organizationId, slug, pct, req.user.userId],
        );
      }
      return res.json({ ok: true });
    } catch (e) {
      if (e && e.code === '42P01') {
        return res.status(503).json({
          error: 'Falta la tabla organization_role_commissions. Reinicia el backend para ejecutar initDb.',
        });
      }
      console.error('[comision-ventas PUT]', e);
      return res.status(500).json({ error: 'Error al guardar porcentajes de comisión' });
    }
  },
);

app.get(
  '/api/comision-ventas/cuts',
  verifyToken,
  scopeToOrganization,
  requireModuleAccess('comision_ventas'),
  async (req, res) => {
    try {
      await syncCommissionPaymentCutsForOrg(req.organizationId);
      const cutsTz = await resolveOrganizationCutsTimezone(req.organizationId);
      const todayCuts = userTz.ymdInZone(Date.now(), cutsTz);
      const asOf =
        parseCommissionCutsAsOfDate(req.query.as_of) || userTz.ymdString(todayCuts.y, todayCuts.m, todayCuts.d);
      const cutsR = await pool.query(
        `SELECT id, period_start, period_end, cut_kind, commission_total, ventas_despachadas_total, payment_status, paid_at, updated_at, payment_proof_rel_path
         FROM commission_payment_cuts
         WHERE organization_id = $1 AND period_end <= $2::date
         ORDER BY period_end DESC, id DESC`,
        [req.organizationId, asOf],
      );
      const accR = await pool.query(
        `SELECT
           COALESCE(SUM(commission_total), 0)::float AS commission_total,
           COALESCE(SUM(commission_total) FILTER (WHERE payment_status = 'paid'), 0)::float AS paid_total,
           COALESCE(SUM(commission_total) FILTER (WHERE payment_status = 'pending'), 0)::float AS pending_total
         FROM commission_payment_cuts
         WHERE organization_id = $1 AND period_end <= $2::date`,
        [req.organizationId, asOf],
      );
      const acc = accR.rows[0] || {};
      const roleTier = await getRoleTier(req.user.userId, req.organizationId);
      const can_edit_payment = roleTier === 'owner';
      const asc = [...cutsR.rows].sort((a, b) => {
        const c = String(a.period_start).localeCompare(String(b.period_start));
        if (c !== 0) return c;
        return String(a.period_end).localeCompare(String(b.period_end));
      });
      const cutNumberById = new Map(asc.map((row, i) => [Number(row.id), i + 1]));
      const cuts = cutsR.rows.map((r) => {
        const ps = commissionPaymentCutDateToYmd(r.period_start);
        const pe = commissionPaymentCutDateToYmd(r.period_end);
        const id = Number(r.id);
        const proofPath = r.payment_proof_rel_path != null ? String(r.payment_proof_rel_path).trim() : '';
        return {
          id,
          cut_number: cutNumberById.get(id) || 0,
          period_start: ps,
          period_end: pe,
          cut_kind: String(r.cut_kind),
          period_label: formatComisionCutPeriodLabel(ps, pe, String(r.cut_kind)),
          commission_total: Number(r.commission_total) || 0,
          ventas_despachadas_total: Number(r.ventas_despachadas_total) || 0,
          payment_status: String(r.payment_status),
          paid_at: r.paid_at,
          updated_at: r.updated_at,
          has_payment_proof: Boolean(proofPath),
        };
      });
      return res.json({
        as_of: asOf,
        timezone: cutsTz,
        cuts,
        can_edit_payment,
        accumulated: {
          commission_total: Number(acc.commission_total) || 0,
          paid_total: Number(acc.paid_total) || 0,
          pending_total: Number(acc.pending_total) || 0,
        },
      });
    } catch (e) {
      if (e && (e.code === '42P01' || e.code === '42703')) {
        return res.status(503).json({
          error: 'Falta la tabla o columnas de cortes. Reinicia el backend para ejecutar initDb.',
        });
      }
      console.error('[comision-ventas cuts GET]', e);
      return res.status(500).json({ error: 'Error al cargar cortes de pago' });
    }
  },
);

app.get(
  '/api/comision-ventas/cuts/:id/payment-proof',
  verifyToken,
  scopeToOrganization,
  requireModuleAccess('comision_ventas'),
  async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ error: 'Identificador de corte no válido' });
      }
      const { rows } = await pool.query(
        `SELECT payment_proof_rel_path FROM commission_payment_cuts WHERE id = $1 AND organization_id = $2`,
        [id, req.organizationId],
      );
      const rel = rows[0]?.payment_proof_rel_path != null ? String(rows[0].payment_proof_rel_path).trim() : '';
      if (!rel || rel.includes('..') || rel.startsWith('/') || path.isAbsolute(rel)) {
        return res.status(404).json({ error: 'No hay comprobante para este corte' });
      }
      const abs = path.join(COMMISSION_PAYMENT_PROOFS_DIR, rel);
      const base = path.resolve(COMMISSION_PAYMENT_PROOFS_DIR) + path.sep;
      if (!abs.startsWith(base) || !fs.existsSync(abs)) {
        return res.status(404).json({ error: 'Archivo de comprobante no encontrado' });
      }
      const ext = path.extname(abs).toLowerCase();
      const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      res.setHeader('Content-Type', mime);
      res.setHeader('Cache-Control', 'private, no-store');
      fs.createReadStream(abs).pipe(res);
    } catch (e) {
      if (e && (e.code === '42P01' || e.code === '42703')) {
        return res.status(503).json({
          error: 'Falta columna o tabla de cortes. Reinicia el backend para ejecutar initDb.',
        });
      }
      console.error('[commission proof GET]', e);
      return res.status(500).json({ error: 'Error al leer el comprobante' });
    }
  },
);

app.patch(
  '/api/comision-ventas/cuts/:id',
  verifyToken,
  scopeToOrganization,
  requireModuleAccess('comision_ventas'),
  requireRole('owner'),
  async (req, res) => {
    try {
      const id = Number(req.params.id);
      const status = String(req.body?.payment_status || '')
        .trim()
        .toLowerCase();
      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ error: 'Identificador de corte no válido' });
      }
      if (status !== 'paid' && status !== 'pending') {
        return res.status(400).json({
          error:
            'Estado de pago no válido. Los valores admitidos son pending (pendiente) y paid (pagado).',
        });
      }

      const prevRow = await pool.query(
        `SELECT payment_proof_rel_path FROM commission_payment_cuts WHERE id = $1 AND organization_id = $2`,
        [id, req.organizationId],
      );
      if (prevRow.rowCount === 0) {
        return res.status(404).json({ error: 'Corte no encontrado' });
      }
      const prevRel =
        prevRow.rows[0].payment_proof_rel_path != null
          ? String(prevRow.rows[0].payment_proof_rel_path).trim()
          : '';

      if (status === 'pending') {
        if (prevRel && !prevRel.includes('..') && !path.isAbsolute(prevRel)) {
          const absPrev = path.join(COMMISSION_PAYMENT_PROOFS_DIR, prevRel);
          const basePrev = path.resolve(COMMISSION_PAYMENT_PROOFS_DIR) + path.sep;
          if (absPrev.startsWith(basePrev) && fs.existsSync(absPrev)) {
            try {
              fs.unlinkSync(absPrev);
            } catch (e) {
              console.warn('[commission proof unlink]', e && e.message);
            }
          }
        }
        const u = await pool.query(
          `UPDATE commission_payment_cuts
           SET payment_status = 'pending', paid_at = NULL, payment_proof_rel_path = NULL, updated_by = $1, updated_at = now()
           WHERE id = $2 AND organization_id = $3
           RETURNING id`,
          [req.user.userId, id, req.organizationId],
        );
        if (u.rowCount === 0) {
          return res.status(404).json({ error: 'Corte no encontrado' });
        }
        return res.json({ ok: true });
      }

      const proofB64 = req.body?.proof_image_base64;
      const buf = decodeBase64ImagePayload(proofB64);
      if (!buf || buf.length < 32) {
        return res.status(400).json({
          error: 'Debes adjuntar una imagen de soporte de pago (JPEG, PNG o WebP) para marcar el corte como pagado.',
        });
      }
      if (buf.length > 4.5 * 1024 * 1024) {
        return res.status(400).json({ error: 'La imagen no puede superar 4 MB.' });
      }
      const detected = detectImageMimeFromBuffer(buf);
      if (!detected) {
        return res.status(400).json({ error: 'Solo se admiten imágenes JPEG, PNG o WebP como comprobante.' });
      }

      ensureCommissionPaymentProofsDir();
      const orgDir = path.join(COMMISSION_PAYMENT_PROOFS_DIR, String(req.organizationId));
      fs.mkdirSync(orgDir, { recursive: true });
      const relPath = `${req.organizationId}/${id}.${detected.ext}`;
      const absPath = path.join(COMMISSION_PAYMENT_PROOFS_DIR, relPath);
      const baseResolved = path.resolve(COMMISSION_PAYMENT_PROOFS_DIR) + path.sep;
      if (!absPath.startsWith(baseResolved)) {
        return res.status(500).json({ error: 'Ruta de almacenamiento inválida' });
      }

      if (prevRel && !prevRel.includes('..') && !path.isAbsolute(prevRel)) {
        const absPrev = path.join(COMMISSION_PAYMENT_PROOFS_DIR, prevRel);
        if (absPrev.startsWith(baseResolved) && fs.existsSync(absPrev) && absPrev !== absPath) {
          try {
            fs.unlinkSync(absPrev);
          } catch (e) {
            console.warn('[commission proof unlink]', e && e.message);
          }
        }
      }

      fs.writeFileSync(absPath, buf);

      const u = await pool.query(
        `UPDATE commission_payment_cuts
         SET payment_status = 'paid', paid_at = now(), updated_by = $1, updated_at = now(), payment_proof_rel_path = $2
         WHERE id = $3 AND organization_id = $4
         RETURNING id`,
        [req.user.userId, relPath, id, req.organizationId],
      );
      if (u.rowCount === 0) {
        return res.status(404).json({ error: 'Corte no encontrado' });
      }
      return res.json({ ok: true });
    } catch (e) {
      if (e && (e.code === '42P01' || e.code === '42703')) {
        return res.status(503).json({
          error: 'Falta la tabla o columnas de cortes. Reinicia el backend para ejecutar initDb.',
        });
      }
      console.error('[comision-ventas cuts PATCH]', e);
      return res.status(500).json({ error: 'Error al actualizar el estado de pago' });
    }
  },
);

/* ---------- Pantalla Permisos: permisos personales y códigos de conexión ---------- */

const JOIN_CODE_DAYS = 30;

function joinCodeUrl(code) {
  return `${getPublicAppUrl()}/unirse/${encodeURIComponent(code)}`;
}

async function joinCodeForApi(row) {
  const link = joinCodeUrl(row.code);
  let qr = null;
  try {
    qr = await QRCode.toDataURL(link, { margin: 1, width: 220, errorCorrectionLevel: 'M' });
  } catch (e) {
    console.warn('[join-codes] QR', e && e.message);
  }
  return {
    id: row.id,
    code: row.code,
    role: row.role,
    expires_at: row.expires_at,
    created_at: row.created_at,
    uses: row.uses,
    created_by_name: row.created_by_name || null,
    link,
    qr,
  };
}

app.get(
  '/api/organization/member-modules',
  verifyToken,
  scopeToOrganization,
  requireRole('owner', 'admin'),
  async (req, res) => {
    try {
      const r = await pool.query(
        `SELECT user_id, full_access, modules FROM organization_member_modules WHERE organization_id = $1`,
        [req.organizationId],
      );
      res.json({
        members: r.rows.map((x) => ({
          user_id: x.user_id,
          full_access: Boolean(x.full_access),
          modules: x.full_access ? [] : normalizeConfigurableModulesList(x.modules),
        })),
      });
    } catch (e) {
      if (e && e.code === '42P01') return res.json({ members: [] });
      console.error('[member-modules GET]', e);
      res.status(500).json({ error: 'Error al leer los permisos personales' });
    }
  },
);

app.put(
  '/api/organization/member-modules/:userId',
  verifyToken,
  scopeToOrganization,
  requireRole('owner', 'admin'),
  async (req, res) => {
    try {
      const userId = Number(req.params.userId);
      if (!Number.isInteger(userId) || userId <= 0) return res.status(400).json({ error: 'Usuario no válido' });
      const tier = await getRoleTier(userId, req.organizationId);
      if (!tier) return res.status(404).json({ error: 'Ese usuario no pertenece a la empresa' });
      if (tier === 'owner') return res.status(400).json({ error: 'El propietario siempre tiene acceso a todo' });
      const full_access = Boolean(req.body?.full_access);
      const modules = full_access ? [] : normalizeConfigurableModulesList(req.body?.modules);
      await pool.query(
        `INSERT INTO organization_member_modules (organization_id, user_id, full_access, modules, updated_at)
         VALUES ($1, $2, $3, $4::jsonb, now())
         ON CONFLICT (organization_id, user_id) DO UPDATE SET
           full_access = EXCLUDED.full_access, modules = EXCLUDED.modules, updated_at = now()`,
        [req.organizationId, userId, full_access, JSON.stringify(modules)],
      );
      res.json({ ok: true, user_id: userId, full_access, modules });
    } catch (e) {
      console.error('[member-modules PUT]', e);
      res.status(500).json({ error: 'Error al guardar los permisos personales' });
    }
  },
);

app.delete(
  '/api/organization/member-modules/:userId',
  verifyToken,
  scopeToOrganization,
  requireRole('owner', 'admin'),
  async (req, res) => {
    try {
      const userId = Number(req.params.userId);
      if (!Number.isInteger(userId) || userId <= 0) return res.status(400).json({ error: 'Usuario no válido' });
      await pool.query(`DELETE FROM organization_member_modules WHERE organization_id = $1 AND user_id = $2`, [
        req.organizationId,
        userId,
      ]);
      res.json({ ok: true });
    } catch (e) {
      console.error('[member-modules DELETE]', e);
      res.status(500).json({ error: 'Error al quitar los permisos personales' });
    }
  },
);

app.get(
  '/api/organization/join-codes',
  verifyToken,
  scopeToOrganization,
  requireRole('owner', 'admin'),
  async (req, res) => {
    try {
      const r = await pool.query(
        `SELECT c.id, c.code, c.role, c.expires_at, c.created_at, c.uses, u.name AS created_by_name
         FROM organization_join_codes c LEFT JOIN users u ON u.id = c.created_by
         WHERE c.organization_id = $1 AND c.revoked_at IS NULL AND c.expires_at > now()
         ORDER BY c.created_at DESC`,
        [req.organizationId],
      );
      res.json({ codes: await Promise.all(r.rows.map(joinCodeForApi)) });
    } catch (e) {
      if (e && e.code === '42P01') return res.json({ codes: [] });
      console.error('[join-codes GET]', e);
      res.status(500).json({ error: 'Error al leer los códigos de conexión' });
    }
  },
);

/** Crea un código para ese rol. Si ya hay uno activo con el mismo rol, devuelve ese (uno por rol, como Pancake). */
app.post(
  '/api/organization/join-codes',
  verifyToken,
  scopeToOrganization,
  requireRole('owner', 'admin'),
  async (req, res) => {
    try {
      const role = String(req.body?.role || '').trim();
      if (!role || role === 'owner' || !(await isAssignableOrgRole(req.organizationId, role))) {
        return res.status(400).json({ error: 'Rol no válido para el código' });
      }
      const existing = await pool.query(
        `SELECT c.id, c.code, c.role, c.expires_at, c.created_at, c.uses, u.name AS created_by_name
         FROM organization_join_codes c LEFT JOIN users u ON u.id = c.created_by
         WHERE c.organization_id = $1 AND c.role = $2 AND c.revoked_at IS NULL AND c.expires_at > now()
         ORDER BY c.created_at DESC LIMIT 1`,
        [req.organizationId, role],
      );
      if (existing.rows[0]) {
        return res.json({ ok: true, reused: true, code: await joinCodeForApi(existing.rows[0]) });
      }
      const code = crypto.randomBytes(24).toString('base64url');
      const expires = new Date(Date.now() + JOIN_CODE_DAYS * 86400000);
      const ins = await pool.query(
        `INSERT INTO organization_join_codes (organization_id, code, role, created_by, expires_at)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, code, role, expires_at, created_at, uses`,
        [req.organizationId, code, role, req.user.userId, expires],
      );
      res.status(201).json({ ok: true, reused: false, code: await joinCodeForApi(ins.rows[0]) });
    } catch (e) {
      console.error('[join-codes POST]', e);
      res.status(500).json({ error: 'Error al crear el código de conexión' });
    }
  },
);

app.delete(
  '/api/organization/join-codes/:id',
  verifyToken,
  scopeToOrganization,
  requireRole('owner', 'admin'),
  async (req, res) => {
    try {
      const r = await pool.query(
        `UPDATE organization_join_codes SET revoked_at = now()
         WHERE id = $1 AND organization_id = $2 AND revoked_at IS NULL`,
        [Number(req.params.id), req.organizationId],
      );
      if (r.rowCount === 0) return res.status(404).json({ error: 'Código no encontrado' });
      res.json({ ok: true });
    } catch (e) {
      console.error('[join-codes DELETE]', e);
      res.status(500).json({ error: 'Error al anular el código' });
    }
  },
);

async function findActiveJoinCode(code, client = pool, lock = false) {
  const r = await client.query(
    `SELECT c.id, c.organization_id, c.role, c.expires_at, o.name AS organization_name
     FROM organization_join_codes c JOIN organizations o ON o.id = c.organization_id
     WHERE c.code = $1 AND c.revoked_at IS NULL AND c.expires_at > now() AND o.deleted_at IS NULL
     ${lock ? 'FOR UPDATE OF c' : ''}`,
    [code],
  );
  return r.rows[0] || null;
}

/** Lo que verá quien abre el enlace o escribe el código: a qué empresa entra y con qué rol. */
app.get('/api/join-codes/info', verifyToken, async (req, res) => {
  try {
    const code = String(req.query.code || '').trim();
    if (!code) return res.status(400).json({ error: 'Escribe el código de conexión' });
    const row = await findActiveJoinCode(code);
    if (!row) return res.status(404).json({ error: 'El código no existe, caducó o lo anularon' });
    const m = await getMembership(req.user.userId, row.organization_id);
    res.json({
      organization_id: row.organization_id,
      organization_name: row.organization_name,
      role: row.role,
      role_label: await invitationRoleLabel(row.organization_id, row.role),
      expires_at: row.expires_at,
      already_member: Boolean(m && m.is_active),
    });
  } catch (e) {
    console.error('[join-codes info]', e);
    res.status(500).json({ error: 'Error al leer el código' });
  }
});

app.post('/api/join-codes/redeem', verifyToken, async (req, res) => {
  const code = String(req.body?.code || '').trim();
  if (!code) return res.status(400).json({ error: 'Escribe el código de conexión' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const row = await findActiveJoinCode(code, client, true);
    if (!row) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'El código no existe, caducó o lo anularon' });
    }
    const m = await getMembership(req.user.userId, row.organization_id);
    if (m && m.is_active) {
      await client.query('ROLLBACK');
      return res.json({ ok: true, already_member: true, organization_id: row.organization_id, organization_name: row.organization_name });
    }
    const limit = await checkPlanLimit(row.organization_id, 'invite_user');
    if (!limit.ok) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Esa empresa ya llegó al límite de usuarios de su plan. Avisa a quien te pasó el código.' });
    }
    await client.query(`UPDATE organization_join_codes SET uses = uses + 1 WHERE id = $1`, [row.id]);
    await client.query('COMMIT');
    await addUserToOrganization(req.user.userId, row.organization_id, row.role);
    res.status(201).json({ ok: true, organization_id: row.organization_id, organization_name: row.organization_name });
  } catch (e) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* ignore */
    }
    console.error('[join-codes redeem]', e);
    res.status(500).json({ error: 'Error al usar el código' });
  } finally {
    client.release();
  }
});

app.get(
  '/api/organization/members',
  verifyToken,
  scopeToOrganization,
  requireRole('owner', 'admin'),
  async (req, res) => {
    try {
      const members = (
        await pool.query(
          `SELECT u.id, u.name, u.email, m.role, (m.is_active AND u.is_active) AS is_active, u.created_at, m.job_title
           FROM organization_members m JOIN users u ON u.id = m.user_id
           WHERE m.organization_id = $1 ORDER BY u.id`,
          [req.organizationId],
        )
      ).rows;

      const invitations = (
        await pool.query(
          `SELECT id, email, role, expires_at, created_at
           FROM invitations
           WHERE organization_id = $1 AND accepted_at IS NULL AND expires_at > now()
           ORDER BY id`,
          [req.organizationId],
        )
      ).rows;

      let custom_roles = [];
      try {
        const cr = await pool.query(
          `SELECT id, slug, label, base_role, created_at
           FROM organization_custom_roles WHERE organization_id = $1 ORDER BY label`,
          [req.organizationId],
        );
        custom_roles = cr.rows;
      } catch (crErr) {
        if (crErr && crErr.code !== '42P01') throw crErr;
      }

      const mail = getMailTransportInfo();
      res.json({
        members,
        invitations,
        custom_roles,
        limits: await getUsageSnapshot(req.organizationId),
        mail: { configured: mail.configured, transport: mail.transport },
      });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Error al listar miembros' });
    }
  },
);

app.post(
  '/api/organization/invite',
  verifyToken,
  scopeToOrganization,
  requireRole('owner', 'admin'),
  async (req, res) => {
    try {
      const email = normalizeEmail(req.body?.email);
      const role = String(req.body?.role || 'member');
      if (!isValidEmail(email)) {
        return res.status(400).json({ error: 'Email no válido' });
      }
      if (role === 'owner' || !(await isAssignableOrgRole(req.organizationId, role))) {
        return res.status(400).json({ error: 'Rol de invitación no válido' });
      }

      const limit = await checkPlanLimit(req.organizationId, 'invite_user');
      if (!limit.ok) {
        return res.status(403).json({ error: limit.message });
      }

      const existing = (
        await pool.query('SELECT id FROM users WHERE lower(email) = lower($1)', [email])
      ).rows[0];
      if (existing) {
        const same = await getMembership(existing.id, req.organizationId);
        if (same && same.is_active) {
          return res.status(409).json({ error: 'Este usuario ya pertenece a la empresa' });
        }
        // Ya tiene cuenta en Kovo: entra directo, como en Pancake. La verá en su selector de empresas.
        await addUserToOrganization(existing.id, req.organizationId, role);
        return res.status(201).json({
          ok: true,
          added: true,
          email_sent: false,
          message: `${email} ya tenía cuenta en Kovo: ya forma parte de la empresa y la verá en su selector de empresas.`,
          limits: await getUsageSnapshot(req.organizationId),
        });
      }

      const dup = (
        await pool.query(
          'SELECT id FROM invitations WHERE organization_id = $1 AND lower(email) = lower($2) AND accepted_at IS NULL',
          [req.organizationId, email],
        )
      ).rows[0];
      if (dup) {
        return res.status(409).json({ error: 'Ya hay una invitación pendiente para este email' });
      }

      const token = crypto.randomBytes(24).toString('hex');
      const expires = new Date(Date.now() + INVITE_DAYS * 86400000);

      await pool.query(
        `INSERT INTO invitations (organization_id, email, role, token, expires_at, invited_by)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [req.organizationId, email, role, token, expires, req.user.userId],
      );

      const { sendRes, acceptUrl } = await sendInvitationNotification(
        req.organizationId,
        email,
        role,
        token,
        req.user.userId,
      );
      logInvitationSmtp(email, acceptUrl, sendRes);

      const { email_sent, message } = inviteEmailUserMessage(sendRes, email);

      res.status(201).json({
        ok: true,
        email_sent,
        invite_link: acceptUrl,
        message,
        invitation: { email, role, expires_at: expires },
        limits: await getUsageSnapshot(req.organizationId),
      });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Error al crear la invitación' });
    }
  },
);

app.delete(
  '/api/organization/invitations/:id',
  verifyToken,
  scopeToOrganization,
  requireRole('owner', 'admin'),
  async (req, res) => {
    try {
      const id = parseInt(String(req.params.id), 10);
      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ error: 'ID inválido' });
      }
      const del = await pool.query(
        `DELETE FROM invitations
         WHERE id = $1 AND organization_id = $2 AND accepted_at IS NULL
         RETURNING id`,
        [id, req.organizationId],
      );
      if (del.rowCount === 0) {
        return res.status(404).json({ error: 'Invitación no encontrada o ya aceptada' });
      }
      res.json({ ok: true, limits: await getUsageSnapshot(req.organizationId) });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Error al cancelar la invitación' });
    }
  },
);

app.post(
  '/api/organization/invitations/:id/resend',
  verifyToken,
  scopeToOrganization,
  requireRole('owner', 'admin'),
  async (req, res) => {
    try {
      const id = parseInt(String(req.params.id), 10);
      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ error: 'ID inválido' });
      }
      const row = (
        await pool.query(
          `SELECT id, email, role, token, invited_by, organization_id
           FROM invitations
           WHERE id = $1 AND organization_id = $2 AND accepted_at IS NULL AND expires_at > now()`,
          [id, req.organizationId],
        )
      ).rows[0];
      if (!row) {
        return res.status(404).json({
          error: 'Invitación no encontrada, ya aceptada o caducada. Cancela y crea una nueva si hace falta.',
        });
      }

      const { sendRes, acceptUrl } = await sendInvitationNotification(
        row.organization_id,
        row.email,
        row.role,
        row.token,
        row.invited_by,
      );
      logInvitationSmtp(row.email, acceptUrl, sendRes);

      const { email_sent, message } = inviteEmailUserMessage(sendRes, row.email, { resent: true });

      res.json({
        ok: true,
        email_sent,
        invite_link: acceptUrl,
        message,
      });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Error al reenviar la invitación' });
    }
  },
);

app.put(
  '/api/organization/members/:id/role',
  verifyToken,
  scopeToOrganization,
  requireRole('owner'),
  async (req, res) => {
    try {
      const targetId = parseInt(req.params.id, 10);
      const newRole = String(req.body?.role || '');
      if (!(await isAssignableOrgRole(req.organizationId, newRole))) {
        return res.status(400).json({ error: 'Rol no válido' });
      }

      const target = (
        await pool.query(
          `SELECT u.id, m.role FROM organization_members m JOIN users u ON u.id = m.user_id
           WHERE m.user_id = $1 AND m.organization_id = $2 AND m.is_active = true AND u.is_active = true`,
          [targetId, req.organizationId],
        )
      ).rows[0];
      if (!target) {
        return res.status(404).json({ error: 'Miembro no encontrado' });
      }

      if (target.role === 'owner' && newRole !== 'owner') {
        const owners = (
          await pool.query(
            `SELECT COUNT(*)::int AS c FROM organization_members m JOIN users u ON u.id = m.user_id
             WHERE m.organization_id = $1 AND m.role = 'owner' AND m.is_active = true AND u.is_active = true`,
            [req.organizationId],
          )
        ).rows[0].c;
        if (owners <= 1) {
          return res.status(400).json({ error: 'Debe existir al menos un propietario' });
        }
      }

      await pool.query(
        'UPDATE organization_members SET role = $1 WHERE user_id = $2 AND organization_id = $3',
        [newRole, targetId, req.organizationId],
      );
      // users.role es el rol en su última empresa usada: se mantiene igual si es esta.
      await pool.query('UPDATE users SET role = $1 WHERE id = $2 AND organization_id = $3', [
        newRole,
        targetId,
        req.organizationId,
      ]);

      res.json({ ok: true, limits: await getUsageSnapshot(req.organizationId) });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Error al actualizar el rol' });
    }
  },
);

app.delete(
  '/api/organization/members/:id',
  verifyToken,
  scopeToOrganization,
  requireRole('owner'),
  async (req, res) => {
    try {
      const targetId = parseInt(req.params.id, 10);
      if (targetId === req.user.userId) {
        return res.status(400).json({ error: 'No puedes eliminarte a ti mismo' });
      }

      const target = (
        await pool.query(
          `SELECT u.id, m.role FROM organization_members m JOIN users u ON u.id = m.user_id
           WHERE m.user_id = $1 AND m.organization_id = $2 AND m.is_active = true AND u.is_active = true`,
          [targetId, req.organizationId],
        )
      ).rows[0];
      if (!target) {
        return res.status(404).json({ error: 'Miembro no encontrado' });
      }

      if (target.role === 'owner') {
        const owners = (
          await pool.query(
            `SELECT COUNT(*)::int AS c FROM organization_members m JOIN users u ON u.id = m.user_id
             WHERE m.organization_id = $1 AND m.role = 'owner' AND m.is_active = true AND u.is_active = true`,
            [req.organizationId],
          )
        ).rows[0].c;
        if (owners <= 1) {
          return res.status(400).json({ error: 'No puedes eliminar al único propietario' });
        }
      }

      await removeMemberFromOrganization(targetId, req.organizationId);

      res.json({ ok: true, limits: await getUsageSnapshot(req.organizationId) });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Error al eliminar el miembro' });
    }
  },
);

/**
 * URL del diálogo OAuth de Meta (uso compartido: redirect legacy y JSON para front cross-origin).
 * @returns {string | null} null si faltan env
 */
function buildMetaOAuthAuthorizeUrl(organizationId, userId) {
  if (!META_APP_ID_ENV || !META_APP_SECRET_ENV || !META_REDIRECT_URI_ENV) return null;
  const state = signMetaOAuthState({
    o: organizationId,
    u: userId,
  });
  const dialog = new URL(`https://www.facebook.com/${META_GRAPH_VERSION}/dialog/oauth`);
  dialog.searchParams.set('client_id', META_APP_ID_ENV);
  dialog.searchParams.set('redirect_uri', META_REDIRECT_URI_ENV);
  dialog.searchParams.set('state', state);
  dialog.searchParams.set('scope', 'ads_read,read_insights');
  dialog.searchParams.set('response_type', 'code');
  return dialog.toString();
}

/** JSON con la URL para el navegador: imprescindible si el SPA llama al API en otro host (fetch + 302 opaque). */
app.get(
  '/api/meta/auth-url',
  verifyToken,
  scopeToOrganization,
  requireModuleAccess('meta_ads'),
  async (req, res) => {
    try {
      const url = buildMetaOAuthAuthorizeUrl(req.organizationId, req.user.userId);
      if (!url) {
        return res.status(503).json({
          error:
            'OAuth Meta no está configurado. Define META_APP_ID, META_APP_SECRET y META_REDIRECT_URI en el servidor.',
        });
      }
      res.json({ url });
    } catch (e) {
      console.error('[meta-oauth/auth-url]', e);
      res.status(500).json({ error: 'No se pudo iniciar la conexión con Meta' });
    }
  },
);

app.get(
  '/api/meta/auth',
  verifyToken,
  scopeToOrganization,
  requireModuleAccess('meta_ads'),
  async (req, res) => {
    try {
      const url = buildMetaOAuthAuthorizeUrl(req.organizationId, req.user.userId);
      if (!url) {
        return res.status(503).json({
          error:
            'OAuth Meta no está configurado. Define META_APP_ID, META_APP_SECRET y META_REDIRECT_URI en el servidor.',
        });
      }
      res.redirect(302, url);
    } catch (e) {
      console.error('[meta-oauth/auth]', e);
      res.status(500).json({ error: 'No se pudo iniciar la conexión con Meta' });
    }
  },
);

app.get('/api/meta/callback', async (req, res) => {
  try {
    const errQ = req.query.error;
    if (errQ) {
      redirectMetaOAuthBrowser(res, {
        meta_oauth: 'error',
        reason: String(errQ),
      });
      return;
    }

    const code = req.query.code ? String(req.query.code) : '';
    const stateRaw = req.query.state != null ? String(req.query.state) : '';
    if (!code || !stateRaw) {
      redirectMetaOAuthBrowser(res, { meta_oauth: 'error', reason: 'missing_params' });
      return;
    }

    if (!META_APP_ID_ENV || !META_APP_SECRET_ENV || !META_REDIRECT_URI_ENV) {
      redirectMetaOAuthBrowser(res, { meta_oauth: 'error', reason: 'server_config' });
      return;
    }

    const parsed = verifyMetaOAuthState(stateRaw);
    if (!parsed) {
      redirectMetaOAuthBrowser(res, { meta_oauth: 'error', reason: 'invalid_state' });
      return;
    }
    const { organizationId, userId } = parsed;

    const metaMember = await getMembership(userId, organizationId);
    if (!metaMember || !metaMember.is_active) {
      redirectMetaOAuthBrowser(res, { meta_oauth: 'error', reason: 'user_mismatch' });
      return;
    }

    const shortEx = await exchangeMetaOAuthCode(
      META_GRAPH_VERSION,
      META_APP_ID_ENV,
      META_APP_SECRET_ENV,
      META_REDIRECT_URI_ENV,
      code,
    );
    if (!shortEx.ok) {
      console.error('[meta-oauth] code exchange', shortEx.error);
      redirectMetaOAuthBrowser(res, { meta_oauth: 'error', reason: 'token_exchange' });
      return;
    }

    const longEx = await exchangeFbUserToken(
      META_GRAPH_VERSION,
      META_APP_ID_ENV,
      META_APP_SECRET_ENV,
      shortEx.access_token,
    );
    if (!longEx.ok) {
      console.error('[meta-oauth] long-lived exchange', longEx.error);
      redirectMetaOAuthBrowser(res, { meta_oauth: 'error', reason: 'long_lived_exchange' });
      return;
    }

    const longToken = longEx.access_token;
    const expiresIso = longEx.expires_at.toISOString();
    const displayName =
      (await fetchMetaGraphUserDisplayName(META_GRAPH_VERSION, longToken)) ||
      `Meta · ${META_APP_ID_ENV.slice(-4)}`;

    const existing = await getMetaConnectionConnectedForOrg(pool, organizationId);
    if (existing) {
      await pool.query(
        `UPDATE meta_connections
         SET access_token = $1,
             token_expires_at = $2,
             app_id = $3,
             app_secret = $4,
             token_type = 'evaluator',
             status = 'connected',
             disconnect_reason = NULL,
             account_name = $5,
             created_by = $6,
             updated_at = now()
         WHERE id = $7 AND organization_id = $8`,
        [encryptToken(longToken), expiresIso, META_APP_ID_ENV, '', displayName, userId, existing.id, organizationId],
      );
    } else {
      const limit = await checkPlanLimit(organizationId, 'meta_connection');
      if (!limit.ok) {
        redirectMetaOAuthBrowser(res, { meta_oauth: 'error', reason: 'plan_limit' });
        return;
      }
      await pool.query(
        `INSERT INTO meta_connections
         (organization_id, created_by, app_id, app_secret, access_token, status, connected_at, account_name, selected_ad_account_ids, token_type, token_expires_at, disconnect_reason, updated_at)
         VALUES ($1, $2, $3, $4, $5, 'connected', now(), $6, '[]'::jsonb, 'evaluator', $7, NULL, now())`,
        [
          organizationId,
          userId,
          META_APP_ID_ENV,
          '',
          encryptToken(longToken),
          displayName,
          expiresIso,
        ],
      );
    }

    redirectMetaOAuthBrowser(res, { meta_oauth: 'success' });
  } catch (e) {
    console.error('[meta-oauth/callback]', e);
    try {
      redirectMetaOAuthBrowser(res, { meta_oauth: 'error', reason: 'server' });
    } catch (e2) {
      res.status(500).send('Error OAuth Meta');
    }
  }
});

app.get('/api/meta/connections', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const rows = (
      await pool.query(
        `SELECT id, app_id, status, connected_at, account_name, label, selected_ad_account_ids,
                token_type, token_expires_at, disconnect_reason,
                (access_token IS NOT NULL AND length(trim(access_token)) > 0) AS has_access_token
         FROM meta_connections WHERE organization_id = $1 ORDER BY id DESC`,
        [req.organizationId],
      )
    ).rows;

    const list = rows.map((r) => {
      const digits = String(r.app_id).replace(/\D/g, '');
      const hint = digits.length >= 4 ? `····${digits.slice(-4)}` : '····';
      const selectedIds = parseAdAccountIdsFromDb(r.selected_ad_account_ids);
      const insightsReady = Boolean(r.has_access_token && selectedIds.length > 0);
      return {
        id: r.id,
        app_id_hint: hint,
        status: r.status,
        connected_at: r.connected_at,
        account_name: r.account_name,
        label: r.label ? String(r.label) : null,
        selected_ad_account_ids: selectedIds,
        insights_ready: insightsReady,
        token_type: r.token_type || 'evaluator',
        token_expires_at: r.token_expires_at ? new Date(r.token_expires_at).toISOString() : null,
        disconnect_reason: r.disconnect_reason || null,
      };
    });
    res.json({ connections: list, limits: await getUsageSnapshot(req.organizationId) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al listar conexiones' });
  }
});

app.post('/api/meta/preview-ad-accounts', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const appId = String(req.body?.appId || '').trim();
    const appSecret = String(req.body?.appSecret || '').trim();
    const accessToken = String(req.body?.accessToken || '').trim();
    if (!accessToken) {
      return res.status(400).json({
        error: 'Indica el token de usuario de Meta para listar cuentas publicitarias.',
        code: 'token_required',
      });
    }
    try {
      await verifyMetaWithGraphApi(appId, appSecret, accessToken);
    } catch (err) {
      const code = err.code || 'unknown';
      const map = {
        invalid_credentials: 'El App ID o App Secret son incorrectos',
        token_expired: 'El Access Token ha expirado, genera uno nuevo',
        permissions:
          'El token no corresponde a esta app, o falta permiso. Verifica que el token sea de la misma app y tenga ads_read',
        network: 'No se pudo contactar a Meta',
      };
      const status = code === 'network' ? 503 : 400;
      return res.status(status).json({ error: map[code] || 'No se pudo validar', code });
    }
    const listed = await listAdAccounts(accessToken);
    if (!listed.ok) {
      return res.status(400).json({
        error: listed.message,
        code: listed.code || 'api_error',
      });
    }
    const accounts = listed.accounts.map((a) => ({
      id: a.id,
      name: a.name || a.id,
      account_status: a.account_status,
      currency: a.currency,
    }));
    res.json({ accounts });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al listar cuentas publicitarias' });
  }
});

app.get('/api/meta/ad-accounts', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const previewToken = req.query.token ? String(req.query.token).trim() : '';
    let accessToken = previewToken;
    if (!accessToken) {
      const row = await ensureValidMetaTokenForOrg(pool, META_GRAPH_VERSION, req.organizationId);
      if (!row || !String(row.access_token || '').trim()) {
        return res.status(400).json({
          error: 'No hay token de usuario guardado. Vuelve a conectar Meta con un access token.',
          code: 'no_token',
        });
      }
      accessToken = String(row.access_token).trim();
    }
    const listed = await listAdAccounts(accessToken);
    if (!listed.ok) {
      return res.status(400).json({ error: listed.message, code: listed.code || 'api_error' });
    }
    res.json({
      accounts: listed.accounts.map((a) => ({
        id: a.id,
        name: a.name || a.id,
        account_status: a.account_status,
        currency: a.currency,
      })),
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al listar cuentas publicitarias' });
  }
});

app.get('/api/meta/selected-ad-accounts', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const row = await ensureValidMetaTokenForOrg(pool, META_GRAPH_VERSION, req.organizationId);
    if (!row || !String(row.access_token || '').trim()) {
      return res.status(400).json({ error: 'No hay token de usuario en la conexión Meta.', code: 'no_token' });
    }
    const selected = parseAdAccountIdsFromDb(row.selected_ad_account_ids)
      .map((id) => normalizeActId(id))
      .filter(Boolean);
    if (selected.length === 0) {
      return res.json({ accounts: [] });
    }
    const listed = await listAdAccounts(row.access_token);
    if (!listed.ok) {
      return res.status(400).json({ error: listed.message, code: listed.code || 'api_error' });
    }
    const selSet = new Set(selected);
    const accounts = listed.accounts
      .filter((a) => selSet.has(normalizeActId(a.id)))
      .map((a) => ({
        id: normalizeActId(a.id),
        name: a.name || normalizeActId(a.id),
      }));
    res.json({ accounts });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al listar cuentas seleccionadas' });
  }
});

app.post('/api/meta/connections', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const limit = await checkPlanLimit(req.organizationId, 'meta_connection');
    if (!limit.ok) {
      return res.status(403).json({ error: limit.message, code: 'plan_limit' });
    }

    const tokenType = req.body?.tokenType === 'system_user' ? 'system_user' : 'evaluator';
    let appId = String(req.body?.appId || '').trim();
    let appSecret = String(req.body?.appSecret || '').trim();
    const accessToken = req.body?.accessToken ? String(req.body.accessToken).trim() : '';
    const labelRaw = String(req.body?.label || '').trim();
    const label = labelRaw ? labelRaw.slice(0, 255) : null;
    const rawSelected = req.body?.selectedAdAccountIds ?? req.body?.adAccountIds;
    const selectedInput = Array.isArray(rawSelected) ? rawSelected.map((x) => String(x)) : [];

    let verified;
    /** Cuentas ya listadas durante validación system_user (evita llamada duplicada a Graph). */
    let prelistedAccounts = null;

    if (tokenType === 'system_user') {
      if (!accessToken) {
        return res.status(400).json({
          error: 'Indica el token de usuario del sistema.',
          code: 'token_required',
        });
      }
      const sysVerify = await verifySystemUserMetaToken(accessToken);
      if (!sysVerify.ok) {
        const status = sysVerify.code === 'network' ? 503 : 400;
        return res.status(status).json({ error: sysVerify.message, code: sysVerify.code });
      }
      verified = { accountName: sysVerify.accountName };
      appId = sysVerify.appId || appId || '';
      prelistedAccounts = sysVerify.accounts;
    } else {
      try {
        verified = await verifyMetaWithGraphApi(appId, appSecret, accessToken || undefined);
      } catch (err) {
        const code = err.code || 'unknown';
        const map = {
          invalid_credentials: 'El App ID o App Secret son incorrectos',
          token_expired: 'El Access Token ha expirado, genera uno nuevo',
          network: 'No se pudo contactar a Meta. Revisa tu conexión e inténtalo de nuevo',
          permissions: 'Tu app o token no tienen los permisos necesarios en Meta',
        };
        const status = code === 'network' ? 503 : 400;
        return res.status(status).json({ error: map[code] || 'No se pudo validar', code });
      }
    }

    let selectedJson = '[]';
    if (selectedInput.length > 0) {
      if (!accessToken) {
        return res.status(400).json({
          error: 'Para guardar cuentas publicitarias necesitas un access token de usuario.',
          code: 'token_required',
        });
      }
      const listed =
        prelistedAccounts != null
          ? { ok: true, accounts: prelistedAccounts }
          : await listAdAccounts(accessToken);
      if (!listed.ok) {
        return res.status(400).json({ error: listed.message, code: listed.code || 'api_error' });
      }
      const valid = filterValidAdAccountIds(selectedInput, listed.accounts);
      if (valid.length === 0) {
        return res.status(400).json({
          error: 'Las cuentas seleccionadas no coinciden con las disponibles para este token.',
          code: 'invalid_accounts',
        });
      }
      selectedJson = JSON.stringify(valid);
    }

    const accountName = label || verified.accountName;

    const storedToken = accessToken ? encryptToken(accessToken) : null;

    const ins = await pool.query(
      `INSERT INTO meta_connections
       (organization_id, created_by, app_id, app_secret, access_token, status, connected_at, account_name, label, selected_ad_account_ids, token_type, token_expires_at, disconnect_reason)
       VALUES ($1, $2, $3, $4, $5, 'connected', now(), $6, $7, $8::jsonb, $9, $10, $11) RETURNING id, connected_at`,
      [
        req.organizationId,
        req.user.userId,
        (appId || '').replace(/\s/g, ''),
        '',
        storedToken,
        accountName,
        label,
        selectedJson,
        tokenType,
        null,
        null,
      ],
    );

    if (accessToken && tokenType === 'evaluator') {
      await exchangeAndPersistLongLivedForConnection(
        pool,
        META_GRAPH_VERSION,
        ins.rows[0].id,
        req.organizationId,
      );
    }

    const selectedIds = parseAdAccountIdsFromDb(JSON.parse(selectedJson));
    const insightsReady = Boolean(accessToken && selectedIds.length > 0);

    res.status(201).json({
      connection: {
        id: ins.rows[0].id,
        account_name: accountName,
        label,
        connected_at: ins.rows[0].connected_at,
        app_id_hint:
          String(appId || '').replace(/\D/g, '').length >= 4
            ? `····${String(appId).replace(/\D/g, '').slice(-4)}`
            : '····',
        selected_ad_account_ids: selectedIds,
        insights_ready: insightsReady,
        token_type: tokenType,
        token_expires_at: null,
      },
      limits: await getUsageSnapshot(req.organizationId),
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al guardar la conexión' });
  }
});

/** Actualizar token de una conexión system_user existente (herramienta integrador). */
app.put('/api/meta/connections/:id/system-token', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id) || id <= 0) {
      return res.status(400).json({ error: 'ID de conexión inválido' });
    }
    const accessToken = String(req.body?.accessToken || '').trim();
    if (!accessToken) {
      return res.status(400).json({ error: 'Indica el nuevo token de usuario del sistema.', code: 'token_required' });
    }

    const { rows } = await pool.query(
      `SELECT * FROM meta_connections WHERE id = $1 AND organization_id = $2`,
      [id, req.organizationId],
    );
    const row = rows[0];
    if (!row) {
      return res.status(404).json({ error: 'Conexión no encontrada' });
    }
    if ((row.token_type || 'evaluator') !== 'system_user') {
      return res.status(400).json({ error: 'Solo se puede actualizar el token de conexiones system_user', code: 'not_system_user' });
    }

    const sysVerify = await verifySystemUserMetaToken(accessToken);
    if (!sysVerify.ok) {
      const status = sysVerify.code === 'network' ? 503 : 400;
      return res.status(status).json({ error: sysVerify.message, code: sysVerify.code });
    }
    const verified = { accountName: sysVerify.accountName };
    const metaAppId = sysVerify.appId || String(row.app_id || '').trim() || '';

    await pool.query(
      `UPDATE meta_connections
       SET access_token = $1,
           account_name = COALESCE(label, $2),
           app_id = CASE WHEN $5 <> '' THEN $5 ELSE app_id END,
           status = 'connected',
           disconnect_reason = NULL,
           token_expires_at = NULL,
           updated_at = now()
       WHERE id = $3 AND organization_id = $4`,
      [encryptToken(accessToken), verified.accountName, id, req.organizationId, metaAppId],
    );

    res.json({
      ok: true,
      connection: {
        id,
        account_name: row.label || verified.accountName,
        label: row.label ? String(row.label) : null,
        token_type: 'system_user',
        token_expires_at: null,
      },
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al actualizar el token' });
  }
});

app.put('/api/meta/connections/:id/ad-accounts', verifyToken, scopeToOrganization, async (req, res) => {
  const connectionId = parseInt(req.params.id, 10);
  try {
    const raw = req.body?.adAccountIds;
    const selectedInput = Array.isArray(raw) ? raw.map((x) => String(x)) : [];
    await ensureValidMetaTokenForOrg(pool, META_GRAPH_VERSION, req.organizationId);
    const { rows } = await pool.query(
      'SELECT id, access_token FROM meta_connections WHERE id = $1 AND organization_id = $2',
      [connectionId, req.organizationId],
    );
    const row = rows[0];
    if (!row) {
      return res.status(404).json({ error: 'Conexión no encontrada' });
    }
    const accessToken = decryptToken(String(row.access_token || '').trim());
    if (!accessToken) {
      return res.status(400).json({
        error: 'No hay token de usuario. Conecta de nuevo incluyendo el access token.',
        code: 'no_token',
      });
    }
    let listed;
    try {
      listed = await listAdAccounts(accessToken, {
        pool,
        organizationId: req.organizationId,
        connectionId,
      });
    } catch (graphErr) {
      logMetaGraphApiError('PUT /api/meta/connections/:id/ad-accounts listAdAccounts threw', {
        organizationId: req.organizationId,
        connectionId,
        selectedInputCount: selectedInput.length,
        httpStatus: graphErr.httpStatus ?? null,
        code: graphErr.code ?? null,
        message: graphErr.message ?? null,
        error_subcode: graphErr.fb?.error_subcode ?? null,
        fb: graphErr.fb ?? null,
      });
      const status = graphErr.code === 190 ? 400 : graphErr.code === 17 || graphErr.code === 32 ? 503 : 500;
      return res.status(status).json({
        error: graphErr.message || 'Error al listar cuentas publicitarias en Meta',
        code: graphErr.code === 190 ? 'token_expired' : 'api_error',
      });
    }
    if (!listed.ok) {
      logMetaGraphApiError('PUT /api/meta/connections/:id/ad-accounts listAdAccounts failed', {
        organizationId: req.organizationId,
        connectionId,
        selectedInputCount: selectedInput.length,
        listedCode: listed.code || null,
        httpStatus: listed.httpStatus ?? null,
        fb: listed.fb || null,
      });
      return res.status(400).json({ error: listed.message, code: listed.code || 'api_error' });
    }
    const valid = filterValidAdAccountIds(selectedInput, listed.accounts);
    await pool.query(`UPDATE meta_connections SET selected_ad_account_ids = $1::jsonb WHERE id = $2 AND organization_id = $3`, [
      JSON.stringify(valid),
      connectionId,
      req.organizationId,
    ]);
    const insightsReady = valid.length > 0;
    res.json({
      ok: true,
      selected_ad_account_ids: valid,
      insights_ready: insightsReady,
      limits: await getUsageSnapshot(req.organizationId),
    });
  } catch (e) {
    logMetaGraphApiError('PUT /api/meta/connections/:id/ad-accounts unhandled error', {
      organizationId: req.organizationId,
      connectionId,
      httpStatus: e?.httpStatus ?? null,
      code: e?.code ?? null,
      message: e?.message ? String(e.message) : String(e),
      error_subcode: e?.fb?.error_subcode ?? null,
      fb: e?.fb ?? null,
      stack: e?.stack ? String(e.stack) : undefined,
    });
    res.status(500).json({ error: 'Error al actualizar cuentas publicitarias' });
  }
});

app.get('/api/meta/insights', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const level = ['campaigns', 'adsets', 'ads'].includes(String(req.query.level))
      ? String(req.query.level)
      : 'campaigns';
    const period = String(req.query.period || 'hoy');
    const datePreset = datePresetFromDashboardPeriod(period);
    const cacheKey = cacheKeyForRequest(req, 'meta_insights');

    const ctx = await resolveMetaAdsQueryContext(req);
    if (!ctx.ok) return res.status(ctx.status).json(ctx.body);

    const snapResult = await buildMetaSnapshotFallbackForPeriod(ctx.organizationId, period);

    await respondMetaStaleFirst(res, {
      cacheKey,
      cacheTtl: 45_000,
      readCache: readCachedJsonResponse,
      writeCache: writeCachedJsonResponse,
      getSnapshot: () => {
        // El respaldo diario solo tiene totales de cuenta; no incluye filas por campaña/conjunto/anuncio.
        // Evita mostrar tabla vacía o métricas de un solo día mientras llega el live refresh.
        return null;
      },
      fetchLive: async () => {
        if (!ctx.hasToken) {
          if (snapResult.ok) {
            return insightsPayloadFromSnapshot(snapResult, level, period, datePreset, ctx.actIds);
          }
          throw Object.assign(new Error('no_token'), { code: 'no_token' });
        }
        return fetchLiveMetaInsightsPayload(
          ctx.organizationId,
          ctx.row,
          level,
          period,
          datePreset,
          ctx.actIds,
        );
      },
    });
  } catch (e) {
    if (e && e.code === 'no_token') {
      return res.status(400).json({
        error: 'Falta token de usuario en la conexión Meta.',
        code: 'no_token',
      });
    }
    console.error(e);
    res.status(500).json({ error: 'Error al obtener métricas de Meta' });
  }
});

app.get('/api/meta/ctr-compare', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const period = String(req.query.period || '7d').trim().toLowerCase();
    const cacheKey = cacheKeyForRequest(req, 'meta_ctr_compare');
    const cachedPayload = readCachedJsonResponse(cacheKey);
    if (cachedPayload) return res.json(cachedPayload);
    const windows = metaCtrCompareWindows(period, META_SNAPSHOT_TIMEZONE);
    const [curRows, prevRows] = await Promise.all([
      loadMetaDailySnapshotsForRange(req.organizationId, windows.current.since, windows.current.until),
      loadMetaDailySnapshotsForRange(req.organizationId, windows.previous.since, windows.previous.until),
    ]);
    const payload = {
      period,
      source: 'meta_daily_snapshots',
      current_ctr: ctrFromSnapshotRows(curRows),
      previous_ctr: ctrFromSnapshotRows(prevRows),
      current_window: windows.current,
      previous_window: windows.previous,
      current_days: curRows.length,
      previous_days: prevRows.length,
    };
    writeCachedJsonResponse(cacheKey, payload, 90_000);
    return res.json(payload);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Error al calcular comparación CTR' });
  }
});

app.post('/api/meta/campaign-status', verifyToken, scopeToOrganization, async (_req, res) => {
  return res.status(403).json({
    error: 'Función deshabilitada. Kovo es solo lectura de métricas.',
  });
});

app.get(
  '/api/meta/api-version',
  verifyToken,
  scopeToOrganization,
  requireRole('owner', 'admin'),
  (_req, res) => {
    res.json({
      current: META_GRAPH_VERSION,
      checkUrl: 'https://developers.facebook.com/docs/graph-api/changelog',
    });
  },
);

app.get('/api/meta/campaign-product-links', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT meta_campaign_id, product_ids, complementary_product_ids
       FROM meta_campaign_product_links WHERE organization_id = $1`,
      [req.organizationId],
    );
    const links = {};
    const linkDetails = {};
    for (const row of r.rows) {
      const cid = String(row.meta_campaign_id);
      const product_ids = parseJsonProductIdList(row.product_ids);
      const complementary_product_ids = parseJsonProductIdList(row.complementary_product_ids);
      links[cid] = product_ids;
      linkDetails[cid] = { product_ids, complementary_product_ids };
    }
    res.json({ links, linkDetails });
  } catch (e) {
    if (e && e.code === '42P01') {
      return res.status(503).json({
        error:
          'Falta la tabla meta_campaign_product_links. Reinicia el backend o aplica backend/db/schema.sql.',
        code: 'schema_missing',
      });
    }
    console.error(e);
    res.status(500).json({ error: 'Error al leer vínculos campaña–producto' });
  }
});

app.put('/api/meta/campaign-product-links', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const cid = String(req.body?.meta_campaign_id || '').trim();
    if (!cid) {
      return res.status(400).json({ error: 'meta_campaign_id requerido' });
    }
    const product_ids = parseJsonProductIdList(req.body?.product_ids).slice(0, 80);
    const complementary_product_ids = parseJsonProductIdList(req.body?.complementary_product_ids).slice(0, 80);
    const primarySet = new Set(product_ids);
    const complementaryFiltered = complementary_product_ids.filter((n) => !primarySet.has(n));
    await pool.query(
      `INSERT INTO meta_campaign_product_links (organization_id, meta_campaign_id, product_ids, complementary_product_ids, updated_at)
       VALUES ($1, $2, $3::jsonb, $4::jsonb, now())
       ON CONFLICT (organization_id, meta_campaign_id) DO UPDATE SET
         product_ids = EXCLUDED.product_ids,
         complementary_product_ids = EXCLUDED.complementary_product_ids,
         updated_at = now()`,
      [
        req.organizationId,
        cid,
        JSON.stringify(product_ids),
        JSON.stringify(complementaryFiltered),
      ],
    );
    res.json({
      ok: true,
      meta_campaign_id: cid,
      product_ids,
      complementary_product_ids: complementaryFiltered,
    });
  } catch (e) {
    if (e && e.code === '42P01') {
      return res.status(503).json({
        error:
          'Falta la tabla meta_campaign_product_links. Reinicia el backend o aplica backend/db/schema.sql.',
        code: 'schema_missing',
      });
    }
    console.error(e);
    res.status(500).json({ error: 'Error al guardar vínculos campaña–producto' });
  }
});

/** Gasto de Meta asignado por producto usando links campaña->producto (sin reparto por ventas). */
app.get('/api/product-analytics/meta-spend', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const cacheKey = cacheKeyForRequest(req, 'meta_product_spend');
    const cachedPayload = readCachedJsonResponse(cacheKey);
    if (cachedPayload) {
      return res.json(cachedPayload);
    }
    const sendCached = (payload) => {
      writeCachedJsonResponse(cacheKey, payload, 60_000);
      return res.json(payload);
    };
    const period = String(req.query.period || '30d');
    const datePreset = datePresetFromDashboardPeriod(period);

    const row = await ensureValidMetaTokenForOrg(pool, META_GRAPH_VERSION, req.organizationId);
    if (!row || !String(row.access_token || '').trim()) {
      return res.status(400).json({
        error: 'Falta token de usuario en la conexión Meta.',
        code: 'no_token',
      });
    }
    const resolved = resolveAdAccountIdsForRequest(req.query.adAccountId, row.selected_ad_account_ids);
    if (!resolved.ok) {
      return res.status(400).json({
        error: 'Esa cuenta no está entre las vinculadas en la conexión Meta.',
        code: resolved.code || 'invalid_ad_account',
      });
    }
    const actIds = resolved.actIds;
    if (actIds.length === 0) {
      return res.status(400).json({
        error: 'No hay cuentas publicitarias seleccionadas.',
        code: 'no_ad_accounts',
      });
    }

    const linksRows = await pool.query(
      `SELECT meta_campaign_id, product_ids
       FROM meta_campaign_product_links
       WHERE organization_id = $1`,
      [req.organizationId],
    );
    const linksByCampaign = new Map();
    for (const r of linksRows.rows) {
      const cid = String(r.meta_campaign_id || '').trim();
      if (!cid) continue;
      const ids = Array.isArray(r.product_ids)
        ? r.product_ids
            .map((x) => Number.parseInt(String(x), 10))
            .filter((n) => Number.isFinite(n))
        : [];
      linksByCampaign.set(cid, ids);
    }

    const partialErrors = [];
    const campaigns = [];
    for (const actId of actIds) {
      const norm = normalizeActId(actId);
      const r = await fetchInsightsForAdAccount(norm, row.access_token, 'campaigns', datePreset);
      if (!r.ok) {
        partialErrors.push({ adAccountId: norm, error: r.error || 'Error al leer campañas' });
        continue;
      }
      campaigns.push(...r.rows);
    }

    const productSpend = {};
    let unlinkedSpend = 0;
    let linkedCampaignRows = 0;

    for (const c of campaigns) {
      const cid = String(c.id || c.campaignId || '').trim();
      const spend = Number(c.spend || 0);
      if (!Number.isFinite(spend) || spend <= 0) continue;
      const pids = cid ? linksByCampaign.get(cid) || [] : [];
      if (!pids.length) {
        unlinkedSpend += spend;
        continue;
      }
      linkedCampaignRows += 1;
      const share = spend / pids.length;
      for (const pid of pids) {
        const k = String(pid);
        productSpend[k] = (productSpend[k] || 0) + share;
      }
    }

    sendCached({
      live: true,
      period,
      datePreset,
      fetchedAt: new Date().toISOString(),
      product_spend: Object.fromEntries(
        Object.entries(productSpend).map(([k, v]) => [k, Math.round(Number(v) * 100) / 100]),
      ),
      unlinked_spend: Math.round(unlinkedSpend * 100) / 100,
      campaign_rows: campaigns.length,
      linked_campaign_rows: linkedCampaignRows,
      partialErrors,
    });
  } catch (e) {
    if (e && e.code === '42P01') {
      return res.status(503).json({
        error:
          'Falta la tabla meta_campaign_product_links. Reinicia el backend o aplica backend/db/schema.sql.',
        code: 'schema_missing',
      });
    }
    console.error(e);
    res.status(500).json({ error: 'Error al calcular gasto de Meta por producto' });
  }
});

function shiftYmdOneMonth(ymdStr, deltaMonths) {
  const p = parseIsoDateYmd(ymdStr);
  if (!p) return null;
  const base = new Date(Date.UTC(p.y, p.m - 1, p.d, 12, 0, 0));
  base.setUTCMonth(base.getUTCMonth() + Number(deltaMonths || 0));
  const y = base.getUTCFullYear();
  const m = base.getUTCMonth() + 1;
  const d = base.getUTCDate();
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function variantLabelForLineItem(li) {
  const vt = String(li?.variant_title || '').trim();
  if (vt && vt.toLowerCase() !== 'default title') return vt;
  const name = String(li?.name || '').trim();
  // Shopify name suele ser "Producto - Variante"
  const dash = name.split(' - ').map((x) => x.trim()).filter(Boolean);
  if (dash.length >= 2) return dash.slice(1).join(' - ');
  return 'Sin variante';
}

app.get(
  '/api/product-analytics/orders-by-variant',
  verifyToken,
  scopeToOrganization,
  requireModuleAccess('analisis_producto'),
  async (req, res) => {
    try {
      const row = await getActiveShopifyConnection(pool,req.organizationId);
      if (!row) {
        return res.status(400).json({ error: 'No hay tienda Shopify conectada', code: 'not_connected' });
      }
      const productId = Number.parseInt(String(req.query.product_id || ''), 10);
      if (!Number.isFinite(productId) || productId <= 0) {
        return res.status(400).json({ error: 'product_id inválido' });
      }
      const fromYmd = String(req.query.from || '').trim().slice(0, 10);
      const toYmd = String(req.query.to || '').trim().slice(0, 10);
      if (!parseIsoDateYmd(fromYmd) || !parseIsoDateYmd(toYmd) || fromYmd > toYmd) {
        return res.status(400).json({ error: 'Rango de fechas inválido (from/to YYYY-MM-DD)' });
      }
      const sr = await shopifyRequest(row.shop_domain, row.access_token, 'shop.json?fields=iana_timezone');
      const iana =
        sr.ok && sr.data && sr.data.shop && sr.data.shop.iana_timezone
          ? String(sr.data.shop.iana_timezone)
          : 'UTC';
      const fromParts = parseIsoDateYmd(fromYmd);
      const toParts = parseIsoDateYmd(toYmd);
      if (!fromParts || !toParts) return res.status(400).json({ error: 'Rango inválido' });
      const fromRange = shopifyOrderCreatedRangeForCalendarDate(iana, fromParts.y, fromParts.m, fromParts.d);
      const toRange = shopifyOrderCreatedRangeForCalendarDate(iana, toParts.y, toParts.m, toParts.d);

      const prevFrom = shiftYmdOneMonth(fromYmd, -1);
      const prevTo = shiftYmdOneMonth(toYmd, -1);
      const prevOk = Boolean(prevFrom && prevTo && parseIsoDateYmd(prevFrom) && parseIsoDateYmd(prevTo) && prevFrom <= prevTo);
      let prevFromRange = null;
      let prevToRange = null;
      if (prevOk) {
        const pf = parseIsoDateYmd(prevFrom);
        const pt = parseIsoDateYmd(prevTo);
        if (pf && pt) {
          prevFromRange = shopifyOrderCreatedRangeForCalendarDate(iana, pf.y, pf.m, pf.d);
          prevToRange = shopifyOrderCreatedRangeForCalendarDate(iana, pt.y, pt.m, pt.d);
        }
      }

      const fetchOrdersInRange = async (minIso, maxIso) => {
        const qs = new URLSearchParams();
        qs.set('status', 'any');
        qs.set('fields', SHOPIFY_ORDER_LIST_FIELDS);
        qs.set('created_at_min', minIso);
        qs.set('created_at_max', maxIso);
        const r = await shopifyFetchAllOrders(row.shop_domain, row.access_token, qs);
        if (!r.ok) return { ok: false, status: r.status, error: r.error, orders: [] };
        const normalized = normalizeShopifyOrdersForApp({ orders: r.orders });
        const ids = normalized.map((o) => Number(o.id)).filter((n) => Number.isFinite(n));
        let localMap = new Map();
        try {
          localMap = await loadLocalFieldsMap(req.organizationId, ids);
        } catch (e) {
          if (!(e && e.code === '42P01')) throw e;
        }
        const enriched = normalized.map((o) => applyShopifyOrderKovoDisplayOverrides(o, localMap.get(Number(o.id))));
        return { ok: true, status: 200, error: null, orders: enriched };
      };

      const [curPack, prevPack] = await Promise.all([
        fetchOrdersInRange(fromRange.min, toRange.max),
        prevFromRange && prevToRange ? fetchOrdersInRange(prevFromRange.min, prevToRange.max) : Promise.resolve({ ok: true, orders: [] }),
      ]);
      if (!curPack.ok) {
        const st = Number(curPack.status) >= 400 ? Number(curPack.status) : 502;
        return res.status(Number.isFinite(st) ? st : 502).json({ error: curPack.error || 'Error Shopify' });
      }

      const buildAgg = (orders) => {
        const byKey = new Map();
        let totalOrdersForProduct = 0;
        for (const o of orders) {
          const st = String(o?.internal_status || '').trim().toLowerCase();
          if (st === 'prueba') continue;
          const details = Array.isArray(o?.lineItemsDetail) ? o.lineItemsDetail : [];
          const hits = details.filter((li) => Number(li?.product_id) === productId);
          if (!hits.length) continue;
          totalOrdersForProduct += 1;
          const seenVariantKeys = new Set();
          for (const li of hits) {
            const vid = li?.variant_id != null && Number.isFinite(Number(li.variant_id)) ? Number(li.variant_id) : null;
            const label = variantLabelForLineItem(li);
            const key = vid != null ? `v:${vid}` : `t:${label.toLowerCase()}`;
            if (!seenVariantKeys.has(key)) seenVariantKeys.add(key);
            const prev = byKey.get(key) || { key, variant_id: vid, variant: label, orders: 0, units: 0 };
            byKey.set(key, {
              ...prev,
              orders: prev.orders + 1,
              units: prev.units + (parseInt(String(li?.quantity || 0), 10) || 0),
            });
          }
        }
        const rows = [...byKey.values()];
        rows.sort((a, b) => b.orders - a.orders || b.units - a.units || String(a.variant).localeCompare(String(b.variant), 'es'));
        return { totalOrdersForProduct, rows };
      };

      const curAgg = buildAgg(curPack.orders || []);
      const prevAgg = buildAgg(prevPack.orders || []);
      const prevByKey = new Map(prevAgg.rows.map((r) => [r.key, r]));

      const variants = curAgg.rows.map((r) => {
        const prev = prevByKey.get(r.key);
        const prevOrders = prev ? Number(prev.orders) : 0;
        let trend = 'same';
        if (r.orders > prevOrders) trend = prevOrders === 0 ? 'new' : 'up';
        else if (r.orders < prevOrders) trend = 'down';
        return {
          key: r.key,
          variant_id: r.variant_id,
          variant: r.variant,
          orders: r.orders,
          units: r.units,
          pct: curAgg.totalOrdersForProduct > 0 ? Math.round((r.orders / curAgg.totalOrdersForProduct) * 1000) / 10 : 0,
          prev_orders: prevOrders,
          prev_pct:
            prevAgg.totalOrdersForProduct > 0 ? Math.round((prevOrders / prevAgg.totalOrdersForProduct) * 1000) / 10 : 0,
          trend,
        };
      });

      const top = variants[0] || null;
      res.json({
        product_id: productId,
        range: { from: fromYmd, to: toYmd },
        previous_range: prevOk ? { from: prevFrom, to: prevTo } : null,
        total_orders: curAgg.totalOrdersForProduct,
        top_variant: top ? { variant: top.variant, orders: top.orders, pct: top.pct } : null,
        active_variants: variants.length,
        variants,
      });
    } catch (e) {
      console.error('[product-analytics/orders-by-variant]', e);
      res.status(500).json({ error: 'Error al calcular pedidos por variante' });
    }
  },
);

function parseMarketingTargetNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number.parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function parseManualPricingNum(v) {
  if (v === null || v === undefined || v === '') return { ok: true, value: null };
  const n = Number.parseFloat(String(v).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) {
    return { ok: false, value: null };
  }
  return { ok: true, value: n };
}

function parseDeliveryEffectivenessPct(v) {
  if (v === null || v === undefined || v === '') return { ok: true, value: null };
  const n = Number.parseFloat(String(v).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > 100) {
    return { ok: false, value: null };
  }
  return { ok: true, value: n };
}

app.get('/api/shopify/product-marketing-targets', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT shopify_product_id, cpm_target, ctr_target, cpc_target, roas_target, cpa_target
       FROM shopify_product_marketing_targets WHERE organization_id = $1`,
      [req.organizationId],
    );
    const targets = r.rows.map((row) => ({
      product_id: Number(row.shopify_product_id),
      cpm_target: row.cpm_target != null ? Number(row.cpm_target) : null,
      ctr_target: row.ctr_target != null ? Number(row.ctr_target) : null,
      cpc_target: row.cpc_target != null ? Number(row.cpc_target) : null,
      roas_target: row.roas_target != null ? Number(row.roas_target) : null,
      cpa_target: row.cpa_target != null ? Number(row.cpa_target) : null,
    }));
    res.json({ targets });
  } catch (e) {
    if (e && e.code === '42P01') {
      return res.status(503).json({
        error:
          'Falta la tabla shopify_product_marketing_targets. Reinicia el backend o aplica backend/db/schema.sql.',
        code: 'schema_missing',
      });
    }
    console.error(e);
    res.status(500).json({ error: 'Error al leer indicadores de marketing' });
  }
});

app.put('/api/shopify/product-marketing-targets', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const pid = Number.parseInt(String(req.body?.product_id ?? ''), 10);
    if (!Number.isFinite(pid)) {
      return res.status(400).json({ error: 'product_id inválido' });
    }
    const cpm_target = parseMarketingTargetNum(req.body?.cpm_target);
    const ctr_target = parseMarketingTargetNum(req.body?.ctr_target);
    const cpc_target = parseMarketingTargetNum(req.body?.cpc_target);
    const roas_target = parseMarketingTargetNum(req.body?.roas_target);
    const cpa_target = parseMarketingTargetNum(req.body?.cpa_target);

    await pool.query(
      `INSERT INTO shopify_product_marketing_targets
        (organization_id, shopify_product_id, cpm_target, ctr_target, cpc_target, roas_target, cpa_target, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, now())
       ON CONFLICT (organization_id, shopify_product_id) DO UPDATE SET
         cpm_target = EXCLUDED.cpm_target,
         ctr_target = EXCLUDED.ctr_target,
         cpc_target = EXCLUDED.cpc_target,
         roas_target = EXCLUDED.roas_target,
         cpa_target = EXCLUDED.cpa_target,
         updated_at = now()`,
      [req.organizationId, pid, cpm_target, ctr_target, cpc_target, roas_target, cpa_target],
    );
    res.json({
      ok: true,
      product_id: pid,
      cpm_target,
      ctr_target,
      cpc_target,
      roas_target,
      cpa_target,
    });
  } catch (e) {
    if (e && e.code === '42P01') {
      return res.status(503).json({
        error:
          'Falta la tabla shopify_product_marketing_targets. Reinicia el backend o aplica backend/db/schema.sql.',
        code: 'schema_missing',
      });
    }
    console.error(e);
    res.status(500).json({ error: 'Error al guardar indicadores de marketing' });
  }
});

app.get(
  '/api/marketing/ad-spend',
  verifyToken,
  scopeToOrganization,
  requireModuleAccess('gasto_publicitario'),
  async (req, res) => {
    try {
      const params = [req.organizationId];
      const clauses = ['organization_id = $1'];
      const from = String(req.query.from || '').trim().slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(from)) {
        params.push(from);
        clauses.push(`spend_date >= $${params.length}`);
      }
      const to = String(req.query.to || '').trim().slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(to)) {
        params.push(to);
        clauses.push(`spend_date <= $${params.length}`);
      }
      const { rows } = await pool.query(
        `SELECT id, spend_date, platform, shopify_product_id, product_title, amount, currency, notes, created_at, updated_at
           FROM marketing_ad_spend_entries
          WHERE ${clauses.join(' AND ')}
          ORDER BY spend_date DESC, id DESC`,
        params,
      );
      res.json({ entries: rows.map(adSpendRowToApi) });
    } catch (e) {
      if (e && e.code === '42P01') {
        return res.status(503).json({
          error:
            'Falta la tabla marketing_ad_spend_entries. Reinicia el backend para ejecutar initDb.',
          code: 'schema_missing',
        });
      }
      console.error('[marketing/ad-spend GET]', e);
      res.status(500).json({ error: 'Error al listar gasto publicitario' });
    }
  },
);

app.post(
  '/api/marketing/ad-spend',
  verifyToken,
  scopeToOrganization,
  requireModuleAccess('gasto_publicitario'),
  async (req, res) => {
    try {
      const parsed = validateAdSpendBody(req.body);
      if (!parsed.ok) {
        return res.status(parsed.status).json({ error: parsed.error });
      }
      const v = parsed.value;
      const { rows } = await pool.query(
        `INSERT INTO marketing_ad_spend_entries
           (organization_id, spend_date, platform, shopify_product_id, product_title, amount, currency, notes)
         VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8)
         RETURNING id, spend_date, platform, shopify_product_id, product_title, amount, currency, notes, created_at, updated_at`,
        [
          req.organizationId,
          v.spend_date,
          v.platform,
          v.shopify_product_id,
          v.product_title,
          v.amount,
          v.currency,
          v.notes,
        ],
      );
      res.status(201).json({ entry: adSpendRowToApi(rows[0]) });
    } catch (e) {
      if (e && e.code === '42P01') {
        return res.status(503).json({
          error:
            'Falta la tabla marketing_ad_spend_entries. Reinicia el backend para ejecutar initDb.',
          code: 'schema_missing',
        });
      }
      console.error('[marketing/ad-spend POST]', e);
      res.status(500).json({ error: 'Error al crear el registro' });
    }
  },
);

app.put(
  '/api/marketing/ad-spend/:id',
  verifyToken,
  scopeToOrganization,
  requireModuleAccess('gasto_publicitario'),
  async (req, res) => {
    try {
      const id = parseInt(String(req.params.id), 10);
      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ error: 'ID inválido' });
      }
      const parsed = validateAdSpendBody(req.body);
      if (!parsed.ok) {
        return res.status(parsed.status).json({ error: parsed.error });
      }
      const v = parsed.value;
      const { rows } = await pool.query(
        `UPDATE marketing_ad_spend_entries
            SET spend_date = $3::date,
                platform = $4,
                shopify_product_id = $5,
                product_title = $6,
                amount = $7,
                currency = $8,
                notes = $9,
                updated_at = now()
          WHERE id = $1 AND organization_id = $2
          RETURNING id, spend_date, platform, shopify_product_id, product_title, amount, currency, notes, created_at, updated_at`,
        [
          id,
          req.organizationId,
          v.spend_date,
          v.platform,
          v.shopify_product_id,
          v.product_title,
          v.amount,
          v.currency,
          v.notes,
        ],
      );
      if (!rows[0]) {
        return res.status(404).json({ error: 'Registro no encontrado' });
      }
      res.json({ entry: adSpendRowToApi(rows[0]) });
    } catch (e) {
      if (e && e.code === '42P01') {
        return res.status(503).json({
          error:
            'Falta la tabla marketing_ad_spend_entries. Reinicia el backend para ejecutar initDb.',
          code: 'schema_missing',
        });
      }
      console.error('[marketing/ad-spend PUT]', e);
      res.status(500).json({ error: 'Error al actualizar el registro' });
    }
  },
);

app.delete(
  '/api/marketing/ad-spend/:id',
  verifyToken,
  scopeToOrganization,
  requireModuleAccess('gasto_publicitario'),
  async (req, res) => {
    try {
      const id = parseInt(String(req.params.id), 10);
      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ error: 'ID inválido' });
      }
      const del = await pool.query(
        `DELETE FROM marketing_ad_spend_entries WHERE id = $1 AND organization_id = $2 RETURNING id`,
        [id, req.organizationId],
      );
      if (del.rowCount === 0) {
        return res.status(404).json({ error: 'Registro no encontrado' });
      }
      res.json({ success: true });
    } catch (e) {
      if (e && e.code === '42P01') {
        return res.status(503).json({
          error:
            'Falta la tabla marketing_ad_spend_entries. Reinicia el backend para ejecutar initDb.',
          code: 'schema_missing',
        });
      }
      console.error('[marketing/ad-spend DELETE]', e);
      res.status(500).json({ error: 'Error al eliminar el registro' });
    }
  },
);

app.put('/api/shopify/product-manual-pricing', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const pid = Number.parseInt(String(req.body?.product_id ?? ''), 10);
    if (!Number.isFinite(pid)) {
      return res.status(400).json({ error: 'product_id inválido' });
    }
    const productPriceParsed = parseManualPricingNum(req.body?.manual_product_price);
    if (!productPriceParsed.ok) {
      return res.status(400).json({ error: 'manual_product_price inválido' });
    }
    const freightPriceParsed = parseManualPricingNum(req.body?.manual_avg_freight_price);
    if (!freightPriceParsed.ok) {
      return res.status(400).json({ error: 'manual_avg_freight_price inválido' });
    }
    const productPriceMoticoParsed = parseManualPricingNum(req.body?.manual_product_price_motico);
    if (!productPriceMoticoParsed.ok) {
      return res.status(400).json({ error: 'manual_product_price_motico inválido' });
    }
    const freightPriceMoticoParsed = parseManualPricingNum(req.body?.manual_avg_freight_price_motico);
    if (!freightPriceMoticoParsed.ok) {
      return res.status(400).json({ error: 'manual_avg_freight_price_motico inválido' });
    }
    const deliveryEffectivenessParsed = parseDeliveryEffectivenessPct(req.body?.delivery_effectiveness_pct);
    if (!deliveryEffectivenessParsed.ok) {
      return res.status(400).json({ error: 'delivery_effectiveness_pct inválido (0-100)' });
    }
    const manualProductPrice = productPriceParsed.value;
    const manualAvgFreightPrice = freightPriceParsed.value;
    const manualProductPriceMotico = productPriceMoticoParsed.value;
    const manualAvgFreightPriceMotico = freightPriceMoticoParsed.value;
    const deliveryEffectivenessPct = deliveryEffectivenessParsed.value;
    if (
      manualProductPrice == null &&
      manualAvgFreightPrice == null &&
      manualProductPriceMotico == null &&
      manualAvgFreightPriceMotico == null &&
      deliveryEffectivenessPct == null
    ) {
      await pool.query(
        `DELETE FROM shopify_product_manual_pricing
         WHERE organization_id = $1 AND shopify_product_id = $2`,
        [req.organizationId, pid],
      );
      return res.json({
        ok: true,
        product_id: pid,
        manual_product_price: null,
        manual_avg_freight_price: null,
        manual_product_price_motico: null,
        manual_avg_freight_price_motico: null,
        delivery_effectiveness_pct: null,
      });
    }
    await pool.query(
      `INSERT INTO shopify_product_manual_pricing
        (
          organization_id,
          shopify_product_id,
          manual_product_price,
          manual_avg_freight_price,
          manual_product_price_motico,
          manual_avg_freight_price_motico,
          delivery_effectiveness_pct,
          updated_at
        )
       VALUES ($1, $2, $3, $4, $5, $6, $7, now())
       ON CONFLICT (organization_id, shopify_product_id) DO UPDATE SET
         manual_product_price = EXCLUDED.manual_product_price,
         manual_avg_freight_price = EXCLUDED.manual_avg_freight_price,
         manual_product_price_motico = EXCLUDED.manual_product_price_motico,
         manual_avg_freight_price_motico = EXCLUDED.manual_avg_freight_price_motico,
         delivery_effectiveness_pct = EXCLUDED.delivery_effectiveness_pct,
         updated_at = now()`,
      [
        req.organizationId,
        pid,
        manualProductPrice,
        manualAvgFreightPrice,
        manualProductPriceMotico,
        manualAvgFreightPriceMotico,
        deliveryEffectivenessPct,
      ],
    );
    return res.json({
      ok: true,
      product_id: pid,
      manual_product_price: manualProductPrice,
      manual_avg_freight_price: manualAvgFreightPrice,
      manual_product_price_motico: manualProductPriceMotico,
      manual_avg_freight_price_motico: manualAvgFreightPriceMotico,
      delivery_effectiveness_pct: deliveryEffectivenessPct,
    });
  } catch (e) {
    if (e && e.code === '42P01') {
      return res.status(503).json({
        error:
          'Falta la tabla shopify_product_manual_pricing. Reinicia el backend o aplica backend/db/schema.sql.',
        code: 'schema_missing',
      });
    }
    console.error(e);
    return res.status(500).json({ error: 'Error al guardar precios manuales de inventario' });
  }
});

app.get('/api/meta/funnel', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const period = String(req.query.period || 'hoy');
    const datePreset = datePresetFromDashboardPeriod(period);
    const cacheKey = cacheKeyForRequest(req, 'meta_funnel');

    const ctx = await resolveMetaAdsQueryContext(req);
    if (!ctx.ok) return res.status(ctx.status).json(ctx.body);

    const snapResult = await buildMetaSnapshotFallbackForPeriod(ctx.organizationId, period);

    await respondMetaStaleFirst(res, {
      cacheKey,
      cacheTtl: 45_000,
      readCache: readCachedJsonResponse,
      writeCache: writeCachedJsonResponse,
      getSnapshot: () => {
        if (!snapResult.ok) return null;
        return {
          payload: funnelPayloadFromSnapshot(snapResult, period, datePreset, ctx.actIds),
          fetchedAt: snapResult.fetchedAt,
        };
      },
      fetchLive: async () => {
        if (!ctx.hasToken) {
          if (snapResult.ok) {
            return funnelPayloadFromSnapshot(snapResult, period, datePreset, ctx.actIds);
          }
          throw Object.assign(new Error('no_token'), { code: 'no_token' });
        }
        return fetchLiveMetaFunnelPayload(ctx.organizationId, ctx.row, period, datePreset, ctx.actIds);
      },
    });
  } catch (e) {
    if (e && (e.code === 'no_token' || e.message === 'no_token')) {
      return res.status(400).json({
        error: 'Falta token de usuario en la conexión Meta.',
        code: 'no_token',
      });
    }
    if (e && e.message === 'funnel_empty') {
      return res.status(502).json({
        error: 'Meta no devolvió datos de embudo para las cuentas indicadas.',
        code: 'funnel_empty',
      });
    }
    console.error(e);
    res.status(500).json({ error: 'Error al obtener embudo de Meta' });
  }
});

/** Embudo + anuncios + serie diaria (panel Ads Funnel). */
app.get('/api/meta/ads-funnel-panel', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const period = String(req.query.period || '7d');
    const datePreset = datePresetFromDashboardPeriod(period);
    const cacheKey = cacheKeyForRequest(req, 'meta_ads_funnel_panel');

    const ctx = await resolveMetaAdsQueryContext(req);
    if (!ctx.ok) return res.status(ctx.status).json(ctx.body);

    const snapResult = await buildMetaSnapshotFallbackForPeriod(ctx.organizationId, period);

    await respondMetaStaleFirst(res, {
      cacheKey,
      cacheTtl: 60_000,
      readCache: readCachedJsonResponse,
      writeCache: writeCachedJsonResponse,
      getSnapshot: () => {
        if (!snapResult.ok) return null;
        return {
          payload: adsFunnelPanelPayloadFromSnapshot(snapResult, period, datePreset, ctx.actIds),
          fetchedAt: snapResult.fetchedAt,
        };
      },
      fetchLive: async () => {
        if (!ctx.hasToken) {
          if (snapResult.ok) {
            return adsFunnelPanelPayloadFromSnapshot(snapResult, period, datePreset, ctx.actIds);
          }
          throw Object.assign(new Error('no_token'), { code: 'no_token' });
        }
        return fetchLiveMetaAdsFunnelPanelPayload(
          ctx.organizationId,
          ctx.row,
          period,
          datePreset,
          ctx.actIds,
        );
      },
    });
  } catch (e) {
    if (e && (e.code === 'no_token' || e.message === 'no_token')) {
      return res.status(400).json({
        error: 'Falta token de usuario en la conexión Meta.',
        code: 'no_token',
      });
    }
    if (e && e.message === 'funnel_empty') {
      return res.status(502).json({
        error: 'Meta no devolvió datos de embudo para las cuentas indicadas.',
        code: 'funnel_empty',
      });
    }
    console.error(e);
    res.status(500).json({ error: 'Error al cargar panel Ads Funnel' });
  }
});

app.delete('/api/meta/connections/:id', verifyToken, scopeToOrganization, async (req, res) => {
  let client = null;
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(404).json({ error: 'Conexión no encontrada' });
    client = await pool.connect();
    await client.query('BEGIN');
    const removed = await removeMetaConnection(client, req.organizationId, id);
    await client.query(removed ? 'COMMIT' : 'ROLLBACK');
    if (!removed) {
      return res.status(404).json({ error: 'Conexión no encontrada' });
    }
    res.json({ ok: true, limits: await getUsageSnapshot(req.organizationId) });
  } catch (e) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    console.error(e);
    res.status(500).json({ error: 'Error al eliminar la conexión' });
  } finally {
    if (client) client.release();
  }
});

async function cleanupShopifyOauthStates() {
  await pool.query(`DELETE FROM shopify_oauth_states WHERE expires_at < now()`);
}

/** Estados operativos unificados (Pedidos + Motico). */
const UNIFIED_ORDER_ESTADO_LIST = [
  'sin_revisar',
  'sin_confirmar',
  'no_llego_mensaje',
  'confirmado',
  'despachado',
  'pagado',
  'devolucion',
  'prueba',
  'cancelado',
];
const SHOPIFY_INTERNAL_STATUSES = new Set(UNIFIED_ORDER_ESTADO_LIST);
const SHOPIFY_MOTICO_STATUSES = SHOPIFY_INTERNAL_STATUSES;
const SHOPIFY_MENSAJEROS = new Set(['motico', 'dropi', 'effix']);
const MOTICO_STATUS_DEFAULT = 'sin_revisar';
const MOTICO_PAYMENT_STATUSES = new Set(['pending', 'paid', 'refunded', 'double_freight', 'cancelado']);
const MOTICO_RELACION_PAGO_ESTADOS = new Set(['pendiente_pago', 'pagado', 'cancelado', 'devolucion']);
const LOCKED_MOTICO_STATUSES = new Set(['despachado', 'cancelado']);
const LOCKED_INTERNAL_STATUSES = new Set(['despachado', 'cancelado']);

const UNIFIED_ESTADO_RANK = {
  sin_revisar: 10,
  sin_confirmar: 20,
  no_llego_mensaje: 25,
  confirmado: 30,
  prueba: 35,
  despachado: 50,
  pagado: 52,
  devolucion: 55,
  cancelado: 60,
};

/** Mapea valores antiguos (motico_status / internal) al conjunto unificado actual. */
function normalizeLegacyMoticoEstadoToUnified(raw) {
  const s = String(raw || 'sin_revisar')
    .trim()
    .toLowerCase();
  if (SHOPIFY_INTERNAL_STATUSES.has(s)) return s;
  const legacy = {
    imprimir_guia: 'confirmado',
    pendiente_pago: 'sin_confirmar',
    devolucion: 'cancelado',
    motico: 'confirmado',
  };
  const m = legacy[s];
  return m && SHOPIFY_INTERNAL_STATUSES.has(m) ? m : MOTICO_STATUS_DEFAULT;
}

/** Unifica internal_status y motico_status para la respuesta API (mayor “avance” gana). */
function mergeDisplayedOrderEstado(internalRaw, moticoRaw) {
  const a = normalizeLegacyMoticoEstadoToUnified(internalRaw);
  const b = normalizeLegacyMoticoEstadoToUnified(moticoRaw);
  const ra = UNIFIED_ESTADO_RANK[a] || 0;
  const rb = UNIFIED_ESTADO_RANK[b] || 0;
  return ra >= rb ? a : b;
}

function comisionVentasPeriodDeps() {
  return {
    listOrganizationRoleRows,
    fetchShopifyTotalsByOrderIds,
    normalizeLegacyMoticoEstadoToUnified,
  };
}

async function ensureCommissionPaymentCutRow(
  organizationId,
  periodStartStr,
  periodEndStr,
  cutKind,
  sinceMs,
  untilExclusiveMs,
) {
  const ex = await pool.query(
    `SELECT 1 FROM commission_payment_cuts WHERE organization_id = $1 AND period_start = $2::date AND period_end = $3::date`,
    [organizationId, periodStartStr, periodEndStr],
  );
  if (ex.rowCount > 0) return;
  const { gain_total, ventas_total } = await computeOrganizationCommissionPeriodTotals(
    pool,
    organizationId,
    sinceMs,
    untilExclusiveMs,
    comisionVentasPeriodDeps(),
  );
  await pool.query(
    `INSERT INTO commission_payment_cuts (organization_id, period_start, period_end, cut_kind, commission_total, ventas_despachadas_total, payment_status, created_at, updated_at)
     VALUES ($1, $2::date, $3::date, $4, $5, $6, 'pending', now(), now())`,
    [organizationId, periodStartStr, periodEndStr, cutKind, gain_total, ventas_total],
  );
}

/** Crea filas faltantes: primer corte desde el primer despacho hasta fin de mes; luego 1–15 y 16–fin de mes (zona horaria del dueño). */
async function syncCommissionPaymentCutsForOrg(organizationId) {
  const minMs = await findMinDespachadoCommissionUpdatedAtMs(
    pool,
    organizationId,
    normalizeLegacyMoticoEstadoToUnified,
  );
  if (minMs == null || !Number.isFinite(minMs)) return;
  const tz = await resolveOrganizationCutsTimezone(organizationId);
  const specs = buildClosedCommissionCutSpecs(minMs, Date.now(), tz);
  const existing = await pool.query(
    `SELECT to_char(period_start, 'YYYY-MM-DD') AS ps, to_char(period_end, 'YYYY-MM-DD') AS pe
     FROM commission_payment_cuts WHERE organization_id = $1`,
    [organizationId],
  );
  const ranges = existing.rows.map((r) => [String(r.ps), String(r.pe)]);
  for (const s of specs) {
    // Un corte ya guardado no se recalcula ni se duplica (aunque cambie la zona horaria).
    if (ranges.some(([ps, pe]) => ps <= s.periodEndStr && pe >= s.periodStartStr)) continue;
    await ensureCommissionPaymentCutRow(
      organizationId,
      s.periodStartStr,
      s.periodEndStr,
      s.cut_kind,
      s.sinceMs,
      s.untilExclusiveMs,
    );
  }
}

/** Fecha de corte (columna DATE u objeto Date de pg) → `YYYY-MM-DD` para API y etiquetas. */
function commissionPaymentCutDateToYmd(v) {
  if (v == null || v === '') return '';
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return '';
    const y = v.getUTCFullYear();
    const m = String(v.getUTCMonth() + 1).padStart(2, '0');
    const d = String(v.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getUTCFullYear();
    const m = String(parsed.getUTCMonth() + 1).padStart(2, '0');
    const d = String(parsed.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return '';
}

function formatComisionCutPeriodLabel(periodStartStr, periodEndStr, cutKind) {
  const ps = String(periodStartStr || '').trim();
  const pe = String(periodEndStr || '').trim();
  const [ys, ms, ds] = ps.split('-').map(Number);
  const [ye, me, de] = pe.split('-').map(Number);
  if (![ys, ms, ds, ye, me, de].every((n) => Number.isFinite(n))) {
    return ps && pe ? `${ps} al ${pe}` : ps || pe || '—';
  }
  const monthLong = (y, m) => {
    const raw = new Date(Date.UTC(y, m - 1, 1))
      .toLocaleString('es-CO', { month: 'long', timeZone: 'UTC' })
      .replace(/\./g, '');
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  };
  if (ys === ye && ms === me) {
    if (cutKind === 'first_half') {
      return `1 al 15 de ${monthLong(ys, ms)} de ${ys}`;
    }
    if (cutKind === 'second_half') {
      return `16 al ${de} de ${monthLong(ys, ms)} de ${ys}`;
    }
    return `${ds} al ${de} de ${monthLong(ys, ms)} de ${ys}`;
  }
  return `${ds} de ${monthLong(ys, ms)} de ${ys} al ${de} de ${monthLong(ye, me)} de ${ye}`;
}

function isUnifiedEstadoPrueba(raw) {
  return normalizeLegacyMoticoEstadoToUnified(raw) === 'prueba';
}

function normalizeMoticoPaymentStatus(raw) {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'paid') return 'paid';
  if (v === 'refunded') return 'refunded';
  return 'pending';
}

const PAYMENT_STATUS_MUTABLE_FIELDS_ONLY = new Set([
  'payment_status',
  'total_a_pagar_override',
  'pago_al_recibir_override',
  'pagado_al_recibir_override',
]);

function isOnlyPaymentStatusMutation(bodyKeys) {
  return (
    Array.isArray(bodyKeys) &&
    bodyKeys.length > 0 &&
    bodyKeys.every((k) => PAYMENT_STATUS_MUTABLE_FIELDS_ONLY.has(String(k || '').trim()))
  );
}

const SHOPIFY_ORDER_LIST_FIELDS =
  'id,name,phone,email,created_at,total_price,total_outstanding,currency,financial_status,fulfillment_status,customer,order_number,line_items,shipping_address,billing_address,landing_site,referring_site,source_name,note_attributes';

/** Total a pagar por defecto (Shopify): pagado → 0; si no, total_outstanding o total del pedido. */
function shopifyDefaultTotalAPagar(o) {
  const fin = String(o.financialStatus || '').toLowerCase();
  if (fin === 'paid') return 0;
  const outRaw = o.totalOutstanding;
  if (outRaw != null && String(outRaw).trim() !== '') {
    const out = Number.parseFloat(String(outRaw));
    if (Number.isFinite(out) && out >= 0) return out;
  }
  const t = Number.parseFloat(String(o.total || '0'));
  return Number.isFinite(t) && t >= 0 ? t : 0;
}

/**
 * Parsea montos en formato colombiano (119.000) o decimal (119000 / 119,50).
 * @param {unknown} raw
 * @returns {number|null}
 */
function parseMoneyAmount(raw) {
  if (raw == null || raw === '') return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw >= 0 ? raw : null;
  if (typeof raw !== 'string') return null;
  const t = String(raw).trim().replace(/[$\s]/g, '');
  if (!t) return null;
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) {
    const n = Number.parseFloat(t.replace(/\./g, ''));
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  if (t.includes(',') && t.includes('.')) {
    const lastDot = t.lastIndexOf('.');
    const lastComma = t.lastIndexOf(',');
    const n =
      lastComma > lastDot
        ? Number.parseFloat(t.replace(/\./g, '').replace(',', '.'))
        : Number.parseFloat(t.replace(/,/g, ''));
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  if (t.includes(',')) {
    const n = Number.parseFloat(t.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  const n = Number.parseFloat(t.replace(/,/g, ''));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Lee price_override de KOVO (NULL/vacío = usar total Shopify).
 */
function readPriceOverrideValue(raw) {
  if (raw == null) return null;
  if (typeof raw === 'string' && raw.trim() === '') return null;
  const parsed = parseMoneyAmount(raw);
  if (parsed != null) return parsed;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

/**
 * Mismo criterio de Pedidos para ventas:
 * 1) price_override en local fields (si existe)
 * 2) price_override en el objeto de orden (si existe)
 * 3) total base del pedido
 */
function resolveOrderRevenueAmount(order, localFields) {
  const ovLocal = readPriceOverrideValue(localFields?.price_override);
  if (ovLocal != null) return ovLocal;
  const ovOrder = readPriceOverrideValue(order?.price_override);
  if (ovOrder != null) return ovOrder;
  const baseParsed = parseMoneyAmount(order?.shopifyTotal ?? order?.total ?? '0');
  if (baseParsed != null) return baseParsed;
  const baseRaw = Number.parseFloat(String(order?.shopifyTotal ?? order?.total ?? '0').replace(',', '.'));
  if (Number.isFinite(baseRaw) && baseRaw >= 0) return baseRaw;
  return NaN;
}

function moticoPhoneDigitsLocal(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('57') && d.length >= 10) d = d.slice(2);
  return d;
}

function normalizeCityForMoticoRule(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function isMoticoEligibleCityName(raw) {
  const c = normalizeCityForMoticoRule(raw);
  return c === 'bogota' || c === 'soacha';
}

/** @param {object} r fila motico_manual_orders */
function mapMoticoManualOrderRowFromDb(r) {
  const vid = -Number(r.id);
  let ship = {};
  if (r.shipping_json && typeof r.shipping_json === 'object') ship = r.shipping_json;
  else if (typeof r.shipping_json === 'string') {
    try {
      ship = JSON.parse(r.shipping_json);
    } catch {
      ship = {};
    }
  }
  const clientName = String(r.client_name || '');
  const sa = {
    name: String(ship.name || clientName || ''),
    address1: String(ship.address1 || ''),
    address2: String(ship.address2 || ''),
    city: String(ship.city || ''),
    province: String(ship.province || ''),
    zip: String(ship.zip || ''),
    country: String(ship.country || ''),
    phone: String(ship.phone || ''),
  };
  let lineItemsRaw = r.line_items_json;
  if (typeof lineItemsRaw === 'string') {
    try {
      lineItemsRaw = JSON.parse(lineItemsRaw);
    } catch {
      lineItemsRaw = [];
    }
  }
  if (!Array.isArray(lineItemsRaw)) lineItemsRaw = [];
  const qo = r.quantity_override != null ? Number(r.quantity_override) : null;
  const po = r.price_override != null ? Number(r.price_override) : null;
  const totalStr = String(r.total_price ?? '0');
  const defQty = lineItemsRaw.length
    ? lineItemsRaw.reduce((s, li) => s + (parseInt(String(li.quantity), 10) || 0), 0) || 1
    : 1;
  const shopQty = qo != null && Number.isFinite(qo) && qo > 0 ? qo : defQty;
  const lineItemsDetail =
    lineItemsRaw.length > 0
      ? lineItemsRaw.map((li, idx) => ({
          id: Number(li.id) && Number.isFinite(Number(li.id)) ? Number(li.id) : idx + 1,
          product_id:
            li.product_id != null && Number.isFinite(Number(li.product_id)) ? Number(li.product_id) : null,
          variant_id:
            li.variant_id != null && Number.isFinite(Number(li.variant_id)) ? Number(li.variant_id) : null,
          title: String(li.title || li.name || 'Producto').trim() || 'Producto',
          name: String(li.name || '').trim(),
          variant_title: li.variant_title != null ? String(li.variant_title).trim() : '',
          quantity: parseInt(String(li.quantity), 10) || 0,
          price: li.price != null ? String(li.price) : '',
          sku: li.sku != null ? String(li.sku).trim() : '',
          barcode: li.barcode != null ? String(li.barcode).trim() : '',
          properties: Array.isArray(li.properties)
            ? li.properties
                .filter((p) => p && typeof p === 'object')
                .map((p) => ({ name: String(p.name || '').trim(), value: String(p.value || '').trim() }))
                .filter((p) => p.name || p.value)
            : [],
        }))
      : [
          {
            id: 1,
            title: String(r.product_summary || 'Producto').trim() || 'Producto',
            name: '',
            variant_title: '',
            quantity: shopQty,
            price: totalStr,
            sku: '',
            properties: [],
          },
        ];
  const financialStatus = String(r.financial_status || 'pending');
  const financialStatusLower = financialStatus.toLowerCase();
  const payment_status_override = MOTICO_PAYMENT_STATUSES.has(financialStatusLower) ? financialStatusLower : null;
  const b = mapFinancialToBadge(financialStatus);
  const totalOutstanding =
    r.total_outstanding != null && String(r.total_outstanding).trim() !== ''
      ? String(r.total_outstanding)
      : null;
  const oLike = { financialStatus, totalOutstanding, total: totalStr };
  const total_a_pagar_default = shopifyDefaultTotalAPagar(oLike);
  const total_a_pagar_override =
    r.total_a_pagar_override != null && r.total_a_pagar_override !== ''
      ? Number(r.total_a_pagar_override)
      : null;
  const total_a_pagar =
    total_a_pagar_override != null && Number.isFinite(total_a_pagar_override)
      ? total_a_pagar_override
      : total_a_pagar_default;
  const pago_al_recibir_override =
    r.pago_al_recibir_override != null && Number.isFinite(Number(r.pago_al_recibir_override))
      ? Number(r.pago_al_recibir_override)
      : 0;
  const rawPhone = (sa.phone || '').trim();
  const phoneLocal = moticoPhoneDigitsLocal(rawPhone);
  const moticoRaw = r.motico_status;
  const motico_status = normalizeLegacyMoticoEstadoToUnified(moticoRaw);
  const assignedDateRaw =
    ship && typeof ship === 'object'
      ? String(ship.assigned_date || ship.fecha_asignada || ship.assignedDate || '').trim()
      : '';
  const assigned_date = /^\d{4}-\d{2}-\d{2}$/.test(assignedDateRaw) ? assignedDateRaw : null;
  const manualMensajeroRaw = String(ship.mensajero || ship.mensajero_tag || ship.courier || '')
    .trim()
    .toLowerCase();
  const manualMensajero = SHOPIFY_MENSAJEROS.has(manualMensajeroRaw) ? manualMensajeroRaw : null;
  const last_despachado_at =
    r.last_despachado_at != null ? new Date(r.last_despachado_at).toISOString() : null;
  return {
    id: vid,
    orderName: String(r.order_name || `M-${r.id}`),
    client: clientName,
    email: String(r.client_email || '').trim() || '—',
    createdAt: new Date(r.created_at).toISOString(),
    total: totalStr,
    currency: String(r.currency || ''),
    financialStatus,
    totalOutstanding,
    fulfillmentStatus: '',
    label: b.label,
    badgeVariant: b.variant,
    defaultQuantity: shopQty,
    shopifyQuantity: shopQty,
    productIds: [],
    shippingAddress: sa,
    shippingCity: sa.city,
    shippingProvince: sa.province,
    shippingAddressLine: [sa.address1, sa.address2].filter(Boolean).join(' · '),
    phoneLocal: phoneLocal || '',
    lineItemsDetail,
    landingSite: '',
    referringSite: '',
    sourceName: 'motico_manual',
    utm: {},
    internal_status: motico_status,
    mensajero: manualMensajero,
    motico_status,
    price_override: po != null && Number.isFinite(po) ? po : null,
    quantity_override: qo != null && Number.isFinite(qo) ? qo : null,
    shopifyTotal: totalStr,
    total_a_pagar_default,
    total_a_pagar_override:
      total_a_pagar_override != null && Number.isFinite(total_a_pagar_override) ? total_a_pagar_override : null,
    total_a_pagar,
    pago_al_recibir_override,
    payment_status_override,
    assigned_date,
    is_motico_manual: true,
    last_despachado_at,
  };
}

function moticoManualOrderAssignedYmd(order, shopTz) {
  const ymdRaw = String(order?.assigned_date || '').trim();
  const parsedAssigned = parseIsoDateYmd(ymdRaw);
  if (parsedAssigned) return gananciaDiariaYmdKey(parsedAssigned);
  const t = Date.parse(String(order?.createdAt || ''));
  if (!Number.isFinite(t)) return '';
  const ymd = shopCalendarYmdFromInstant(t, shopTz || 'UTC');
  return gananciaDiariaYmdKey(ymd);
}

async function loadMoticoManualOrdersForOrg(organizationId, minIso, maxIso) {
  const params = [organizationId];
  let sql = `SELECT * FROM motico_manual_orders
             WHERE organization_id = $1
             AND COALESCE(LOWER(NULLIF(BTRIM(shipping_json->>'removed_from_motico'), '')), 'false') <> 'true'`;
  if (minIso && maxIso) {
    params.push(String(minIso));
    const minPos = params.length;
    params.push(String(maxIso));
    const maxPos = params.length;
    params.push(String(minIso).slice(0, 10));
    const minYmdPos = params.length;
    params.push(String(maxIso).slice(0, 10));
    const maxYmdPos = params.length;
    sql += ` AND (
      (created_at >= $${minPos}::timestamptz AND created_at <= $${maxPos}::timestamptz)
      OR (
        COALESCE(
          NULLIF(BTRIM(shipping_json->>'assigned_date'), ''),
          NULLIF(BTRIM(shipping_json->>'fecha_asignada'), ''),
          NULLIF(BTRIM(shipping_json->>'assignedDate'), '')
        ) BETWEEN $${minYmdPos} AND $${maxYmdPos}
      )
    )`;
  } else if (minIso) {
    params.push(String(minIso));
    const minPos = params.length;
    params.push(String(minIso).slice(0, 10));
    const minYmdPos = params.length;
    sql += ` AND (
      created_at >= $${minPos}::timestamptz
      OR COALESCE(
        NULLIF(BTRIM(shipping_json->>'assigned_date'), ''),
        NULLIF(BTRIM(shipping_json->>'fecha_asignada'), ''),
        NULLIF(BTRIM(shipping_json->>'assignedDate'), '')
      ) >= $${minYmdPos}
    )`;
  } else if (maxIso) {
    params.push(String(maxIso));
    const maxPos = params.length;
    params.push(String(maxIso).slice(0, 10));
    const maxYmdPos = params.length;
    sql += ` AND (
      created_at <= $${maxPos}::timestamptz
      OR COALESCE(
        NULLIF(BTRIM(shipping_json->>'assigned_date'), ''),
        NULLIF(BTRIM(shipping_json->>'fecha_asignada'), ''),
        NULLIF(BTRIM(shipping_json->>'assignedDate'), '')
      ) <= $${maxYmdPos}
    )`;
  }
  sql += ` ORDER BY created_at DESC`;
  const { rows } = await pool.query(sql, params);
  return rows.map((r) => mapMoticoManualOrderRowFromDb(r));
}

/**
 * Pedidos manuales relevantes para ganancia diaria en un rango de calendario tienda:
 * creados en el rango ISO de Shopify O con fecha asignada (shipping_json) entre ymdStart y ymdEnd.
 * Evita cargar toda la tabla cuando la org tiene muchos manuales históricos.
 */
async function loadMoticoManualOrdersForOrgGananciaSeries(
  organizationId,
  rangeMinIso,
  rangeMaxIso,
  ymdStartStr,
  ymdEndStr,
) {
  const params = [
    organizationId,
    String(rangeMinIso),
    String(rangeMaxIso),
    String(ymdStartStr),
    String(ymdEndStr),
  ];
  const sql = `
    SELECT * FROM motico_manual_orders
    WHERE organization_id = $1
    AND (
      (created_at >= $2::timestamptz AND created_at <= $3::timestamptz)
      OR (
        COALESCE(
          NULLIF(btrim(shipping_json->>'assigned_date'), ''),
          NULLIF(btrim(shipping_json->>'fecha_asignada'), ''),
          NULLIF(btrim(shipping_json->>'assignedDate'), '')
        ) BETWEEN $4 AND $5
      )
    )
    ORDER BY created_at DESC
  `;
  try {
    const { rows } = await pool.query(sql, params);
    return rows.map((r) => mapMoticoManualOrderRowFromDb(r));
  } catch (e) {
    if (e && e.code === '42P01') return [];
    console.warn('loadMoticoManualOrdersForOrgGananciaSeries fallback:', e && e.message);
    return loadMoticoManualOrdersForOrg(organizationId, rangeMinIso, rangeMaxIso);
  }
}

/** Gasto Meta por día + divisa (insights + listado de cuentas en paralelo). */
async function gananciaFetchMetaSpendPack(organizationId, sinceYmd, untilYmd) {
  const out = { spendByDay: {}, metaPartialErrors: [], metaCurrency: '' };
  const metaRow = await ensureValidMetaTokenForOrg(pool, META_GRAPH_VERSION, organizationId);
  if (!metaRow || !String(metaRow.access_token || '').trim()) {
    const snapRows = await loadMetaDailySnapshotsForRange(organizationId, sinceYmd, untilYmd);
    if (snapRows.length) {
      out.spendByDay = spendByDayFromMetaSnapshotRows(snapRows);
      const currency = snapRows.find((r) => String(r.currency || '').trim())?.currency || '';
      if (currency) out.metaCurrency = currency;
      out.metaPartialErrors.push({
        source: 'meta_snapshot',
        error: 'Meta desconectado: gasto Meta cargado desde respaldo KOVO.',
      });
    }
    return out;
  }
  const resolved = resolveAdAccountIdsForRequest(undefined, metaRow.selected_ad_account_ids);
  if (!resolved.ok || resolved.actIds.length === 0) {
    const snapRows = await loadMetaDailySnapshotsForRange(organizationId, sinceYmd, untilYmd);
    if (snapRows.length) {
      out.spendByDay = spendByDayFromMetaSnapshotRows(snapRows);
      const currency = snapRows.find((r) => String(r.currency || '').trim())?.currency || '';
      if (currency) out.metaCurrency = currency;
      out.metaPartialErrors.push({
        source: 'meta_snapshot',
        error: 'Sin cuentas Meta activas: gasto Meta cargado desde respaldo KOVO.',
      });
    }
    return out;
  }
  const token = metaRow.access_token;
  const [spendRes, la] = await Promise.all([
    fetchDailySpendByDayForAdAccountsTimeRange(resolved.actIds, token, sinceYmd, untilYmd),
    listAdAccounts(token),
  ]);
  out.spendByDay = spendRes.byDay || {};
  for (const pe of spendRes.partialErrors || []) out.metaPartialErrors.push(pe);
  if (la.ok && Array.isArray(la.accounts)) {
    const curSet = new Set();
    for (const aid of resolved.actIds) {
      const n = normalizeActId(aid);
      const hit = la.accounts.find((a) => normalizeActId(a.id) === n);
      if (hit && hit.currency) curSet.add(String(hit.currency).trim());
    }
    if (curSet.size === 1) out.metaCurrency = [...curSet][0];
    else if (curSet.size > 1) out.metaCurrency = [...curSet].join(', ');
  }
  if (!Object.keys(out.spendByDay).length) {
    const snapRows = await loadMetaDailySnapshotsForRange(organizationId, sinceYmd, untilYmd);
    if (snapRows.length) {
      out.spendByDay = spendByDayFromMetaSnapshotRows(snapRows);
      if (!out.metaCurrency) {
        const currency = snapRows.find((r) => String(r.currency || '').trim())?.currency || '';
        if (currency) out.metaCurrency = currency;
      }
      out.metaPartialErrors.push({
        source: 'meta_snapshot',
        error: 'Meta sin datos live: gasto Meta cargado desde respaldo KOVO.',
      });
    }
  }
  return out;
}

/** Gasto Meta por producto y día según vínculos campaña Meta → producto Shopify. */
/** Gasto de Meta por campaña y día, para «Control de gestión». */
async function controlCampaignSpend(organizationId, since, until) {
  const metaRow = await ensureValidMetaTokenForOrg(pool, META_GRAPH_VERSION, organizationId);
  const token = metaRow ? String(metaRow.access_token || '').trim() : '';
  const resolved = token ? resolveAdAccountIdsForRequest(undefined, metaRow.selected_ad_account_ids) : null;
  if (!resolved || !resolved.ok || !resolved.actIds.length) return { connected: false, rows: [], errors: [] };
  const r = await fetchCampaignDailySpendForAdAccountsTimeRange(resolved.actIds, metaRow.access_token, since, until);
  return {
    connected: true,
    rows: r.rows.map((x) => ({ campaign_id: x.campaignId, date: x.dateStart, spend: x.spend })),
    errors: (r.partialErrors || []).map((x) => x.error),
  };
}

async function gananciaFetchMetaProductSpendByDay(organizationId, sinceYmd, untilYmd) {
  const out = {
    productSpendByDay: new Map(),
    linkedCampaignRows: 0,
    metaPartialErrors: [],
    allocation: null,
  };
  let linksByCampaign = new Map();
  try {
    const linksRows = await pool.query(
      `SELECT meta_campaign_id, product_ids
       FROM meta_campaign_product_links
       WHERE organization_id = $1`,
      [organizationId],
    );
    for (const r of linksRows.rows) {
      const cid = String(r.meta_campaign_id || '').trim();
      if (!cid) continue;
      const ids = Array.isArray(r.product_ids)
        ? r.product_ids.map((x) => Number.parseInt(String(x), 10)).filter((n) => Number.isFinite(n))
        : [];
      if (ids.length) linksByCampaign.set(cid, ids);
    }
  } catch (e) {
    if (!(e && e.code === '42P01')) throw e;
    return out;
  }
  if (linksByCampaign.size === 0) return out;

  const metaRow = await ensureValidMetaTokenForOrg(pool, META_GRAPH_VERSION, organizationId);
  if (!metaRow || !String(metaRow.access_token || '').trim()) return out;
  const resolved = resolveAdAccountIdsForRequest(undefined, metaRow.selected_ad_account_ids);
  if (!resolved.ok || resolved.actIds.length === 0) return out;

  const token = metaRow.access_token;
  const campRes = await fetchCampaignDailySpendForAdAccountsTimeRange(
    resolved.actIds,
    token,
    sinceYmd,
    untilYmd,
  );
  for (const pe of campRes.partialErrors || []) out.metaPartialErrors.push(pe);
  out.productSpendByDay = buildProductSpendByDayFromCampaignRows(campRes.rows, linksByCampaign);
  out.linkedCampaignRows = (campRes.rows || []).filter((row) => {
    const cid = String(row.campaignId || '').trim();
    return cid && (linksByCampaign.get(cid) || []).length > 0;
  }).length;
  if (out.productSpendByDay.size > 0) {
    out.allocation = 'meta_campaign_product_links';
  }
  return out;
}

function productLinkedSpendForDay(productSpendByDay, dateStr, productId) {
  if (!productSpendByDay || productId == null || !Number.isFinite(Number(productId))) return 0;
  const dayMap = productSpendByDay.get(dateStr);
  if (!dayMap) return 0;
  return Number(dayMap.get(Number(productId)) || 0);
}

function trackGananciaProductLabels(productLabelByPid, contrib) {
  if (!productLabelByPid || !(contrib instanceof Map)) return;
  for (const row of contrib.values()) {
    if (!row || typeof row !== 'object') continue;
    const pid = row.product_id != null ? Number(row.product_id) : NaN;
    const label = String(row.label || '').trim();
    if (Number.isFinite(pid) && pid > 0 && label) productLabelByPid.set(pid, label);
  }
}

/** Incluye gasto Meta vinculado aunque el producto no tenga ventas despachadas ese día (p. ej. hoy). */
function buildGananciaByProductForDay(
  innerProdRaw,
  dateStr,
  productSpendByDay,
  productLabelByPid,
  usesCampaignProductSpend,
  lineTitleToProductIdMap,
) {
  const innerProd =
    innerProdRaw && innerProdRaw.size
      ? consolidateGananciaProductDayInner(innerProdRaw, lineTitleToProductIdMap)
      : innerProdRaw;
  /** @type {Record<string, object>} */
  let by_product = {};
  if (innerProd && innerProd.size) {
    by_product = Object.fromEntries(
      [...innerProd.entries()].map(([pk, v]) => {
        const pid = v.product_id != null ? Number(v.product_id) : null;
        let gastoProducto = 0;
        if (usesCampaignProductSpend && pid != null && Number.isFinite(pid)) {
          gastoProducto = productLinkedSpendForDay(productSpendByDay, dateStr, pid);
          if (v.label) productLabelByPid.set(pid, String(v.label));
        }
        return [
          pk,
          {
            label: v.label,
            product_id: v.product_id,
            ventas_despachadas_total: Math.round(v.ventas_despachadas * 100) / 100,
            ventas_entregadas_total: Math.round(v.ventas_entregadas * 100) / 100,
            ventas_despachadas_pedidos: v.pedidos,
            cantidad_producto_total: Math.round(v.qty * 100) / 100,
            costo_producto_total: Math.round(v.costo_producto * 100) / 100,
            costo_producto_entregado_total: Math.round(v.costo_entregado * 100) / 100,
            costo_flete_promedio_total: Math.round(v.flete * 100) / 100,
            gasto_publicitario_total: Math.round(gastoProducto * 100) / 100,
          },
        ];
      }),
    );
  }
  if (usesCampaignProductSpend && productSpendByDay && productSpendByDay.size) {
    const dayMap = productSpendByDay.get(dateStr);
    if (dayMap) {
      for (const [pidRaw, spendRaw] of dayMap.entries()) {
        const pid = Number(pidRaw);
        const spend = Number(spendRaw);
        if (!Number.isFinite(pid) || pid <= 0 || !Number.isFinite(spend) || spend <= 0) continue;
        const pk = `p:${pid}`;
        const existing = by_product[pk];
        if (existing) {
          if (!Number(existing.gasto_publicitario_total)) {
            existing.gasto_publicitario_total = Math.round(spend * 100) / 100;
          }
          continue;
        }
        by_product[pk] = {
          label: productLabelByPid.get(pid) || `Producto ${pid}`,
          product_id: pid,
          ventas_despachadas_total: 0,
          ventas_entregadas_total: 0,
          ventas_despachadas_pedidos: 0,
          cantidad_producto_total: 0,
          costo_producto_total: 0,
          costo_producto_entregado_total: 0,
          costo_flete_promedio_total: 0,
          gasto_publicitario_total: Math.round(spend * 100) / 100,
        };
      }
    }
  }
  return by_product;
}

/** Gasto Meta un solo día (insights + listado de cuentas en paralelo). */
async function gananciaFetchMetaSpendSingleDay(organizationId, dateStr) {
  const out = { spend: 0, metaPartialErrors: [], metaCurrency: '' };
  const metaRow = await ensureValidMetaTokenForOrg(pool, META_GRAPH_VERSION, organizationId);
  if (!metaRow || !String(metaRow.access_token || '').trim()) {
    const snapRows = await loadMetaDailySnapshotsForRange(organizationId, dateStr, dateStr);
    if (snapRows.length) {
      out.spend = Number(snapRows[0].spend) || 0;
      const currency = String(snapRows[0].currency || '').trim();
      if (currency) out.metaCurrency = currency;
      out.metaPartialErrors.push({
        source: 'meta_snapshot',
        error: 'Meta desconectado: gasto diario cargado desde respaldo KOVO.',
      });
    }
    return out;
  }
  const resolved = resolveAdAccountIdsForRequest(undefined, metaRow.selected_ad_account_ids);
  if (!resolved.ok || resolved.actIds.length === 0) {
    const snapRows = await loadMetaDailySnapshotsForRange(organizationId, dateStr, dateStr);
    if (snapRows.length) {
      out.spend = Number(snapRows[0].spend) || 0;
      const currency = String(snapRows[0].currency || '').trim();
      if (currency) out.metaCurrency = currency;
      out.metaPartialErrors.push({
        source: 'meta_snapshot',
        error: 'Sin cuentas Meta activas: gasto diario cargado desde respaldo KOVO.',
      });
    }
    return out;
  }
  const token = metaRow.access_token;
  const [spendRes, la] = await Promise.all([
    fetchTotalSpendForAdAccountsTimeRange(resolved.actIds, token, dateStr, dateStr),
    listAdAccounts(token),
  ]);
  out.spend = spendRes.spend;
  for (const pe of spendRes.partialErrors || []) out.metaPartialErrors.push(pe);
  if (la.ok && Array.isArray(la.accounts)) {
    const curSet = new Set();
    for (const aid of resolved.actIds) {
      const n = normalizeActId(aid);
      const hit = la.accounts.find((a) => normalizeActId(a.id) === n);
      if (hit && hit.currency) curSet.add(String(hit.currency).trim());
    }
    if (curSet.size === 1) out.metaCurrency = [...curSet][0];
    else if (curSet.size > 1) out.metaCurrency = [...curSet].join(', ');
  }
  if (!(Number.isFinite(out.spend) && out.spend > 0) && Array.isArray(spendRes.partialErrors) && spendRes.partialErrors.length) {
    const snapRows = await loadMetaDailySnapshotsForRange(organizationId, dateStr, dateStr);
    if (snapRows.length) {
      out.spend = Number(snapRows[0].spend) || 0;
      if (!out.metaCurrency) {
        const currency = String(snapRows[0].currency || '').trim();
        if (currency) out.metaCurrency = currency;
      }
      out.metaPartialErrors.push({
        source: 'meta_snapshot',
        error: 'Meta sin datos live: gasto diario cargado desde respaldo KOVO.',
      });
    }
  }
  return out;
}

async function loadManualAdSpendByDayForOrg(organizationId, sinceYmd, untilYmd) {
  const out = { spendByDay: {}, currenciesByDay: {} };
  try {
    const { rows } = await pool.query(
      `SELECT spend_date::date AS spend_date, currency, SUM(amount)::numeric AS total
         FROM marketing_ad_spend_entries
        WHERE organization_id = $1
          AND spend_date >= $2::date
          AND spend_date <= $3::date
        GROUP BY spend_date, currency
        ORDER BY spend_date ASC`,
      [organizationId, sinceYmd, untilYmd],
    );
    for (const row of rows) {
      const rawDate = row.spend_date;
      const dateKey =
        rawDate instanceof Date
          ? `${rawDate.getUTCFullYear()}-${String(rawDate.getUTCMonth() + 1).padStart(2, '0')}-${String(rawDate.getUTCDate()).padStart(2, '0')}`
          : String(rawDate || '').slice(0, 10);
      if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
      const total = Number(row.total) || 0;
      const currency = String(row.currency || 'COP')
        .trim()
        .toUpperCase();
      out.spendByDay[dateKey] = (out.spendByDay[dateKey] || 0) + total;
      if (!out.currenciesByDay[dateKey]) out.currenciesByDay[dateKey] = [];
      if (!out.currenciesByDay[dateKey].includes(currency)) out.currenciesByDay[dateKey].push(currency);
    }
    return out;
  } catch (e) {
    if (e && e.code === '42P01') return out;
    throw e;
  }
}

/** Líneas de producto guardadas solo en KOVO (JSON en shopify_order_local_fields). */
function parseShopifyOrderLineItemsOverrideFromBody(bodyLineItems) {
  if (!Array.isArray(bodyLineItems) || bodyLineItems.length === 0) return null;
  const parsed = [];
  for (const raw of bodyLineItems) {
    if (!raw || typeof raw !== 'object') continue;
    const q = parseInt(String(raw.quantity != null ? raw.quantity : '1'), 10);
    if (!Number.isFinite(q) || q < 1) continue;
    const title = String(raw.title || raw.name || '').trim();
    if (!title) continue;
    parsed.push({
      product_id: raw.product_id != null && Number.isFinite(Number(raw.product_id)) ? Number(raw.product_id) : null,
      variant_id: raw.variant_id != null && Number.isFinite(Number(raw.variant_id)) ? Number(raw.variant_id) : null,
      title,
      variant_title: String(raw.variant_title || '').trim(),
      sku: String(raw.sku || '').trim(),
      barcode: String(raw.barcode || '').trim(),
      quantity: q,
    });
  }
  return parsed.length ? parsed : null;
}

async function loadLocalFieldsMap(organizationId, orderIds) {
  if (!orderIds.length) return new Map();
  const CHUNK = 2500;
  const m = new Map();
  for (let i = 0; i < orderIds.length; i += CHUNK) {
    const slice = orderIds.slice(i, i + CHUNK);
    const { rows } = await pool.query(
      `SELECT shopify_order_id, internal_status, price_override, quantity_override, mensajero, motico_status, payment_status_override, pago_al_recibir_override, anticipo_kovo_explicit, pagado_al_recibir_override, total_a_pagar_override, shipping_address_override, line_items_override_json, last_despachado_at
       FROM shopify_order_local_fields WHERE organization_id = $1 AND shopify_order_id = ANY($2::bigint[])`,
      [organizationId, slice],
    );
    for (const r of rows) m.set(Number(r.shopify_order_id), r);
  }
  return m;
}

/**
 * Aplica overrides guardados en KOVO sobre un pedido ya normalizado desde Shopify (solo lectura desde la API).
 * @param {object} order
 * @param {object|null|undefined} lf fila shopify_order_local_fields
 */
function applyShopifyOrderKovoDisplayOverrides(order, lf) {
  if (!order || typeof order !== 'object') return order;
  if (!lf || typeof lf !== 'object') return { ...order };
  let next = { ...order };
  const shipOv = lf.shipping_address_override;
  if (shipOv && typeof shipOv === 'object' && !Array.isArray(shipOv)) {
    const base = next.shippingAddress && typeof next.shippingAddress === 'object' ? { ...next.shippingAddress } : {};
    const merged = { ...base };
    for (const k of ['name', 'address1', 'address2', 'city', 'province', 'zip', 'country', 'phone']) {
      if (Object.prototype.hasOwnProperty.call(shipOv, k)) {
        merged[k] = shipOv[k] == null ? '' : String(shipOv[k]);
      }
    }
    next.shippingAddress = merged;
    next.shippingCity = String(merged.city || '').trim();
    next.shippingProvince = String(merged.province || '').trim();
    next.shippingAddressLine = [merged.address1, merged.address2].filter(Boolean).join(' · ').trim();
    const rawPhone = String(merged.phone || '').trim();
    next.phoneLocal = phoneWithoutColombia57(rawPhone);
  }
  let linesOv = lf.line_items_override_json;
  if (typeof linesOv === 'string') {
    try {
      linesOv = JSON.parse(linesOv);
    } catch {
      linesOv = null;
    }
  }
  if (Array.isArray(linesOv) && linesOv.length > 0) {
    const lineItemsDetail = linesOv.map((li, idx) => {
      const title = String(li.title || li.name || '').trim() || 'Producto';
      const name = String(li.name || '').trim();
      const variant_title = String(li.variant_title != null ? li.variant_title : '').trim();
      return {
        id: li.id != null && Number.isFinite(Number(li.id)) ? Number(li.id) : idx + 1,
        product_id: li.product_id != null && Number.isFinite(Number(li.product_id)) ? Number(li.product_id) : null,
        variant_id: li.variant_id != null && Number.isFinite(Number(li.variant_id)) ? Number(li.variant_id) : null,
        title,
        name,
        variant_title,
        quantity: parseInt(String(li.quantity != null ? li.quantity : '0'), 10) || 0,
        price: li.price != null ? String(li.price) : '',
        sku: li.sku != null ? String(li.sku).trim() : '',
        properties: Array.isArray(li.properties)
          ? li.properties.map((p) => ({
              name: String(p.name != null ? p.name : '').trim(),
              value: String(p.value != null ? p.value : '').trim(),
            }))
          : [],
      };
    });
    const defaultQuantity = lineItemsDetail.reduce((s, li) => s + (li.quantity || 0), 0);
    const productIds = [
      ...new Set(
        lineItemsDetail
          .map((li) => (li.product_id != null ? Number(li.product_id) : NaN))
          .filter((n) => Number.isFinite(n) && n > 0),
      ),
    ];
    next = {
      ...next,
      lineItemsDetail,
      defaultQuantity: defaultQuantity > 0 ? defaultQuantity : next.defaultQuantity,
      productIds,
    };
  }
  return next;
}

async function loadProductManualPricingMap(organizationId, productIds) {
  if (!productIds.length) return new Map();
  const CHUNK = 2500;
  const m = new Map();
  for (let i = 0; i < productIds.length; i += CHUNK) {
    const slice = productIds.slice(i, i + CHUNK);
    const { rows } = await pool.query(
      `SELECT shopify_product_id, manual_product_price, manual_avg_freight_price, manual_product_price_motico, manual_avg_freight_price_motico, delivery_effectiveness_pct
       FROM shopify_product_manual_pricing
       WHERE organization_id = $1 AND shopify_product_id = ANY($2::bigint[])`,
      [organizationId, slice],
    );
    for (const r of rows) {
      m.set(Number(r.shopify_product_id), {
        manual_product_price:
          r.manual_product_price != null && Number.isFinite(Number(r.manual_product_price))
            ? Number(r.manual_product_price)
            : null,
        manual_avg_freight_price:
          r.manual_avg_freight_price != null && Number.isFinite(Number(r.manual_avg_freight_price))
            ? Number(r.manual_avg_freight_price)
            : null,
        manual_product_price_motico:
          r.manual_product_price_motico != null && Number.isFinite(Number(r.manual_product_price_motico))
            ? Number(r.manual_product_price_motico)
            : null,
        manual_avg_freight_price_motico:
          r.manual_avg_freight_price_motico != null && Number.isFinite(Number(r.manual_avg_freight_price_motico))
            ? Number(r.manual_avg_freight_price_motico)
            : null,
        delivery_effectiveness_pct:
          r.delivery_effectiveness_pct != null && Number.isFinite(Number(r.delivery_effectiveness_pct))
            ? Number(r.delivery_effectiveness_pct)
            : null,
      });
    }
  }
  return m;
}

function normalizeLineItemLookupKey(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function buildLineItemTitleToProductIdMap(orders) {
  const m = new Map();
  for (const o of Array.isArray(orders) ? orders : []) {
    const detail = Array.isArray(o?.lineItemsDetail) ? o.lineItemsDetail : [];
    for (const li of detail) {
      if (!li || typeof li !== 'object') continue;
      const pid = Number(li.product_id);
      if (!Number.isFinite(pid) || pid <= 0) continue;
      const key = normalizeLineItemLookupKey(li.title || li.name || '');
      if (!key || m.has(key)) continue;
      m.set(key, pid);
    }
  }
  return m;
}

/**
 * IDs Shopify para `shopify_product_manual_pricing`: cada línea con `product_id` o el mismo ID inferido
 * por título que en `calculateOrderMoticoProductCost` (así el mapa incluye costos de **todas** las líneas del lote).
 */
function collectOrderLineProductIdsForPricing(orders, lineTitleToProductIdMap) {
  const pids = [];
  const map = lineTitleToProductIdMap instanceof Map ? lineTitleToProductIdMap : new Map();
  for (const o of Array.isArray(orders) ? orders : []) {
    const detail = Array.isArray(o?.lineItemsDetail) ? o.lineItemsDetail : [];
    for (const li of detail) {
      let pid = li?.product_id != null ? Number(li.product_id) : NaN;
      if (!Number.isFinite(pid) || pid <= 0) {
        const key = normalizeLineItemLookupKey(li.title || li.name || '');
        if (key && map.has(key)) pid = Number(map.get(key));
      }
      if (Number.isFinite(pid) && pid > 0) pids.push(pid);
    }
    if (Array.isArray(o?.productIds)) {
      for (const pid of o.productIds) {
        const n = Number(pid);
        if (Number.isFinite(n) && n > 0) pids.push(n);
      }
    }
  }
  return pids;
}

/** Mensajero en `shopify_order_local_fields` o en pedido manual (`mapMoticoManualOrderRowFromDb`). */
function gananciaOrderMensajeroForFreight(order, lf) {
  const fromLf = lf && lf.mensajero != null ? String(lf.mensajero).trim() : '';
  if (fromLf) return fromLf;
  const fromOrder = order && order.mensajero != null ? String(order.mensajero).trim() : '';
  return fromOrder || '';
}

function gananciaLocalFieldsForFreight(order, lf) {
  const m = gananciaOrderMensajeroForFreight(order, lf);
  return m ? { mensajero: m } : null;
}

/**
 * Costos de inventario por pedido (ganancia diaria, comisiones, etc.).
 * Flete: **manual** (`manual_avg_freight_price`) salvo si el mensajero es Motico (módulo Pedidos), entonces **Motico**
 * (`manual_avg_freight_price_motico`) con respaldo al manual si falta Motico — misma regla que la tabla de Pedidos.
 * @param {object|null|undefined} orderLocalFields preferentemente fila `shopify_order_local_fields` o `{ mensajero }`.
 */
function calculateOrderManualCosts(order, pricingMap, titleToProductIdMap, orderLocalFields) {
  const detail = Array.isArray(order?.lineItemsDetail) ? order.lineItemsDetail : [];
  let productCost = 0;
  let productDeliveredCost = 0;
  const freightByProduct = new Map();
  let deliveryEffectivenessWeight = 0;
  let deliveryEffectivenessQty = 0;
  for (const li of detail) {
    if (!li || typeof li !== 'object') continue;
    let pid = Number(li.product_id);
    if (!Number.isFinite(pid) || pid <= 0) {
      const key = normalizeLineItemLookupKey(li.title || li.name || '');
      if (key && titleToProductIdMap instanceof Map) {
        const mappedPid = Number(titleToProductIdMap.get(key));
        if (Number.isFinite(mappedPid) && mappedPid > 0) pid = mappedPid;
      }
    }
    if (!Number.isFinite(pid) || pid <= 0) continue;
    const qty = Number.parseInt(String(li.quantity ?? 0), 10);
    if (!Number.isFinite(qty) || qty <= 0) continue;
    const pricing = pricingMap.get(pid);
    const deliveryEffectivenessRaw = pricing?.delivery_effectiveness_pct;
    const deliveryEffectivenessPct =
      deliveryEffectivenessRaw != null && Number.isFinite(Number(deliveryEffectivenessRaw))
        ? Math.min(100, Math.max(0, Number(deliveryEffectivenessRaw)))
        : 100;
    if (pricing?.manual_product_price != null && Number.isFinite(pricing.manual_product_price)) {
      const lineProductCost = pricing.manual_product_price * qty;
      productCost += lineProductCost;
      productDeliveredCost += lineProductCost * (deliveryEffectivenessPct / 100);
    }
    if (pricing?.manual_avg_freight_price != null && Number.isFinite(pricing.manual_avg_freight_price)) {
      // Flete promedio: se aplica por pedido (no por cantidad de unidades).
      // Si hay varios productos en un mismo pedido, promediamos sus fletes configurados.
      if (!freightByProduct.has(pid)) {
        freightByProduct.set(pid, pricing.manual_avg_freight_price);
      }
    }
    deliveryEffectivenessWeight += deliveryEffectivenessPct * qty;
    deliveryEffectivenessQty += qty;
  }
  let avgFreightCost = 0;
  const manualAvgFreightFromLines = () => {
    if (freightByProduct.size === 0) return 0;
    let freightSum = 0;
    for (const value of freightByProduct.values()) freightSum += value;
    return freightSum / freightByProduct.size;
  };
  const useMoticoCourier =
    String(orderLocalFields?.mensajero ?? '')
      .trim()
      .toLowerCase() === 'motico';
  if (useMoticoCourier) {
    const moticoFl = calculateOrderMoticoFreightCost(order, pricingMap, titleToProductIdMap);
    if (moticoFl != null && Number.isFinite(moticoFl)) {
      avgFreightCost = moticoFl;
    } else {
      avgFreightCost = manualAvgFreightFromLines();
    }
  } else {
    avgFreightCost = manualAvgFreightFromLines();
  }
  const deliveryEffectivenessPct =
    deliveryEffectivenessQty > 0 ? deliveryEffectivenessWeight / deliveryEffectivenessQty : 100;
  return {
    productCost,
    productDeliveredCost,
    avgFreightCost,
    deliveryEffectivenessPct,
  };
}

/**
 * Cantidad para costo Motico × línea: con **una sola** línea de detalle, si `quantity_override` (KOVO) supera
 * la suma de cantidades en líneas, se usa el override (misma idea que «cantidad final» en Motico).
 */
function quantityForMoticoProductCostLine(li, order, detail) {
  const lineQtyRaw = Number.parseInt(String(li?.quantity ?? 0), 10);
  const lineQty = Number.isFinite(lineQtyRaw) && lineQtyRaw > 0 ? lineQtyRaw : 0;
  if (!Array.isArray(detail) || detail.length !== 1) return lineQty;
  let sumLines = 0;
  for (const x of detail) {
    const q = Number.parseInt(String(x?.quantity ?? 0), 10);
    if (Number.isFinite(q) && q > 0) sumLines += q;
  }
  const headRaw = order?.quantity_override;
  const headOv =
    headRaw != null && headRaw !== '' && Number.isFinite(Number(headRaw)) && Number(headRaw) > 0
      ? Number(headRaw)
      : null;
  if (headOv != null && headOv > sumLines) return headOv;
  return lineQty;
}

/**
 * Suma (costo producto Motico en inventario) × cantidad por línea (`manual_product_price_motico`).
 * @returns {number|null} total o null si no hay ninguna línea con costo Motico configurado.
 */
function calculateOrderMoticoProductCost(order, pricingMap, titleToProductIdMap) {
  const detail = Array.isArray(order?.lineItemsDetail) ? order.lineItemsDetail : [];
  let total = 0;
  let matched = false;
  for (const li of detail) {
    if (!li || typeof li !== 'object') continue;
    let pid = Number(li.product_id);
    if (!Number.isFinite(pid) || pid <= 0) {
      const key = normalizeLineItemLookupKey(li.title || li.name || '');
      if (key && titleToProductIdMap instanceof Map) {
        const mappedPid = Number(titleToProductIdMap.get(key));
        if (Number.isFinite(mappedPid) && mappedPid > 0) pid = mappedPid;
      }
    }
    if (!Number.isFinite(pid) || pid <= 0) continue;
    const qty = quantityForMoticoProductCostLine(li, order, detail);
    if (!Number.isFinite(qty) || qty <= 0) continue;
    const pricing = pricingMap.get(pid);
    const unitMotico =
      pricing?.manual_product_price_motico != null && Number.isFinite(Number(pricing.manual_product_price_motico))
        ? Number(pricing.manual_product_price_motico)
        : null;
    if (unitMotico != null) {
      total += unitMotico * qty;
      matched = true;
    }
  }
  if (!matched && detail.length === 0 && Array.isArray(order?.productIds) && order.productIds.length === 1) {
    const pid = Number(order.productIds[0]);
    if (Number.isFinite(pid) && pid > 0) {
      const pricing = pricingMap.get(pid);
      const unitMotico =
        pricing?.manual_product_price_motico != null && Number.isFinite(Number(pricing.manual_product_price_motico))
          ? Number(pricing.manual_product_price_motico)
          : null;
      if (unitMotico != null) {
        const qEff = effectiveOrderProductQuantityForGanancia(order, null);
        const qty =
          Number.isFinite(qEff) && qEff > 0
            ? qEff
            : (() => {
                const qtyRaw = Number.parseInt(String(order.defaultQuantity ?? order.shopifyQuantity ?? 1), 10);
                return Number.isFinite(qtyRaw) && qtyRaw > 0 ? qtyRaw : 1;
              })();
        total += unitMotico * qty;
        matched = true;
      }
    }
  }
  return matched ? total : null;
}

/**
 * Flete Motico del inventario (`manual_avg_freight_price_motico`): un valor por producto en el pedido;
 * si hay varios productos, se promedia (misma idea que `manual_avg_freight_price` en costes manuales).
 * @returns {number|null} valor por pedido o null si ningún producto del pedido tiene flete Motico configurado.
 */
function calculateOrderMoticoFreightCost(order, pricingMap, titleToProductIdMap) {
  const detail = Array.isArray(order?.lineItemsDetail) ? order.lineItemsDetail : [];
  const freightByProduct = new Map();
  for (const li of detail) {
    if (!li || typeof li !== 'object') continue;
    let pid = Number(li.product_id);
    if (!Number.isFinite(pid) || pid <= 0) {
      const key = normalizeLineItemLookupKey(li.title || li.name || '');
      if (key && titleToProductIdMap instanceof Map) {
        const mappedPid = Number(titleToProductIdMap.get(key));
        if (Number.isFinite(mappedPid) && mappedPid > 0) pid = mappedPid;
      }
    }
    if (!Number.isFinite(pid) || pid <= 0) continue;
    const qty = Number.parseInt(String(li.quantity ?? 0), 10);
    if (!Number.isFinite(qty) || qty <= 0) continue;
    const pricing = pricingMap.get(pid);
    const fl =
      pricing?.manual_avg_freight_price_motico != null &&
      Number.isFinite(Number(pricing.manual_avg_freight_price_motico))
        ? Number(pricing.manual_avg_freight_price_motico)
        : null;
    if (fl != null && !freightByProduct.has(pid)) {
      freightByProduct.set(pid, fl);
    }
  }
  if (freightByProduct.size > 0) {
    let sum = 0;
    for (const v of freightByProduct.values()) sum += v;
    return sum / freightByProduct.size;
  }
  if (detail.length === 0 && Array.isArray(order?.productIds) && order.productIds.length === 1) {
    const pid = Number(order.productIds[0]);
    if (Number.isFinite(pid) && pid > 0) {
      const pricing = pricingMap.get(pid);
      const fl =
        pricing?.manual_avg_freight_price_motico != null &&
        Number.isFinite(Number(pricing.manual_avg_freight_price_motico))
          ? Number(pricing.manual_avg_freight_price_motico)
          : null;
      if (fl != null) return fl;
    }
  }
  return null;
}

/**
 * Reparte ventas, costos y flete del pedido entre productos (líneas) por participación en ingreso de líneas.
 * @param {object|null|undefined} orderLocalFields fila `shopify_order_local_fields` (incl. price_override).
 */
function gananciaProductContributionsForOrder(order, pricingMap, titleToProductIdMap, orderLocalFields) {
  const amt = resolveOrderRevenueAmount(order, orderLocalFields);
  if (!Number.isFinite(amt) || amt < 0) return null;
  const costs = calculateOrderManualCosts(order, pricingMap, titleToProductIdMap, orderLocalFields);
  const effPct = Number.isFinite(costs.deliveryEffectivenessPct) ? costs.deliveryEffectivenessPct : 100;
  const orderVentasEntregadas = amt * (effPct / 100);
  const detail = Array.isArray(order?.lineItemsDetail) ? order.lineItemsDetail : [];
  const lines = [];
  for (const li of detail) {
    if (!li || typeof li !== 'object') continue;
    let pid = Number(li.product_id);
    if (!Number.isFinite(pid) || pid <= 0) {
      const keyT = normalizeLineItemLookupKey(li.title || li.name || '');
      if (keyT && titleToProductIdMap instanceof Map) {
        const mappedPid = Number(titleToProductIdMap.get(keyT));
        if (Number.isFinite(mappedPid) && mappedPid > 0) pid = mappedPid;
      }
    }
    const qty = Number.parseInt(String(li.quantity ?? 0), 10);
    if (!Number.isFinite(qty) || qty <= 0) continue;
    const price = parseFloat(String(li.price ?? '0').replace(',', '.'));
    const lineRev = Number.isFinite(price) && price >= 0 ? price * qty : 0;
    const label = String(li.title || li.name || 'Producto').trim() || 'Producto';
    const pk = Number.isFinite(pid) && pid > 0 ? `p:${pid}` : `t:${normalizeLineItemLookupKey(label)}`;
    lines.push({ pk, label, qty, lineRev, pid: Number.isFinite(pid) && pid > 0 ? pid : null });
  }
  if (!lines.length) {
    const uniquePids = [
      ...new Set(
        (Array.isArray(order?.productIds) ? order.productIds : [])
          .map((id) => Number(id))
          .filter((n) => Number.isFinite(n) && n > 0),
      ),
    ];
    if (uniquePids.length === 1) {
      const pid = uniquePids[0];
      let label = 'Producto';
      for (const li of detail) {
        const t = String(li?.title || li?.name || '').trim();
        if (t) {
          label = t;
          break;
        }
      }
      return {
        contrib: new Map([
          [
            `p:${pid}`,
            {
              label,
              product_id: pid,
              ventas_despachadas: amt,
              ventas_entregadas: orderVentasEntregadas,
              costo_producto: costs.productCost,
              costo_entregado: costs.productDeliveredCost,
              flete: costs.avgFreightCost,
              qty: effectiveOrderProductQuantityForGanancia(order, orderLocalFields),
              pedidos: 1,
            },
          ],
        ]),
      };
    }
    const k = '__sin_lineas__';
    return {
      contrib: new Map([
        [
          k,
          {
            label: 'Sin líneas / otro',
            product_id: null,
            ventas_despachadas: amt,
            ventas_entregadas: orderVentasEntregadas,
            costo_producto: costs.productCost,
            costo_entregado: costs.productDeliveredCost,
            flete: costs.avgFreightCost,
            qty: 0,
            pedidos: 1,
          },
        ],
      ]),
    };
  }
  let totalRev = 0;
  for (const L of lines) totalRev += L.lineRev;
  const n = lines.length;
  const contrib = new Map();
  for (const L of lines) {
    const share = totalRev > 0 ? L.lineRev / totalRev : 1 / n;
    const vd = share * amt;
    const ve = share * orderVentasEntregadas;
    const fl = share * costs.avgFreightCost;
    const pricing = L.pid != null ? pricingMap.get(L.pid) : null;
    const lineEffRaw = pricing?.delivery_effectiveness_pct;
    const lineEff =
      lineEffRaw != null && Number.isFinite(Number(lineEffRaw))
        ? Math.min(100, Math.max(0, Number(lineEffRaw)))
        : 100;
    let lineProductCost = 0;
    let lineCostDelivered = 0;
    if (pricing?.manual_product_price != null && Number.isFinite(pricing.manual_product_price)) {
      lineProductCost = pricing.manual_product_price * L.qty;
      lineCostDelivered = lineProductCost * (lineEff / 100);
    }
    const prev = contrib.get(L.pk);
    if (prev) {
      prev.ventas_despachadas += vd;
      prev.ventas_entregadas += ve;
      prev.costo_producto += lineProductCost;
      prev.costo_entregado += lineCostDelivered;
      prev.flete += fl;
      prev.qty += L.qty;
    } else {
      contrib.set(L.pk, {
        label: L.label,
        product_id: L.pid,
        ventas_despachadas: vd,
        ventas_entregadas: ve,
        costo_producto: lineProductCost,
        costo_entregado: lineCostDelivered,
        flete: fl,
        qty: L.qty,
        pedidos: 1,
      });
    }
  }
  return { contrib };
}

function gananciaMergeProductDay(innerMap, contrib) {
  if (!contrib || !(contrib instanceof Map)) return;
  for (const [pk, row] of contrib) {
    const cur = innerMap.get(pk) || {
      label: row.label,
      product_id: row.product_id,
      ventas_despachadas: 0,
      ventas_entregadas: 0,
      costo_producto: 0,
      costo_entregado: 0,
      flete: 0,
      qty: 0,
      pedidos: 0,
    };
    cur.label = row.label || cur.label;
    if (row.product_id != null) cur.product_id = row.product_id;
    cur.ventas_despachadas += Number(row.ventas_despachadas) || 0;
    cur.ventas_entregadas += Number(row.ventas_entregadas) || 0;
    cur.costo_producto += Number(row.costo_producto) || 0;
    cur.costo_entregado += Number(row.costo_entregado) || 0;
    cur.flete += Number(row.flete) || 0;
    cur.qty += Number(row.qty) || 0;
    cur.pedidos += Number(row.pedidos) || 0;
    innerMap.set(pk, cur);
  }
}

/**
 * Unifica entradas `p:ID` y `t:título` del mismo producto para que el filtro por producto
 * refleje las mismas ventas que la vista "Todos".
 */
function consolidateGananciaProductDayInner(innerMap, titleToProductIdMap) {
  if (!innerMap || !(innerMap instanceof Map) || innerMap.size === 0) return innerMap;
  const out = new Map();
  const titleMap = titleToProductIdMap instanceof Map ? titleToProductIdMap : new Map();
  for (const [pk, row] of innerMap) {
    if (!row || typeof row !== 'object') continue;
    let pid = row.product_id != null ? Number(row.product_id) : NaN;
    if (!Number.isFinite(pid) || pid <= 0) {
      const labelKey = normalizeLineItemLookupKey(row.label || '');
      if (labelKey && titleMap.has(labelKey)) {
        pid = Number(titleMap.get(labelKey));
      }
    }
    const mergeKey = Number.isFinite(pid) && pid > 0 ? `p:${pid}` : String(pk || '__otro__');
    const cur = out.get(mergeKey) || {
      label: row.label,
      product_id: Number.isFinite(pid) && pid > 0 ? pid : row.product_id ?? null,
      ventas_despachadas: 0,
      ventas_entregadas: 0,
      costo_producto: 0,
      costo_entregado: 0,
      flete: 0,
      qty: 0,
      pedidos: 0,
    };
    cur.label = row.label || cur.label;
    if (Number.isFinite(pid) && pid > 0) cur.product_id = pid;
    else if (row.product_id != null && cur.product_id == null) cur.product_id = row.product_id;
    cur.ventas_despachadas += Number(row.ventas_despachadas) || 0;
    cur.ventas_entregadas += Number(row.ventas_entregadas) || 0;
    cur.costo_producto += Number(row.costo_producto) || 0;
    cur.costo_entregado += Number(row.costo_entregado) || 0;
    cur.flete += Number(row.flete) || 0;
    cur.qty += Number(row.qty) || 0;
    cur.pedidos += Number(row.pedidos) || 0;
    out.set(mergeKey, cur);
  }
  return out;
}

function cloneGananciaProductSlice(row) {
  return {
    label: row.label,
    product_id: row.product_id ?? null,
    ventas_despachadas: Number(row.ventas_despachadas) || 0,
    ventas_entregadas: Number(row.ventas_entregadas) || 0,
    costo_producto: Number(row.costo_producto) || 0,
    costo_entregado: Number(row.costo_entregado) || 0,
    flete: Number(row.flete) || 0,
    qty: Number(row.qty) || 0,
    pedidos: Number(row.pedidos) || 0,
  };
}

function mergeGananciaProductSliceInto(target, source, share = 1, opts = {}) {
  const addPedidos = opts.addPedidos !== false;
  const s = share != null && Number.isFinite(Number(share)) ? Number(share) : 1;
  target.ventas_despachadas += (Number(source.ventas_despachadas) || 0) * s;
  target.ventas_entregadas += (Number(source.ventas_entregadas) || 0) * s;
  target.costo_producto += (Number(source.costo_producto) || 0) * s;
  target.costo_entregado += (Number(source.costo_entregado) || 0) * s;
  target.flete += (Number(source.flete) || 0) * s;
  target.qty += (Number(source.qty) || 0) * s;
  if (addPedidos) target.pedidos += (Number(source.pedidos) || 0) * s;
}

function parseJsonProductIdList(raw) {
  const arr = Array.isArray(raw) ? raw : [];
  const out = [];
  const seen = new Set();
  for (const x of arr) {
    const n = Number.parseInt(String(x), 10);
    if (!Number.isFinite(n) || n <= 0 || seen.has(n)) continue;
    seen.add(n);
    out.push(n);
  }
  return out;
}

async function loadMetaCampaignProductLinkConfig(organizationId) {
  const primaryProductIds = new Set();
  const complementaryProductIds = new Set();
  /** @type {Map<number, number>} */
  const complementaryToPrimary = new Map();
  /** @type {Map<number, Set<number>>} */
  const primaryToComplementaryIds = new Map();
  try {
    const linksRows = await pool.query(
      `SELECT product_ids, complementary_product_ids FROM meta_campaign_product_links WHERE organization_id = $1`,
      [organizationId],
    );
    for (const r of linksRows.rows) {
      const primaries = parseJsonProductIdList(r.product_ids);
      const comps = parseJsonProductIdList(r.complementary_product_ids);
      const defaultPrimary = primaries[0] ?? null;
      for (const p of primaries) {
        primaryProductIds.add(p);
        if (comps.length) {
          if (!primaryToComplementaryIds.has(p)) primaryToComplementaryIds.set(p, new Set());
          for (const c of comps) primaryToComplementaryIds.get(p).add(c);
        }
      }
      for (const c of comps) {
        if (primaryProductIds.has(c)) continue;
        complementaryProductIds.add(c);
        if (defaultPrimary != null && !complementaryToPrimary.has(c)) {
          complementaryToPrimary.set(c, defaultPrimary);
        }
      }
    }
  } catch (e) {
    if (e && e.code === '42P01') {
      return {
        primaryProductIds,
        complementaryProductIds,
        complementaryToPrimary,
        primaryToComplementaryIds,
      };
    }
    console.error('[ganancia-diaria] loadMetaCampaignProductLinkConfig:', e);
    return {
      primaryProductIds,
      complementaryProductIds,
      complementaryToPrimary,
      primaryToComplementaryIds,
    };
  }
  return { primaryProductIds, complementaryProductIds, complementaryToPrimary, primaryToComplementaryIds };
}

/** @deprecated use loadMetaCampaignProductLinkConfig */
async function loadMetaCampaignPrimaryProductIds(organizationId) {
  const cfg = await loadMetaCampaignProductLinkConfig(organizationId);
  return cfg.primaryProductIds;
}

function enrichContribRowProductIds(contrib, titleToProductIdMap) {
  if (!contrib || !(contrib instanceof Map)) return contrib;
  for (const row of contrib.values()) {
    if (!row || typeof row !== 'object') continue;
    let pid = row.product_id != null ? Number(row.product_id) : NaN;
    if (!Number.isFinite(pid) || pid <= 0) {
      const labelKey = normalizeLineItemLookupKey(row.label || '');
      if (labelKey && titleToProductIdMap instanceof Map && titleToProductIdMap.has(labelKey)) {
        pid = Number(titleToProductIdMap.get(labelKey));
        if (Number.isFinite(pid) && pid > 0) row.product_id = pid;
      }
    }
  }
  return contrib;
}

function resolveComplementaryTargetPrimary(compPid, primaries, linkConfig, hintedPrimary = null) {
  if (hintedPrimary != null && Number.isFinite(Number(hintedPrimary)) && Number(hintedPrimary) > 0) {
    return Number(hintedPrimary);
  }
  const compNum = compPid != null ? Number(compPid) : NaN;
  if (Number.isFinite(compNum) && compNum > 0) {
    for (const [, row] of primaries) {
      const primaryPid = Number(row.product_id);
      if (!Number.isFinite(primaryPid) || primaryPid <= 0) continue;
      const compSet = linkConfig?.primaryToComplementaryIds?.get(primaryPid);
      if (compSet && compSet.has(compNum)) return primaryPid;
    }
    const mapped = linkConfig?.complementaryToPrimary?.get(compNum);
    if (mapped != null && linkConfig?.primaryProductIds?.has(Number(mapped))) return Number(mapped);
  }
  if (primaries.length === 1) {
    const only = Number(primaries[0][1].product_id);
    if (Number.isFinite(only) && only > 0) return only;
  }
  return null;
}

function classifyOrderContribForRollup(contrib, linkConfig) {
  const primaryProductIds = linkConfig?.primaryProductIds || new Set();
  const complementaryProductIds = linkConfig?.complementaryProductIds || new Set();
  const primaryToComplementaryIds = linkConfig?.primaryToComplementaryIds || new Map();

  const primaryPidsInOrder = new Set();
  for (const [, row] of contrib) {
    const pid = row.product_id != null ? Number(row.product_id) : null;
    if (pid && primaryProductIds.has(pid)) primaryPidsInOrder.add(pid);
  }

  /** @type {Map<number, number>} */
  const assignedCompsForOrder = new Map();
  for (const primaryPid of primaryPidsInOrder) {
    const compSet = primaryToComplementaryIds.get(primaryPid);
    if (!compSet) continue;
    for (const compPid of compSet) {
      if (!assignedCompsForOrder.has(compPid)) assignedCompsForOrder.set(compPid, primaryPid);
    }
  }

  const primaries = [];
  /** @type {[string, object, number | null][]} */
  const explicitComps = [];
  const implicitComps = [];

  for (const [pk, row] of contrib) {
    const pid = row.product_id != null ? Number(row.product_id) : null;
    const assignedPrimary = pid ? assignedCompsForOrder.get(pid) : null;
    const isGlobalComp = pid && complementaryProductIds.has(pid);

    if (assignedPrimary != null || isGlobalComp) {
      explicitComps.push([pk, row, assignedPrimary ?? null]);
    } else if (pid && primaryProductIds.has(pid)) {
      primaries.push([pk, row]);
    } else {
      implicitComps.push([pk, row]);
    }
  }

  return { primaries, explicitComps, implicitComps, assignedCompsForOrder };
}

function matchLineToAssignedCompPid(row, primaryPid, linkConfig, assignedCompTitleToPid, titleToProductIdMap) {
  const compSet =
    primaryPid != null ? linkConfig?.primaryToComplementaryIds?.get(Number(primaryPid)) : null;
  if (!compSet || !compSet.size) return null;

  let pid = row.product_id != null ? Number(row.product_id) : NaN;
  const labelKey = normalizeLineItemLookupKey(row.label || '');

  if (Number.isFinite(pid) && pid > 0 && compSet.has(pid)) return pid;

  if (labelKey && assignedCompTitleToPid instanceof Map && assignedCompTitleToPid.has(labelKey)) {
    const matched = Number(assignedCompTitleToPid.get(labelKey));
    if (Number.isFinite(matched) && compSet.has(matched)) return matched;
  }

  if (labelKey && titleToProductIdMap instanceof Map && titleToProductIdMap.has(labelKey)) {
    const mapped = Number(titleToProductIdMap.get(labelKey));
    if (Number.isFinite(mapped) && mapped > 0 && compSet.has(mapped)) return mapped;
  }

  if (Number.isFinite(pid) && pid > 0 && compSet.has(pid)) return pid;
  return null;
}

function applyAssignedCompPidToRow(row, compPid) {
  if (!row || compPid == null || !Number.isFinite(Number(compPid))) return;
  row.product_id = Number(compPid);
}

/** Agrupa complementarios (explícitos o del pedido) dentro del producto principal vinculado a campaña Meta. */
function rollupOrderContribToPrimaryProducts(
  contrib,
  linkConfig,
  titleToProductIdMap,
  assignedCompTitleToPid,
) {
  const primaryProductIds = linkConfig?.primaryProductIds;
  if (!contrib || !(contrib instanceof Map) || !primaryProductIds || primaryProductIds.size === 0) {
    return { contrib, complementaryAllocations: [] };
  }

  enrichContribRowProductIds(contrib, titleToProductIdMap);
  let { primaries, explicitComps, implicitComps, assignedCompsForOrder } = classifyOrderContribForRollup(
    contrib,
    linkConfig,
  );

  const implicitRemaining = [];
  for (const [pk, row] of implicitComps) {
    let pid = row.product_id != null ? Number(row.product_id) : NaN;
    if (!Number.isFinite(pid) || pid <= 0) {
      const labelKey = normalizeLineItemLookupKey(row.label || '');
      if (labelKey && titleToProductIdMap instanceof Map && titleToProductIdMap.has(labelKey)) {
        pid = Number(titleToProductIdMap.get(labelKey));
        if (Number.isFinite(pid) && pid > 0) row.product_id = pid;
      }
    }
    const assignedPrimary =
      Number.isFinite(pid) && pid > 0 ? assignedCompsForOrder.get(pid) ?? null : null;
    if (assignedPrimary != null) {
      explicitComps.push([pk, row, assignedPrimary]);
    } else {
      implicitRemaining.push([pk, row]);
    }
  }
  implicitComps = implicitRemaining;

  if (!explicitComps.length && !implicitComps.length) {
    return { contrib, complementaryAllocations: [] };
  }

  const out = new Map();
  for (const [pk, row] of primaries) {
    out.set(pk, cloneGananciaProductSlice(row));
  }

  const ensurePrimaryTarget = (primaryPid, hintLabel) => {
    const nPid = Number(primaryPid);
    if (!Number.isFinite(nPid) || nPid <= 0) return null;
    const mergeKey = `p:${nPid}`;
    if (!out.has(mergeKey)) {
      out.set(mergeKey, {
        label: String(hintLabel || `Producto ${nPid}`),
        product_id: nPid,
        ventas_despachadas: 0,
        ventas_entregadas: 0,
        costo_producto: 0,
        costo_entregado: 0,
        flete: 0,
        qty: 0,
        pedidos: 0,
      });
    }
    return out.get(mergeKey);
  };

  const complementaryAllocations = [];

  const rollCompIntoPrimary = (comp, targetPid, share, addPedidos) => {
    const primaryRow = primaries.find(([, r]) => Number(r.product_id) === Number(targetPid))?.[1];
    const target = ensurePrimaryTarget(targetPid, primaryRow?.label);
    if (!target) return;
    mergeGananciaProductSliceInto(target, comp, share, { addPedidos });
    complementaryAllocations.push({
      primaryPid: targetPid,
      comp: cloneGananciaProductSlice(comp),
      share,
    });
  };

  for (const [, comp, hintedPrimary] of explicitComps) {
    const compPid = comp.product_id != null ? Number(comp.product_id) : null;
    let targetPid = resolveComplementaryTargetPrimary(compPid, primaries, linkConfig, hintedPrimary);
    if (targetPid == null) {
      // Complementario sin principal en este pedido: conservar como producto propio.
      const keepKey =
        Number.isFinite(Number(compPid)) && Number(compPid) > 0 ? `p:${Number(compPid)}` : `t:${normalizeLineItemLookupKey(comp.label || '')}`;
      if (!out.has(keepKey)) out.set(keepKey, cloneGananciaProductSlice(comp));
      continue;
    }
    const matchedAssigned = matchLineToAssignedCompPid(
      comp,
      targetPid,
      linkConfig,
      assignedCompTitleToPid,
      titleToProductIdMap,
    );
    if (matchedAssigned != null) applyAssignedCompPidToRow(comp, matchedAssigned);
    const addPedidos = primaries.length === 0;
    rollCompIntoPrimary(comp, targetPid, 1, addPedidos);
  }

  let pedidosAssigned = false;
  for (const row of out.values()) {
    if (!pedidosAssigned && row.pedidos > 0) {
      row.pedidos = 1;
      pedidosAssigned = true;
    } else if (pedidosAssigned) {
      row.pedidos = 0;
    }
  }

  // Productos no vinculados (p. ej. SKUs nuevos) NO se absorben en el principal:
  // deben aparecer con sus propias métricas en ganancia diaria.
  for (const [pk, row] of implicitComps) {
    const keepKey = pk || `t:${normalizeLineItemLookupKey(row?.label || '')}`;
    if (!out.has(keepKey)) out.set(keepKey, cloneGananciaProductSlice(row));
  }

  if (!out.size) {
    return { contrib, complementaryAllocations };
  }

  return { contrib: out, complementaryAllocations };
}

function accumulateComplementaryDetailGlobal(globalMap, primaryPid, compRow, share = 1) {
  const pid = Number(primaryPid);
  if (!Number.isFinite(pid) || pid <= 0) return;
  if (!globalMap.has(pid)) globalMap.set(pid, new Map());
  const inner = globalMap.get(pid);
  const compPid = compRow.product_id != null ? Number(compRow.product_id) : null;
  const labelKey = normalizeLineItemLookupKey(compRow.label || '');
  const compKey =
    compPid && Number.isFinite(compPid) && compPid > 0 ? `p:${compPid}` : `t:${labelKey || compRow.label || 'otro'}`;
  const cur = inner.get(compKey) || {
    label: String(compRow.label || 'Complementario'),
    product_id: compPid && Number.isFinite(compPid) ? compPid : null,
    ventas_despachadas: 0,
    ventas_entregadas: 0,
    costo_producto: 0,
    costo_producto_entregado: 0,
    costo_flete: 0,
    cantidad: 0,
    pedidos: 0,
  };
  const s = share != null && Number.isFinite(Number(share)) ? Number(share) : 1;
  cur.ventas_despachadas += (Number(compRow.ventas_despachadas) || 0) * s;
  cur.ventas_entregadas += (Number(compRow.ventas_entregadas) || 0) * s;
  cur.costo_producto += (Number(compRow.costo_producto) || 0) * s;
  cur.costo_producto_entregado += (Number(compRow.costo_entregado) || 0) * s;
  cur.costo_flete += (Number(compRow.flete) || 0) * s;
  cur.cantidad += (Number(compRow.qty) || 0) * s;
  inner.set(compKey, cur);
}

/** Unifica claves t:título y p:id del detalle complementario para no duplicar filas en cero. */
function normalizeComplementaryDetailGlobalKeys(globalMap, titleToProductIdMap, labelByPid) {
  if (!globalMap || !(globalMap instanceof Map)) return;
  for (const [primaryPid, inner] of globalMap) {
    if (!inner || !(inner instanceof Map)) continue;
    const merged = new Map();
    for (const [key, row] of inner) {
      if (!row || typeof row !== 'object') continue;
      let pid = row.product_id != null ? Number(row.product_id) : NaN;
      if (!Number.isFinite(pid) || pid <= 0) {
        const labelKey = normalizeLineItemLookupKey(row.label || '');
        if (labelKey && titleToProductIdMap instanceof Map && titleToProductIdMap.has(labelKey)) {
          pid = Number(titleToProductIdMap.get(labelKey));
        }
      }
      const mergeKey = Number.isFinite(pid) && pid > 0 ? `p:${pid}` : String(key || '__otro__');
      const cur = merged.get(mergeKey) || {
        label: row.label,
        product_id: Number.isFinite(pid) && pid > 0 ? pid : row.product_id ?? null,
        ventas_despachadas: 0,
        ventas_entregadas: 0,
        costo_producto: 0,
        costo_producto_entregado: 0,
        costo_flete: 0,
        cantidad: 0,
        pedidos: 0,
      };
      const catalogLabel =
        Number.isFinite(pid) && pid > 0 && labelByPid instanceof Map ? labelByPid.get(pid) : null;
      cur.label = String(catalogLabel || row.label || cur.label);
      if (Number.isFinite(pid) && pid > 0) cur.product_id = pid;
      cur.ventas_despachadas += Number(row.ventas_despachadas) || 0;
      cur.ventas_entregadas += Number(row.ventas_entregadas) || 0;
      cur.costo_producto += Number(row.costo_producto) || 0;
      cur.costo_producto_entregado += Number(row.costo_producto_entregado) || 0;
      cur.costo_flete += Number(row.costo_flete) || 0;
      cur.cantidad += Number(row.cantidad) || 0;
      cur.pedidos += Number(row.pedidos) || 0;
      merged.set(mergeKey, cur);
    }
    globalMap.set(primaryPid, merged);
  }
}

function complementaryDetailGlobalToJson(globalMap) {
  const out = {};
  for (const [primaryPid, inner] of globalMap) {
    out[String(primaryPid)] = [...inner.values()].map((r) => ({
      label: r.label,
      product_id: r.product_id,
      ventas_despachadas: Math.round(r.ventas_despachadas * 100) / 100,
      ventas_entregadas: Math.round(r.ventas_entregadas * 100) / 100,
      costo_producto: Math.round(r.costo_producto * 100) / 100,
      costo_producto_entregado: Math.round(r.costo_producto_entregado * 100) / 100,
      costo_flete: Math.round(r.costo_flete * 100) / 100,
      cantidad: Math.round(r.cantidad * 100) / 100,
    }));
  }
  return out;
}

/** Incluye complementarios asignados en campañas Meta aunque no tengan ventas en el rango. */
function ensureAssignedComplementaryProductsInGlobal(globalMap, primaryToComplementaryIds, labelByPid) {
  if (!primaryToComplementaryIds || !(primaryToComplementaryIds instanceof Map)) return;
  for (const [primaryPid, compSet] of primaryToComplementaryIds) {
    const primaryNum = Number(primaryPid);
    if (!Number.isFinite(primaryNum) || primaryNum <= 0 || !compSet || !compSet.size) continue;
    if (!globalMap.has(primaryNum)) globalMap.set(primaryNum, new Map());
    const inner = globalMap.get(primaryNum);
    for (const compPid of compSet) {
      const compNum = Number(compPid);
      if (!Number.isFinite(compNum) || compNum <= 0) continue;
      const compKey = `p:${compNum}`;
      const labelFromCatalog = labelByPid instanceof Map ? labelByPid.get(compNum) : null;
      if (!inner.has(compKey)) {
        inner.set(compKey, {
          label: String(labelFromCatalog || `Producto ${compNum}`),
          product_id: compNum,
          ventas_despachadas: 0,
          ventas_entregadas: 0,
          costo_producto: 0,
          costo_producto_entregado: 0,
          costo_flete: 0,
          cantidad: 0,
          pedidos: 0,
        });
      } else if (labelFromCatalog) {
        const cur = inner.get(compKey);
        if (cur && (!cur.label || /^Producto \d+$/.test(String(cur.label)))) {
          cur.label = String(labelFromCatalog);
        }
      }
    }
  }
}

async function loadShopifyProductTitlesByIds(organizationId, productIds) {
  /** @type {Map<number, string>} */
  const out = new Map();
  const uniq = [...new Set(productIds.map((id) => Number(id)).filter((n) => Number.isFinite(n) && n > 0))];
  if (!uniq.length) return out;
  try {
    const row = await getActiveShopifyConnection(pool, organizationId);
    if (!row) return out;
    await Promise.all(
      uniq.map(async (pid) => {
        try {
          const r = await shopifyRequest(row.shop_domain, row.access_token, `products/${pid}.json`);
          if (r.ok && r.data?.product?.title) {
            out.set(pid, String(r.data.product.title).trim());
          }
        } catch {
          /* omitir producto individual */
        }
      }),
    );
  } catch (e) {
    console.error('[ganancia-diaria] loadShopifyProductTitlesByIds:', e);
  }
  return out;
}

/**
 * Unidades de producto para ganancia diaria (tabla / totales): misma prioridad que Motico "cantidad final".
 * Suma cantidades de líneas si hay alguna > 0; si no, override (shopify_order_local_fields o pedido manual);
 * luego defaultQuantity / shopifyQuantity.
 */
function effectiveOrderProductQuantityForGanancia(order, localFieldsRow) {
  const detail = Array.isArray(order?.lineItemsDetail) ? order.lineItemsDetail : [];
  let fromLines = 0;
  for (const li of detail) {
    const q = Number.parseInt(String(li?.quantity ?? 0), 10);
    if (Number.isFinite(q) && q > 0) fromLines += q;
  }
  if (fromLines > 0) return fromLines;
  let qo = null;
  if (localFieldsRow) {
    const raw = localFieldsRow.quantity_override;
    if (raw != null && raw !== '' && Number.isFinite(Number(raw))) {
      const n = Number(raw);
      if (Number.isFinite(n) && n > 0) qo = n;
    }
  }
  if (qo == null && order?.quantity_override != null && Number.isFinite(Number(order.quantity_override))) {
    const n = Number(order.quantity_override);
    if (n > 0) qo = n;
  }
  if (qo != null) return qo;
  const def = Number(order?.defaultQuantity ?? 0);
  if (Number.isFinite(def) && def > 0) return def;
  const sq = Number(order?.shopifyQuantity ?? 0);
  return Number.isFinite(sq) && sq > 0 ? sq : 0;
}

function shopifyConfigured() {
  return Boolean(SHOPIFY_API_KEY && SHOPIFY_API_SECRET && SHOPIFY_REDIRECT_URI);
}

function shopifyMissingEnvKeys() {
  const missing = [];
  if (!SHOPIFY_API_KEY) missing.push('SHOPIFY_API_KEY');
  if (!SHOPIFY_API_SECRET) missing.push('SHOPIFY_API_SECRET');
  if (!SHOPIFY_REDIRECT_URI) missing.push('SHOPIFY_REDIRECT_URI o SHOPIFY_APP_URL');
  return missing;
}

/** Inserta state OAuth y devuelve la URL de autorización en Shopify (dominio myshopify.com). */
async function buildShopifyAuthorizeUrlForOrg(organizationId, shop, oauthAppCreds) {
  const creds = oauthAppCreds || shopifyOAuthApp1Credentials();
  if (!creds.clientId || !creds.clientSecret) {
    throw new Error('shopify_oauth_app_not_configured');
  }
  await cleanupShopifyOauthStates();
  const state = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  await pool.query(
    `INSERT INTO shopify_oauth_states (state, organization_id, shop_domain, expires_at, oauth_client_id)
     VALUES ($1, $2, $3, $4, $5)`,
    [state, organizationId, shop, expiresAt, creds.clientId.replace(/\s/g, '')],
  );
  console.log('State guardado en BD:', { state, shop, expiresAt, oauthClientId: creds.clientId.slice(-6) });
  const redirectUri = SHOPIFY_REDIRECT_URI;
  const params = new URLSearchParams({
    client_id: creds.clientId,
    scope: SHOPIFY_SCOPES,
    redirect_uri: redirectUri,
    state,
  });
  const authUrl = `https://${shop}/admin/oauth/authorize?${params.toString()}`;
  console.log('Redirect URI enviada a Shopify:', redirectUri);
  console.log('Auth URL completa (app slot', creds.appSlot, '):', authUrl.replace(creds.clientId, '····'));
  return authUrl;
}

/**
 * Inicio OAuth: navegación top-level del navegador (sin fetch). El JWT va en query `kovo_token`
 * porque un GET directo no puede enviar header Authorization.
 * Siempre responde con 302 (a Shopify, login o error).
 */
app.get('/api/shopify/auth', async (req, res) => {
  const appBase = (SHOPIFY_APP_URL || '').replace(/\/$/, '');
  const redirectCanalesErr = () =>
    res.redirect(302, appBase ? `${appBase}/canales?shopify=error` : '/canales?shopify=error');
  const redirectLogin = () => res.redirect(302, appBase ? `${appBase}/login` : '/login');

  try {
    const qTok = req.query.kovo_token;
    const qAlt = req.query.token;
    const fromQuery =
      (typeof qTok === 'string' && qTok) || (typeof qAlt === 'string' && qAlt) || null;
    const auth = req.headers.authorization;
    const fromHeader =
      auth && auth.startsWith('Bearer ') ? auth.slice(7) : null;
    const accessToken = fromQuery || fromHeader;

    if (!accessToken) {
      return redirectLogin();
    }

    const session = await loadSessionFromAccessToken(accessToken, req);
    if (session === 'jwt' || session === 'user') {
      return redirectCanalesErr();
    }

    if (!SHOPIFY_REDIRECT_URI) {
      console.warn('[shopify auth] Falta SHOPIFY_REDIRECT_URI o SHOPIFY_APP_URL');
      return redirectCanalesErr();
    }

    const shop = sanitizeShopDomain(req.query.shop);
    if (!shop) {
      return redirectCanalesErr();
    }

    const appQuery = req.query.app;
    const oauthApp = resolveShopifyOAuthAppFromAuthQuery(appQuery);
    if (!oauthApp || !oauthApp.clientId || !oauthApp.clientSecret) {
      if (String(Array.isArray(appQuery) ? appQuery[0] : appQuery || '').trim() === '2') {
        console.warn('[shopify auth] App 2 OAuth no configurada (SHOPIFY_API_KEY_2 / SHOPIFY_API_SECRET_2)');
      } else {
        console.warn('[shopify auth] OAuth no configurado:', shopifyMissingEnvKeys().join(', '));
      }
      return redirectCanalesErr();
    }

    console.log('[shopify auth] inicio OAuth', {
      appQuery: Array.isArray(appQuery) ? appQuery[0] : appQuery,
      appSlot: oauthApp.appSlot,
      clientIdSuffix: oauthApp.clientId.slice(-6),
      shop,
      organizationId: req.organizationId,
    });

    const authorizeUrl = await buildShopifyAuthorizeUrlForOrg(req.organizationId, shop, oauthApp);
    return res.redirect(302, authorizeUrl);
  } catch (e) {
    console.error('[shopify auth]', e);
    return redirectCanalesErr();
  }
});

/** Callback OAuth de Shopify: sin verifyToken (Shopify redirige el navegador sin Bearer). */
app.get('/api/shopify/callback', async (req, res) => {
  const base = SHOPIFY_APP_URL || '';
  const redirectErr = () => res.redirect(302, `${base}/canales?shopify=error`);
  const redirectOk = () => res.redirect(302, `${base}/canales?shopify=connected`);

  console.log('[shopify callback] entrada (raw)', {
    timestamp: new Date().toISOString(),
    method: req.method,
    path: req.path,
    originalUrl: req.originalUrl,
    query: req.query,
    queryJson: JSON.stringify(req.query),
  });

  try {
    if (!shopifyConfigured() && !shopifyApp2Configured()) {
      console.log('[shopify callback] fail: falta configuración OAuth (App 1 y App 2)');
      return redirectErr();
    }

    console.log(
      '[shopify callback] SHOPIFY_REDIRECT_URI efectivo (debe coincidir carácter a carácter con la URL en Shopify Partner):',
      SHOPIFY_REDIRECT_URI || '(vacío)',
    );

    const query = req.query;
    const code = query.code;
    const shop = sanitizeShopDomain(query.shop);
    const state = query.state;

    if (!code || !shop || !state) {
      console.log('[shopify callback] fail: falta code, shop normalizado o state', {
        hasCode: Boolean(code),
        shop,
        hasState: Boolean(state),
      });
      return redirectErr();
    }

    console.log('[shopify callback] antes de verificar state en BD');
    let rows;
    try {
      const result = await pool.query(
        `SELECT organization_id, shop_domain, oauth_client_id FROM shopify_oauth_states WHERE state = $1 AND expires_at > now()`,
        [state],
      );
      rows = result.rows;
    } catch (dbErr) {
      console.error('[shopify callback] error en consulta shopify_oauth_states:', dbErr.code, dbErr.message);
      if (dbErr.code === '42P01') {
        console.error(
          '[shopify callback] la tabla shopify_oauth_states no existe: aplica backend/db/schema.sql o reinicia el backend para que initDb la cree (IF NOT EXISTS).',
        );
      }
      throw dbErr;
    }

    const stateRow = rows[0];
    if (!stateRow) {
      const stale = await pool.query(
        `SELECT shop_domain, expires_at FROM shopify_oauth_states WHERE state = $1`,
        [state],
      );
      if (stale.rows[0]) {
        console.log('[shopify callback] fail: state caducado (>10 min) o reloj del servidor', {
          expiresAt: stale.rows[0].expires_at,
          nowIso: new Date().toISOString(),
          ventanaMinutos: 10,
        });
      } else {
        console.log(
          '[shopify callback] fail: state no encontrado (otra instancia, limpieza, o flujo no iniciado en este servidor)',
        );
      }
      return redirectErr();
    }

    let oauthApp =
      resolveShopifyOAuthAppByClientId(stateRow.oauth_client_id) ||
      verifyShopifyOAuthCallbackAndResolveApp(query);
    if (!oauthApp) {
      console.log('[shopify callback] fail: HMAC inválido o parámetro hmac ausente');
      return redirectErr();
    }
    if (
      stateRow.oauth_client_id &&
      oauthApp.clientId.replace(/\s/g, '') !== String(stateRow.oauth_client_id).replace(/\s/g, '')
    ) {
      console.warn('[shopify callback] client_id del state no coincide con HMAC; se usa credencial del HMAC');
    }

    console.log('[shopify callback] OAuth app slot', oauthApp.appSlot, 'client_id', oauthApp.clientId.slice(-6));

    const shopInicio = sanitizeShopDomain(stateRow.shop_domain);
    if (shopInicio && shopInicio !== shop) {
      console.warn(
        '[shopify callback] la tienda en el callback difiere de la indicada al conectar (p. ej. otra sesión o tienda de desarrollo); se usa la tienda que devolvió Shopify',
        { indicadoAlIniciar: stateRow.shop_domain, desdeShopify: shop },
      );
    }

    await pool.query(`DELETE FROM shopify_oauth_states WHERE state = $1`, [state]);

    console.log('[shopify callback] antes de intercambiar code por access_token', { shop });
    const tokenRes = await fetch(`https://${shop}/admin/oauth/access_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: oauthApp.clientId,
        client_secret: oauthApp.clientSecret,
        code,
      }),
    });
    const tokenBody = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !tokenBody.access_token) {
      console.error('[shopify callback] fail: respuesta access_token', {
        httpStatus: tokenRes.status,
        body: tokenBody,
      });
      return redirectErr();
    }
    const scopeStr =
      typeof tokenBody.scope === 'string' ? tokenBody.scope : SHOPIFY_SCOPES || '';
    if (await otherShopifyStoreConnected(stateRow.organization_id, shop)) {
      console.warn('[shopify callback] bloqueado: ya hay otra tienda en la empresa', stateRow.organization_id);
      return redirectErr();
    }
    await pool.query(
      `INSERT INTO shopify_connections (organization_id, shop_domain, access_token, scope, status, installed_at, updated_at)
       VALUES ($1, $2, $3, $4, 'connected', now(), now())
       ON CONFLICT (organization_id, shop_domain)
       DO UPDATE SET
         access_token = EXCLUDED.access_token,
         scope = EXCLUDED.scope,
         status = 'connected',
         updated_at = now()`,
      [stateRow.organization_id, shop, protectShopifyToken(tokenBody.access_token), scopeStr],
    );
    await syncOrganizationShopifyDomain(pool, stateRow.organization_id, shop);
    await registerUninstallWebhook(shop, tokenBody.access_token);
    console.log('[shopify callback] OAuth OK, redirigiendo a canales?shopify=connected');
    return redirectOk();
  } catch (e) {
    console.error('[shopify callback] error no capturado antes del redirect:', e);
    return redirectErr();
  }
});

/**
 * Temporal: insertar conexión Shopify manualmente (solo owner/admin de la misma organización).
 * Valida el token offline contra GET /admin/api/2026-04/shop.json antes de persistir.
 */
app.post(
  '/api/shopify/manual-connect',
  verifyToken,
  scopeToOrganization,
  requireRole('owner', 'admin'),
  async (req, res) => {
    try {
      const organizationId = Number(req.body?.organizationId);
      const shop = sanitizeShopDomain(req.body?.shop);
      const accessToken = String(req.body?.accessToken || '').trim();

      if (!Number.isFinite(organizationId) || organizationId <= 0) {
        return res.status(400).json({ error: 'organizationId inválido' });
      }
      if (organizationId !== req.organizationId) {
        return res.status(403).json({ error: 'organizationId no coincide con tu organización' });
      }
      if (!shop) {
        return res.status(400).json({ error: 'shop inválido (usa mitienda.myshopify.com)' });
      }
      if (!accessToken) {
        return res.status(400).json({ error: 'accessToken requerido' });
      }

      const validateVersion = '2026-04';
      const shopUrl = `https://${shop}/admin/api/${validateVersion}/shop.json`;
      const checkRes = await fetch(shopUrl, {
        headers: {
          'X-Shopify-Access-Token': accessToken,
          Accept: 'application/json',
        },
      });
      const checkJson = await checkRes.json().catch(() => ({}));
      if (!checkRes.ok || !checkJson?.shop) {
        return res.status(400).json({
          error: 'Token de Shopify inválido o sin acceso a shop.json',
          httpStatus: checkRes.status,
        });
      }

      const scopeStr = SHOPIFY_SCOPES || '';
      if (await otherShopifyStoreConnected(organizationId, shop)) {
        return res.status(409).json({ error: ONE_STORE_PER_COMPANY_MSG, code: 'one_store_per_company' });
      }
      await pool.query(
        `INSERT INTO shopify_connections (organization_id, shop_domain, access_token, scope, status, installed_at, updated_at)
         VALUES ($1, $2, $3, $4, 'connected', now(), now())
         ON CONFLICT (organization_id, shop_domain)
         DO UPDATE SET
           access_token = EXCLUDED.access_token,
           scope = EXCLUDED.scope,
           status = 'connected',
           updated_at = now()`,
        [organizationId, shop, protectShopifyToken(accessToken), scopeStr],
      );
      await syncOrganizationShopifyDomain(pool, organizationId, shop);

      await registerUninstallWebhook(shop, accessToken);

      return res.json({
        ok: true,
        organization_id: organizationId,
        shop_domain: shop,
        shop_name: checkJson.shop?.name || null,
      });
    } catch (e) {
      console.error('[shopify manual-connect]', e);
      return res.status(500).json({ error: 'Error al guardar conexión' });
    }
  },
);

/**
 * Conexión con Client ID + Client secret de la app personalizada del merchant (Basic Auth en Admin API).
 */
app.post(
  '/api/shopify/connect-credentials',
  verifyToken,
  scopeToOrganization,
  requireRole('owner', 'admin'),
  async (req, res) => {
    try {
      const organizationId = Number(req.body?.organizationId);
      const shop = sanitizeShopDomain(req.body?.shop);
      const apiKey = String(req.body?.apiKey || '').trim();
      const apiSecret = String(req.body?.apiSecret || '').trim();

      if (!Number.isFinite(organizationId) || organizationId <= 0) {
        return res.status(400).json({ error: 'organizationId inválido' });
      }
      if (organizationId !== req.organizationId) {
        return res.status(403).json({ error: 'organizationId no coincide con tu organización' });
      }
      if (!shop) {
        return res.status(400).json({ error: 'shop inválido (usa mitienda.myshopify.com)' });
      }
      if (!apiKey || !apiSecret) {
        return res.status(400).json({ error: 'apiKey y apiSecret son obligatorios' });
      }

      const validateVersion = '2026-04';
      const shopUrl = `https://${shop}/admin/api/${validateVersion}/shop.json`;
      const basic = Buffer.from(`${apiKey}:${apiSecret}`, 'utf8').toString('base64');
      const checkRes = await fetch(shopUrl, {
        headers: {
          Authorization: `Basic ${basic}`,
          Accept: 'application/json',
        },
      });
      const checkJson = await checkRes.json().catch(() => ({}));
      if (checkRes.status !== 200 || !checkJson?.shop) {
        const hint =
          checkRes.status === 401 || checkRes.status === 403
            ? 'Shopify rechazó las credenciales (401/403). Comprueba Client ID, Client secret y que la app esté instalada en la tienda.'
            : 'No se pudo validar la tienda con Basic Auth. Revisa dominio .myshopify.com y credenciales del Dev Dashboard.';
        return res.status(400).json({
          error: hint,
          httpStatus: checkRes.status,
        });
      }

      const storedAccess = encodeShopifyBasicCredentialsRecord(apiKey, apiSecret);
      const scopeStr = SHOPIFY_SCOPES || '';
      if (await otherShopifyStoreConnected(organizationId, shop)) {
        return res.status(409).json({ error: ONE_STORE_PER_COMPANY_MSG, code: 'one_store_per_company' });
      }
      await pool.query(
        `INSERT INTO shopify_connections (organization_id, shop_domain, access_token, scope, status, installed_at, updated_at)
         VALUES ($1, $2, $3, $4, 'connected', now(), now())
         ON CONFLICT (organization_id, shop_domain)
         DO UPDATE SET
           access_token = EXCLUDED.access_token,
           scope = EXCLUDED.scope,
           status = 'connected',
           updated_at = now()`,
        [organizationId, shop, protectShopifyToken(storedAccess), scopeStr],
      );
      await syncOrganizationShopifyDomain(pool, organizationId, shop);

      await registerUninstallWebhook(shop, storedAccess);

      return res.json({
        ok: true,
        organization_id: organizationId,
        shop_domain: shop,
        shop_name: checkJson.shop?.name || null,
      });
    } catch (e) {
      console.error('[shopify connect-credentials]', e);
      return res.status(500).json({ error: 'Error al guardar conexión' });
    }
  },
);

app.post('/api/shopify/webhooks/uninstalled', async (req, res) => {
  try {
    if (!SHOPIFY_API_SECRET) {
      return res.status(503).send('Config');
    }
    const hmacHeader = req.get('X-Shopify-Hmac-Sha256');
    const rawBody = req.rawBody;
    if (!rawBody || !verifyShopifyWebhookHmac(rawBody, hmacHeader, SHOPIFY_API_SECRET)) {
      return res.status(401).send('Invalid HMAC');
    }
    const shopHeader = req.get('X-Shopify-Shop-Domain');
    const normalized = shopHeader ? sanitizeShopDomain(shopHeader) : null;
    const domain = normalized || (shopHeader ? String(shopHeader).toLowerCase().trim() : '');
    if (!domain) {
      return res.status(400).send('Missing shop');
    }
    await pool.query(
      `UPDATE shopify_connections SET status = 'disconnected', updated_at = now() WHERE lower(shop_domain) = lower($1)`,
      [domain],
    );
    return res.status(200).send('OK');
  } catch (e) {
    console.error('[shopify webhook]', e);
    return res.status(500).send('Error');
  }
});

/** Email del comprador en payloads Hotmart (varía según versión del webhook). */
function hotmartBuyerEmailFromPayload(body) {
  const d = body && typeof body === 'object' ? body.data : null;
  if (!d || typeof d !== 'object') return '';
  const buyer = d.buyer;
  if (buyer && typeof buyer === 'object' && buyer.email) return String(buyer.email).trim().toLowerCase();
  if (d.user && typeof d.user === 'object' && d.user.email) return String(d.user.email).trim().toLowerCase();
  if (d.subscriber && typeof d.subscriber === 'object' && d.subscriber.email) {
    return String(d.subscriber.email).trim().toLowerCase();
  }
  if (d.purchase && typeof d.purchase === 'object' && d.purchase.buyer_email) {
    return String(d.purchase.buyer_email).trim().toLowerCase();
  }
  return '';
}

function shopifyFormIngestCors(req, res, next) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-kovo-ingest-token');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  return next();
}

const moticoManualOrderDeps = () => ({
  getActiveShopifyConnection: (organizationId) => getActiveShopifyConnection(pool, organizationId),
  shopifyRequest,
  gananciaDiariaYmdKey,
});

app.options('/api/ingest/shopify-form', shopifyFormIngestCors, (_req, res) => {
  res.sendStatus(204);
});

function shopifyProxyFormCors(req, res, next) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  return next();
}

/**
 * App Proxy Shopify: /apps/kovo-form → valida firma Shopify y crea pedido (sin token en el navegador).
 * Configurar en Partner: subpath apps/kovo-form → https://kovo.services/api/shopify-proxy/form
 */
app.options('/api/shopify-proxy/form', shopifyProxyFormCors, (_req, res) => {
  res.sendStatus(204);
});

app.post('/api/shopify-proxy/form', shopifyProxyFormCors, async (req, res) => {
  try {
    if (!SHOPIFY_API_SECRET) {
      return res.status(503).json({ error: 'Shopify app secret no configurado' });
    }
    if (!verifyShopifyAppProxySignature(req.query, SHOPIFY_API_SECRET)) {
      return res.status(401).json({ error: 'Firma de App Proxy inválida' });
    }
    if (!isShopifyProxyTimestampValid(req.query.timestamp)) {
      return res.status(401).json({ error: 'Timestamp de App Proxy inválido o expirado' });
    }

    const shop = shopDomainFromProxyRequest(req);
    if (!shop) {
      return res.status(400).json({ error: 'Parámetro shop ausente o inválido' });
    }

    const org = await resolveOrganizationByShopDomain(pool, shop);
    if (!org) {
      return res.status(404).json({
        error: 'No hay organización Kovo vinculada a esta tienda. Conecta Shopify en Kovo.',
        shop,
      });
    }
    if (!org.hasIngestToken) {
      return res.status(503).json({
        error: 'La ingesta de formularios no está configurada. Genera un token en Kovo (Configuración / ingest-token).',
        code: 'ingest_token_missing',
      });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await createMoticoManualOrderFromBody(
      pool,
      moticoManualOrderDeps(),
      org.organizationId,
      body,
      { createdByUserId: null, ingestSource: 'shopify_form_proxy' },
    );
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error, code: result.code });
    }

    const logReq = {
      organizationId: org.organizationId,
      user: {
        userId: null,
        name: 'Shopify App Proxy',
        email: '',
        role: 'system',
      },
    };
    await appendOrderChangeLog(logReq, {
      orderSource: 'motico_manual',
      orderId: Number(result.row.id),
      action: 'create_manual_order_ingest',
      payload: {
        ...result.meta,
        ingest: 'shopify_form_proxy',
        shop,
      },
    });

    return res.status(201).json({
      ok: true,
      order_id: `motico_manual:${result.row.id}`,
    });
  } catch (e) {
    if (e && e.code === '42P01') {
      return res.status(503).json({
        error: 'Falta el esquema de pedidos. Reinicia el backend para ejecutar initDb.',
        code: 'schema_missing',
      });
    }
    if (e && e.code === '42703') {
      return res.status(503).json({
        error: 'Falta shopify_shop_domain en organizations. Reinicia el backend para ejecutar initDb.',
        code: 'schema_missing',
      });
    }
    console.error('[shopify-proxy/form]', e);
    return res.status(500).json({ error: 'Error al procesar el formulario' });
  }
});

/** Pedidos desde formularios Shopify externos (token por organización, sin JWT). */
app.post('/api/ingest/shopify-form', shopifyFormIngestCors, async (req, res) => {
  try {
    const token = String(req.get('x-kovo-ingest-token') || '').trim();
    if (!token) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const organizationId = await resolveOrganizationIdByIngestToken(pool, token);
    if (!organizationId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const result = await createMoticoManualOrderFromBody(
      pool,
      moticoManualOrderDeps(),
      organizationId,
      req.body,
      { createdByUserId: null, ingestSource: 'shopify_form' },
    );
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error, code: result.code });
    }

    const logReq = {
      organizationId,
      user: {
        userId: null,
        name: 'Shopify form ingest',
        email: '',
        role: 'system',
      },
    };
    await appendOrderChangeLog(logReq, {
      orderSource: 'motico_manual',
      orderId: Number(result.row.id),
      action: 'create_manual_order_ingest',
      payload: {
        ...result.meta,
        ingest: 'shopify_form',
      },
    });

    return res.status(201).json({
      ok: true,
      order_id: `motico_manual:${result.row.id}`,
    });
  } catch (e) {
    if (e && e.code === '42P01') {
      return res.status(503).json({
        error: 'Falta el esquema de pedidos. Reinicia el backend para ejecutar initDb.',
        code: 'schema_missing',
      });
    }
    console.error('[ingest/shopify-form]', e);
    return res.status(500).json({ error: 'Error al crear el pedido' });
  }
});

/** Enlace de pago de Whop para la empresa del usuario (funciona aunque la suscripción esté vencida). */
app.post('/api/billing/checkout', verifyToken, async (req, res) => {
  try {
    if (!whopBilling.whopConfigured()) {
      return res.status(503).json({ error: 'El pago con Whop no está configurado.', code: 'whop_not_configured' });
    }
    const orgId = req.user && req.user.organizationId;
    if (!orgId) return res.status(400).json({ error: 'Tu usuario no tiene empresa asociada.' });
    // En prueba gratis de Whop o con un plan vigente: paga ya, sin otra prueba gratis.
    // Al cobrarse el plan nuevo se cancela la membresía anterior (ver whopBilling.supersedePreviousMembership).
    // Quien ya usó la prueba (de Kovo o de Whop) no tiene otra: paga ya.
    const st = await pool.query(
      `SELECT whop_status, trial_started_at, whop_membership_id, ${OWNER_HAD_EARLIER_ORG_SQL} AS owner_had_earlier_org
       FROM organizations WHERE id = $1`,
      [orgId],
    );
    const o = st.rows[0] || {};
    const whopStatus = String(o.whop_status || '').toLowerCase();
    // La segunda empresa (y siguientes) del dueño no tiene prueba gratis: paga desde el primer día.
    const inWhopTrial =
      ['trialing', 'active', 'completed', 'past_due', 'cancel_at_period_end'].includes(whopStatus) ||
      Boolean(o.trial_started_at) ||
      Boolean(o.whop_membership_id) ||
      Boolean(o.owner_had_earlier_org);
    const url = await whopBilling.createCheckoutUrl({
      organizationId: orgId,
      userId: req.user.userId,
      email: req.user.email,
      planKey: String((req.body && req.body.plan) || 'monthly'),
      payNow: inWhopTrial,
    });
    res.json({ url });
  } catch (e) {
    console.error('[whop checkout]', e.message);
    if (e && e.code === 'plan_not_available') {
      return res.status(400).json({ error: e.message, code: 'plan_not_available' });
    }
    res.status(502).json({ error: 'No se pudo abrir el pago. Inténtalo de nuevo en un momento.' });
  }
});

/** Planes de la oferta (para la pantalla de precios). Público: no lleva datos de la empresa. */
app.get('/api/billing/plans', (req, res) => {
  res.json({ plans: whopBilling.listPlans(), whopConfigured: whopBilling.whopConfigured() });
});

/** Webhook de Whop (Standard Webhooks, api v1). */
app.post('/api/whop/webhook', async (req, res) => {
  const secret = String(process.env.WHOP_WEBHOOK_SECRET || '').trim();
  if (!secret) {
    console.warn('[whop] WHOP_WEBHOOK_SECRET no configurado');
    return res.status(503).json({ error: 'Webhook not configured' });
  }
  const headers = {
    'webhook-id': req.get('webhook-id'),
    'webhook-timestamp': req.get('webhook-timestamp'),
    'webhook-signature': req.get('webhook-signature'),
  };
  const check = whopBilling.verifyWebhook(req.rawBody || '', headers, secret);
  if (!check.ok) {
    console.warn('[whop] webhook rechazado:', check.reason);
    return res.status(401).json({ error: 'Invalid signature' });
  }
  try {
    const dup = await pool.query(
      'INSERT INTO whop_webhook_events (webhook_id, event_type) VALUES ($1, $2) ON CONFLICT (webhook_id) DO NOTHING RETURNING webhook_id',
      [headers['webhook-id'], String(req.body && req.body.type || '')],
    );
    if (!dup.rowCount) return res.status(200).json({ received: true, duplicate: true });
    const result = await whopBilling.applyWhopEvent(pool, req.body || {});
    console.log('[whop]', req.body && req.body.type, JSON.stringify(result));
    if (result && result.orgId && !result.ignored) {
      // Sin esperar: un fallo aquí no debe hacer que Whop reintente el aviso.
      accessProof.onWhopApplied(pool, result.orgId).catch((e) => console.warn('[comprobantes] activación:', e.message));
    }
    return res.status(200).json({ received: true });
  } catch (e) {
    console.error('[whop webhook]', e);
    // 500 para que Whop reintente
    await pool.query('DELETE FROM whop_webhook_events WHERE webhook_id = $1', [headers['webhook-id']]).catch(() => {});
    return res.status(500).json({ error: 'processing_failed' });
  }
});

app.post('/api/hotmart/webhook', async (req, res) => {
  const expected = String(process.env.HOTMART_WEBHOOK_TOKEN || '').trim();
  if (!expected) {
    console.warn('[hotmart] HOTMART_WEBHOOK_TOKEN no configurado');
    return res.status(503).json({ error: 'Webhook not configured' });
  }
  const token = req.get('x-hotmart-webhook-token');
  if (token !== expected) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const event = String(body.event || '');
    const email = hotmartBuyerEmailFromPayload(body);
    console.log('Hotmart event:', event, email);

    if (email) {
      const uq = await pool.query(
        `SELECT organization_id FROM users WHERE lower(trim(email)) = $1 AND organization_id IS NOT NULL LIMIT 1`,
        [email],
      );
      const orgId = uq.rows[0]?.organization_id;
      if (!orgId) {
        console.log('[hotmart] sin usuario u organización para email', email);
      } else if (event === 'PURCHASE_APPROVED') {
        await pool.query(
          `UPDATE organizations
           SET plan = 'pro',
               hotmart_email = $2,
               plan_activated_at = now(),
               subscription_status = 'active',
               subscription_expires_at = now() + ($3::text || ' days')::interval,
               last_payment_at = now()
           WHERE id = $1`,
          [orgId, email, SUBSCRIPTION_DAYS],
        );
      } else if (event === 'PURCHASE_COMPLETE') {
        await pool.query(
          `UPDATE organizations
           SET plan = 'pro',
               hotmart_email = $2,
               plan_activated_at = now(),
               subscription_status = 'active',
               subscription_expires_at = now() + ($3::text || ' days')::interval,
               last_payment_at = now()
           WHERE id = $1`,
          [orgId, email, SUBSCRIPTION_DAYS],
        );
      } else if (
        event === 'PURCHASE_CANCELED' ||
        event === 'SUBSCRIPTION_CANCELLATION' ||
        event === 'PURCHASE_REFUNDED'
      ) {
        await pool.query(
          `UPDATE organizations
           SET plan = 'free',
               hotmart_email = NULL,
               plan_activated_at = NULL,
               subscription_status = 'expired',
               subscription_expires_at = now()
           WHERE id = $1`,
          [orgId],
        );
      }
    }

    return res.status(200).json({ received: true });
  } catch (e) {
    console.error('[hotmart webhook]', e);
    return res.status(200).json({ received: true });
  }
});

app.get('/api/shopify/connection', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const row = await getActiveShopifyConnection(pool,req.organizationId);
    if (!row) {
      return res.json({ status: 'disconnected', shop_domain: null, scope: null, installed_at: null });
    }
    res.json({
      status: row.status,
      shop_domain: row.shop_domain,
      scope: row.scope,
      installed_at: row.installed_at,
      source: row.connection_source,
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al leer conexión Shopify' });
  }
});

app.delete('/api/shopify/connection', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const result = await pool.query(
      `UPDATE shopify_connections SET status = 'disconnected', updated_at = now()
       WHERE organization_id = $1 AND status = 'connected'`,
      [req.organizationId],
    );
    // También la conexión con app propia; si no, la tienda seguiría conectada.
    const own = await pool.query(`DELETE FROM shopify_connections_v2 WHERE organization_id = $1`, [req.organizationId]);
    res.json({ ok: true, disconnected: result.rowCount > 0 || own.rowCount > 0 });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al desconectar Shopify' });
  }
});

app.get('/api/shopify/orders', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const row = await getActiveShopifyConnection(pool,req.organizationId);
    if (!row) {
      return res.status(400).json({ error: 'No hay tienda Shopify conectada', code: 'not_connected' });
    }
    const mensajeroFilter =
      typeof req.query.mensajero_filter === 'string' ? req.query.mensajero_filter.trim().toLowerCase() : '';
    const listPurposeRaw = typeof req.query.purpose === 'string' ? req.query.purpose.trim().toLowerCase() : '';
    const skipPricingForProductTop = listPurposeRaw === 'productos_top';
    const qs = new URLSearchParams();
    qs.set('status', 'any');
    /** Motico necesita cada línea de producto completa; `fields` en listados puede acortar `line_items`. */
    if (mensajeroFilter !== 'motico') {
      qs.set('fields', SHOPIFY_ORDER_LIST_FIELDS);
    }
    let min = typeof req.query.created_at_min === 'string' ? req.query.created_at_min.trim() : '';
    let max = typeof req.query.created_at_max === 'string' ? req.query.created_at_max.trim() : '';
    const metaPeriodRaw = typeof req.query.meta_period === 'string' ? req.query.meta_period.trim().toLowerCase() : '';
    const metaPeriodAllowed = new Set(['hoy', 'ayer', '3d', '7d', '14d', '30d', 'este_ano', 'custom']);
    let shopCalendarTz = null;
    let metaPeriodApplied = null;
    if (metaPeriodRaw && metaPeriodAllowed.has(metaPeriodRaw)) {
      const sr = await shopifyRequest(row.shop_domain, row.access_token, 'shop.json?fields=iana_timezone');
      shopCalendarTz =
        sr.ok && sr.data && sr.data.shop && sr.data.shop.iana_timezone
          ? String(sr.data.shop.iana_timezone)
          : 'UTC';
      const eff = metaPeriodRaw === 'custom' ? '7d' : metaPeriodRaw;
      const range = shopifyOrderCreatedRangeForMetaPeriod(eff, shopCalendarTz);
      min = range.min;
      max = range.max;
      metaPeriodApplied = eff;
    }
    if (!shopCalendarTz) {
      const srTz = await shopifyRequest(row.shop_domain, row.access_token, 'shop.json?fields=iana_timezone');
      shopCalendarTz =
        srTz.ok && srTz.data && srTz.data.shop && srTz.data.shop.iana_timezone
          ? String(srTz.data.shop.iana_timezone)
          : 'UTC';
    }
    const shopTz = shopCalendarTz || 'UTC';
    const dateFromRaw = typeof req.query.date_from === 'string' ? req.query.date_from.trim() : '';
    const dateToRaw = typeof req.query.date_to === 'string' ? req.query.date_to.trim() : '';
    const dateFromParsed = parseIsoDateYmd(dateFromRaw);
    const dateToParsed = parseIsoDateYmd(dateToRaw);
    let usedCalendarRange = false;
    if (dateFromParsed && dateToParsed) {
      let fromYmd = dateFromParsed;
      let toYmd = dateToParsed;
      if (compareYmd(fromYmd, toYmd) > 0) {
        const tmp = fromYmd;
        fromYmd = toYmd;
        toYmd = tmp;
      }
      const todayYmd = shopifyTodayYmd(shopTz);
      if (compareYmd(fromYmd, todayYmd) > 0) {
        return res.json({
          source: 'shopify',
          orders: [],
          shop_domain: row.shop_domain,
          fetchedAt: new Date().toISOString(),
        });
      }
      if (compareYmd(toYmd, todayYmd) > 0) toYmd = todayYmd;
      const rFrom = shopifyOrderCreatedRangeForCalendarDate(shopTz, fromYmd.y, fromYmd.m, fromYmd.d);
      const rTo = shopifyOrderCreatedRangeForCalendarDate(shopTz, toYmd.y, toYmd.m, toYmd.d);
      min = rFrom.min;
      max = rTo.max;
      usedCalendarRange = true;
    }
    if (!metaPeriodRaw || !metaPeriodAllowed.has(metaPeriodRaw)) {
      if (!usedCalendarRange) {
        if (!min && !max) {
          const ytd = shopifyInformativeOrdersRangeYearToDate(shopTz);
          min = ytd.min;
          max = ytd.max;
        } else if (min && !max) {
          max = shopifyOrderCreatedRangeForMetaPeriod('hoy', shopTz).max;
        } else if (!min && max) {
          const tMax = Date.parse(max);
          const y = shopCalendarYmdFromInstant(Number.isFinite(tMax) ? tMax : Date.now(), shopTz).y;
          min = shopifyOrderCreatedRangeForCalendarDate(shopTz, y, 1, 1).min;
        }
      }
    }
    if (min && max) {
      const c = shopifyClampInformativeCreatedAtRange(shopTz, min, max);
      min = c.min;
      max = c.max;
    }
    if (min) qs.set('created_at_min', min);
    if (max) qs.set('created_at_max', max);
    const r = await shopifyFetchAllOrders(row.shop_domain, row.access_token, qs);
    if (!r.ok) {
      const st = Number(r.status) >= 400 ? Number(r.status) : 502;
      return res.status(Number.isFinite(st) ? st : 502).json({ error: r.error, data: r.data });
    }
    const normalized = normalizeShopifyOrdersForApp({ orders: r.orders });
    const ids = normalized.map((o) => o.id);
    let localMap;
    try {
      localMap = await loadLocalFieldsMap(req.organizationId, ids);
    } catch (dbErr) {
      if (dbErr && dbErr.code === '42P01') {
        return res.status(503).json({
          error:
            'Falta la tabla shopify_order_local_fields. Reinicia el backend para ejecutar initDb o aplica backend/db/schema.sql.',
          code: 'schema_missing',
        });
      }
      throw dbErr;
    }
    let orders = normalized.map((o) => {
      const lf = localMap.get(Number(o.id));
      const oBase = applyShopifyOrderKovoDisplayOverrides(o, lf);
      const paymentOverrideRaw =
        lf?.payment_status_override != null && String(lf.payment_status_override).trim() !== ''
          ? String(lf.payment_status_override).toLowerCase().trim()
          : '';
      const payment_status_override = MOTICO_PAYMENT_STATUSES.has(paymentOverrideRaw) ? paymentOverrideRaw : null;
      const financialStatus =
        payment_status_override != null ? payment_status_override : String(oBase.financialStatus || '').toLowerCase();
      const paymentBadge = mapFinancialToBadge(financialStatus);
      const unifiedEstado = mergeDisplayedOrderEstado(lf?.internal_status, lf?.motico_status);
      const total_a_pagar_default = shopifyDefaultTotalAPagar(oBase);
      const total_a_pagar_override =
        lf?.total_a_pagar_override != null && lf.total_a_pagar_override !== ''
          ? Number(lf.total_a_pagar_override)
          : null;
      const total_a_pagar =
        total_a_pagar_override != null && Number.isFinite(total_a_pagar_override)
          ? total_a_pagar_override
          : total_a_pagar_default;
      const pago_al_recibir_override =
        lf?.pago_al_recibir_override != null && Number.isFinite(Number(lf.pago_al_recibir_override))
          ? Number(lf.pago_al_recibir_override)
          : 0;
      const anticipo_kovo_explicit = lf?.anticipo_kovo_explicit === true;
      const pagado_al_recibir_override =
        lf?.pagado_al_recibir_override != null && Number.isFinite(Number(lf.pagado_al_recibir_override))
          ? Number(lf.pagado_al_recibir_override)
          : 0;
      return {
        ...oBase,
        financialStatus,
        label: paymentBadge.label,
        badgeVariant: paymentBadge.variant,
        internal_status: unifiedEstado,
        price_override:
          lf?.price_override != null && lf.price_override !== '' ? Number(lf.price_override) : null,
        quantity_override:
          lf?.quantity_override != null && lf.quantity_override !== '' ? Number(lf.quantity_override) : null,
        mensajero: lf?.mensajero || null,
        motico_status: unifiedEstado,
        total_a_pagar_default,
        total_a_pagar_override: total_a_pagar_override != null && Number.isFinite(total_a_pagar_override)
          ? total_a_pagar_override
          : null,
        total_a_pagar,
        pago_al_recibir_override,
        anticipo_kovo_explicit,
        pagado_al_recibir_override,
        payment_status_override,
        shopifyTotal: o.total,
        shopifyQuantity: o.defaultQuantity,
        last_despachado_at:
          lf?.last_despachado_at != null ? new Date(lf.last_despachado_at).toISOString() : null,
      };
    });
    try {
      const minIso = min && String(min).trim() ? String(min).trim() : null;
      const maxIso = max && String(max).trim() ? String(max).trim() : null;
      const manualRows = await loadMoticoManualOrdersForOrg(req.organizationId, minIso, maxIso);
      orders = [...manualRows, ...orders];
    } catch (me) {
      if (!(me && me.code === '42P01')) throw me;
    }
    if (mensajeroFilter === 'motico') {
      orders = orders.filter((o) => {
        const mensajero = String(o.mensajero || '')
          .trim()
          .toLowerCase();
        const internalStatus = String(o.internal_status || '')
          .trim()
          .toLowerCase();
        return mensajero === 'motico' || internalStatus === 'motico';
      });
    }
    const productIdQ = typeof req.query.product_id === 'string' ? req.query.product_id.trim() : '';
    if (productIdQ) {
      const want = Number(productIdQ);
      if (Number.isFinite(want)) {
        orders = orders.filter((o) => Array.isArray(o.productIds) && o.productIds.includes(want));
      }
    }
    if (orders.length > 0 && !skipPricingForProductTop) {
      const lineTitleToProductIdMap = buildLineItemTitleToProductIdMap(orders);
      const pidCollector = collectOrderLineProductIdsForPricing(orders, lineTitleToProductIdMap);
      const uniqPids = [...new Set(pidCollector)];
      let pricingMap = new Map();
      if (uniqPids.length) {
        try {
          pricingMap = await loadProductManualPricingMap(req.organizationId, uniqPids);
        } catch (pe) {
          if (!(pe && pe.code === '42P01')) throw pe;
        }
      }
      orders = orders.map((o) => {
        const costs = calculateOrderManualCosts(o, pricingMap, lineTitleToProductIdMap, gananciaLocalFieldsForFreight(o, null));
        return {
          ...o,
          product_cost: costs.productCost,
          freight_cost: costs.avgFreightCost,
          product_cost_motico: calculateOrderMoticoProductCost(o, pricingMap, lineTitleToProductIdMap),
          freight_cost_motico: calculateOrderMoticoFreightCost(o, pricingMap, lineTitleToProductIdMap),
        };
      });
    }
    orders.sort((a, b) => {
      const ta = Date.parse(String(a.createdAt)) || 0;
      const tb = Date.parse(String(b.createdAt)) || 0;
      return tb - ta;
    });
    res.json({
      source: 'shopify',
      shop_domain: row.shop_domain,
      ...(shopCalendarTz ? { shop_calendar_timezone: shopCalendarTz, meta_period: metaPeriodApplied } : {}),
      fetchedAt: new Date().toISOString(),
      orders,
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al obtener pedidos' });
  }
});

app.get('/api/shopify/orders/:orderId', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const orderId = parseInt(String(req.params.orderId), 10);
    if (!Number.isFinite(orderId) || orderId === 0) {
      return res.status(400).json({ error: 'ID de pedido inválido' });
    }
    /** Pedidos manuales KOVO (antes «Motico»): id negativo, fila en motico_manual_orders. */
    if (orderId < 0) {
      const manualId = -orderId;
      const { rows } = await pool.query(
        `SELECT * FROM motico_manual_orders WHERE id = $1 AND organization_id = $2`,
        [manualId, req.organizationId],
      );
      if (!rows.length) {
        return res.status(404).json({ error: 'Pedido manual no encontrado' });
      }
      const mapped = mapMoticoManualOrderRowFromDb(rows[0]);
      const order = {
        ...mapped,
        internal_status: normalizeLegacyMoticoEstadoToUnified(
          rows[0].motico_status != null && String(rows[0].motico_status) !== ''
            ? String(rows[0].motico_status)
            : MOTICO_STATUS_DEFAULT,
        ),
      };
      return res.json({
        source: 'motico_manual',
        shop_domain: null,
        fetchedAt: new Date().toISOString(),
        order,
      });
    }
    const row = await getActiveShopifyConnection(pool,req.organizationId);
    if (!row) {
      return res.status(400).json({ error: 'No hay tienda Shopify conectada', code: 'not_connected' });
    }
    const r = await shopifyRequest(
      row.shop_domain,
      row.access_token,
      `orders/${orderId}.json?fields=${SHOPIFY_ORDER_LIST_FIELDS}`,
    );
    if (!r.ok) {
      const st = Number(r.status) >= 400 ? Number(r.status) : 502;
      return res.status(Number.isFinite(st) ? st : 502).json({ error: r.error, data: r.data });
    }
    const normalized = normalizeShopifyOrdersForApp({
      orders: r.data && r.data.order ? [r.data.order] : [],
    });
    if (!normalized.length) {
      return res.status(404).json({ error: 'Pedido no encontrado' });
    }
    const o = normalized[0];
    const localMap = await loadLocalFieldsMap(req.organizationId, [orderId]);
    const lf = localMap.get(orderId);
    const oBase = applyShopifyOrderKovoDisplayOverrides(o, lf);
    const paymentOverrideRaw =
      lf?.payment_status_override != null && String(lf.payment_status_override).trim() !== ''
        ? String(lf.payment_status_override).toLowerCase().trim()
        : '';
    const payment_status_override = MOTICO_PAYMENT_STATUSES.has(paymentOverrideRaw) ? paymentOverrideRaw : null;
    const financialStatus =
      payment_status_override != null ? payment_status_override : String(oBase.financialStatus || '').toLowerCase();
    const paymentBadge = mapFinancialToBadge(financialStatus);
    const unifiedEstado = mergeDisplayedOrderEstado(lf?.internal_status, lf?.motico_status);
    const total_a_pagar_default = shopifyDefaultTotalAPagar(oBase);
    const total_a_pagar_override =
      lf?.total_a_pagar_override != null && lf.total_a_pagar_override !== ''
        ? Number(lf.total_a_pagar_override)
        : null;
    const total_a_pagar =
      total_a_pagar_override != null && Number.isFinite(total_a_pagar_override)
        ? total_a_pagar_override
        : total_a_pagar_default;
    const pago_al_recibir_override =
      lf?.pago_al_recibir_override != null && Number.isFinite(Number(lf.pago_al_recibir_override))
        ? Number(lf.pago_al_recibir_override)
        : 0;
    const anticipo_kovo_explicit = lf?.anticipo_kovo_explicit === true;
    const pagado_al_recibir_override =
      lf?.pagado_al_recibir_override != null && Number.isFinite(Number(lf.pagado_al_recibir_override))
        ? Number(lf.pagado_al_recibir_override)
        : 0;
    const enriched = {
      ...oBase,
      financialStatus,
      label: paymentBadge.label,
      badgeVariant: paymentBadge.variant,
      internal_status: unifiedEstado,
      price_override: lf?.price_override != null && lf.price_override !== '' ? Number(lf.price_override) : null,
      quantity_override:
        lf?.quantity_override != null && lf.quantity_override !== '' ? Number(lf.quantity_override) : null,
      mensajero: lf?.mensajero || null,
      motico_status: unifiedEstado,
      total_a_pagar_default,
      total_a_pagar_override:
        total_a_pagar_override != null && Number.isFinite(total_a_pagar_override) ? total_a_pagar_override : null,
      total_a_pagar,
      pago_al_recibir_override,
      anticipo_kovo_explicit,
      pagado_al_recibir_override,
      payment_status_override,
      shopifyTotal: o.total,
      shopifyQuantity: o.defaultQuantity,
      last_despachado_at:
        lf?.last_despachado_at != null ? new Date(lf.last_despachado_at).toISOString() : null,
    };
    res.json({
      source: 'shopify',
      shop_domain: row.shop_domain,
      fetchedAt: new Date().toISOString(),
      order: enriched,
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al obtener el pedido' });
  }
});

function gananciaDiariaYmdKey(x) {
  return `${String(x.y).padStart(4, '0')}-${String(x.m).padStart(2, '0')}-${String(x.d).padStart(2, '0')}`;
}

function gananciaDiariaExpandYmdRange(sinceYmdStr, untilYmdStr) {
  const a = parseIsoDateYmd(sinceYmdStr);
  const b = parseIsoDateYmd(untilYmdStr);
  if (!a || !b) return [];
  const out = [];
  let cur = gananciaDiariaYmdKey(a);
  const end = gananciaDiariaYmdKey(b);
  if (cur > end) return [];
  while (cur <= end) {
    out.push(cur);
    cur = shiftYmdString(cur, 1);
  }
  return out;
}

function gananciaDiariaWindowFromMetaPeriod(periodRaw, todayYmd) {
  const period = String(periodRaw || '').trim().toLowerCase();
  let days = 0;
  if (period === 'hoy') days = 1;
  else if (period === 'ayer') days = 1;
  else if (period === '3d') days = 3;
  else if (period === '7d') days = 7;
  else if (period === '14d') days = 14;
  else if (period === '30d') days = 30;
  if (!days) return null;
  const until =
    period === 'ayer' ? shiftYmdString(gananciaDiariaYmdKey(todayYmd), -1) : gananciaDiariaYmdKey(todayYmd);
  const since =
    period === 'ayer' ? until : shiftYmdString(until, -(days - 1));
  return { since, until, days };
}

/** Meses YYYY-MM desde enero hasta el mes actual (calendario tienda). */
function gananciaDiariaSelectableMonthKeys(todayYmd) {
  const keys = [];
  for (let m = 1; m <= todayYmd.m; m += 1) {
    keys.push(`${String(todayYmd.y).padStart(4, '0')}-${String(m).padStart(2, '0')}`);
  }
  return keys;
}

function gananciaDiariaDaysInMonth(y, m) {
  return new Date(y, m, 0).getDate();
}

/** @param {string} s @returns {{ y: number, m: number } | null} */
function gananciaDiariaParseYm(s) {
  const t = String(s || '').trim();
  const m = t.match(/^(\d{4})-(\d{2})$/);
  if (!m) return null;
  const y = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  if (mo < 1 || mo > 12) return null;
  return { y, m: mo };
}

function gananciaDiariaExpandMonthKeysToDayStrings(monthKeys, jan1Ymd, todayYmd) {
  const k0 = gananciaDiariaYmdKey(jan1Ymd);
  const k1 = gananciaDiariaYmdKey(todayYmd);
  const out = new Set();
  for (const mkRaw of monthKeys) {
    const pr = gananciaDiariaParseYm(mkRaw);
    if (!pr) continue;
    const { y, m } = pr;
    const dim = gananciaDiariaDaysInMonth(y, m);
    for (let d = 1; d <= dim; d += 1) {
      const ymd = { y, m, d };
      const k = gananciaDiariaYmdKey(ymd);
      if (k < k0 || k > k1) continue;
      out.add(k);
    }
  }
  return [...out].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function gananciaDiariaParseMonthsQuery(q) {
  if (q == null || q === '') return [];
  if (Array.isArray(q)) {
    return q.flatMap((s) => String(s).split(',')).map((x) => x.trim()).filter(Boolean);
  }
  return String(q)
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
}

/** Ventas Shopify despachadas (estado KOVO) vs gasto Meta en el mismo día de calendario de la tienda. */
app.get('/api/ganancia-diaria', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const shopRow = await getActiveShopifyConnection(pool,req.organizationId);
    if (!shopRow) {
      return res.status(400).json({ error: 'No hay tienda Shopify conectada', code: 'not_connected' });
    }
    const sr = await shopifyRequest(shopRow.shop_domain, shopRow.access_token, 'shop.json?fields=iana_timezone,currency');
    const iana =
      sr.ok && sr.data && sr.data.shop && sr.data.shop.iana_timezone
        ? String(sr.data.shop.iana_timezone)
        : 'UTC';
    const shopCurrency =
      sr.ok && sr.data && sr.data.shop && sr.data.shop.currency ? String(sr.data.shop.currency).trim() : '';

    const dateParam = typeof req.query.date === 'string' ? req.query.date.trim() : '';
    let ymd = parseIsoDateYmd(dateParam);
    if (!ymd) {
      ymd = shopCalendarYmdFromInstant(Date.now(), iana);
    }
    const todayYmd = shopCalendarYmdFromInstant(Date.now(), iana);
    const jan1Ymd = { y: todayYmd.y, m: 1, d: 1 };
    if (gananciaDiariaYmdKey(ymd) < gananciaDiariaYmdKey(jan1Ymd)) {
      ymd = jan1Ymd;
    }
    if (gananciaDiariaYmdKey(ymd) > gananciaDiariaYmdKey(todayYmd)) {
      ymd = todayYmd;
    }
    const dateStr = `${String(ymd.y).padStart(4, '0')}-${String(ymd.m).padStart(2, '0')}-${String(ymd.d).padStart(2, '0')}`;
    const range = shopifyOrderCreatedRangeForCalendarDate(iana, ymd.y, ymd.m, ymd.d);

    const qs = new URLSearchParams();
    qs.set('status', 'any');
    qs.set('fields', SHOPIFY_ORDER_LIST_FIELDS);
    qs.set('created_at_min', range.min);
    qs.set('created_at_max', range.max);
    const [r, manualRows] = await Promise.all([
      shopifyFetchAllOrders(shopRow.shop_domain, shopRow.access_token, qs),
      loadMoticoManualOrdersForOrgGananciaSeries(
        req.organizationId,
        range.min,
        range.max,
        dateStr,
        dateStr,
      ),
    ]);
    if (!r.ok) {
      const st = Number(r.status) >= 400 ? Number(r.status) : 502;
      return res.status(Number.isFinite(st) ? st : 502).json({ error: r.error || 'Error Shopify', data: r.data });
    }
    const normalized = normalizeShopifyOrdersForApp({ orders: r.orders });
    const ids = normalized.map((o) => Number(o.id)).filter((n) => Number.isFinite(n));
    let localMapGanancia = new Map();
    try {
      localMapGanancia = await loadLocalFieldsMap(req.organizationId, ids);
    } catch (ganLfErr) {
      if (!(ganLfErr && ganLfErr.code === '42P01')) throw ganLfErr;
    }
    const normalizedMerged = normalized.map((o) =>
      applyShopifyOrderKovoDisplayOverrides(o, localMapGanancia.get(Number(o.id))),
    );
    const mergedForPricing = [...normalizedMerged, ...manualRows];
    const lineTitleToProductIdMap = buildLineItemTitleToProductIdMap(mergedForPricing);
    const productIds = collectOrderLineProductIdsForPricing(mergedForPricing, lineTitleToProductIdMap);
    const uniqPids = [...new Set(productIds)];
    const [metaSingle, manualPricingMap, manualAdPack] = await Promise.all([
      gananciaFetchMetaSpendSingleDay(req.organizationId, dateStr),
      (async () => {
        try {
          if (!uniqPids.length) return new Map();
          return await loadProductManualPricingMap(req.organizationId, uniqPids);
        } catch (pricingErr) {
          if (pricingErr && pricingErr.code === '42P01') return new Map();
          throw pricingErr;
        }
      })(),
      loadManualAdSpendByDayForOrg(req.organizationId, dateStr, dateStr),
    ]);

    const excludeFin = new Set(['voided', 'cancelled']);
    let ventasTotal = 0;
    let ventasEntregadasTotal = 0;
    let ventasPedidos = 0;
    let costoProductoTotal = 0;
    let costoProductoEntregadoTotal = 0;
    let costoFletePromedioTotal = 0;
    for (const o of normalizedMerged) {
      const lf = localMapGanancia.get(Number(o.id));
      const estadoUnified = mergeDisplayedOrderEstado(lf?.internal_status, lf?.motico_status);
      if (isUnifiedEstadoPrueba(estadoUnified)) continue;
      const st = String(estadoUnified || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '_');
      if (st !== 'despachado') continue;
      const fs = String(o.financialStatus || '').toLowerCase();
      if (excludeFin.has(fs)) continue;
      const amt = resolveOrderRevenueAmount(o, lf);
      if (!Number.isFinite(amt) || amt < 0) continue;
      ventasTotal += amt;
      ventasPedidos += 1;
      const costs = calculateOrderManualCosts(o, manualPricingMap, lineTitleToProductIdMap, gananciaLocalFieldsForFreight(o, lf));
      ventasEntregadasTotal += amt * ((costs.deliveryEffectivenessPct ?? 100) / 100);
      costoProductoTotal += costs.productCost;
      costoProductoEntregadoTotal += costs.productDeliveredCost;
      costoFletePromedioTotal += costs.avgFreightCost;
    }
    for (const o of manualRows) {
      const manualDay = moticoManualOrderAssignedYmd(o, iana);
      if (manualDay !== dateStr) continue;
      if (isUnifiedEstadoPrueba(o?.motico_status)) continue;
      const st = String(o?.motico_status || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '_');
      if (st !== 'despachado') continue;
      const fs = String(o?.financialStatus || '').toLowerCase();
      if (excludeFin.has(fs)) continue;
      const amt = resolveOrderRevenueAmount(o, null);
      if (!Number.isFinite(amt) || amt < 0) continue;
      ventasTotal += amt;
      ventasPedidos += 1;
      const costs = calculateOrderManualCosts(o, manualPricingMap, lineTitleToProductIdMap, gananciaLocalFieldsForFreight(o, null));
      ventasEntregadasTotal += amt * ((costs.deliveryEffectivenessPct ?? 100) / 100);
      costoProductoTotal += costs.productCost;
      costoProductoEntregadoTotal += costs.productDeliveredCost;
      costoFletePromedioTotal += costs.avgFreightCost;
    }

    const metaSpend = Number(metaSingle.spend || 0);
    const manualAdSpend = Number(manualAdPack.spendByDay[dateStr] || 0);
    const gastoAds = metaSpend + manualAdSpend;
    const metaPartialErrors = metaSingle.metaPartialErrors || [];
    const metaCurrency = metaSingle.metaCurrency || '';

    const shopC = shopCurrency.toUpperCase();
    const metaC = metaCurrency.toUpperCase();
    const sameMetaCurrency =
      Boolean(shopC && metaC && shopC === metaC) ||
      (metaSpend === 0 && Boolean(shopC) && !metaC) ||
      (metaSpend === 0 && !shopC && !metaC);
    let ganancia = null;
    let utilidad = null;
    let warning = null;
    const manualCurrencies = Array.isArray(manualAdPack.currenciesByDay[dateStr])
      ? manualAdPack.currenciesByDay[dateStr]
      : [];
    const manualHasMismatchedCurrency = Boolean(
      shopC &&
        manualCurrencies.length > 0 &&
        manualCurrencies.some((c) => String(c || '').trim().toUpperCase() !== shopC),
    );
    const comparableWithManual = Boolean(sameMetaCurrency && shopC && !manualHasMismatchedCurrency);
    if (comparableWithManual) {
      ganancia = Math.round((ventasTotal - gastoAds) * 100) / 100;
      utilidad =
        Math.round((ventasEntregadasTotal - gastoAds - costoProductoEntregadoTotal - costoFletePromedioTotal) * 100) /
        100;
    } else if (metaSpend > 0 && shopC && !metaC) {
      warning =
        'Hay gasto en Meta pero no se pudo determinar la divisa de la cuenta; no se calcula la ganancia automática.';
    } else if (metaSpend > 0 && shopC && metaC && shopC !== metaC) {
      warning = `La tienda usa ${shopCurrency} y la(s) cuenta(s) Meta ${metaCurrency}. Convierte manualmente para comparar.`;
    } else if ((metaSpend > 0 || manualAdSpend > 0 || ventasTotal > 0) && !shopC) {
      warning = 'La tienda no reportó divisa en Shopify; revisa el total en el admin.';
    }
    if (manualHasMismatchedCurrency) {
      const manualCurrenciesText = manualCurrencies.join(', ');
      warning = warning
        ? `${warning} Además, hay gasto manual en divisa(s) ${manualCurrenciesText} y la tienda usa ${shopCurrency}.`
        : `Hay gasto manual en divisa(s) ${manualCurrenciesText} y la tienda usa ${shopCurrency}.`;
    }

    res.json({
      date: dateStr,
      shop_calendar_timezone: iana,
      ventas_despachadas_total: Math.round(ventasTotal * 100) / 100,
      ventas_entregadas_total: Math.round(ventasEntregadasTotal * 100) / 100,
      ventas_despachadas_pedidos: ventasPedidos,
      costo_producto_total: Math.round(costoProductoTotal * 100) / 100,
      costo_producto_entregado_total: Math.round(costoProductoEntregadoTotal * 100) / 100,
      costo_flete_promedio_total: Math.round(costoFletePromedioTotal * 100) / 100,
      ventas_currency: shopCurrency || null,
      gasto_publicitario_total: Math.round(gastoAds * 100) / 100,
      meta_currency: metaCurrency || null,
      ganancia,
      utilidad,
      ganancia_comparable: ganancia != null,
      warning,
      meta_partial_errors: metaPartialErrors,
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al calcular ganancia diaria' });
  }
});

/** Detalle por día (tabla). ?months=2026-04,2026-03 opcional; sin months ni meta_period: últimos 7 días (calendario tienda). */
app.get('/api/ganancia-diaria/series', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const cacheKey = cacheKeyForRequest(req, 'ganancia_diaria_series');
    const forceRefresh =
      req.query.refresh === '1' || String(req.query.refresh || '').toLowerCase() === 'true';
    const cachedPayload = forceRefresh ? null : readCachedJsonResponse(cacheKey);
    if (cachedPayload) {
      return res.json(cachedPayload);
    }
    const sendCached = (payload) => {
      writeCachedJsonResponse(cacheKey, payload, 300_000);
      return res.json(payload);
    };
    const shopRow = await getActiveShopifyConnection(pool,req.organizationId);
    if (!shopRow) {
      return res.status(400).json({ error: 'No hay tienda Shopify conectada', code: 'not_connected' });
    }
    const sr = await shopifyRequest(shopRow.shop_domain, shopRow.access_token, 'shop.json?fields=iana_timezone,currency');
    const iana =
      sr.ok && sr.data && sr.data.shop && sr.data.shop.iana_timezone
        ? String(sr.data.shop.iana_timezone)
        : 'UTC';
    const shopCurrency =
      sr.ok && sr.data && sr.data.shop && sr.data.shop.currency ? String(sr.data.shop.currency).trim() : '';
    const productIdQ = typeof req.query.product_id === 'string' ? req.query.product_id.trim() : '';
    const productIdFilterNum = Number.parseInt(productIdQ, 10);
    const hasProductFilter = Number.isFinite(productIdFilterNum) && productIdFilterNum > 0;

    const todayYmd = shopCalendarYmdFromInstant(Date.now(), iana);
    const jan1Ymd = { y: todayYmd.y, m: 1, d: 1 };
    const available_months = gananciaDiariaSelectableMonthKeys(todayYmd);
    const allowed = new Set(available_months);
    const metaPeriodRaw = typeof req.query.meta_period === 'string' ? req.query.meta_period.trim().toLowerCase() : '';
    let usedImplicitLast7d = false;

    let requested = gananciaDiariaParseMonthsQuery(req.query.months);
    requested = [...new Set(requested)].filter((k) => allowed.has(k));
    const explicitMonthsSelected = requested.length > 0;
    if (!explicitMonthsSelected) {
      requested = [];
    } else {
      requested.sort();
    }

    let sortedAsc = [];
    // Rango libre elegido en el calendario (calendario de la tienda). Manda sobre months y meta_period.
    const customRange = parseCalendarRangeQuery(req.query, gananciaDiariaYmdKey(todayYmd), 400);
    if (customRange) {
      sortedAsc = gananciaDiariaExpandYmdRange(customRange.since, customRange.until);
      requested = [...new Set(sortedAsc.map((d) => String(d).slice(0, 7)))].sort();
    }
    if (!sortedAsc.length && metaPeriodRaw) {
      const win = gananciaDiariaWindowFromMetaPeriod(metaPeriodRaw, todayYmd);
      if (win) {
        let since = win.since;
        const jan1 = gananciaDiariaYmdKey(jan1Ymd);
        const today = gananciaDiariaYmdKey(todayYmd);
        if (since < jan1) since = jan1;
        if (since > today) since = today;
        sortedAsc = gananciaDiariaExpandYmdRange(since, today);
        const monthSet = new Set(sortedAsc.map((d) => String(d).slice(0, 7)).filter((m) => allowed.has(m)));
        if (monthSet.size) requested = [...monthSet].sort();
      }
    }
    if (!sortedAsc.length) {
      if (explicitMonthsSelected) {
        sortedAsc = gananciaDiariaExpandMonthKeysToDayStrings(requested, jan1Ymd, todayYmd);
      } else {
        const win7 = gananciaDiariaWindowFromMetaPeriod('7d', todayYmd);
        if (win7) {
          let since = win7.since;
          const jan1 = gananciaDiariaYmdKey(jan1Ymd);
          const today = gananciaDiariaYmdKey(todayYmd);
          if (since < jan1) since = jan1;
          if (since > today) since = today;
          sortedAsc = gananciaDiariaExpandYmdRange(since, today);
          const monthSet = new Set(sortedAsc.map((d) => String(d).slice(0, 7)).filter((m) => allowed.has(m)));
          if (monthSet.size) requested = [...monthSet].sort();
          if (sortedAsc.length) usedImplicitLast7d = true;
        }
        if (!sortedAsc.length) {
          requested = [
            `${String(todayYmd.y).padStart(4, '0')}-${String(todayYmd.m).padStart(2, '0')}`,
          ];
          sortedAsc = gananciaDiariaExpandMonthKeysToDayStrings(requested, jan1Ymd, todayYmd);
        }
      }
    }
    if (sortedAsc.length === 0) {
      return sendCached({
        shop_calendar_timezone: iana,
        ventas_currency: shopCurrency || null,
        meta_currency: null,
        ganancia_comparable: false,
        warning: null,
        meta_partial_errors: [],
        available_months,
        months_applied: requested,
        implicit_window_days: null,
        days: [],
        product_options: [],
      });
    }

    const partsFirst = parseIsoDateYmd(sortedAsc[0]);
    const partsLast = parseIsoDateYmd(sortedAsc[sortedAsc.length - 1]);
    if (!partsFirst || !partsLast) {
      return res.status(400).json({ error: 'Rango de fechas inválido' });
    }
    const rangeMin = shopifyOrderCreatedRangeForCalendarDate(iana, partsFirst.y, partsFirst.m, partsFirst.d).min;
    const rangeMax = shopifyOrderCreatedRangeForCalendarDate(iana, partsLast.y, partsLast.m, partsLast.d).max;

    const qs = new URLSearchParams();
    qs.set('status', 'any');
    qs.set('fields', SHOPIFY_ORDER_LIST_FIELDS);
    qs.set('created_at_min', rangeMin);
    qs.set('created_at_max', rangeMax);
    const sinceYmd = sortedAsc[0];
    const untilYmd = sortedAsc[sortedAsc.length - 1];
    const [r, manualRows, metaPack, manualAdPack, metaProductSpendPack] = await Promise.all([
      shopifyFetchAllOrders(shopRow.shop_domain, shopRow.access_token, qs),
      loadMoticoManualOrdersForOrgGananciaSeries(
        req.organizationId,
        rangeMin,
        rangeMax,
        sinceYmd,
        untilYmd,
      ),
      gananciaFetchMetaSpendPack(req.organizationId, sinceYmd, untilYmd),
      loadManualAdSpendByDayForOrg(req.organizationId, sinceYmd, untilYmd),
      gananciaFetchMetaProductSpendByDay(req.organizationId, sinceYmd, untilYmd),
    ]);
    if (!r.ok) {
      const st = Number(r.status) >= 400 ? Number(r.status) : 502;
      return res.status(Number.isFinite(st) ? st : 502).json({ error: r.error || 'Error Shopify', data: r.data });
    }
    const normalized = normalizeShopifyOrdersForApp({ orders: r.orders });
    const ids = normalized.map((o) => Number(o.id)).filter((n) => Number.isFinite(n));
    let localMapGanancia2 = new Map();
    try {
      localMapGanancia2 = await loadLocalFieldsMap(req.organizationId, ids);
    } catch (ganLfErr2) {
      if (!(ganLfErr2 && ganLfErr2.code === '42P01')) throw ganLfErr2;
    }
    const normalizedMerged2 = normalized.map((o) =>
      applyShopifyOrderKovoDisplayOverrides(o, localMapGanancia2.get(Number(o.id))),
    );
    const mergedForPricing2 = [...normalizedMerged2, ...manualRows];
    const lineTitleToProductIdMap = buildLineItemTitleToProductIdMap(mergedForPricing2);
    const productIds = collectOrderLineProductIdsForPricing(mergedForPricing2, lineTitleToProductIdMap);
    const uniqPids = [...new Set(productIds)];
    const manualPricingMap = await (async () => {
      try {
        if (!uniqPids.length) return new Map();
        return await loadProductManualPricingMap(req.organizationId, uniqPids);
      } catch (pricingErr) {
        if (pricingErr && pricingErr.code === '42P01') return new Map();
        throw pricingErr;
      }
    })();

    const linkConfig = await loadMetaCampaignProductLinkConfig(req.organizationId);
    const primaryProductIds = linkConfig.primaryProductIds;
    /** @type {Map<number, Map<string, object>>} */
    const complementaryDetailGlobal = new Map();

    const assignedCompTitleToPid = new Map();
    const allAssignedCompIds = [];
    for (const compSet of linkConfig.primaryToComplementaryIds.values()) {
      for (const compPid of compSet) allAssignedCompIds.push(compPid);
    }
    if (allAssignedCompIds.length) {
      const assignedCatalogTitles = await loadShopifyProductTitlesByIds(
        req.organizationId,
        allAssignedCompIds,
      );
      for (const [compPid, title] of assignedCatalogTitles) {
        const key = normalizeLineItemLookupKey(title);
        if (key && !assignedCompTitleToPid.has(key)) assignedCompTitleToPid.set(key, compPid);
      }
      for (const [titleKey, pid] of lineTitleToProductIdMap) {
        for (const compSet of linkConfig.primaryToComplementaryIds.values()) {
          if (compSet.has(Number(pid)) && !assignedCompTitleToPid.has(titleKey)) {
            assignedCompTitleToPid.set(titleKey, Number(pid));
          }
        }
      }
    }

    const daySet = new Set(sortedAsc);
    const ventasByDay = new Map();
    const ventasEntregadasByDay = new Map();
    const pedidosByDay = new Map();
    const qtyByDay = new Map();
    const costoProductoByDay = new Map();
    const costoProductoEntregadoByDay = new Map();
    const costoFletePromedioByDay = new Map();
    for (const k of sortedAsc) {
      ventasByDay.set(k, 0);
      ventasEntregadasByDay.set(k, 0);
      pedidosByDay.set(k, 0);
      qtyByDay.set(k, 0);
      costoProductoByDay.set(k, 0);
      costoProductoEntregadoByDay.set(k, 0);
      costoFletePromedioByDay.set(k, 0);
    }

    /** @type {Map<string, Map<string, object>>} */
    const productByDay = new Map();
    const touchDayProducts = (dayKey) => {
      let inner = productByDay.get(dayKey);
      if (!inner) {
        inner = new Map();
        productByDay.set(dayKey, inner);
      }
      return inner;
    };

    const excludeFin = new Set(['voided', 'cancelled']);
    for (const o of normalizedMerged2) {
      const t = Date.parse(String(o.createdAt || ''));
      if (!Number.isFinite(t)) continue;
      const od = shopCalendarYmdFromInstant(t, iana);
      const key = gananciaDiariaYmdKey(od);
      if (!daySet.has(key)) continue;
      const lf = localMapGanancia2.get(Number(o.id));
      const estadoUnified = mergeDisplayedOrderEstado(lf?.internal_status, lf?.motico_status);
      if (isUnifiedEstadoPrueba(estadoUnified)) continue;
      const st = String(estadoUnified || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '_');
      if (st !== 'despachado') continue;
      const fs = String(o.financialStatus || '').toLowerCase();
      if (excludeFin.has(fs)) continue;
      const amt = resolveOrderRevenueAmount(o, lf);
      if (!Number.isFinite(amt) || amt < 0) continue;
      const amtN = Number(amt);
      ventasByDay.set(key, (Number(ventasByDay.get(key)) || 0) + amtN);
      pedidosByDay.set(key, (Number(pedidosByDay.get(key)) || 0) + 1);
      const qtyOrder = effectiveOrderProductQuantityForGanancia(o, lf);
      qtyByDay.set(key, (qtyByDay.get(key) || 0) + qtyOrder);
      const costs = calculateOrderManualCosts(o, manualPricingMap, lineTitleToProductIdMap, gananciaLocalFieldsForFreight(o, lf));
      ventasEntregadasByDay.set(
        key,
        (ventasEntregadasByDay.get(key) || 0) + amt * ((costs.deliveryEffectivenessPct ?? 100) / 100),
      );
      costoProductoByDay.set(key, (costoProductoByDay.get(key) || 0) + costs.productCost);
      costoProductoEntregadoByDay.set(
        key,
        (costoProductoEntregadoByDay.get(key) || 0) + costs.productDeliveredCost,
      );
      costoFletePromedioByDay.set(
        key,
        (costoFletePromedioByDay.get(key) || 0) + costs.avgFreightCost,
      );
      const pack = gananciaProductContributionsForOrder(o, manualPricingMap, lineTitleToProductIdMap, lf);
      if (pack) {
        const rolled = rollupOrderContribToPrimaryProducts(
          pack.contrib,
          linkConfig,
          lineTitleToProductIdMap,
          assignedCompTitleToPid,
        );
        for (const alloc of rolled.complementaryAllocations) {
          accumulateComplementaryDetailGlobal(
            complementaryDetailGlobal,
            alloc.primaryPid,
            alloc.comp,
            alloc.share,
          );
        }
        gananciaMergeProductDay(touchDayProducts(key), rolled.contrib);
      }
    }
    for (const o of manualRows) {
      const key = moticoManualOrderAssignedYmd(o, iana);
      if (!key) continue;
      if (!daySet.has(key)) continue;
      if (isUnifiedEstadoPrueba(o?.motico_status)) continue;
      const st = String(o?.motico_status || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '_');
      if (st !== 'despachado') continue;
      const fs = String(o?.financialStatus || '').toLowerCase();
      if (excludeFin.has(fs)) continue;
      const amt = resolveOrderRevenueAmount(o, null);
      if (!Number.isFinite(amt) || amt < 0) continue;
      const amtN = Number(amt);
      ventasByDay.set(key, (Number(ventasByDay.get(key)) || 0) + amtN);
      pedidosByDay.set(key, (Number(pedidosByDay.get(key)) || 0) + 1);
      const qtyOrder = effectiveOrderProductQuantityForGanancia(o, null);
      qtyByDay.set(key, (qtyByDay.get(key) || 0) + qtyOrder);
      const costs = calculateOrderManualCosts(o, manualPricingMap, lineTitleToProductIdMap, gananciaLocalFieldsForFreight(o, null));
      ventasEntregadasByDay.set(
        key,
        (ventasEntregadasByDay.get(key) || 0) + amt * ((costs.deliveryEffectivenessPct ?? 100) / 100),
      );
      costoProductoByDay.set(key, (costoProductoByDay.get(key) || 0) + costs.productCost);
      costoProductoEntregadoByDay.set(
        key,
        (costoProductoEntregadoByDay.get(key) || 0) + costs.productDeliveredCost,
      );
      costoFletePromedioByDay.set(
        key,
        (costoFletePromedioByDay.get(key) || 0) + costs.avgFreightCost,
      );
      const packM = gananciaProductContributionsForOrder(o, manualPricingMap, lineTitleToProductIdMap, gananciaLocalFieldsForFreight(o, null));
      if (packM) {
        const rolled = rollupOrderContribToPrimaryProducts(
          packM.contrib,
          linkConfig,
          lineTitleToProductIdMap,
          assignedCompTitleToPid,
        );
        for (const alloc of rolled.complementaryAllocations) {
          accumulateComplementaryDetailGlobal(
            complementaryDetailGlobal,
            alloc.primaryPid,
            alloc.comp,
            alloc.share,
          );
        }
        gananciaMergeProductDay(touchDayProducts(key), rolled.contrib);
      }
    }

    const spendByDayMeta = metaPack.spendByDay || {};
    const spendByDayManual = manualAdPack.spendByDay || {};
    const spendByDay = {};
    for (const k of sortedAsc) {
      spendByDay[k] = Number(spendByDayMeta[k] || 0) + Number(spendByDayManual[k] || 0);
    }
    const metaPartialErrors = [...(metaPack.metaPartialErrors || []), ...(metaProductSpendPack.metaPartialErrors || [])];
    const metaCurrency = metaPack.metaCurrency || '';
    const productSpendByDay = metaProductSpendPack.productSpendByDay || new Map();
    const usesCampaignProductSpend = metaProductSpendPack.allocation === 'meta_campaign_product_links';

    const totalMetaSpend = Object.values(spendByDayMeta).reduce((sum, v) => sum + (Number(v) || 0), 0);
    const shopC = shopCurrency.toUpperCase();
    const metaC = metaCurrency.toUpperCase();
    const sameMetaCurrency =
      Boolean(shopC && metaC && shopC === metaC) ||
      (totalMetaSpend === 0 && Boolean(shopC) && !metaC) ||
      (totalMetaSpend === 0 && !shopC && !metaC);
    let warning = null;
    if (sameMetaCurrency && shopC) {
      /* ok */
    } else if (totalMetaSpend > 0 && shopC && !metaC) {
      warning =
        'Hay gasto en Meta pero no se pudo determinar la divisa de la cuenta; no se calcula la ganancia automática.';
    } else if (totalMetaSpend > 0 && shopC && metaC && shopC !== metaC) {
      warning = `La tienda usa ${shopCurrency} y la(s) cuenta(s) Meta ${metaCurrency}. Convierte manualmente para comparar.`;
    } else if (totalMetaSpend > 0 && !shopC) {
      warning = 'La tienda no reportó divisa en Shopify; revisa el total en el admin.';
    }
    const hasManualMismatchedCurrency = Boolean(
      shopC &&
        sortedAsc.some((k) => {
          const cur = manualAdPack.currenciesByDay[k];
          return Array.isArray(cur) && cur.some((c) => String(c || '').trim().toUpperCase() !== shopC);
        }),
    );
    if (hasManualMismatchedCurrency) {
      warning = warning
        ? `${warning} Además, hay registros de gasto manual en una divisa distinta a la de la tienda.`
        : 'Hay registros de gasto manual en una divisa distinta a la de la tienda.';
    }

    const gananciaComparable = Boolean(sameMetaCurrency && shopC && !hasManualMismatchedCurrency);
    const sortedDesc = [...sortedAsc].reverse();
    /** @type {Map<number, string>} */
    const productLabelByPid = new Map();
    for (const inner of productByDay.values()) {
      const consolidated = consolidateGananciaProductDayInner(inner, lineTitleToProductIdMap);
      trackGananciaProductLabels(productLabelByPid, consolidated);
    }
    const days = [];
    for (const dateStr of sortedDesc) {
      const ventasTotal = ventasByDay.get(dateStr) || 0;
      const ventasEntregadasTotal = ventasEntregadasByDay.get(dateStr) || 0;
      const ventasPedidos = pedidosByDay.get(dateStr) || 0;
      const cantidadProductoTotal = qtyByDay.get(dateStr) || 0;
      const costoProducto = costoProductoByDay.get(dateStr) || 0;
      const costoProductoEntregado = costoProductoEntregadoByDay.get(dateStr) || 0;
      const costoFletePromedio = costoFletePromedioByDay.get(dateStr) || 0;
      const gastoAds = Number(spendByDay[dateStr] || 0);
      let ganancia = null;
      let utilidad = null;
      if (gananciaComparable) {
        ganancia = Math.round((ventasTotal - gastoAds) * 100) / 100;
        utilidad =
          Math.round((ventasEntregadasTotal - gastoAds - costoProductoEntregado - costoFletePromedio) * 100) / 100;
      }
      const innerProdRaw = productByDay.get(dateStr);
      const by_product = buildGananciaByProductForDay(
        innerProdRaw,
        dateStr,
        productSpendByDay,
        productLabelByPid,
        usesCampaignProductSpend,
        lineTitleToProductIdMap,
      );
      days.push({
        date: dateStr,
        ventas_despachadas_total: Math.round(ventasTotal * 100) / 100,
        ventas_entregadas_total: Math.round(ventasEntregadasTotal * 100) / 100,
        ventas_despachadas_pedidos: ventasPedidos,
        cantidad_producto_total: Math.round(cantidadProductoTotal * 100) / 100,
        costo_producto_total: Math.round(costoProducto * 100) / 100,
        costo_producto_entregado_total: Math.round(costoProductoEntregado * 100) / 100,
        costo_flete_promedio_total: Math.round(costoFletePromedio * 100) / 100,
        gasto_publicitario_total: Math.round(gastoAds * 100) / 100,
        ganancia,
        utilidad,
        by_product,
      });
    }

    const productLabelByKey = new Map();
    for (const inner of productByDay.values()) {
      const consolidated = consolidateGananciaProductDayInner(inner, lineTitleToProductIdMap);
      for (const [pk, v] of consolidated) {
        if (!productLabelByKey.has(pk)) {
          productLabelByKey.set(pk, { key: pk, label: String(v.label || pk), product_id: v.product_id ?? null });
        } else {
          const x = productLabelByKey.get(pk);
          if (x && !x.product_id && v.product_id != null) x.product_id = v.product_id;
        }
      }
    }
    for (const [pid, label] of productLabelByPid.entries()) {
      const pk = `p:${pid}`;
      if (!productLabelByKey.has(pk)) {
        productLabelByKey.set(pk, { key: pk, label: String(label || pk), product_id: pid });
      }
    }
    for (const dayRow of days) {
      const byp = dayRow && dayRow.by_product && typeof dayRow.by_product === 'object' ? dayRow.by_product : {};
      for (const [pk, v] of Object.entries(byp)) {
        if (!v || typeof v !== 'object') continue;
        if (!productLabelByKey.has(pk)) {
          productLabelByKey.set(pk, {
            key: pk,
            label: String(v.label || pk),
            product_id: v.product_id ?? null,
          });
        }
      }
    }
    const complementaryIds = linkConfig.complementaryProductIds || new Set();
    const product_options = [...productLabelByKey.values()]
      .filter((opt) => {
        const pid = opt.product_id != null ? Number(opt.product_id) : null;
        // Ocultar solo complementarios vinculados a campaña; el resto (incl. productos nuevos) sí se lista.
        if (pid != null && Number.isFinite(pid) && complementaryIds.has(pid)) return false;
        return true;
      })
      .sort((a, b) => String(a.label).localeCompare(String(b.label), 'es', { sensitivity: 'base' }));

    const assignedCompIdsNeedingLabel = [];
    for (const compSet of linkConfig.primaryToComplementaryIds.values()) {
      for (const compPid of compSet) {
        if (!productLabelByPid.has(compPid)) assignedCompIdsNeedingLabel.push(compPid);
      }
    }
    if (assignedCompIdsNeedingLabel.length) {
      const shopifyTitles = await loadShopifyProductTitlesByIds(
        req.organizationId,
        assignedCompIdsNeedingLabel,
      );
      for (const [pid, title] of shopifyTitles) {
        if (title) productLabelByPid.set(pid, title);
      }
    }
    normalizeComplementaryDetailGlobalKeys(
      complementaryDetailGlobal,
      lineTitleToProductIdMap,
      productLabelByPid,
    );
    ensureAssignedComplementaryProductsInGlobal(
      complementaryDetailGlobal,
      linkConfig.primaryToComplementaryIds,
      productLabelByPid,
    );

    const filteredDays = hasProductFilter
      ? days.map((row) => {
          const byp = row && row.by_product && typeof row.by_product === 'object' ? row.by_product : {};
          const selected = Object.values(byp).find(
            (x) => x && Number.isFinite(Number(x.product_id)) && Number(x.product_id) === productIdFilterNum,
          );
          if (!selected) {
            return {
              ...row,
              ventas_despachadas_total: 0,
              ventas_entregadas_total: 0,
              ventas_despachadas_pedidos: 0,
              cantidad_producto_total: 0,
              costo_producto_total: 0,
              costo_producto_entregado_total: 0,
              costo_flete_promedio_total: 0,
              gasto_publicitario_total: 0,
              ganancia: gananciaComparable ? 0 : null,
              utilidad: gananciaComparable ? 0 : null,
              by_product: {},
            };
          }
          const ventasDesp = Number(selected.ventas_despachadas_total || 0);
          const ventasEnt = Number(selected.ventas_entregadas_total || 0);
          const pedidos = Number(selected.ventas_despachadas_pedidos || 0);
          const qty = Number(selected.cantidad_producto_total || 0);
          const costoProd = Number(selected.costo_producto_total || 0);
          const costoProdEnt = Number(selected.costo_producto_entregado_total || 0);
          const costoFlete = Number(selected.costo_flete_promedio_total || 0);
          let gastoAds = 0;
          if (usesCampaignProductSpend) {
            gastoAds = Math.round(productLinkedSpendForDay(productSpendByDay, row.date, productIdFilterNum) * 100) / 100;
          } else {
            const totalVentasDay = Number(row.ventas_despachadas_total || 0);
            const shareByVentas =
              totalVentasDay > 0 && Number.isFinite(totalVentasDay)
                ? Math.max(0, Math.min(1, ventasDesp / totalVentasDay))
                : 0;
            gastoAds = Math.round(Number(row.gasto_publicitario_total || 0) * shareByVentas * 100) / 100;
          }
          return {
            ...row,
            ventas_despachadas_total: Math.round(ventasDesp * 100) / 100,
            ventas_entregadas_total: Math.round(ventasEnt * 100) / 100,
            ventas_despachadas_pedidos: pedidos,
            cantidad_producto_total: Math.round(qty * 100) / 100,
            costo_producto_total: Math.round(costoProd * 100) / 100,
            costo_producto_entregado_total: Math.round(costoProdEnt * 100) / 100,
            costo_flete_promedio_total: Math.round(costoFlete * 100) / 100,
            gasto_publicitario_total: gastoAds,
            ganancia: gananciaComparable ? Math.round((ventasDesp - gastoAds) * 100) / 100 : null,
            utilidad: gananciaComparable ? Math.round((ventasEnt - gastoAds - costoProdEnt - costoFlete) * 100) / 100 : null,
            by_product: {
              [String(selected.product_id ?? productIdFilterNum)]: {
                ...selected,
                gasto_publicitario_total: gastoAds,
              },
            },
          };
        })
      : days;

    sendCached({
      shop_calendar_timezone: iana,
      ventas_currency: shopCurrency || null,
      meta_currency: metaCurrency || null,
      ganancia_comparable: gananciaComparable,
      warning,
      meta_partial_errors: metaPartialErrors,
      available_months,
      months_applied: requested,
      implicit_window_days: usedImplicitLast7d ? 7 : null,
      days: filteredDays,
      product_options,
      product_id_applied: hasProductFilter ? productIdFilterNum : null,
      product_spend_allocation: usesCampaignProductSpend
        ? 'meta_campaign_product_links'
        : hasProductFilter
          ? 'ventas_despachadas_prorrata_dia'
          : null,
      primary_product_ids: [...primaryProductIds],
      product_complementary_detail: complementaryDetailGlobalToJson(complementaryDetailGlobal),
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al calcular la serie de ganancia diaria' });
  }
});

app.get(
  '/api/calculadora-cod/productos',
  verifyToken,
  scopeToOrganization,
  requireModuleAccess('calculadora_cod'),
  async (req, res) => {
    try {
      const { rows } = await pool.query(
        `SELECT DISTINCT ON (c.product_name)
                c.product_name,
                (SELECT COUNT(*)::int FROM calculadora_cod_calculos x
                   WHERE x.user_id = $1 AND x.product_name = c.product_name) AS versions_count,
                GREATEST(c.created_at, COALESCE(c.updated_at, c.created_at)) AS last_updated,
                c.kpis_json,
                c.currency
           FROM calculadora_cod_calculos c
          WHERE c.user_id = $1
          ORDER BY c.product_name, c.created_at DESC`,
        [req.user.userId],
      );
      res.json({
        productos: rows.map((r) => {
          const mixK = mixObjetivoPonderadoFromKpisJson(r.kpis_json);
          const cur = String(r.currency || 'COP').trim().toUpperCase();
          const currency = ['COP', 'USD', 'MXN'].includes(cur) ? cur : 'COP';
          return {
            product_name: r.product_name,
            last_updated: r.last_updated ? new Date(r.last_updated).toISOString() : null,
            versions_count: Number(r.versions_count) || 0,
            currency,
            cpa_objetivo_ponderado: mixK.cpa_objetivo_ponderado,
            roas_objetivo_ponderado: mixK.roas_objetivo_ponderado,
          };
        }),
      });
    } catch (e) {
      if (e && e.code === '42P01') {
        return res.status(503).json({
          error: 'Falta la tabla calculadora_cod_calculos. Reinicia el backend para ejecutar initDb.',
        });
      }
      console.error('[calculadora-cod/productos]', e);
      res.status(500).json({ error: 'Error al listar productos' });
    }
  },
);

app.get(
  '/api/calculadora-cod/productos/:nombre/historico',
  verifyToken,
  scopeToOrganization,
  requireModuleAccess('calculadora_cod'),
  async (req, res) => {
    try {
      const raw = req.params.nombre != null ? String(req.params.nombre) : '';
      const productName = normalizeCalculadoraProductName(decodeURIComponent(raw.replace(/\+/g, ' ')));
      if (!productName) {
        return res.status(400).json({ error: 'Nombre de producto inválido' });
      }
      const { rows } = await pool.query(
        `SELECT id, created_at, updated_at, inputs_json, kpis_json, currency, notes
           FROM calculadora_cod_calculos
          WHERE user_id = $1 AND product_name = $2
          ORDER BY created_at ASC`,
        [req.user.userId, productName],
      );
      res.json({
        historico: rows.map((r) => calculadoraCalculoRowToJson(r)),
      });
    } catch (e) {
      if (e && e.code === '42P01') {
        return res.status(503).json({
          error: 'Falta la tabla calculadora_cod_calculos. Reinicia el backend para ejecutar initDb.',
        });
      }
      console.error('[calculadora-cod/historico]', e);
      res.status(500).json({ error: 'Error al cargar histórico' });
    }
  },
);

app.get(
  '/api/calculadora-cod/productos/:nombre/ultimo',
  verifyToken,
  scopeToOrganization,
  requireModuleAccess('calculadora_cod'),
  async (req, res) => {
    try {
      const raw = req.params.nombre != null ? String(req.params.nombre) : '';
      const productName = normalizeCalculadoraProductName(decodeURIComponent(raw.replace(/\+/g, ' ')));
      if (!productName) {
        return res.status(400).json({ error: 'Nombre de producto inválido' });
      }
      const { rows } = await pool.query(
        `SELECT id, created_at, updated_at, inputs_json, kpis_json, currency, notes
           FROM calculadora_cod_calculos
          WHERE user_id = $1 AND product_name = $2
          ORDER BY created_at DESC
          LIMIT 1`,
        [req.user.userId, productName],
      );
      const row = rows[0];
      res.json({
        calculo: row ? calculadoraCalculoRowToJson(row) : null,
      });
    } catch (e) {
      if (e && e.code === '42P01') {
        return res.status(503).json({
          error: 'Falta la tabla calculadora_cod_calculos. Reinicia el backend para ejecutar initDb.',
        });
      }
      console.error('[calculadora-cod/ultimo]', e);
      res.status(500).json({ error: 'Error al cargar el último cálculo' });
    }
  },
);

app.post(
  '/api/calculadora-cod/calculos',
  verifyToken,
  scopeToOrganization,
  requireModuleAccess('calculadora_cod'),
  async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const product_name = normalizeCalculadoraProductName(body.product_name);
      if (!product_name) {
        return res.status(400).json({ error: 'product_name es obligatorio' });
      }
      if (!body.inputs_json || typeof body.inputs_json !== 'object' || Array.isArray(body.inputs_json)) {
        return res.status(400).json({ error: 'inputs_json debe ser un objeto' });
      }
      if (!body.kpis_json || typeof body.kpis_json !== 'object' || Array.isArray(body.kpis_json)) {
        return res.status(400).json({ error: 'kpis_json debe ser un objeto' });
      }
      const cur = String(body.currency || 'COP')
        .trim()
        .toUpperCase();
      if (!['COP', 'USD', 'MXN'].includes(cur)) {
        return res.status(400).json({ error: 'currency debe ser COP, USD o MXN' });
      }
      const notes = body.notes != null ? String(body.notes).slice(0, 4000) : null;
      const inputsStr = JSON.stringify(body.inputs_json);
      const kpisStr = JSON.stringify(body.kpis_json);
      const { rows: prevRows } = await pool.query(
        `SELECT id FROM calculadora_cod_calculos
          WHERE user_id = $1 AND product_name = $2
          ORDER BY created_at DESC
          LIMIT 1`,
        [req.user.userId, product_name],
      );
      const prevId = prevRows[0]?.id;
      let row;
      if (prevId) {
        const upd = await pool.query(
          `UPDATE calculadora_cod_calculos
              SET inputs_json = $3::jsonb,
                  kpis_json = $4::jsonb,
                  currency = $5,
                  notes = $6,
                  updated_at = now()
            WHERE id = $1 AND user_id = $2
          RETURNING id, created_at, updated_at, inputs_json, kpis_json, currency, notes`,
          [prevId, req.user.userId, inputsStr, kpisStr, cur, notes],
        );
        row = upd.rows[0];
      } else {
        const ins = await pool.query(
          `INSERT INTO calculadora_cod_calculos (user_id, product_name, inputs_json, kpis_json, currency, notes)
           VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6)
           RETURNING id, created_at, updated_at, inputs_json, kpis_json, currency, notes`,
          [req.user.userId, product_name, inputsStr, kpisStr, cur, notes],
        );
        row = ins.rows[0];
      }
      res.status(prevId ? 200 : 201).json({
        calculo: calculadoraCalculoRowToJson(row),
      });
    } catch (e) {
      if (e && e.code === '42P01') {
        return res.status(503).json({
          error: 'Falta la tabla calculadora_cod_calculos. Reinicia el backend para ejecutar initDb.',
        });
      }
      console.error('[calculadora-cod/calculos POST]', e);
      res.status(500).json({ error: 'Error al guardar el cálculo' });
    }
  },
);

app.delete(
  '/api/calculadora-cod/calculos/:id',
  verifyToken,
  scopeToOrganization,
  requireModuleAccess('calculadora_cod'),
  async (req, res) => {
    try {
      const id = parseInt(String(req.params.id), 10);
      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ error: 'ID inválido' });
      }
      const del = await pool.query(
        `DELETE FROM calculadora_cod_calculos WHERE id = $1 AND user_id = $2 RETURNING id`,
        [id, req.user.userId],
      );
      if (del.rowCount === 0) {
        return res.status(404).json({ error: 'Cálculo no encontrado' });
      }
      res.json({ success: true });
    } catch (e) {
      if (e && e.code === '42P01') {
        return res.status(503).json({
          error: 'Falta la tabla calculadora_cod_calculos. Reinicia el backend para ejecutar initDb.',
        });
      }
      console.error('[calculadora-cod/calculos DELETE]', e);
      res.status(500).json({ error: 'Error al eliminar el cálculo' });
    }
  },
);

app.put('/api/shopify/orders/:orderId/local-fields', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const orderIdRaw = parseInt(String(req.params.orderId), 10);
    if (!Number.isFinite(orderIdRaw) || orderIdRaw === 0) {
      return res.status(400).json({ error: 'ID de pedido inválido' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const bodyKeys = Object.keys(body);
    if (orderIdRaw < 0) {
      if (body.sync_to_shopify === true) {
        return res.status(400).json({ error: 'Los pedidos manuales Motico no se sincronizan con Shopify.' });
      }
      const manualId = -orderIdRaw;
      const onlyPaymentStatusUpdate = isOnlyPaymentStatusMutation(bodyKeys);
      const { rows: mrows } = await pool.query(
        `SELECT id, price_override, quantity_override, motico_status, financial_status, pago_al_recibir_override, total_a_pagar_override, total_price, product_summary, line_items_json, shipping_json
         FROM motico_manual_orders
         WHERE id = $1 AND organization_id = $2`,
        [manualId, req.organizationId],
      );
      if (!mrows.length) {
        return res.status(404).json({ error: 'Pedido manual no encontrado' });
      }
      const cur = mrows[0];
      const currentMoticoStatus =
        cur.motico_status != null && String(cur.motico_status) !== '' ? String(cur.motico_status) : MOTICO_STATUS_DEFAULT;
      const currentMoticoStatusNormalized = String(currentMoticoStatus || '').toLowerCase();
      const unlockReason = String(body.unlock_reason || '').trim();
      const requestedMoticoStatus = body.motico_status !== undefined ? String(body.motico_status) : '';
      const requestedInternalManual = body.internal_status !== undefined ? String(body.internal_status) : '';
      const requestedEstadoUnlock = requestedInternalManual || requestedMoticoStatus;
      const unlockFromMoticoLockedRequested =
        (currentMoticoStatusNormalized === 'despachado' || currentMoticoStatusNormalized === 'cancelado') &&
        requestedEstadoUnlock === 'sin_revisar' &&
        unlockReason.length >= 5;
      if (
        (currentMoticoStatusNormalized === 'despachado' || currentMoticoStatusNormalized === 'cancelado') &&
        !onlyPaymentStatusUpdate &&
        !unlockFromMoticoLockedRequested
      ) {
        const msg =
          currentMoticoStatusNormalized === 'cancelado'
            ? 'Pedido cancelado: responde el motivo y desbloquea antes de editar.'
            : 'Pedido despachado: responde el motivo y desbloquea antes de editar.';
        return res.status(409).json({ error: msg });
      }
      let price_override = cur.price_override != null ? Number(cur.price_override) : null;
      if (body.price_override !== undefined) {
        if (body.price_override === null) price_override = null;
        else {
          const n = parseMoneyAmount(body.price_override);
          if (n == null) {
            return res.status(400).json({ error: 'Precio no válido' });
          }
          price_override = n;
        }
      }
      let quantity_override = cur.quantity_override != null ? Number(cur.quantity_override) : null;
      if (body.quantity_override !== undefined) {
        if (body.quantity_override === null) quantity_override = null;
        else {
          const q = parseInt(String(body.quantity_override), 10);
          if (!Number.isFinite(q) || q < 0) {
            return res.status(400).json({ error: 'Cantidad no válida' });
          }
          quantity_override = q;
        }
      }
      let motico_status = normalizeLegacyMoticoEstadoToUnified(
        cur.motico_status != null && String(cur.motico_status) !== '' ? String(cur.motico_status) : MOTICO_STATUS_DEFAULT,
      );
      if (body.internal_status !== undefined) {
        const s = String(body.internal_status);
        if (!SHOPIFY_INTERNAL_STATUSES.has(s)) {
          return res.status(400).json({ error: 'Estado interno no válido' });
        }
        motico_status = s;
      } else if (body.motico_status !== undefined) {
        const ms = String(body.motico_status);
        if (!SHOPIFY_INTERNAL_STATUSES.has(ms)) {
          return res.status(400).json({ error: 'Estado Motico no válido' });
        }
        motico_status = ms;
      }
      let financial_status = cur.financial_status != null ? String(cur.financial_status).toLowerCase() : 'pending';
      if (!MOTICO_PAYMENT_STATUSES.has(financial_status)) financial_status = 'pending';
      if (body.payment_status !== undefined) {
        const ps = String(body.payment_status || '').toLowerCase();
        if (!MOTICO_PAYMENT_STATUSES.has(ps)) {
          return res.status(400).json({ error: 'Estado de pago no válido' });
        }
        financial_status = ps;
      }
      let total_a_pagar_override = cur.total_a_pagar_override != null ? Number(cur.total_a_pagar_override) : null;
      if (total_a_pagar_override != null && !Number.isFinite(total_a_pagar_override)) total_a_pagar_override = null;
      let pago_al_recibir_override =
        cur.pago_al_recibir_override != null ? Number(cur.pago_al_recibir_override) : 0;
      if (!Number.isFinite(pago_al_recibir_override) || pago_al_recibir_override < 0) pago_al_recibir_override = 0;
      if (body.pago_al_recibir_override !== undefined) {
        const recv = Number(body.pago_al_recibir_override);
        if (!Number.isFinite(recv) || recv < 0) {
          return res.status(400).json({ error: 'Pago al recibir no válido' });
        }
        pago_al_recibir_override = recv;
      }
      if (body.total_a_pagar_override !== undefined) {
        if (body.total_a_pagar_override === null) total_a_pagar_override = null;
        else {
          const bal = Number(body.total_a_pagar_override);
          if (!Number.isFinite(bal) || bal < 0) {
            return res.status(400).json({ error: 'Total a pagar no válido' });
          }
          total_a_pagar_override = bal;
        }
      }
      let line_items_json = Array.isArray(cur.line_items_json) ? cur.line_items_json : [];
      if (typeof cur.line_items_json === 'string') {
        try {
          const parsed = JSON.parse(cur.line_items_json);
          line_items_json = Array.isArray(parsed) ? parsed : [];
        } catch {
          line_items_json = [];
        }
      }
      let product_summary = String(cur.product_summary || '').trim();
      if (body.line_items !== undefined) {
        if (!Array.isArray(body.line_items) || body.line_items.length === 0) {
          return res.status(400).json({ error: 'Envía al menos un producto válido' });
        }
        const parsedLines = [];
        for (const raw of body.line_items) {
          if (!raw || typeof raw !== 'object') continue;
          const li = raw;
          const title = String(li.title || li.name || '').trim();
          if (!title) continue;
          const q = parseInt(String(li.quantity != null ? li.quantity : '1'), 10);
          if (!Number.isFinite(q) || q < 1) continue;
          parsedLines.push({
            product_id: li.product_id != null ? Number(li.product_id) || null : null,
            variant_id: li.variant_id != null ? Number(li.variant_id) || null : null,
            title,
            variant_title: String(li.variant_title || '').trim(),
            sku: String(li.sku || '').trim(),
            barcode: String(li.barcode || '').trim(),
            quantity: q,
          });
        }
        if (!parsedLines.length) {
          return res.status(400).json({ error: 'Envía al menos un producto válido' });
        }
        const effectiveTotal =
          price_override != null && Number.isFinite(Number(price_override))
            ? Number(price_override)
            : Number(cur.total_price || 0);
        const qtyTotal = parsedLines.reduce((acc, li) => acc + li.quantity, 0) || 1;
        const unitPrice = Math.round((effectiveTotal / qtyTotal) * 10000) / 10000;
        line_items_json = parsedLines.map((li, idx) => ({
          id: idx + 1,
          product_id: li.product_id,
          variant_id: li.variant_id,
          title: li.title,
          variant_title: li.variant_title,
          sku: li.sku,
          barcode: li.barcode,
          quantity: li.quantity,
          price: String(unitPrice),
          properties: [],
        }));
        product_summary = parsedLines
          .map((li) => (li.variant_title ? `${li.title} (${li.variant_title})` : li.title))
          .join(' + ')
          .slice(0, 600);
        // La cantidad vive en las líneas; el override de cabecera deja de aplicar y evita mostrar 1 cuando hay 2+ unidades en líneas.
        quantity_override = null;
      }
      let shipping_json = {};
      if (cur.shipping_json && typeof cur.shipping_json === 'object') shipping_json = { ...cur.shipping_json };
      else if (typeof cur.shipping_json === 'string') {
        try {
          const parsedShip = JSON.parse(cur.shipping_json);
          if (parsedShip && typeof parsedShip === 'object') shipping_json = parsedShip;
        } catch {
          shipping_json = {};
        }
      }
      if (body.mensajero !== undefined) {
        if (body.mensajero === null || body.mensajero === '') {
          delete shipping_json.mensajero;
          shipping_json.removed_from_motico = true;
          shipping_json.removed_from_motico_at = new Date().toISOString();
          if (unlockReason.length >= 5) shipping_json.removed_from_motico_reason = unlockReason;
        } else {
          const m = String(body.mensajero).trim().toLowerCase();
          if (!SHOPIFY_MENSAJEROS.has(m)) {
            return res.status(400).json({ error: 'Mensajero no válido' });
          }
          shipping_json.mensajero = m;
          if (m === 'motico') {
            shipping_json.removed_from_motico = false;
            // Para pedidos manuales antiguos, registrar la fecha de asignación permite que entren por filtro de fecha en Motico.
            const assignedDateRaw = String(
              shipping_json.assigned_date || shipping_json.fecha_asignada || shipping_json.assignedDate || '',
            ).trim();
            if (!/^\d{4}-\d{2}-\d{2}$/.test(assignedDateRaw)) {
              shipping_json.assigned_date = new Date().toISOString().slice(0, 10);
            }
            delete shipping_json.removed_from_motico_at;
            delete shipping_json.removed_from_motico_reason;
          } else {
            shipping_json.removed_from_motico = true;
            shipping_json.removed_from_motico_at = new Date().toISOString();
            if (unlockReason.length >= 5) shipping_json.removed_from_motico_reason = unlockReason;
            delete shipping_json.assigned_date;
            delete shipping_json.fecha_asignada;
            delete shipping_json.assignedDate;
          }
        }
      }
      const prevManualUnifiedDespacho = normalizeLegacyMoticoEstadoToUnified(currentMoticoStatus);
      const nextManualUnifiedDespacho = normalizeLegacyMoticoEstadoToUnified(motico_status);
      const manualStampLastDespachado =
        nextManualUnifiedDespacho === 'despachado' && prevManualUnifiedDespacho !== 'despachado';
      const manualLastDespachadoParam = manualStampLastDespachado ? new Date() : null;
      await pool.query(
        `UPDATE motico_manual_orders SET
          price_override = $1,
          quantity_override = $2,
          motico_status = $3,
          total_a_pagar_override = $4,
          financial_status = $5,
          pago_al_recibir_override = $6,
          line_items_json = $7::jsonb,
          product_summary = $8,
          shipping_json = $9::jsonb,
          last_despachado_at = COALESCE($10::timestamptz, motico_manual_orders.last_despachado_at),
          updated_at = now()
        WHERE id = $11 AND organization_id = $12`,
        [
          price_override,
          quantity_override,
          motico_status,
          total_a_pagar_override,
          financial_status,
          pago_al_recibir_override,
          JSON.stringify(line_items_json),
          product_summary,
          JSON.stringify(shipping_json),
          manualLastDespachadoParam,
          manualId,
          req.organizationId,
        ],
      );
      await appendOrderChangeLog(req, {
        orderSource: 'motico_manual',
        orderId: manualId,
        action: 'update_local_fields',
        payload: {
          internal_status: motico_status,
          financial_status,
          price_override,
          quantity_override,
          pago_al_recibir_override,
          total_a_pagar_override,
          has_line_items: Array.isArray(line_items_json) && line_items_json.length > 0,
        },
      });
      const paymentBadge = mapFinancialToBadge(financial_status);
      const { rows: refreshedRows } = await pool.query(
        `SELECT * FROM motico_manual_orders WHERE id = $1 AND organization_id = $2`,
        [manualId, req.organizationId],
      );
      const refreshedMapped = refreshedRows[0] ? mapMoticoManualOrderRowFromDb(refreshedRows[0]) : null;
      const responseMensajero = refreshedMapped ? refreshedMapped.mensajero : null;
      invalidateGananciaDiariaCaches(req.organizationId);
      return res.json({
        ok: true,
        internal_status: motico_status,
        price_override,
        quantity_override,
        mensajero: responseMensajero,
        motico_status,
        payment_status_override: financial_status,
        financial_status,
        label: paymentBadge.label,
        badgeVariant: paymentBadge.variant,
        pago_al_recibir_override,
        total_a_pagar_override,
      });
    }

    const orderId = orderIdRaw;
    const { rows: existing } = await pool.query(
      `SELECT internal_status, price_override, quantity_override, mensajero, motico_status, payment_status_override, pago_al_recibir_override, anticipo_kovo_explicit, pagado_al_recibir_override, total_a_pagar_override, shipping_address_override, line_items_override_json
       FROM shopify_order_local_fields WHERE organization_id = $1 AND shopify_order_id = $2`,
      [req.organizationId, orderId],
    );
    const cur = existing[0] || {};
    const onlyPaymentStatusUpdate = isOnlyPaymentStatusMutation(bodyKeys);
    const curEstado = mergeDisplayedOrderEstado(cur.internal_status, cur.motico_status);
    const unlockReasonCombined = String(body.unlock_reason || '').trim();
    const requestedMoticoStatus = body.motico_status !== undefined ? String(body.motico_status) : '';
    const requestedInternalStatus = body.internal_status !== undefined ? String(body.internal_status) : '';
    const requestedEstadoUnlock = requestedInternalStatus || requestedMoticoStatus;
    const unlockFromLockedCombined =
      (curEstado === 'despachado' || curEstado === 'cancelado') &&
      requestedEstadoUnlock === 'sin_revisar' &&
      unlockReasonCombined.length >= 5;
    if ((curEstado === 'despachado' || curEstado === 'cancelado') && !onlyPaymentStatusUpdate && !unlockFromLockedCombined) {
      const msg =
        curEstado === 'cancelado'
          ? 'Pedido cancelado: responde el motivo y desbloquea antes de editar.'
          : 'Pedido despachado: responde el motivo y desbloquea antes de editar.';
      return res.status(409).json({ error: msg });
    }
    let internal_status = curEstado;
    if (body.internal_status !== undefined) {
      const s = String(body.internal_status);
      if (!SHOPIFY_INTERNAL_STATUSES.has(s)) {
        return res.status(400).json({ error: 'Estado interno no válido' });
      }
      internal_status = s;
    }
    let price_override = cur.price_override != null ? Number(cur.price_override) : null;
    if (body.price_override !== undefined) {
      if (body.price_override === null) price_override = null;
      else {
        const n = parseMoneyAmount(body.price_override);
        if (n == null) {
          return res.status(400).json({ error: 'Precio no válido' });
        }
        price_override = n;
      }
    }
    let quantity_override = cur.quantity_override != null ? Number(cur.quantity_override) : null;
    if (body.quantity_override !== undefined) {
      if (body.quantity_override === null) quantity_override = null;
      else {
        const q = parseInt(String(body.quantity_override), 10);
        if (!Number.isFinite(q) || q < 0) {
          return res.status(400).json({ error: 'Cantidad no válida' });
        }
        quantity_override = q;
      }
    }
    let mensajero = cur.mensajero || null;
    if (body.mensajero !== undefined) {
      if (body.mensajero === null || body.mensajero === '') mensajero = null;
      else {
        const m = String(body.mensajero).toLowerCase();
        if (!SHOPIFY_MENSAJEROS.has(m)) {
          return res.status(400).json({ error: 'Mensajero no válido' });
        }
        mensajero = m;
      }
    }
    let motico_status = curEstado;
    if (body.motico_status !== undefined) {
      const ms = String(body.motico_status);
      if (!SHOPIFY_INTERNAL_STATUSES.has(ms)) {
        return res.status(400).json({ error: 'Estado Motico no válido' });
      }
      motico_status = ms;
    }
    if (body.internal_status !== undefined) {
      motico_status = internal_status;
    } else if (body.motico_status !== undefined) {
      internal_status = motico_status;
    }
    let payment_status_override =
      cur.payment_status_override != null ? String(cur.payment_status_override).toLowerCase() : null;
    if (payment_status_override != null && !MOTICO_PAYMENT_STATUSES.has(payment_status_override)) {
      payment_status_override = null;
    }
    if (body.payment_status !== undefined) {
      const ps = String(body.payment_status || '').toLowerCase();
      if (!MOTICO_PAYMENT_STATUSES.has(ps)) {
        return res.status(400).json({ error: 'Estado de pago no válido' });
      }
      payment_status_override = ps;
    }

    let total_a_pagar_override = cur.total_a_pagar_override != null ? Number(cur.total_a_pagar_override) : null;
    if (total_a_pagar_override != null && !Number.isFinite(total_a_pagar_override)) total_a_pagar_override = null;
    let anticipo_kovo_explicit = cur.anticipo_kovo_explicit === true;
    let pago_al_recibir_override =
      cur.pago_al_recibir_override != null ? Number(cur.pago_al_recibir_override) : 0;
    if (!Number.isFinite(pago_al_recibir_override) || pago_al_recibir_override < 0) pago_al_recibir_override = 0;
    if (body.pago_al_recibir_override !== undefined) {
      const recv = Number(body.pago_al_recibir_override);
      if (!Number.isFinite(recv) || recv < 0) {
        return res.status(400).json({ error: 'Pago al recibir no válido' });
      }
      pago_al_recibir_override = recv;
      anticipo_kovo_explicit = true;
    }
    let pagado_al_recibir_override =
      cur.pagado_al_recibir_override != null ? Number(cur.pagado_al_recibir_override) : 0;
    if (!Number.isFinite(pagado_al_recibir_override) || pagado_al_recibir_override < 0) {
      pagado_al_recibir_override = 0;
    }
    if (body.pagado_al_recibir_override !== undefined) {
      const paid = Number(body.pagado_al_recibir_override);
      if (!Number.isFinite(paid) || paid < 0) {
        return res.status(400).json({ error: 'Pagado al recibir no válido' });
      }
      pagado_al_recibir_override = paid;
    }
    if (body.total_a_pagar_override !== undefined) {
      if (body.total_a_pagar_override === null) total_a_pagar_override = null;
      else {
        const bal = Number(body.total_a_pagar_override);
        if (!Number.isFinite(bal) || bal < 0) {
          return res.status(400).json({ error: 'Total a pagar no válido' });
        }
        total_a_pagar_override = bal;
      }
    }
    let line_items_override_json = cur.line_items_override_json;
    if (typeof line_items_override_json === 'string') {
      try {
        line_items_override_json = JSON.parse(line_items_override_json);
      } catch {
        line_items_override_json = null;
      }
    }
    let shipping_address_override = cur.shipping_address_override;
    if (typeof shipping_address_override === 'string') {
      try {
        shipping_address_override = JSON.parse(shipping_address_override);
      } catch {
        shipping_address_override = null;
      }
    }
    if (body.line_items !== undefined) {
      if (body.line_items === null) {
        line_items_override_json = null;
      } else if (!Array.isArray(body.line_items)) {
        return res.status(400).json({ error: 'line_items debe ser un arreglo o null' });
      } else if (body.line_items.length === 0) {
        line_items_override_json = null;
      } else {
        const parsedLines = parseShopifyOrderLineItemsOverrideFromBody(body.line_items);
        if (!parsedLines) {
          return res.status(400).json({ error: 'Envía al menos una línea de producto válida (título y cantidad).' });
        }
        line_items_override_json = parsedLines;
        const sumQ = parsedLines.reduce((acc, li) => acc + li.quantity, 0);
        if (Number.isFinite(sumQ) && sumQ > 0) quantity_override = sumQ;
      }
    }

    const prevUnifiedDespacho = mergeDisplayedOrderEstado(cur.internal_status, cur.motico_status);
    const nextUnifiedDespacho = mergeDisplayedOrderEstado(internal_status, motico_status);
    const shouldStampLastDespachado =
      nextUnifiedDespacho === 'despachado' && prevUnifiedDespacho !== 'despachado';
    const lastDespachadoParam = shouldStampLastDespachado ? new Date() : null;

    const insertSql = `INSERT INTO shopify_order_local_fields (organization_id, shopify_order_id, internal_status, price_override, quantity_override, mensajero, motico_status, payment_status_override, pago_al_recibir_override, pagado_al_recibir_override, total_a_pagar_override, shipping_address_override, line_items_override_json, last_despachado_at, anticipo_kovo_explicit, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14, $15, $16)
       ON CONFLICT (organization_id, shopify_order_id) DO UPDATE SET
         internal_status = EXCLUDED.internal_status,
         price_override = EXCLUDED.price_override,
         quantity_override = EXCLUDED.quantity_override,
         mensajero = EXCLUDED.mensajero,
         motico_status = EXCLUDED.motico_status,
         payment_status_override = EXCLUDED.payment_status_override,
         pago_al_recibir_override = EXCLUDED.pago_al_recibir_override,
         anticipo_kovo_explicit = EXCLUDED.anticipo_kovo_explicit,
         pagado_al_recibir_override = EXCLUDED.pagado_al_recibir_override,
         total_a_pagar_override = EXCLUDED.total_a_pagar_override,
         shipping_address_override = EXCLUDED.shipping_address_override,
         line_items_override_json = EXCLUDED.line_items_override_json,
         last_despachado_at = COALESCE(EXCLUDED.last_despachado_at, shopify_order_local_fields.last_despachado_at),
         updated_by = EXCLUDED.updated_by,
         updated_at = now()`;
    const insertParams = [
      req.organizationId,
      orderId,
      internal_status,
      price_override,
      quantity_override,
      mensajero,
      motico_status,
      payment_status_override,
      pago_al_recibir_override,
      pagado_al_recibir_override,
      total_a_pagar_override,
      shipping_address_override && typeof shipping_address_override === 'object'
        ? JSON.stringify(shipping_address_override)
        : null,
      line_items_override_json && typeof line_items_override_json === 'object'
        ? JSON.stringify(line_items_override_json)
        : null,
      lastDespachadoParam,
      anticipo_kovo_explicit,
      req.user.userId,
    ];

    await pool.query(insertSql, insertParams);
    await appendOrderChangeLog(req, {
      orderSource: 'shopify',
      orderId,
      action: 'update_local_fields',
      payload: {
        internal_status,
        motico_status,
        payment_status_override,
        price_override,
        quantity_override,
        mensajero,
        pago_al_recibir_override,
        anticipo_kovo_explicit,
        pagado_al_recibir_override,
        total_a_pagar_override,
        has_line_items: !!(line_items_override_json && typeof line_items_override_json === 'object'),
        has_shipping_override: !!(shipping_address_override && typeof shipping_address_override === 'object'),
      },
    });

    invalidateGananciaDiariaCaches(req.organizationId);

    res.json({
      ok: true,
      internal_status,
      price_override,
      quantity_override,
      mensajero,
      motico_status,
      payment_status_override,
      financial_status: payment_status_override || null,
      label: payment_status_override ? mapFinancialToBadge(payment_status_override).label : null,
      badgeVariant: payment_status_override ? mapFinancialToBadge(payment_status_override).variant : null,
      pago_al_recibir_override,
      anticipo_kovo_explicit,
      pagado_al_recibir_override,
      total_a_pagar_override,
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al guardar campos del pedido' });
  }
});

app.get('/api/shopify/orders/:orderId/audit-log', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const orderIdRaw = parseInt(String(req.params.orderId), 10);
    if (!Number.isFinite(orderIdRaw) || orderIdRaw === 0) {
      return res.status(400).json({ error: 'ID de pedido inválido' });
    }
    const orderSource = orderIdRaw < 0 ? 'motico_manual' : 'shopify';
    const normalizedOrderId = orderIdRaw < 0 ? -orderIdRaw : orderIdRaw;
    const { rows } = await pool.query(
      `SELECT id, order_source, order_id, action, user_id, user_name, user_email, user_role, payload, created_at
       FROM order_change_logs
       WHERE organization_id = $1 AND order_source = $2 AND order_id = $3
       ORDER BY created_at DESC
       LIMIT 150`,
      [req.organizationId, orderSource, normalizedOrderId],
    );
    return res.json({
      logs: rows.map((r) => ({
        id: Number(r.id),
        order_source: String(r.order_source || ''),
        order_id: Number(r.order_id),
        action: String(r.action || ''),
        user_id: r.user_id != null ? Number(r.user_id) : null,
        user_name: String(r.user_name || ''),
        user_email: String(r.user_email || ''),
        user_role: String(r.user_role || ''),
        payload: r.payload && typeof r.payload === 'object' ? r.payload : {},
        created_at: r.created_at ? new Date(r.created_at).toISOString() : null,
      })),
    });
  } catch (e) {
    if (e && e.code === '42P01') {
      return res.json({ logs: [] });
    }
    console.error('[shopify/orders/:orderId/audit-log]', e);
    return res.status(500).json({ error: 'Error al cargar historial del pedido' });
  }
});

app.put(
  '/api/shopify/orders/:orderId/shipping-address',
  verifyToken,
  scopeToOrganization,
  async (req, res) => {
    try {
      const orderId = parseInt(String(req.params.orderId), 10);
      if (!Number.isFinite(orderId) || orderId === 0) {
        return res.status(400).json({ error: 'ID de pedido inválido' });
      }
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const allowed = ['province', 'city', 'address1', 'address2', 'zip', 'country', 'phone'];
      const updates = {};
      for (const k of allowed) {
        if (Object.prototype.hasOwnProperty.call(body, k)) {
          updates[k] = body[k] == null ? '' : String(body[k]);
        }
      }
      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ error: 'Envía al menos un campo de dirección (province, city, address1, …)' });
      }
      if (orderId < 0) {
        const manualId = -orderId;
        const { rows } = await pool.query(
          `SELECT shipping_json, client_name, motico_status, financial_status FROM motico_manual_orders WHERE id = $1 AND organization_id = $2`,
          [manualId, req.organizationId],
        );
        if (!rows.length) {
          return res.status(404).json({ error: 'Pedido manual no encontrado' });
        }
        const manualStatus =
          rows[0].motico_status != null && String(rows[0].motico_status) !== ''
            ? String(rows[0].motico_status)
            : MOTICO_STATUS_DEFAULT;
        if (LOCKED_MOTICO_STATUSES.has(manualStatus)) {
          return res.status(409).json({ error: 'El pedido está bloqueado (despachado/cancelado) y no se puede modificar.' });
        }
        let ship = rows[0].shipping_json;
        if (typeof ship === 'string') {
          try {
            ship = JSON.parse(ship);
          } catch {
            ship = {};
          }
        }
        if (!ship || typeof ship !== 'object') ship = {};
        const merged = { ...ship };
        merged.name = String(merged.name || rows[0].client_name || '');
        merged.address1 = String(merged.address1 || '');
        merged.address2 = String(merged.address2 || '');
        merged.city = String(merged.city || '');
        merged.province = String(merged.province || '');
        merged.zip = String(merged.zip || '');
        merged.country = String(merged.country || '');
        merged.phone = String(merged.phone || '');
        for (const k of allowed) {
          if (Object.prototype.hasOwnProperty.call(updates, k)) merged[k] = updates[k];
        }
        await pool.query(
          `UPDATE motico_manual_orders SET shipping_json = $1::jsonb, updated_at = now() WHERE id = $2 AND organization_id = $3`,
          [JSON.stringify(merged), manualId, req.organizationId],
        );
        await appendOrderChangeLog(req, {
          orderSource: 'motico_manual',
          orderId: manualId,
          action: 'update_shipping_address',
          payload: {
            fields: Object.keys(updates),
            shipping_address_override: merged,
          },
        });
        const s = merged;
        return res.json({
          ok: true,
          shippingAddress: {
            name: String(s.name || ''),
            address1: String(s.address1 || ''),
            address2: String(s.address2 || ''),
            city: String(s.city || ''),
            province: String(s.province || ''),
            zip: String(s.zip || ''),
            country: String(s.country || ''),
            phone: String(s.phone || ''),
          },
        });
      }
      const { rows: lockRows } = await pool.query(
        `SELECT motico_status, payment_status_override, shipping_address_override
         FROM shopify_order_local_fields
         WHERE organization_id = $1 AND shopify_order_id = $2
         LIMIT 1`,
        [req.organizationId, orderId],
      );
      const lockedStatus =
        lockRows[0]?.motico_status != null && String(lockRows[0].motico_status) !== ''
          ? String(lockRows[0].motico_status)
          : MOTICO_STATUS_DEFAULT;
      if (LOCKED_MOTICO_STATUSES.has(lockedStatus)) {
        return res.status(409).json({ error: 'El pedido está bloqueado (despachado/cancelado) y no se puede modificar.' });
      }
      const { rows: internalLockRows } = await pool.query(
        `SELECT internal_status
         FROM shopify_order_local_fields
         WHERE organization_id = $1 AND shopify_order_id = $2
         LIMIT 1`,
        [req.organizationId, orderId],
      );
      const internalLockedStatus =
        internalLockRows[0]?.internal_status != null && String(internalLockRows[0].internal_status) !== ''
          ? String(internalLockRows[0].internal_status)
          : 'sin_revisar';
      if (LOCKED_INTERNAL_STATUSES.has(internalLockedStatus)) {
        return res.status(409).json({ error: 'El pedido está bloqueado (despachado/cancelado) y no se puede modificar.' });
      }
      let prevOv = lockRows[0]?.shipping_address_override;
      if (typeof prevOv === 'string') {
        try {
          prevOv = JSON.parse(prevOv);
        } catch {
          prevOv = {};
        }
      }
      if (!prevOv || typeof prevOv !== 'object') prevOv = {};
      const mergedOv = { ...prevOv };
      for (const k of allowed) {
        if (Object.prototype.hasOwnProperty.call(updates, k)) mergedOv[k] = updates[k];
      }
      await pool.query(
        `INSERT INTO shopify_order_local_fields (organization_id, shopify_order_id, internal_status, motico_status, shipping_address_override, updated_by)
         VALUES ($1, $2, 'sin_revisar', 'sin_revisar', $3::jsonb, $4)
         ON CONFLICT (organization_id, shopify_order_id) DO UPDATE SET
           shipping_address_override = EXCLUDED.shipping_address_override,
           updated_by = EXCLUDED.updated_by,
           updated_at = now()`,
        [req.organizationId, orderId, JSON.stringify(mergedOv), req.user.userId],
      );
      await appendOrderChangeLog(req, {
        orderSource: 'shopify',
        orderId,
        action: 'update_shipping_address',
        payload: {
          fields: Object.keys(updates),
          shipping_address_override: mergedOv,
        },
      });
      const s = mergedOv;
      res.json({
        ok: true,
        shippingAddress: {
          name: String(s.name || ''),
          address1: String(s.address1 || ''),
          address2: String(s.address2 || ''),
          city: String(s.city || ''),
          province: String(s.province || ''),
          zip: String(s.zip || ''),
          country: String(s.country || ''),
          phone: String(s.phone || ''),
        },
      });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Error al actualizar la dirección de envío' });
    }
  },
);

app.get('/api/motico/relacion-pagos/estados', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT order_ref, estado_pago, pagos_por_nequi, updated_at
       FROM motico_relacion_pago_estado
       WHERE organization_id = $1`,
      [req.organizationId],
    );
    res.json({ rows });
  } catch (e) {
    if (e && e.code === '42P01') {
      return res.status(503).json({
        error: 'Falta la tabla motico_relacion_pago_estado. Reinicia el backend para ejecutar initDb.',
        code: 'schema_missing',
      });
    }
    console.error(e);
    res.status(500).json({ error: 'Error al leer estados de relación de pagos' });
  }
});

app.put('/api/motico/relacion-pagos/estado', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const orderRef = String(body.order_ref || '').trim();
    const estadoPago = String(body.estado_pago || '').trim();
    if (!orderRef || !MOTICO_RELACION_PAGO_ESTADOS.has(estadoPago)) {
      return res.status(400).json({ error: 'order_ref o estado_pago no válido' });
    }
    if (!/^shopify:\d+$/.test(orderRef) && !/^motico_manual:\d+$/.test(orderRef)) {
      return res.status(400).json({ error: 'order_ref debe ser shopify:<id> o motico_manual:<id>' });
    }
    const uid = req.user?.userId || null;
    const ins = await pool.query(
      `INSERT INTO motico_relacion_pago_estado (organization_id, order_ref, estado_pago, updated_by)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (organization_id, order_ref)
       DO UPDATE SET
         estado_pago = EXCLUDED.estado_pago,
         updated_at = now(),
         updated_by = EXCLUDED.updated_by
       RETURNING order_ref, estado_pago, updated_at`,
      [req.organizationId, orderRef, estadoPago, uid],
    );
    res.json(ins.rows[0] || { order_ref: orderRef, estado_pago: estadoPago });
  } catch (e) {
    if (e && e.code === '42P01') {
      return res.status(503).json({
        error: 'Falta la tabla motico_relacion_pago_estado. Reinicia el backend para ejecutar initDb.',
        code: 'schema_missing',
      });
    }
    console.error(e);
    res.status(500).json({ error: 'Error al guardar estado de pago' });
  }
});

app.put('/api/motico/relacion-pagos/pagos-nequi', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const orderRef = String(body.order_ref || '').trim();
    if (!/^shopify:\d+$/.test(orderRef) && !/^motico_manual:\d+$/.test(orderRef)) {
      return res.status(400).json({ error: 'order_ref debe ser shopify:<id> o motico_manual:<id>' });
    }
    let pagos = body.pagos_por_nequi;
    if (typeof pagos === 'string') {
      const t = String(pagos).trim().replace(/\s/g, '');
      pagos = Number.parseFloat(t.replace(/\./g, '').replace(',', '.'));
    } else {
      pagos = Number(pagos);
    }
    if (!Number.isFinite(pagos) || pagos < 0) pagos = 0;
    const uid = req.user?.userId || null;
    const ins = await pool.query(
      `INSERT INTO motico_relacion_pago_estado (organization_id, order_ref, estado_pago, pagos_por_nequi, updated_by)
       VALUES ($1, $2, 'pendiente_pago', $3, $4)
       ON CONFLICT (organization_id, order_ref)
       DO UPDATE SET
         pagos_por_nequi = EXCLUDED.pagos_por_nequi,
         updated_at = now(),
         updated_by = EXCLUDED.updated_by
       RETURNING order_ref, pagos_por_nequi, estado_pago, updated_at`,
      [req.organizationId, orderRef, pagos, uid],
    );
    res.json(ins.rows[0] || { order_ref: orderRef, pagos_por_nequi: pagos });
  } catch (e) {
    if (e && e.code === '42P01') {
      return res.status(503).json({
        error: 'Falta la tabla motico_relacion_pago_estado. Reinicia el backend para ejecutar initDb.',
        code: 'schema_missing',
      });
    }
    if (e && e.code === '42703') {
      return res.status(503).json({
        error: 'Falta la columna pagos_por_nequi. Reinicia el backend para ejecutar initDb.',
        code: 'schema_missing',
      });
    }
    console.error(e);
    res.status(500).json({ error: 'Error al guardar pagos por Nequi' });
  }
});

app.get('/api/motico/settings', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT logo_data_url, default_currency, updated_at FROM motico_org_settings WHERE organization_id = $1`,
      [req.organizationId],
    );
    res.json({
      logo_data_url: rows[0]?.logo_data_url || null,
      default_currency: rows[0]?.default_currency || 'COP',
      updated_at: rows[0]?.updated_at || null,
    });
  } catch (e) {
    if (e && e.code === '42P01') {
      return res.status(503).json({
        error: 'Falta la tabla motico_org_settings. Reinicia el backend para ejecutar initDb.',
        code: 'schema_missing',
      });
    }
    console.error(e);
    res.status(500).json({ error: 'Error al leer ajustes Motico' });
  }
});

app.put('/api/motico/settings', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const hasLogo = Object.prototype.hasOwnProperty.call(body, 'logo_data_url');
    const hasCurrency = Object.prototype.hasOwnProperty.call(body, 'default_currency');
    if (!hasLogo && !hasCurrency) {
      return res.status(400).json({ error: 'Envía logo_data_url y/o default_currency' });
    }

    let logo = null;
    if (hasLogo) {
      const raw = body.logo_data_url;
      if (raw !== null && raw !== '') {
        if (typeof raw !== 'string' || raw.length > 600000) {
          return res.status(400).json({ error: 'Logo demasiado grande (máx. ~450 KB en base64)' });
        }
        if (!/^data:image\/(png|jpeg|jpg);base64,/i.test(raw)) {
          return res.status(400).json({ error: 'Formato no válido: usa PNG o JPEG en base64 (data:image/...)' });
        }
        logo = raw;
      }
    } else {
      const current = await pool.query(
        `SELECT logo_data_url FROM motico_org_settings WHERE organization_id = $1`,
        [req.organizationId],
      );
      logo = current.rows[0]?.logo_data_url || null;
    }

    const allowedCurrencies = ORG_CURRENCIES;
    let defaultCurrency = 'COP';
    if (hasCurrency) {
      const rawCurrency = String(body.default_currency || '')
        .trim()
        .toUpperCase();
      if (!allowedCurrencies.has(rawCurrency)) {
        return res.status(400).json({ error: 'default_currency inválida' });
      }
      defaultCurrency = rawCurrency;
    } else {
      const current = await pool.query(
        `SELECT default_currency FROM motico_org_settings WHERE organization_id = $1`,
        [req.organizationId],
      );
      defaultCurrency = String(current.rows[0]?.default_currency || 'COP')
        .trim()
        .toUpperCase();
      if (!allowedCurrencies.has(defaultCurrency)) defaultCurrency = 'COP';
    }

    await pool.query(
      `INSERT INTO motico_org_settings (organization_id, logo_data_url, default_currency, updated_at)
       VALUES ($1, $2, $3, now())
       ON CONFLICT (organization_id) DO UPDATE SET
         logo_data_url = EXCLUDED.logo_data_url,
         default_currency = EXCLUDED.default_currency,
         updated_at = now()`,
      [req.organizationId, logo, defaultCurrency],
    );
    res.json({ ok: true, logo_data_url: logo, default_currency: defaultCurrency });
  } catch (e) {
    if (e && e.code === '42P01') {
      return res.status(503).json({
        error: 'Falta la tabla motico_org_settings. Reinicia el backend para ejecutar initDb.',
        code: 'schema_missing',
      });
    }
    console.error(e);
    res.status(500).json({ error: 'Error al guardar logo Motico' });
  }
});

/** Pedido solo en KOVO / Motico (no crea pedido en Shopify). Aparece en Motico con id negativo. */
app.post('/api/motico/manual-orders', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const result = await createMoticoManualOrderFromBody(
      pool,
      moticoManualOrderDeps(),
      req.organizationId,
      req.body,
      { createdByUserId: req.user.userId },
    );
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error, code: result.code });
    }
    const row = result.row;
    await appendOrderChangeLog(req, {
      orderSource: 'motico_manual',
      orderId: Number(row.id),
      action: 'create_manual_order',
      payload: result.meta,
    });
    return res.status(201).json({ ok: true, order: mapMoticoManualOrderRowFromDb(row) });
  } catch (e) {
    if (e && e.code === '42P01') {
      return res.status(503).json({
        error: 'Falta la tabla motico_manual_orders. Reinicia el backend para ejecutar initDb.',
        code: 'schema_missing',
      });
    }
    console.error(e);
    return res.status(500).json({ error: 'Error al crear el pedido manual' });
  }
});


/** Elimina pedido manual Motico solo si está en estado "prueba" y se aporta motivo. */
app.delete('/api/motico/manual-orders/:manualId', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const manualId = parseInt(String(req.params.manualId), 10);
    if (!Number.isFinite(manualId) || manualId <= 0) {
      return res.status(400).json({ error: 'ID de pedido manual inválido' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const deleteReason = String(body.delete_reason || '').trim();
    if (deleteReason.length < 5) {
      return res.status(400).json({ error: 'Escribe un motivo de eliminación (mínimo 5 caracteres).' });
    }
    const { rows } = await pool.query(
      `SELECT id, motico_status
       FROM motico_manual_orders
       WHERE id = $1 AND organization_id = $2`,
      [manualId, req.organizationId],
    );
    if (!rows.length) {
      return res.status(404).json({ error: 'Pedido manual no encontrado' });
    }
    const st = normalizeLegacyMoticoEstadoToUnified(rows[0].motico_status);
    if (st !== 'prueba') {
      return res.status(409).json({ error: 'Solo se pueden eliminar pedidos en estado prueba.' });
    }
    await pool.query(
      `DELETE FROM motico_manual_orders
       WHERE id = $1 AND organization_id = $2`,
      [manualId, req.organizationId],
    );
    return res.json({ ok: true, id: manualId });
  } catch (e) {
    if (e && e.code === '42P01') {
      return res.status(503).json({
        error: 'Falta la tabla motico_manual_orders. Reinicia el backend para ejecutar initDb.',
        code: 'schema_missing',
      });
    }
    console.error(e);
    return res.status(500).json({ error: 'Error al eliminar el pedido manual' });
  }
});

app.get('/api/shopify/dashboard', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const row = await getActiveShopifyConnection(pool,req.organizationId);
    if (!row) {
      return res.status(400).json({ error: 'No hay tienda Shopify conectada', code: 'not_connected' });
    }
    const srTz = await shopifyRequest(row.shop_domain, row.access_token, 'shop.json?fields=iana_timezone');
    const shopTz =
      srTz.ok && srTz.data && srTz.data.shop && srTz.data.shop.iana_timezone
        ? String(srTz.data.shop.iana_timezone)
        : 'UTC';
    let min = typeof req.query.created_at_min === 'string' ? req.query.created_at_min.trim() : '';
    let max = typeof req.query.created_at_max === 'string' ? req.query.created_at_max.trim() : '';
    if (!min && !max) {
      const ytd = shopifyInformativeOrdersRangeYearToDate(shopTz);
      min = ytd.min;
      max = ytd.max;
    } else if (min && !max) {
      max = shopifyOrderCreatedRangeForMetaPeriod('hoy', shopTz).max;
    } else if (!min && max) {
      const tMax = Date.parse(max);
      const y = shopCalendarYmdFromInstant(Number.isFinite(tMax) ? tMax : Date.now(), shopTz).y;
      min = shopifyOrderCreatedRangeForCalendarDate(shopTz, y, 1, 1).min;
    }
    if (min && max) {
      const c = shopifyClampInformativeCreatedAtRange(shopTz, min, max);
      min = c.min;
      max = c.max;
    }
    const qs = new URLSearchParams();
    qs.set('status', 'any');
    qs.set(
      'fields',
      'id,name,email,created_at,total_price,currency,financial_status,line_items,customer,order_number',
    );
    if (min) qs.set('created_at_min', min);
    if (max) qs.set('created_at_max', max);

    const productIdFilter = req.query.product_id;
    const hasProductFilter = typeof productIdFilter === 'string' && productIdFilter.trim() !== '';

    const r = await shopifyFetchAllOrders(row.shop_domain, row.access_token, qs);
    if (!r.ok) {
      const st = Number(r.status) >= 400 ? Number(r.status) : 502;
      return res.status(Number.isFinite(st) ? st : 502).json({ error: r.error, data: r.data });
    }

    let orders = r.orders || [];
    if (hasProductFilter) {
      const pid = productIdFilter.trim();
      orders = orders.filter((o) =>
        (o.line_items || []).some((li) => String(li.product_id) === pid),
      );
    }

    const ids = orders.map((o) => o.id);
    let localMap;
    try {
      localMap = await loadLocalFieldsMap(req.organizationId, ids);
    } catch (dbErr) {
      if (dbErr && dbErr.code === '42P01') {
        return res.status(503).json({
          error:
            'Falta la tabla shopify_order_local_fields. Reinicia el backend o aplica backend/db/schema.sql.',
          code: 'schema_missing',
        });
      }
      throw dbErr;
    }

    const currency = orders[0]?.currency || 'EUR';
    let salesAll = 0;
    let salesDesp = 0;
    let n = 0;
    let nDesp = 0;
    let nCancel = 0;
    const byDay = new Map();
    /** @type {Map<string, { product_id: number, title: string, sales_total: number, sales_despachados: number, orderIds: Set<number>, despOrderIds: Set<number> }>} */
    const byProduct = new Map();

    for (const o of orders) {
      const lf = localMap.get(Number(o.id)) || {};
      const internal = String(lf.internal_status || 'sin_revisar');
      const price = Number.parseFloat(String(o.total_price ?? 0)) || 0;
      const dayKey = String(o.created_at || '').slice(0, 10);
      const fin = String(o.financial_status || '').toLowerCase();
      const isCancel =
        internal === 'cancelado' || fin === 'voided' || fin === 'refunded';

      salesAll += price;
      n += 1;
      if (internal === 'despachado') {
        salesDesp += price;
        nDesp += 1;
      }
      if (isCancel) nCancel += 1;

      if (dayKey && dayKey.length >= 10) {
        byDay.set(dayKey, (byDay.get(dayKey) || 0) + price);
      }

      const isDesp = internal === 'despachado';
      const oid = Number(o.id);
      for (const li of o.line_items || []) {
        const pid = li.product_id;
        if (pid == null || pid === '') continue;
        const key = String(pid);
        const lineRev =
          (Number.parseFloat(String(li.price ?? 0)) || 0) * (Number.parseInt(String(li.quantity ?? 1), 10) || 0);
        const lineTitle = String(li.name || li.title || `Producto ${key}`).trim() || `Producto ${key}`;
        let pr = byProduct.get(key);
        if (!pr) {
          pr = {
            product_id: Number(pid),
            title: lineTitle,
            sales_total: 0,
            sales_despachados: 0,
            orderIds: new Set(),
            despOrderIds: new Set(),
          };
          byProduct.set(key, pr);
        } else if (lineTitle.length > pr.title.length) {
          pr.title = lineTitle;
        }
        pr.sales_total += lineRev;
        pr.orderIds.add(oid);
        if (isDesp) {
          pr.sales_despachados += lineRev;
          pr.despOrderIds.add(oid);
        }
      }
    }

    const chart = [...byDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, amount]) => ({ date, amount }));

    const recent = orders.slice(0, 8).map((o) => {
      const customer = o.customer || {};
      const client =
        [customer.first_name, customer.last_name].filter(Boolean).join(' ').trim() || 'Invitado';
      const fb = mapFinancialToBadge(o.financial_status);
      return {
        id: o.id,
        orderName: o.name || (o.order_number != null ? `#${o.order_number}` : `#${o.id}`),
        client,
        total: o.total_price,
        currency: o.currency || currency,
        financialLabel: fb.label,
        badgeVariant: fb.variant,
      };
    });

    const top_products = [...byProduct.values()]
      .map((pr) => ({
        product_id: pr.product_id,
        title: pr.title,
        orders_count: pr.orderIds.size,
        orders_despachados: pr.despOrderIds.size,
        sales_total: pr.sales_total,
        sales_despachados: pr.sales_despachados,
      }))
      .sort((a, b) => b.sales_total - a.sales_total)
      .slice(0, 12);

    let ad_spend = null;
    let roas = null;
    let roas_despachado = null;
    const minIso = typeof min === 'string' && min.trim().length >= 10 ? min.trim() : '';
    const maxIso = typeof max === 'string' && max.trim().length >= 10 ? max.trim() : '';
    const sinceDay = minIso.slice(0, 10);
    const untilDay = maxIso.slice(0, 10);

    if (sinceDay && untilDay) {
      try {
        const metaRow = await ensureValidMetaTokenForOrg(pool, META_GRAPH_VERSION, req.organizationId);
        if (metaRow && String(metaRow.access_token || '').trim()) {
          const resolved = resolveAdAccountIdsForRequest(undefined, metaRow.selected_ad_account_ids);
          if (resolved.ok && resolved.actIds.length > 0) {
            const { spend, partialErrors } = await fetchTotalSpendForAdAccountsTimeRange(
              resolved.actIds,
              metaRow.access_token,
              sinceDay,
              untilDay,
            );
            ad_spend = spend;
            if (spend > 0) {
              roas = salesAll / spend;
              roas_despachado = salesDesp / spend;
            }
            if (partialErrors.length > 0 && ad_spend === 0 && resolved.actIds.length === partialErrors.length) {
              ad_spend = null;
              roas = null;
              roas_despachado = null;
            }
          }
        }
      } catch (metaErr) {
        console.error('[shopify/dashboard] meta spend:', metaErr);
      }
    }

    res.json({
      source: 'shopify',
      currency,
      totals: {
        sales_all: salesAll,
        sales_despachados: salesDesp,
        orders_count: n,
        orders_despachados: nDesp,
        despachados_pct: n > 0 ? (nDesp / n) * 100 : 0,
        orders_cancelados: nCancel,
        cancelados_pct: n > 0 ? (nCancel / n) * 100 : 0,
        ad_spend,
        roas,
        roas_despachado,
      },
      chart,
      top_products,
      recent,
      fetchedAt: new Date().toISOString(),
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al calcular el dashboard' });
  }
});

app.get('/api/shopify/products', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const row = await getActiveShopifyConnection(pool,req.organizationId);
    if (!row) {
      return res.status(400).json({ error: 'No hay tienda Shopify conectada', code: 'not_connected' });
    }
    const lim = Math.min(250, Math.max(1, parseInt(String(req.query.limit || '50'), 10) || 50));
    const wantAllVariants = ['1', 'true', 'yes', 'on'].includes(
      String(req.query.all_variants || '')
        .trim()
        .toLowerCase(),
    );
    const r = await shopifyRequest(row.shop_domain, row.access_token, `products.json?limit=${lim}`);
    if (!r.ok) {
      return res.status(r.status >= 400 ? r.status : 502).json({ error: r.error, data: r.data });
    }
    const pricingByProductId = new Map();
    try {
      const pricingRes = await pool.query(
        `SELECT shopify_product_id, manual_product_price, manual_avg_freight_price, manual_product_price_motico, manual_avg_freight_price_motico, delivery_effectiveness_pct
         FROM shopify_product_manual_pricing
         WHERE organization_id = $1`,
        [req.organizationId],
      );
      for (const rowPricing of pricingRes.rows) {
        pricingByProductId.set(Number(rowPricing.shopify_product_id), {
          manual_product_price:
            rowPricing.manual_product_price != null ? Number(rowPricing.manual_product_price) : null,
          manual_avg_freight_price:
            rowPricing.manual_avg_freight_price != null ? Number(rowPricing.manual_avg_freight_price) : null,
          manual_product_price_motico:
            rowPricing.manual_product_price_motico != null ? Number(rowPricing.manual_product_price_motico) : null,
          manual_avg_freight_price_motico:
            rowPricing.manual_avg_freight_price_motico != null ? Number(rowPricing.manual_avg_freight_price_motico) : null,
          delivery_effectiveness_pct:
            rowPricing.delivery_effectiveness_pct != null ? Number(rowPricing.delivery_effectiveness_pct) : null,
        });
      }
    } catch (pricingErr) {
      if (!pricingErr || pricingErr.code !== '42P01') {
        throw pricingErr;
      }
    }
    const payload = r.data && typeof r.data === 'object' ? { ...r.data } : { products: [] };
    let products = Array.isArray(payload.products) ? payload.products : [];
    if (wantAllVariants && products.length > 0) {
      const fetchAllVariantsForProduct = async (productId) => {
        const all = [];
        let sinceId = null;
        const MAX_PAGES = 60;
        for (let page = 0; page < MAX_PAGES; page += 1) {
          const qs = sinceId != null ? `?limit=250&since_id=${sinceId}` : '?limit=250';
          const vr = await shopifyRequest(row.shop_domain, row.access_token, `products/${productId}/variants.json${qs}`);
          if (!vr.ok) {
            const st = Number(vr.status) >= 400 ? Number(vr.status) : 502;
            throw new Error(`No se pudieron cargar variantes (${st}) para producto ${productId}`);
          }
          const chunk = Array.isArray(vr.data?.variants) ? vr.data.variants : [];
          all.push(...chunk);
          if (chunk.length < 250) break;
          const lastId = Number(chunk[chunk.length - 1]?.id);
          if (!Number.isFinite(lastId) || lastId <= 0) break;
          sinceId = lastId;
        }
        return all;
      };
      products = await Promise.all(
        products.map(async (product) => {
          const pid = Number(product?.id);
          if (!Number.isFinite(pid) || pid <= 0) return product;
          const fullVariants = await fetchAllVariantsForProduct(pid);
          return {
            ...product,
            variants: fullVariants,
          };
        }),
      );
    }
    payload.products = products.map((product) => {
      if (!product || typeof product !== 'object') return product;
      const productId = Number(product.id);
      const manual = pricingByProductId.get(productId) || {
        manual_product_price: null,
        manual_avg_freight_price: null,
        manual_product_price_motico: null,
        manual_avg_freight_price_motico: null,
        delivery_effectiveness_pct: null,
      };
      return {
        ...product,
        manual_product_price: manual.manual_product_price,
        manual_avg_freight_price: manual.manual_avg_freight_price,
        manual_product_price_motico: manual.manual_product_price_motico,
        manual_avg_freight_price_motico: manual.manual_avg_freight_price_motico,
        delivery_effectiveness_pct: manual.delivery_effectiveness_pct,
      };
    });
    res.json(payload);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al obtener productos' });
  }
});

app.get('/api/shopify/products/:productId/variants', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const row = await getActiveShopifyConnection(pool,req.organizationId);
    if (!row) {
      return res.status(400).json({ error: 'No hay tienda Shopify conectada', code: 'not_connected' });
    }
    const productId = Number.parseInt(String(req.params.productId || ''), 10);
    if (!Number.isFinite(productId) || productId <= 0) {
      return res.status(400).json({ error: 'ID de producto inválido' });
    }
    const lim = Math.min(250, Math.max(1, parseInt(String(req.query.limit || '250'), 10) || 250));
    const out = [];
    let sinceId = null;
    const MAX_PAGES = 60;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const qs = sinceId != null ? `?limit=${lim}&since_id=${sinceId}` : `?limit=${lim}`;
      const r = await shopifyRequest(row.shop_domain, row.access_token, `products/${productId}/variants.json${qs}`);
      if (!r.ok) {
        return res.status(r.status >= 400 ? r.status : 502).json({ error: r.error, data: r.data });
      }
      const chunk = Array.isArray(r.data?.variants) ? r.data.variants : [];
      out.push(...chunk);
      if (chunk.length < lim) break;
      const lastId = Number(chunk[chunk.length - 1]?.id);
      if (!Number.isFinite(lastId) || lastId <= 0) break;
      sinceId = lastId;
    }
    res.json({ product_id: productId, variants: out });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al obtener variantes del producto' });
  }
});

app.get('/api/shopify/inventory', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const row = await getActiveShopifyConnection(pool,req.organizationId);
    if (!row) {
      return res.status(400).json({ error: 'No hay tienda Shopify conectada', code: 'not_connected' });
    }
    const r = await shopifyRequest(row.shop_domain, row.access_token, 'inventory_levels.json?limit=50');
    if (!r.ok) {
      return res.status(r.status >= 400 ? r.status : 502).json({ error: r.error, data: r.data });
    }
    res.json(r.data);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al obtener inventario' });
  }
});

app.get('/api/shopify/analytics', verifyToken, scopeToOrganization, async (req, res) => {
  try {
    const row = await getActiveShopifyConnection(pool,req.organizationId);
    if (!row) {
      return res.status(400).json({ error: 'No hay tienda Shopify conectada', code: 'not_connected' });
    }
    const srTz = await shopifyRequest(row.shop_domain, row.access_token, 'shop.json?fields=iana_timezone');
    const shopTz =
      srTz.ok && srTz.data && srTz.data.shop && srTz.data.shop.iana_timezone
        ? String(srTz.data.shop.iana_timezone)
        : 'UTC';
    const ytd = shopifyInformativeOrdersRangeYearToDate(shopTz);
    const qsPaid = new URLSearchParams();
    qsPaid.set('status', 'paid');
    qsPaid.set('fields', 'id,total_price,currency');
    qsPaid.set('created_at_min', ytd.min);
    qsPaid.set('created_at_max', ytd.max);
    const r = await shopifyFetchAllOrders(row.shop_domain, row.access_token, qsPaid);
    if (!r.ok) {
      const st = Number(r.status) >= 400 ? Number(r.status) : 502;
      return res.status(Number.isFinite(st) ? st : 502).json({ error: r.error, data: r.data });
    }
    const orders = r.orders || [];
    let revenue = 0;
    for (const o of orders) {
      revenue += Number.parseFloat(String(o.total_price ?? 0)) || 0;
    }
    const n = orders.length;
    const currency = n > 0 && orders[0].currency ? orders[0].currency : '';
    res.json({
      orders_count: n,
      revenue,
      aov: n > 0 ? revenue / n : 0,
      currency,
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al calcular analítica' });
  }
});

if (hasFrontendDist) {
  /** Evita que index.html quede cacheado (CDN/navegador) y siga cargando bundles viejos tras un deploy. */
  function cacheControlForStatic(absFilePath, res) {
    const rel = path.relative(staticDir, absFilePath).replace(/\\/g, '/');
    if (rel === 'index.html') {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      return;
    }
    if (rel.startsWith('assets/')) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=3600');
  }

  app.use(
    express.static(staticDir, {
      setHeaders(res, absPath) {
        cacheControlForStatic(absPath, res);
      },
    }),
  );
  /** React Router (SPA): en Express 5 el path '*' es inválido; el catch-all es una RegExp en app.get/app.head. */
  const spaIndex = path.join(staticDir, 'index.html');
  function sendSpaIfNotApi(req, res, next) {
    if (req.path.startsWith('/api')) {
      return next();
    }
    cacheControlForStatic(spaIndex, res);
    res.sendFile(spaIndex, (err) => next(err));
  }
  app.get(/.*/, sendSpaIfNotApi);
  app.head(/.*/, sendSpaIfNotApi);
}

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';

function logDbStartupError(err) {
  const code = err && err.code;
  const msg = err && err.message ? String(err.message) : String(err);
  console.error('\n--- Error al conectar con PostgreSQL (initDb) ---');
  console.error(msg);
  if (code === 'ENOTFOUND' || msg.includes('getaddrinfo')) {
    console.error(
      '→ DNS: no se resuelve el host. Si el host coincide con el panel (db.<ref>.supabase.co) y sigues en Windows/red solo IPv4, Supabase avisa: la conexión directa puede no ser compatible con IPv4.',
    );
    console.error(
      '→ Solución: en Supabase → Connect → pestaña "Session pooler" o "Transaction" (IPv4) y pega esa URI en DATABASE_URL (suele ser *.pooler.supabase.com y puerto 6543).',
    );
  }
  if (code === '28P01' || /password authentication failed/i.test(msg)) {
    console.error(
      '→ Contraseña o usuario incorrectos. Usa la "Database password" del proyecto; si la contraseña tiene caracteres especiales, codifícala en la URL.',
    );
  }
  if (/SSL|certificate|TLS/i.test(msg)) {
    console.error(
      '→ Revisa SSL: con Supabase no pongas DB_SSL=false salvo Postgres local. La pool usa SSL compatible con Supabase.',
    );
  }
  if (code === 'ECONNREFUSED') {
    console.error('→ Conexión rechazada: puerto mal, firewall o instancia pausada en Supabase.');
  }
  console.error('---\n');
}

async function start() {
  try {
    await initDb(pool);
    await encryptStoredTokens(pool);
  } catch (err) {
    logDbStartupError(err);
    console.error(
      '[server] El arranque continúa; si faltan tablas o columnas, corrige schema.sql / DATABASE_URL y reinicia.',
    );
  }

  const oauthTableCheck = await pool.query(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = 'shopify_oauth_states'
     ) AS ok`,
  );
  if (!oauthTableCheck.rows[0].ok) {
    console.error(
      '[shopify] La tabla public.shopify_oauth_states no existe tras initDb. Ejecuta el SQL de backend/db/schema.sql en la BD de producción o despliega la versión actual del backend y reinicia.',
    );
  }

  const rawShopifySecretEnv = process.env.SHOPIFY_API_SECRET;
  console.log(
    'SHOPIFY_API_SECRET length:',
    rawShopifySecretEnv != null ? String(rawShopifySecretEnv).trim().length : '(env no definida)',
  );
  console.log(
    'SHOPIFY_API_SECRET has spaces:',
    rawShopifySecretEnv != null && String(rawShopifySecretEnv).includes(' '),
  );

  logShopifyOAuthAppsStatus();
  if (shopifyConfigured()) {
    console.log(
      '[shopify] OAuth App 1 operativa. SHOPIFY_REDIRECT_URI debe coincidir con Partner Dashboard (ej. https://kovo.services/api/shopify/callback):',
      SHOPIFY_REDIRECT_URI,
    );
  } else {
    console.warn('[shopify] OAuth App 1 incompleta. Faltan:', shopifyMissingEnvKeys().join(', '));
  }
  if (!shopifyApp2Configured()) {
    console.warn(
      '[shopify] OAuth App 2 no configurada: define SHOPIFY_API_KEY_2 y SHOPIFY_API_SECRET_2 (kovo-2-publica). El botón Canales usa ?app=2.',
    );
  }

  // DISABLE_CRONS=1 sirve para arrancar en local contra la base real sin lanzar sincronizaciones ni borrados.
  const cronsDisabled = ['1', 'true', 'yes', 'on'].includes(String(process.env.DISABLE_CRONS || '').trim().toLowerCase());
  if (cronsDisabled) console.log('[cron] desactivados por DISABLE_CRONS');
  else {
  // Empresas eliminadas (no archivadas): sus datos se borran del todo a los 30 días
  cron.schedule('30 3 * * *', () => {
    purgeDeletedOrganizations().catch((e) => console.error('[purge-orgs]', e));
  });

  // Sin acceso a Kovo: aviso a los 23 días y borrado de lo importado por las integraciones a los 30
  cron.schedule('15 10 * * *', () => {
    runIntegrationPurge(pool, {
      trialDays: TRIAL_DAYS,
      protectedEmails: [ADMIN_USERS_EMAIL, SUBSCRIPTION_BYPASS_EMAIL, 'carlitos.viilok@gmail.com'],
    }).catch((e) => console.error('[purge-integraciones]', e));
  });

  const cronTz = META_SNAPSHOT_TIMEZONE;
  cron.schedule(
    '0 7 * * *',
    () => {
      runMetaDailySnapshotCron(pool, META_GRAPH_VERSION, cronTz).catch((e) => console.error('[meta-snapshot-cron]', e));
    },
    { timezone: cronTz },
  );
  console.log(`[meta-snapshot-cron] respaldo diario 07:00 (${cronTz}, guarda métricas Meta del día anterior)`);

  cron.schedule(
    '0 9 * * *',
    () => {
      runEvaluatorTokenRefreshCron(pool, META_GRAPH_VERSION).catch((e) =>
        console.error('[meta-token-cron]', e),
      );
    },
    { timezone: cronTz },
  );
  console.log(`[meta-token-cron] renovación diaria 09:00 (${cronTz}, tokens tipo evaluator)`);

  cron.schedule(
    '0 8 1 * *',
    () => {
      console.log(
        `[meta-version-reminder] Versión actual: ${META_GRAPH_VERSION}. Verificar deprecaciones en: developers.facebook.com/docs/graph-api/changelog`,
      );
    },
    { timezone: cronTz },
  );
  console.log(`[meta-version-reminder] recordatorio mensual día 1 (${cronTz})`);

  cron.schedule(
    '*/30 * * * *',
    () => {
      syncAllPancakeOrganizations(pool).catch((e) => console.error('[pancake-sync-cron]', e));
    },
    { timezone: cronTz },
  );
  console.log('[pancake-sync-cron] sincronización de Pancake cada 30 min');

  // Etiquetado automático casi en tiempo real: chats de WhatsApp recientes, cada minuto, solo empresas con la función activada
  cron.schedule(
    '* * * * *',
    () => {
      quickSyncPancake(pool).catch((e) => console.error('[pancake-quick-cron]', e));
    },
    { timezone: cronTz },
  );
  console.log('[pancake-quick-cron] revisión rápida de etiquetas cada minuto');

  // Automatización de procesos: reintenta los avisos de Cal.com que el CRM rechazó (hasta 3 veces).
  cron.schedule(
    '*/5 * * * *',
    () => {
      automatizacionProcesos.reintentarPendientes().catch((e) => console.error('[automatizacion-cron]', e.message));
      correosAutomaticos.reintentarPendientes().catch((e) => console.error('[correos-cron]', e.message));
    },
    { timezone: cronTz },
  );
  console.log('[automatizacion-cron] reintentos de Cal.com → CRM cada 5 min');

  cron.schedule(
    '15 * * * *',
    () => {
      syncAllDropiOrganizations(pool).catch((e) => console.error('[dropi-sync-cron]', e));
    },
    { timezone: cronTz },
  );
  console.log('[dropi-sync-cron] sincronización de Dropi cada hora (minuto 15)');

  const backfillEnabled = !['0', 'false', 'no', 'off'].includes(
    String(process.env.META_SNAPSHOT_BACKFILL_ON_START || 'true').trim().toLowerCase(),
  );
  if (backfillEnabled) {
    setTimeout(() => {
      runMetaHistoricalSnapshotBackfill(pool, META_GRAPH_VERSION, cronTz).catch((e) =>
        console.error('[meta-snapshot-backfill]', e),
      );
    }, 12_000);
    console.log('[meta-snapshot-backfill] programado al inicio (12s después del arranque)');
  } else {
    console.log('[meta-snapshot-backfill] desactivado por META_SNAPSHOT_BACKFILL_ON_START');
  }
  }

  const mailInfo = getMailTransportInfo();
  if (mailInfo.configured) {
    console.log(
      `[mail] Envío activo (${mailInfo.transport}). Invitaciones y “olvidé mi contraseña” usan correo si PUBLIC_APP_URL apunta al front.`,
    );
  } else {
    console.warn(
      '[mail] Sin RESEND_API_KEY ni SMTP_HOST/SMTP_USER/SMTP_PASS: no se envían correos. Añade una de las dos opciones (ver backend/.env.example).',
    );
  }

  app.listen(PORT, HOST, () => {
    const where = HOST === '0.0.0.0' ? 'todas las interfaces' : HOST;
    console.log(`Servidor en http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT} (${where})`);
    console.log(`Comprobación de BD: GET http://localhost:${PORT}/api/health`);
  });
}

start().catch(() => {
  process.exit(1);
});
