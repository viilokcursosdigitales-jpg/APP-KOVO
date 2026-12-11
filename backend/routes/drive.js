'use strict';
/**
 * Google Drive de la empresa (solo Raizko por ahora): guarda ahí los archivos pesados (videos, PDFs…).
 *
 * Permiso pedido a Google: «drive.file» → KOVO solo ve y toca los archivos que él mismo crea
 * (su carpeta «KOVO»). No puede leer el resto del Drive.
 *
 *   GET    /api/drive/callback        ← Google redirige aquí (sin sesión: se valida con el state)
 *   GET    /api/drive/status          → { configured, connected, email, status }
 *   POST   /api/drive/connect         → { authUrl }                       (owner/admin)
 *   DELETE /api/drive/connection      → desconecta (no borra nada de Drive) (owner/admin)
 *   POST   /api/drive/upload-session  → { uploadUrl } para subir directo desde el navegador a Drive
 *
 * Variables de entorno: GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET (y opcional PUBLIC_APP_URL).
 */
const crypto = require('crypto');
const express = require('express');
const { encryptShopifyToken, decryptShopifyToken } = require('../shopifyTokenCrypto');

const SCOPES = 'openid email https://www.googleapis.com/auth/drive.file';
const FOLDER_NAME = 'KOVO';
const STATE_TTL_MS = 15 * 60 * 1000;
const MAX_BYTES = 2 * 1024 * 1024 * 1024;
const BLOCKED_EXT = new Set(['html', 'htm', 'svg', 'exe', 'bat', 'cmd', 'msi', 'js', 'jar', 'scr', 'ps1', 'sh']);

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const creds = () => ({ id: String(process.env.GOOGLE_DRIVE_CLIENT_ID || '').trim(), secret: String(process.env.GOOGLE_DRIVE_CLIENT_SECRET || '').trim() });
const isConfigured = () => Boolean(creds().id && creds().secret);
const frontendBase = () => String(process.env.PUBLIC_APP_URL || 'https://kovo.services').trim().replace(/\/$/, '');
const redirectUri = () => `${frontendBase()}/api/drive/callback`;

/** Access tokens de corta vida, en memoria (se piden de nuevo con el refresh token cuando caducan). */
const tokenCache = new Map();

async function googleToken(params) {
  const c = creds();
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ client_id: c.id, client_secret: c.secret, ...params }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error(body.error_description || body.error || `HTTP ${r.status}`);
    err.code = body.error;
    throw err;
  }
  return body;
}

function emailFromIdToken(idToken) {
  try {
    const payload = JSON.parse(Buffer.from(String(idToken).split('.')[1], 'base64url').toString('utf8'));
    return payload.email ? String(payload.email) : null;
  } catch {
    return null;
  }
}

/** Access token vigente de la empresa; null si no hay conexión o hay que volver a conectar. */
async function getAccessToken(pool, organizationId) {
  const cached = tokenCache.get(organizationId);
  if (cached && cached.expires > Date.now() + 30_000) return cached.token;
  const q = await pool.query(`SELECT refresh_token_enc FROM drive_connections WHERE organization_id = $1 AND status = 'connected'`, [organizationId]);
  if (!q.rows[0]) return null;
  try {
    const tok = await googleToken({ grant_type: 'refresh_token', refresh_token: decryptShopifyToken(q.rows[0].refresh_token_enc) });
    tokenCache.set(organizationId, { token: tok.access_token, expires: Date.now() + (Number(tok.expires_in) || 3000) * 1000 });
    return tok.access_token;
  } catch (e) {
    tokenCache.delete(organizationId);
    if (e.code === 'invalid_grant') {
      await pool.query(`UPDATE drive_connections SET status = 'reauth', last_error = $2, updated_at = now() WHERE organization_id = $1`, [organizationId, 'Google cerró el permiso. Vuelve a conectar.']);
      return null;
    }
    throw e;
  }
}

