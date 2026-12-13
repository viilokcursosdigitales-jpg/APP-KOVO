'use strict';

const { decryptShopifyToken, encryptShopifyToken } = require('./shopifyTokenCrypto');

function pickAccessTokenField(row) {
  if (!row || typeof row !== 'object') return null;
  const candidates = [
    row.access_token_encrypted,
    row.access_token,
    row.accessTokenEncrypted,
    row.accessToken,
  ];
  for (const value of candidates) {
    if (value != null && String(value).trim()) return String(value);
  }
  return null;
}

function resolveDecryptedAccessToken(stored) {
  const raw = String(stored ?? '').trim();
  if (!raw) return '';
  const decrypted = decryptShopifyToken(raw);
  if (!decrypted.trim()) return '';
  if (raw.includes(':') && decrypted === raw) return '';
  return decrypted.trim();
}

/** Se renueva un poco antes de que venza, para que no caduque a mitad de una consulta. */
const REFRESH_MARGIN_MS = 5 * 60 * 1000;
/** Una sola renovación a la vez por empresa: dos seguidas anularían la llave de la primera. */
const refreshing = new Map();

/** Campos que se guardan de la respuesta de Shopify a /admin/oauth/access_token. */
function tokenFields(body, now = Date.now()) {
  const at = (seconds) => (Number(seconds) > 0 ? new Date(now + Number(seconds) * 1000) : null);
  return {
    access: encryptShopifyToken(String(body.access_token)),
    refresh: body.refresh_token ? encryptShopifyToken(String(body.refresh_token)) : null,
    accessExpiresAt: at(body.expires_in),
    refreshExpiresAt: at(body.refresh_token_expires_in),
  };
}

/**
 * Las apps nuevas de Shopify dan llaves que duran 1 hora. Si está por vencer, se cambia con la de renovación.
 * @returns {Promise<string>} llave de acceso utilizable, o '' si ya no hay forma (hay que volver a conectar)
 */
async function freshAccessToken(pool, row, fetchImpl = fetch) {
  const current = resolveDecryptedAccessToken(pickAccessTokenField(row));
  const expiresAt = row.token_expires_at ? new Date(row.token_expires_at).getTime() : 0;
  if (!row.refresh_token_encrypted || !expiresAt || expiresAt - Date.now() > REFRESH_MARGIN_MS) return current;

  const orgId = row.organization_id;
  if (!refreshing.has(orgId)) {
    const stillValid = expiresAt > Date.now() ? current : '';
    const job = (async () => {
      const res = await fetchImpl(`https://${row.shop_domain}/admin/oauth/access_token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          client_id: decryptShopifyToken(row.api_key_encrypted),
          client_secret: decryptShopifyToken(row.api_secret_encrypted),
          grant_type: 'refresh_token',
          refresh_token: decryptShopifyToken(row.refresh_token_encrypted),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.access_token) {
        console.error('[shopify-v2 renovar]', { orgId, httpStatus: res.status, error: body.error });
        // Llave de renovación vencida o anulada: la tienda tiene que volver a conectarse.
        if (body.error === 'invalid_grant' || body.error === 'invalid_request') {
          await pool.query(
            `UPDATE shopify_connections_v2 SET status = 'reauth', updated_at = now()
             WHERE organization_id = $1 AND refresh_token_encrypted = $2`,
            [orgId, row.refresh_token_encrypted],
          );
        }
        return stillValid;
      }
      const t = tokenFields(body);
      await pool.query(
        `UPDATE shopify_connections_v2
         SET access_token_encrypted = $2, refresh_token_encrypted = COALESCE($3, refresh_token_encrypted),
             token_expires_at = $4, refresh_expires_at = COALESCE($5, refresh_expires_at), updated_at = now()
         WHERE organization_id = $1`,
        [orgId, t.access, t.refresh, t.accessExpiresAt, t.refreshExpiresAt],
      );
      return String(body.access_token);
    })()
      .catch((e) => {
        console.error('[shopify-v2 renovar]', { orgId, message: e && e.message });
        return stillValid;
      })
      .finally(() => refreshing.delete(orgId));
    refreshing.set(orgId, job);
  }
  return refreshing.get(orgId);
}

/**
 * Conexión Shopify v2 (shopify_connections_v2) en forma compatible con v1.
 * @param {import('pg').Pool} pool
 * @param {number} organizationId
 */
async function getActiveShopifyConnectionFromV2(pool, organizationId) {
  const { rows } = await pool.query(
    `SELECT *
     FROM shopify_connections_v2
     WHERE organization_id = $1 AND lower(trim(status)) = 'connected'
     LIMIT 1`,
    [organizationId],
  );
  const row = rows[0];
  if (!row) return null;

  const accessToken = await freshAccessToken(pool, row);
  if (!accessToken) return null;

  return {
    id: row.id,
    shop_domain: row.shop_domain,
    access_token: accessToken,
    scope: row.scope || null,
    status: 'connected',
    installed_at: row.connected_at || row.created_at || row.updated_at || null,
    updated_at: row.updated_at || null,
    connection_source: 'v2',
  };
}

/**
 * v1 (shopify_connections) tiene prioridad — preserva flujo de María / App 1.
 * Si no hay v1 activa, usa v2 (Kindiu y clientes con app propia).
 * @param {import('pg').Pool} pool
 * @param {number} organizationId
 */
async function getActiveShopifyConnection(pool, organizationId) {
  const { rows } = await pool.query(
    `SELECT id, shop_domain, access_token, scope, status, installed_at, updated_at
     FROM shopify_connections
     WHERE organization_id = $1 AND status = 'connected'
     ORDER BY id DESC
     LIMIT 1`,
    [organizationId],
  );
  if (rows[0]) {
    // decryptShopifyToken deja igual las claves antiguas sin cifrar.
    return { ...rows[0], access_token: decryptShopifyToken(rows[0].access_token), connection_source: 'v1' };
  }
  return getActiveShopifyConnectionFromV2(pool, organizationId);
}

module.exports = {
  tokenFields,
  freshAccessToken,
  getActiveShopifyConnection,
  getActiveShopifyConnectionFromV2,
  pickAccessTokenField,
  resolveDecryptedAccessToken,
};
