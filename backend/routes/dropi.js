'use strict';

/**
 * Conexión de Dropi por empresa (OAuth del MCP oficial de Dropi) y datos para el Reporte Dropi.
 *
 *   POST   /api/dropi/connect     → { authUrl } (owner/admin)
 *   GET    /api/dropi/callback    ← Dropi redirige aquí (sin JWT: se valida con el state)
 *   GET    /api/dropi/connection  → estado de la conexión
 *   DELETE /api/dropi/connection  → desconecta (?purge=1 borra también los pedidos guardados)
 *   POST   /api/dropi/sync        → sincroniza ahora (?full=1 recarga todo el histórico)
 *   GET    /api/dropi/rows        → filas con el mismo formato que el Excel de Dropi (una por producto)
 */

const express = require('express');
const { encryptShopifyToken, decryptShopifyToken } = require('../shopifyTokenCrypto');
const {
  buildAuthorizeUrl,
  takeState,
  exchangeCode,
  revokeToken,
  frontendBaseUrl,
} = require('../dropi/dropiOAuth');
const { syncOrganization, isSyncing } = require('../dropi/dropiSync');

function connectionToJson(row, counts, syncing) {
  if (!row) return { connected: false };
  return {
    connected: true,
    syncing: Boolean(syncing),
    status: row.status,
    last_error: row.last_error,
    last_sync_at: row.last_sync_at,
    created_at: row.created_at,
    counts: counts || null,
  };
}

/** Reparte el total del pedido entre sus productos (proporcional al subtotal) para que la suma cuadre. */
function orderToRows(o) {
  const base = {
    fechaPedido: o.created_local || null, // hora local de Dropi, sin zona
    idPedido: o.order_id,
    numeroGuia: o.tracking_code || '',
    estatus: o.status || '',
    departamento: '',
    ciudad: o.city || '',
    transportadora: o.carrier || '',
    tipoEnvio: o.rate_type || '',
    moneda: o.currency || null,
  };
  const total = Number(o.total) || 0;
  const items = Array.isArray(o.items) ? o.items : null;
  if (!items || !items.length) {
    return [{ ...base, totalOrden: total, producto: items ? 'Sin producto' : 'Cargando producto…', cantidad: 1 }];
  }
  const sumSub = items.reduce((s, it) => s + (Number(it.subtotal) || 0), 0);
  return items.map((it, i) => ({
    ...base,
    totalOrden:
      sumSub > 0 ? (total * (Number(it.subtotal) || 0)) / sumSub : i === 0 ? total : 0,
    producto: it.name || 'Sin producto',
    cantidad: Number(it.qty) || 1,
  }));
}

/**
 * @param {{ pool: import('pg').Pool, verifyToken: Function, scopeToOrganization: Function, requireRole: Function }} deps
 */
