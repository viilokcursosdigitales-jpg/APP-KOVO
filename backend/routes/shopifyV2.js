'use strict';

const crypto = require('crypto');
const express = require('express');
const { sanitizeShopDomain } = require('../shopifyService');
const { encryptShopifyToken, decryptShopifyToken } = require('../shopifyTokenCrypto');
const { tokenFields } = require('../shopifyActiveConnection');

const PROTECTED_OWNER_EMAILS = ['digitalocampo19@hotmail.com', 'cavimo25@gmail.com'];

const SHOPIFY_V2_SCOPES =
  'read_orders,write_orders,read_products,write_products,read_inventory,write_inventory,read_customers,read_analytics,read_reports,read_fulfillments,write_fulfillments,read_shipping,read_locations';

const SHOPIFY_V2_REDIRECT_URI = 'https://kovo.services/api/shopify-v2/callback';

function frontendBaseUrl() {
  return String(process.env.SHOPIFY_APP_URL || 'https://kovo.services').replace(/\/$/, '');
}

function pickCredential(row, encryptedKey, plainKey) {
  const encrypted = row[encryptedKey];
  if (encrypted != null && String(encrypted).trim()) {
    return decryptShopifyToken(String(encrypted));
  }
  const plain = row[plainKey];
  if (plain != null && String(plain).trim()) {
    return String(plain).trim();
  }
  return '';
}

/** Valida presencia de access token (texto plano legacy o AES-256-GCM). */
function accessTokenIsPresentAndValid(stored) {
  const s = String(stored ?? '').trim();
  if (!s) return false;
  if (s.startsWith('shpat_') || !s.includes(':')) return true;
  try {
    const decrypted = decryptShopifyToken(s);
    if (!decrypted || decrypted === s) return false;
    return Boolean(decrypted.trim());
  } catch {
    return false;
  }
}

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

/** Valida la firma `hmac` que Shopify añade a la vuelta del OAuth (con el Client Secret de la app). */
function shopifyCallbackHmacIsValid(query, clientSecret) {
  const given = String(query.hmac || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(given) || !clientSecret) return false;
  const message = Object.keys(query)
    .filter((k) => k !== 'hmac' && k !== 'signature')
    .sort()
    .map((k) => `${k}=${Array.isArray(query[k]) ? query[k].join(',') : query[k]}`)
    .join('&');
  const expected = crypto.createHmac('sha256', clientSecret).update(message).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(given, 'hex'), Buffer.from(expected, 'hex'));
}

/**
 * Una organización queda protegida (sin conexión v2) solo si su DUEÑO es uno de los correos protegidos.
 * Ser administrador invitado en la empresa de un cliente no la bloquea.
 * @param {import('pg').Pool} pool
 * @param {number} organizationId
 */
async function isProtectedOrganization(pool, organizationId) {
  const { rows } = await pool.query(
    `SELECT 1
     FROM organization_members m JOIN users u ON u.id = m.user_id
     WHERE m.organization_id = $1
       AND m.role = 'owner'
       AND lower(trim(u.email)) = ANY($2::text[])
     LIMIT 1`,
    [organizationId, PROTECTED_OWNER_EMAILS.map((email) => email.toLowerCase())],
  );
  return rows.length > 0;
}

/**
 * @param {{ pool: import('pg').Pool, verifyToken: Function, scopeToOrganization: Function, requireRole: Function }} deps
 */
