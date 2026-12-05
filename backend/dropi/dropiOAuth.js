'use strict';

/**
 * OAuth 2.1 (PKCE, cliente público) contra el servidor MCP de Dropi.
 * Metadatos: https://mcp.dropi.co/.well-known/oauth-authorization-server
 *
 * Kovo se registra solo (registro dinámico de clientes) una vez por redirect_uri
 * y guarda el client_id en dropi_oauth_clients. Cada empresa autoriza con su
 * propia cuenta de Dropi; el país se elige en la pantalla de Dropi.
 */

const crypto = require('crypto');

const DROPI_MCP_URL = process.env.DROPI_MCP_URL || 'https://mcp.dropi.co/mcp';
const DROPI_AUTH_SERVER = process.env.DROPI_AUTH_SERVER || 'https://mcp.dropi.co';
/** Solo lectura: Kovo nunca crea ni cambia pedidos en Dropi. */
const DROPI_SCOPES = process.env.DROPI_SCOPES || 'read:orders read:reports read:billing read:inventory';
const STATE_TTL_MS = 15 * 60 * 1000;

let metadataCache = null;

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function dropiRedirectUri() {
  const explicit = String(process.env.DROPI_REDIRECT_URI || '').trim();
  if (explicit) return explicit;
  const base = String(process.env.PUBLIC_APP_URL || 'https://kovo.services').trim().replace(/\/$/, '');
  return `${base}/api/dropi/callback`;
}

function frontendBaseUrl() {
  return String(process.env.PUBLIC_APP_URL || 'https://kovo.services').trim().replace(/\/$/, '');
}

async function getMetadata() {
  if (metadataCache) return metadataCache;
  const r = await fetch(`${DROPI_AUTH_SERVER}/.well-known/oauth-authorization-server`);
  if (!r.ok) throw new Error(`Dropi no respondió los datos de OAuth (HTTP ${r.status})`);
  metadataCache = await r.json();
  return metadataCache;
}

/** Devuelve el client_id de Kovo para esta redirect_uri; lo registra la primera vez. */
async function getOrRegisterClient(pool, redirectUri) {
  const q = await pool.query('SELECT client_id FROM dropi_oauth_clients WHERE redirect_uri = $1', [redirectUri]);
  if (q.rows[0]) return q.rows[0].client_id;

  const meta = await getMetadata();
  const r = await fetch(meta.registration_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Kovo',
      client_uri: frontendBaseUrl(),
      redirect_uris: [redirectUri],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: DROPI_SCOPES,
    }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok || !body.client_id) {
    throw new Error(`Dropi rechazó el registro de Kovo (HTTP ${r.status}${body.error ? `: ${body.error}` : ''})`);
  }
  await pool.query(
    `INSERT INTO dropi_oauth_clients (redirect_uri, client_id, created_at) VALUES ($1, $2, now())
     ON CONFLICT (redirect_uri) DO NOTHING`,
    [redirectUri, body.client_id],
  );
  const again = await pool.query('SELECT client_id FROM dropi_oauth_clients WHERE redirect_uri = $1', [redirectUri]);
  return again.rows[0].client_id;
}

/** Crea el estado OAuth de una empresa y devuelve la URL de la pantalla de Dropi. */
async function buildAuthorizeUrl(pool, { organizationId, userId }) {
  const meta = await getMetadata();
  const redirectUri = dropiRedirectUri();
  const clientId = await getOrRegisterClient(pool, redirectUri);
  const verifier = b64url(crypto.randomBytes(32));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const state = b64url(crypto.randomBytes(24));

  await pool.query('DELETE FROM dropi_oauth_states WHERE expires_at < now()');
  await pool.query(
    `INSERT INTO dropi_oauth_states (state, organization_id, user_id, code_verifier, client_id, redirect_uri, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [state, organizationId, userId || null, verifier, clientId, redirectUri, new Date(Date.now() + STATE_TTL_MS)],
  );

  const url = new URL(meta.authorization_endpoint);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: DROPI_SCOPES,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    resource: DROPI_MCP_URL,
  }).toString();
  return url.toString();
}

/** Consume el estado (una sola vez). */
async function takeState(pool, state) {
  const q = await pool.query(
    'DELETE FROM dropi_oauth_states WHERE state = $1 AND expires_at > now() RETURNING *',
    [String(state || '')],
  );
  return q.rows[0] || null;
}

async function tokenRequest(params) {
  const meta = await getMetadata();
  const r = await fetch(meta.token_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ ...params, resource: DROPI_MCP_URL }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok || !body.access_token) {
    const err = new Error(body.error_description || body.error || `HTTP ${r.status}`);
    err.status = r.status;
    err.oauthError = body.error || null;
    throw err;
  }
  return body;
}

function exchangeCode({ code, clientId, redirectUri, codeVerifier }) {
  return tokenRequest({
    grant_type: 'authorization_code',
    code,
    client_id: clientId,
    redirect_uri: redirectUri,
    code_verifier: codeVerifier,
  });
}

function refreshAccessToken({ refreshToken, clientId }) {
  return tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId });
}

async function revokeToken({ token, clientId }) {
  try {
    const meta = await getMetadata();
    if (!meta.revocation_endpoint || !token) return;
    await fetch(meta.revocation_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token, client_id: clientId }),
    });
  } catch {
    /* si falla, el token caduca solo */
  }
}

module.exports = {
  DROPI_MCP_URL,
  DROPI_SCOPES,
  dropiRedirectUri,
  frontendBaseUrl,
  buildAuthorizeUrl,
  takeState,
  exchangeCode,
  refreshAccessToken,
  revokeToken,
};