async function createFolder(token) {
  const r = await fetch('https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok || !body.id) throw new Error(`No se pudo crear la carpeta en Drive (HTTP ${r.status})`);
  return body.id;
}

/** Datos reales del archivo en Drive. Solo vale si está en la carpeta KOVO de esta empresa y no está en la papelera. */
async function getDriveFileMeta(pool, organizationId, fileId) {
  const token = await getAccessToken(pool, organizationId);
  if (!token) return null;
  const c = await pool.query(`SELECT folder_id FROM drive_connections WHERE organization_id = $1`, [organizationId]);
  const folderId = c.rows[0] && c.rows[0].folder_id;
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,webViewLink,parents,trashed`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!r.ok) return null;
  const f = await r.json().catch(() => null);
  if (!f || f.trashed || !folderId || !Array.isArray(f.parents) || !f.parents.includes(folderId)) return null;
  return f;
}

function createDriveRouter({ pool, verifyToken, scopeToOrganization, requireRole, guard }) {
  const router = express.Router();

  // Vuelta de Google: lo abre el navegador sin la sesión de Kovo; se valida con el state.
  router.get('/callback', async (req, res) => {
    const back = (status, msg) => {
      const qs = new URLSearchParams({ drive: status });
      if (msg) qs.set('drive_msg', String(msg).slice(0, 200));
      res.redirect(302, `${frontendBase()}/conexion-drive?${qs.toString()}`);
    };
    try {
      const { code, state, error } = req.query;
      const st = await pool.query(`DELETE FROM drive_oauth_states WHERE state = $1 AND expires_at > now() RETURNING *`, [String(state || '')]);
      if (!st.rows[0]) return back('error', 'El enlace de conexión caducó. Vuelve a intentarlo.');
      if (error) return back('error', error === 'access_denied' ? 'Cancelaste el permiso en Google.' : String(error));
      if (!code) return back('error', 'Google no devolvió el código de autorización.');
      if (!isConfigured()) return back('error', 'Falta configurar Google en el servidor.');

      const tok = await googleToken({
        grant_type: 'authorization_code',
        code: String(code),
        redirect_uri: redirectUri(),
        code_verifier: st.rows[0].code_verifier,
      });
      if (!String(tok.scope || '').includes('auth/drive.file')) return back('error', 'Falta el permiso para guardar archivos en Drive. Vuelve a conectar y déjalo marcado.');
      if (!tok.refresh_token) return back('error', 'Google no entregó la autorización permanente. Quita el acceso de KOVO en tu cuenta de Google y vuelve a conectar.');

      const orgId = st.rows[0].organization_id;
      const email = emailFromIdToken(tok.id_token);
      const prev = await pool.query(`SELECT folder_id, google_email FROM drive_connections WHERE organization_id = $1`, [orgId]);
      let folderId = prev.rows[0] && prev.rows[0].google_email === email ? prev.rows[0].folder_id : null;
      if (!folderId) folderId = await createFolder(tok.access_token);
      await pool.query(
        `INSERT INTO drive_connections (organization_id, google_email, refresh_token_enc, folder_id, connected_by, status, last_error, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,'connected',NULL,now(),now())
         ON CONFLICT (organization_id) DO UPDATE SET google_email = EXCLUDED.google_email, refresh_token_enc = EXCLUDED.refresh_token_enc,
           folder_id = EXCLUDED.folder_id, connected_by = EXCLUDED.connected_by, status = 'connected', last_error = NULL, updated_at = now()`,
        [orgId, email, encryptShopifyToken(tok.refresh_token), folderId, st.rows[0].user_id],
      );
      tokenCache.set(orgId, { token: tok.access_token, expires: Date.now() + (Number(tok.expires_in) || 3000) * 1000 });
      return back('conectado');
    } catch (e) {
      console.error('[drive] callback', e.message);
      return back('error', `No se pudo completar la conexión: ${e.message}`);
    }
  });

  router.use(verifyToken, scopeToOrganization, guard);

  router.get('/status', async (req, res) => {
    try {
      const q = await pool.query(`SELECT google_email, status, last_error, created_at FROM drive_connections WHERE organization_id = $1`, [req.organizationId]);
      const row = q.rows[0];
      res.json({ configured: isConfigured(), connected: Boolean(row), email: row ? row.google_email : null, status: row ? row.status : null, last_error: row ? row.last_error : null });
    } catch (e) {
      console.error('[drive] status', e.message);
      res.status(500).json({ error: 'No se pudo leer el estado de Drive' });
    }
  });

  router.post('/connect', requireRole('owner', 'admin'), async (req, res) => {
    try {
      if (!isConfigured()) return res.status(503).json({ error: 'Falta configurar Google en el servidor (GOOGLE_DRIVE_CLIENT_ID y GOOGLE_DRIVE_CLIENT_SECRET).' });
      const verifier = b64url(crypto.randomBytes(32));
      const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
      const state = b64url(crypto.randomBytes(24));
      await pool.query('DELETE FROM drive_oauth_states WHERE expires_at < now()');
      await pool.query(
        `INSERT INTO drive_oauth_states (state, organization_id, user_id, code_verifier, expires_at) VALUES ($1,$2,$3,$4,$5)`,
        [state, req.organizationId, (req.user && req.user.userId) || null, verifier, new Date(Date.now() + STATE_TTL_MS)],
      );
      const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      url.search = new URLSearchParams({
        client_id: creds().id,
        redirect_uri: redirectUri(),
        response_type: 'code',
        scope: SCOPES,
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        access_type: 'offline',
        prompt: 'consent select_account',
      }).toString();
      res.json({ authUrl: url.toString() });
    } catch (e) {
      console.error('[drive] connect', e.message);
      res.status(500).json({ error: 'No se pudo iniciar la conexión con Google' });
    }
  });

  router.delete('/connection', requireRole('owner', 'admin'), async (req, res) => {
    try {
      const q = await pool.query(`DELETE FROM drive_connections WHERE organization_id = $1 RETURNING refresh_token_enc`, [req.organizationId]);
      tokenCache.delete(req.organizationId);
      if (q.rows[0]) {
        // Quita el permiso en Google; si falla no pasa nada, ya no guardamos la llave.
        fetch('https://oauth2.googleapis.com/revoke', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token: decryptShopifyToken(q.rows[0].refresh_token_enc) }),
        }).catch(() => undefined);
      }
      res.json({ ok: true });
    } catch (e) {
      console.error('[drive] disconnect', e.message);
      res.status(500).json({ error: 'No se pudo desconectar Drive' });
    }
  });

  // Archivos de la carpeta KOVO en Drive (los más recientes primero).
  router.get('/files', async (req, res) => {
    try {
      const token = await getAccessToken(pool, req.organizationId);
      if (!token) return res.status(409).json({ error: 'Drive no está conectado o hay que volver a conectarlo.' });
      const c = await pool.query(`SELECT folder_id FROM drive_connections WHERE organization_id = $1`, [req.organizationId]);
      const q = `'${c.rows[0].folder_id}' in parents and trashed = false`;
      const r = await fetch(
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&orderBy=createdTime%20desc&pageSize=100&fields=files(id,name,mimeType,size,webViewLink,createdTime),nextPageToken`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const body = await r.json().catch(() => ({}));
      if (!r.ok) return res.status(502).json({ error: `Google no respondió (HTTP ${r.status}).` });
      res.json({ folder_url: `https://drive.google.com/drive/folders/${c.rows[0].folder_id}`, files: body.files || [] });
    } catch (e) {
      console.error('[drive] files', e.message);
      res.status(500).json({ error: 'No se pudo leer la carpeta de Drive' });
    }
  });

  // El navegador sube el archivo directo a Google (sin pasar por el servidor de KOVO, así no hay límite de 4 MB).
  router.post('/upload-session', async (req, res) => {
    try {
      const name = String((req.body && req.body.name) || '').replace(/[\\/\u0000-\u001f]/g, ' ').trim().slice(0, 200);
      const size = Number(req.body && req.body.size);
      const mime = String((req.body && req.body.mime) || 'application/octet-stream').slice(0, 100).replace(/[^\w.+/-]/g, '') || 'application/octet-stream';
      const ext = (name.split('.').pop() || '').toLowerCase();
      if (!name) return res.status(400).json({ error: 'El archivo no tiene nombre.' });
      if (BLOCKED_EXT.has(ext)) return res.status(400).json({ error: 'Ese tipo de archivo no se puede subir.' });
      if (!Number.isFinite(size) || size <= 0) return res.status(400).json({ error: 'El archivo está vacío.' });
      if (size > MAX_BYTES) return res.status(413).json({ error: 'El archivo pesa más de 2 GB.' });

      const token = await getAccessToken(pool, req.organizationId);
      if (!token) return res.status(409).json({ error: 'Drive no está conectado o hay que volver a conectarlo.' });
      const c = await pool.query(`SELECT folder_id FROM drive_connections WHERE organization_id = $1`, [req.organizationId]);

      const start = (folderId) =>
        fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size,webViewLink', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json; charset=UTF-8',
            'X-Upload-Content-Type': mime,
            'X-Upload-Content-Length': String(size),
            Origin: frontendBase(),
          },
          body: JSON.stringify({ name, parents: [folderId] }),
        });
      let folderId = c.rows[0].folder_id;
      let r = await start(folderId);
      if (r.status === 404) {
        // Borraron la carpeta KOVO en Drive: se crea otra.
        folderId = await createFolder(token);
        await pool.query(`UPDATE drive_connections SET folder_id = $2, updated_at = now() WHERE organization_id = $1`, [req.organizationId, folderId]);
        r = await start(folderId);
      }
      const uploadUrl = r.headers.get('location');
      if (!r.ok || !uploadUrl) return res.status(502).json({ error: `Google no aceptó la subida (HTTP ${r.status}).` });
      res.json({ uploadUrl });
    } catch (e) {
      console.error('[drive] upload-session', e.message);
      res.status(500).json({ error: 'No se pudo preparar la subida a Drive' });
    }
  });

  return router;
}

module.exports = { createDriveRouter, getDriveFileMeta };