module.exports = function createDropiRouter({ pool, verifyToken, scopeToOrganization, requireRole }) {
  const router = express.Router();

  // Callback de OAuth: lo abre el navegador al volver de Dropi, sin el token de Kovo.
  router.get('/callback', async (req, res) => {
    const back = (status, msg) => {
      const qs = new URLSearchParams({ dropi: status });
      if (msg) qs.set('dropi_msg', String(msg).slice(0, 200));
      res.redirect(302, `${frontendBaseUrl()}/reporte-dropi?${qs.toString()}`);
    };
    try {
      const { code, state, error, error_description: errorDescription } = req.query;
      const st = await takeState(pool, state);
      if (!st) return back('error', 'El enlace de conexión caducó. Vuelve a intentarlo.');
      if (error) return back('error', errorDescription || error);
      if (!code) return back('error', 'Dropi no devolvió el código de autorización.');

      const tok = await exchangeCode({
        code: String(code),
        clientId: st.client_id,
        redirectUri: st.redirect_uri,
        codeVerifier: st.code_verifier,
      });
      const expiresAt = new Date(Date.now() + Math.max((Number(tok.expires_in) || 3600) - 60, 60) * 1000);
      await pool.query(
        `INSERT INTO dropi_connections
           (organization_id, client_id, access_token_enc, refresh_token_enc, token_expires_at, scope,
            connected_by, status, last_error, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'connected',NULL,now(),now())
         ON CONFLICT (organization_id) DO UPDATE SET
           client_id = EXCLUDED.client_id, access_token_enc = EXCLUDED.access_token_enc,
           refresh_token_enc = EXCLUDED.refresh_token_enc, token_expires_at = EXCLUDED.token_expires_at,
           scope = EXCLUDED.scope, connected_by = EXCLUDED.connected_by,
           status = 'connected', last_error = NULL, updated_at = now()`,
        [
          st.organization_id,
          st.client_id,
          encryptShopifyToken(tok.access_token),
          tok.refresh_token ? encryptShopifyToken(tok.refresh_token) : null,
          expiresAt,
          tok.scope || null,
          st.user_id,
        ],
      );
      syncOrganization(pool, st.organization_id).catch((e) => console.error('[dropi] sync inicial', e.message));
      return back('conectado');
    } catch (e) {
      console.error('[dropi] callback', e.message);
      if (/SHOPIFY_TOKEN_ENCRYPTION_KEY/.test(e.message)) {
        return back('error', 'El servidor no tiene configurada la clave de cifrado.');
      }
      return back('error', `Dropi no completó la conexión: ${e.message}`);
    }
  });

  router.use(verifyToken, scopeToOrganization);

  router.post('/connect', requireRole('owner', 'admin'), async (req, res) => {
    try {
      const authUrl = await buildAuthorizeUrl(pool, { organizationId: req.organizationId, userId: req.user && req.user.userId });
      res.json({ authUrl });
    } catch (e) {
      console.error('[dropi] connect', e.message);
      res.status(502).json({ error: `No se pudo iniciar la conexión con Dropi: ${e.message}` });
    }
  });

  router.get('/connection', async (req, res) => {
    try {
      const q = await pool.query('SELECT * FROM dropi_connections WHERE organization_id = $1', [req.organizationId]);
      if (!q.rows[0]) return res.json({ connected: false });
      const c = await pool.query(
        `SELECT COUNT(*)::int AS orders,
                COUNT(*) FILTER (WHERE items IS NULL)::int AS orders_without_items,
                MIN(order_created_at) AS first_order_at, MAX(order_created_at) AS last_order_at
         FROM dropi_orders WHERE organization_id = $1`,
        [req.organizationId],
      );
      res.json(connectionToJson(q.rows[0], c.rows[0], isSyncing(req.organizationId)));
    } catch (e) {
      console.error('[dropi] GET connection', e);
      res.status(500).json({ error: 'No se pudo leer la conexión con Dropi' });
    }
  });

  router.delete('/connection', requireRole('owner', 'admin'), async (req, res) => {
    try {
      const q = await pool.query('SELECT * FROM dropi_connections WHERE organization_id = $1', [req.organizationId]);
      const c = q.rows[0];
      if (c) {
        await revokeToken({ token: decryptShopifyToken(c.refresh_token_enc), clientId: c.client_id });
        await revokeToken({ token: decryptShopifyToken(c.access_token_enc), clientId: c.client_id });
      }
      await pool.query('DELETE FROM dropi_connections WHERE organization_id = $1', [req.organizationId]);
      if (String(req.query.purge || '') === '1') {
        await pool.query('DELETE FROM dropi_orders WHERE organization_id = $1', [req.organizationId]);
      }
      res.json({ ok: true });
    } catch (e) {
      console.error('[dropi] DELETE connection', e);
      res.status(500).json({ error: 'No se pudo desconectar Dropi' });
    }
  });

  /** Arranca la sincronización en segundo plano (puede tardar minutos). El front consulta /connection hasta que syncing = false. */
  router.post('/sync', requireRole('owner', 'admin'), async (req, res) => {
    try {
      const q = await pool.query('SELECT 1 FROM dropi_connections WHERE organization_id = $1', [req.organizationId]);
      if (!q.rows[0]) return res.status(409).json({ error: 'Dropi no está conectado en esta empresa.' });
      const full = String(req.query.full || '') === '1';
      syncOrganization(pool, req.organizationId, { full }).catch((e) => console.error('[dropi] sync', e.message));
      res.status(202).json({ started: true });
    } catch (e) {
      console.error('[dropi] sync', e.message);
      res.status(500).json({ error: 'No se pudo iniciar la sincronización con Dropi' });
    }
  });

  router.get('/rows', async (req, res) => {
    try {
      const q = await pool.query(
        `SELECT order_id, status, city, total, currency, carrier, rate_type, tracking_code, items,
                to_char(order_created_at, 'YYYY-MM-DD"T"HH24:MI:SS') AS created_local
         FROM dropi_orders WHERE organization_id = $1
         ORDER BY order_created_at DESC NULLS LAST`,
        [req.organizationId],
      );
      const rows = [];
      for (const o of q.rows) rows.push(...orderToRows(o));
      res.json({ rows, orders: q.rows.length });
    } catch (e) {
      console.error('[dropi] rows', e);
      res.status(500).json({ error: 'No se pudieron leer los pedidos de Dropi' });
    }
  });

  return router;
};