function createShopifyV2Router({ pool, verifyToken, scopeToOrganization, requireRole }) {
  const router = express.Router();
  const manageAuth = [verifyToken, scopeToOrganization, requireRole('owner', 'admin')];

  router.post('/iniciar-conexion', ...manageAuth, async (req, res) => {
    try {
      const organizationId = Number(req.organizationId);
      if (!Number.isFinite(organizationId) || organizationId <= 0) {
        return res.status(400).json({ error: 'Organización inválida' });
      }
      if (await isProtectedOrganization(pool, organizationId)) {
        return res.status(403).json({ error: 'Esta organización no puede usar la conexión Shopify v2' });
      }

      const shopDomain = sanitizeShopDomain(req.body?.shopDomain);
      const apiKey = String(req.body?.apiKey || '').trim();
      const apiSecret = String(req.body?.apiSecret || '').trim();

      if (!shopDomain) {
        return res.status(400).json({ error: 'shopDomain debe terminar en .myshopify.com' });
      }
      if (!apiKey) {
        return res.status(400).json({ error: 'apiKey es obligatorio' });
      }
      if (!apiSecret) {
        return res.status(400).json({ error: 'apiSecret es obligatorio' });
      }

      let apiKeyEncrypted;
      let apiSecretEncrypted;
      try {
        apiKeyEncrypted = encryptShopifyToken(apiKey);
        apiSecretEncrypted = encryptShopifyToken(apiSecret);
      } catch (e) {
        console.error('[shopify-v2 iniciar-conexion] encryption', e);
        return res.status(500).json({ error: 'No se pudo encriptar las credenciales. Configura SHOPIFY_TOKEN_ENCRYPTION_KEY.' });
      }

      await pool.query(
        `INSERT INTO shopify_connections_v2 (
           organization_id, shop_domain, api_key_encrypted, api_secret_encrypted, status, updated_at
         )
         VALUES ($1, $2, $3, $4, 'pending', now())
         ON CONFLICT (organization_id)
         DO UPDATE SET
           shop_domain = EXCLUDED.shop_domain,
           api_key_encrypted = EXCLUDED.api_key_encrypted,
           api_secret_encrypted = EXCLUDED.api_secret_encrypted,
           status = 'pending',
           updated_at = now()`,
        [organizationId, shopDomain, apiKeyEncrypted, apiSecretEncrypted],
      );

      const params = new URLSearchParams({
        client_id: apiKey,
        scope: SHOPIFY_V2_SCOPES,
        redirect_uri: SHOPIFY_V2_REDIRECT_URI,
        state: String(organizationId),
      });
      const authUrl = `https://${shopDomain}/admin/oauth/authorize?${params.toString()}`;
      return res.json({ authUrl });
    } catch (e) {
      console.error('[shopify-v2 iniciar-conexion]', e);
      return res.status(500).json({ error: 'No se pudo iniciar la conexión con Shopify' });
    }
  });

  router.get('/callback', async (req, res) => {
    const redirectOk = () => res.redirect(302, `${frontendBaseUrl()}/canales?shopify=conectado`);
    const redirectErr = () => res.redirect(302, `${frontendBaseUrl()}/canales?shopify=error`);

    try {
      const code = String(req.query.code || '').trim();
      const shop = sanitizeShopDomain(req.query.shop);
      const organizationId = Number.parseInt(String(req.query.state || '').trim(), 10);

      if (!code || !shop || !Number.isFinite(organizationId) || organizationId <= 0) {
        console.warn('[shopify-v2 callback] parámetros inválidos', {
          hasCode: Boolean(code),
          shop,
          state: req.query.state,
        });
        return redirectErr();
      }

      if (await isProtectedOrganization(pool, organizationId)) {
        console.warn('[shopify-v2 callback] organización protegida', { organizationId });
        return redirectErr();
      }

      const { rows } = await pool.query(`SELECT * FROM shopify_connections_v2 WHERE organization_id = $1 LIMIT 1`, [
        organizationId,
      ]);
      const row = rows[0];
      if (!row) {
        console.warn('[shopify-v2 callback] sin fila para organization_id', organizationId);
        return redirectErr();
      }

      const clientId = pickCredential(row, 'api_key_encrypted', 'api_key');
      const clientSecret = pickCredential(row, 'api_secret_encrypted', 'api_secret');
      if (!clientId || !clientSecret) {
        console.warn('[shopify-v2 callback] credenciales ausentes', { organizationId });
        return redirectErr();
      }

      if (!shopifyCallbackHmacIsValid(req.query, clientSecret)) {
        console.warn('[shopify-v2 callback] HMAC inválido', { organizationId });
        return redirectErr();
      }
      const expectedShop = sanitizeShopDomain(row.shop_domain);
      if (expectedShop && expectedShop !== shop) {
        console.warn('[shopify-v2 callback] la tienda no coincide con la solicitada', { organizationId });
        return redirectErr();
      }

      const tokenRes = await fetch(`https://${shop}/admin/oauth/access_token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          // Shopify exige llaves que vencen (con llave de renovación) a las apps nuevas.
          expiring: 1,
        }),
      });
      const tokenBody = await tokenRes.json().catch(() => ({}));
      if (!tokenRes.ok || !tokenBody.access_token) {
        console.error('[shopify-v2 callback] access_token falló', {
          organizationId,
          httpStatus: tokenRes.status,
          body: tokenBody,
        });
        return redirectErr();
      }

      let tokens;
      try {
        tokens = tokenFields(tokenBody);
      } catch (e) {
        console.error('[shopify-v2 callback] encryption', e);
        return redirectErr();
      }

      await pool.query(
        `UPDATE shopify_connections_v2
         SET shop_domain = $2,
             access_token_encrypted = $3,
             refresh_token_encrypted = $4,
             token_expires_at = $5,
             refresh_expires_at = $6,
             status = 'connected',
             connected_at = COALESCE(connected_at, now()),
             updated_at = now()
         WHERE organization_id = $1`,
        [organizationId, shop, tokens.access, tokens.refresh, tokens.accessExpiresAt, tokens.refreshExpiresAt],
      );

      return redirectOk();
    } catch (e) {
      console.error('[shopify-v2 callback]', e);
      return redirectErr();
    }
  });

  /** Desconectar: borra la conexión con sus claves. */
  router.delete('/conexion', ...manageAuth, async (req, res) => {
    try {
      await pool.query(`DELETE FROM shopify_connections_v2 WHERE organization_id = $1`, [Number(req.organizationId)]);
      return res.json({ ok: true });
    } catch (e) {
      console.error('[shopify-v2 desconectar]', e);
      return res.status(500).json({ error: 'No se pudo desconectar Shopify' });
    }
  });

  router.get('/estado', ...manageAuth, async (req, res) => {
    const organizationId = Number(req.organizationId);
    try {
      // Las empresas excluidas de esta conexión siguen usando la anterior.
      if (Number.isFinite(organizationId) && organizationId > 0 && (await isProtectedOrganization(pool, organizationId))) {
        return res.json({ conectado: false, shopDomain: null, status: null, connectedAt: null, permitida: false });
      }
      if (!Number.isFinite(organizationId) || organizationId <= 0) {
        return res.json({
          conectado: false,
          shopDomain: null,
          status: null,
          connectedAt: null,
        });
      }

      const { rows } = await pool.query(
        `SELECT * FROM shopify_connections_v2 WHERE organization_id = $1 LIMIT 1`,
        [organizationId],
      );
      const row = rows[0];
      if (!row) {
        return res.json({
          conectado: false,
          shopDomain: null,
          status: null,
          connectedAt: null,
        });
      }

      const status = String(row.status || '').toLowerCase();
      const tokenRaw = pickAccessTokenField(row);
      let conectado = false;

      if (status === 'connected') {
        if (!tokenRaw) {
          conectado = false;
        } else {
          try {
            conectado = accessTokenIsPresentAndValid(tokenRaw);
          } catch (tokenErr) {
            console.warn('[shopify-v2 estado] access token inválido', {
              organizationId,
              message: tokenErr && tokenErr.message,
            });
            conectado = false;
          }
        }
      }

      return res.json({
        conectado,
        shopDomain: row.shop_domain || null,
        status: row.status || null,
        connectedAt: row.connected_at ? new Date(row.connected_at).toISOString() : null,
      });
    } catch (e) {
      console.error('[shopify-v2 estado] error', {
        organizationId,
        message: e && e.message,
        code: e && e.code,
        detail: e && e.detail,
        stack: e && e.stack,
      });
      return res.status(500).json({ error: 'No se pudo leer el estado de Shopify' });
    }
  });

  return router;
}

module.exports = createShopifyV2Router;
module.exports.shopifyCallbackHmacIsValid = shopifyCallbackHmacIsValid;
