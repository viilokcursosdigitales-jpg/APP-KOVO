'use strict';

/**
 * Presentaciones: páginas HTML propias (diagramas, propuestas, explicaciones) que se comparten con un enlace.
 *
 *   GET    /api/presentaciones            → lista + dominio propio + enlaces
 *   POST   /api/presentaciones            → crea { title, slug?, files: [{ path, data_base64 }] }
 *   PUT    /api/presentaciones/:id        → cambia título/slug y, si trae files, reemplaza todos los archivos
 *   DELETE /api/presentaciones/:id        → borra
 *
 *   GET    /api/dominio-propio            → dominio guardado, a qué apuntar en el DNS y si Render se gestiona solo
 *   POST   /api/dominio-propio            → guarda { domain } (y lo da de alta en Render si hay RENDER_API_KEY)
 *   POST   /api/dominio-propio/verificar  → comprueba DNS + que el dominio ya llega a Kovo con HTTPS
 *   DELETE /api/dominio-propio            → quita el dominio
 *
 * Público (sin sesión):
 *   https://<dominio propio>/<slug>/...   → archivos de la presentación de esa empresa
 *   https://kovo.services/p/<public_id>/  → mismo contenido, en un sandbox para que su JS no toque la sesión de Kovo
 *
 * De momento el módulo es solo del dueño de la herramienta (mismo correo que «KOVO admin»).
 */

const express = require('express');
const crypto = require('crypto');
const path = require('path');
const dns = require('dns').promises;
const { resolveFolder } = require('./archivos');

const FOUNDER_EMAIL = 'cavimo25@gmail.com';
const MAX_TOTAL_BYTES = 4 * 1024 * 1024;
const MAX_FILES = 60;

const MIME = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
};

/** El HTML de una presentación corre en un sandbox: puede ejecutar su JS, pero sin el origen de Kovo. */
const SANDBOX_CSP =
  'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms allow-modals allow-downloads';

/** El módulo es del fundador y solo dentro de su empresa Raizko. */
const RAIZKO_ORG_ID = 13;
const isFounder = (req) =>
  String((req.user && req.user.email) || '').trim().toLowerCase() === FOUNDER_EMAIL && Number(req.organizationId) === RAIZKO_ORG_ID;

function founderOnly(req, res, next) {
  if (!isFounder(req)) return res.status(403).json({ error: 'Este módulo aún no está disponible para tu cuenta.' });
  next();
}

function slugify(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

/** Ruta relativa segura (sin «..», sin barra inicial, con / como separador). */
function cleanPath(p) {
  const s = String(p || '')
    .replace(/\\/g, '/')
    .replace(/^\.?\/+/, '')
    .trim();
  if (!s || s.length > 200) return null;
  const parts = s.split('/').filter((x) => x && x !== '.');
  if (!parts.length || parts.some((x) => x === '..' || /[\u0000-\u001f]/.test(x))) return null;
  return parts.join('/');
}

function mimeOf(p) {
  const ext = path.extname(p).slice(1).toLowerCase();
  return MIME[ext] || null;
}

function normalizeDomain(d) {
  const s = String(d || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/\.$/, '');
  if (!/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(s)) return null;
  return s;
}

/** Valida y convierte los archivos subidos. El primer .html se guarda como index.html. */
function parseFiles(files) {
  if (!Array.isArray(files) || !files.length) return { error: 'Sube al menos el archivo HTML.' };
  if (files.length > MAX_FILES) return { error: `Máximo ${MAX_FILES} archivos por presentación.` };
  const out = [];
  let total = 0;
  for (const f of files) {
    const p = cleanPath(f && f.path);
    if (!p) return { error: 'Hay un archivo con un nombre no válido.' };
    const mime = mimeOf(p);
    if (!mime) return { error: `Tipo de archivo no permitido: ${p}` };
    const data = Buffer.from(String((f && f.data_base64) || ''), 'base64');
    if (!data.length) return { error: `El archivo ${p} está vacío.` };
    total += data.length;
    out.push({ path: p, mime, data });
  }
  if (total > MAX_TOTAL_BYTES) return { error: 'La presentación pesa más de 4 MB. Reduce el tamaño de las imágenes.' };
  if (!out.some((f) => f.path === 'index.html')) {
    const main = out.find((f) => /\.html?$/i.test(f.path));
    if (!main) return { error: 'Falta el archivo HTML.' };
    main.path = 'index.html';
    main.mime = MIME.html;
  }
  const seen = new Set();
  for (const f of out) {
    if (seen.has(f.path)) return { error: `Archivo repetido: ${f.path}` };
    seen.add(f.path);
  }
  return { files: out };
}

/* ---------- Render (dominio propio) ---------- */

const renderCfg = () => ({
  key: String(process.env.RENDER_API_KEY || '').trim(),
  serviceId: String(process.env.RENDER_SERVICE_ID || '').trim(),
  target: String(process.env.RENDER_EXTERNAL_HOSTNAME || process.env.CUSTOM_DOMAIN_CNAME_TARGET || '').trim(),
});

async function renderApi(method, p, body) {
  const { key } = renderCfg();
  const r = await fetch(`https://api.render.com/v1${p}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const text = await r.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { ok: r.ok, status: r.status, data };
}

/* ---------- Caché de dominios → empresa ---------- */

function createDomainCache(pool) {
  let map = new Map();
  let loadedAt = 0;
  let loading = null;
  async function load() {
    const r = await pool.query(`SELECT domain, organization_id FROM org_custom_domains`);
    map = new Map(r.rows.map((x) => [x.domain, x.organization_id]));
    loadedAt = Date.now();
  }
  return {
    async get(host) {
      if (Date.now() - loadedAt > 30000) {
        if (!loading) loading = load().catch(() => undefined).finally(() => (loading = null));
        if (!loadedAt) await loading;
      }
      return map.get(host) || null;
    },
    invalidate() {
      loadedAt = 0;
    },
  };
}

/* ---------- Servir archivos ---------- */

async function sendPresentationFile(pool, presentationId, rest, res, { sandbox }) {
  let rel = '';
  try {
    rel = decodeURIComponent(String(rest || '').replace(/^\/+/, ''));
  } catch {
    return res.status(400).send('Ruta no válida');
  }
  const want = cleanPath(rel) || 'index.html';
  let r = await pool.query(
    `SELECT path, mime, data FROM presentation_files WHERE presentation_id = $1 AND path = $2`,
    [presentationId, want],
  );
  if (!r.rows.length) {
    // El HTML puede pedir «logos/x.png» aunque se haya subido como «x.png».
    const base = want.split('/').pop();
    r = await pool.query(
      `SELECT path, mime, data FROM presentation_files
        WHERE presentation_id = $1 AND (path = $2 OR path LIKE $3)
        ORDER BY length(path) LIMIT 1`,
      [presentationId, base, `%/${base.replace(/[%_\\]/g, '\\$&')}`],
    );
  }
  if (!r.rows.length) return res.status(404).type('text/plain').send('No encontrado');
  const f = r.rows[0];
  const isHtml = f.mime.startsWith('text/html');
  res.setHeader('Content-Type', f.mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.setHeader('Cache-Control', isHtml ? 'public, max-age=60' : 'public, max-age=600');
  // HTML en sandbox (su JS no ve la sesión de Kovo). Un SVG abierto directamente tampoco puede ejecutar scripts.
  if (sandbox && isHtml) res.setHeader('Content-Security-Policy', SANDBOX_CSP);
  else if (sandbox && f.mime === 'image/svg+xml') res.setHeader('Content-Security-Policy', "script-src 'none'");
  return res.send(f.data);
}

function simplePage(title, body) {
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;color:#0f172a;background:#f4f6fa}main{text-align:center;padding:24px}h1{font-size:22px;margin:0 0 6px}p{margin:0;color:#5b6476}</style></head><body><main><h1>${title}</h1><p>${body}</p></main></body></html>`;
}

/**
 * Va antes que la SPA: si la petición llega por un dominio propio o por /p/<public_id>, sirve la presentación.
 */
function createPresentationHostMiddleware({ pool, domainCache }) {
  return async (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    try {
      const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
        .split(',')[0]
        .trim()
        .toLowerCase()
        .replace(/:\d+$/, '');
      const p = req.path || '/';

      let orgId = host ? await domainCache.get(host) : null;
      if (host === 'raizko.com') {
        // raizko.com hereda las presentaciones del antiguo presentaciones.raizko.com; nunca sirve la app de Kovo.
        orgId = orgId || (await domainCache.get('presentaciones.raizko.com'));
        if (!orgId) return res.status(404).type('text/plain').send('No encontrado');
      }
      if (orgId) {
        if (p === '/.well-known/kovo-domain') return res.json({ kovo: true, domain: host });
        if (p.startsWith('/api')) return res.status(404).type('text/plain').send('No encontrado');
        const m = /^\/([a-z0-9-]+)(\/.*)?$/.exec(p);
        if (!m) {
          res.setHeader('X-Robots-Tag', 'noindex');
          return res.status(404).type('html').send(simplePage('Presentaciones', 'Abre el enlace completo de la presentación que te compartieron.'));
        }
        const pr = await pool.query(`SELECT id FROM presentations WHERE organization_id = $1 AND slug = $2`, [orgId, m[1]]);
        if (!pr.rows.length) {
          return res.status(404).type('html').send(simplePage('No encontramos esta presentación', 'Puede que el enlace haya cambiado o que la hayan quitado.'));
        }
        if (!m[2]) return res.redirect(301, `/${m[1]}/`);
        return sendPresentationFile(pool, pr.rows[0].id, m[2], res, { sandbox: false });
      }

      const pm = /^\/p\/([A-Za-z0-9_-]{6,40})(\/.*)?$/.exec(p);
      if (pm) {
        const pr = await pool.query(`SELECT id FROM presentations WHERE public_id = $1`, [pm[1]]);
        if (!pr.rows.length) {
          return res.status(404).type('html').send(simplePage('No encontramos esta presentación', 'Puede que el enlace haya cambiado o que la hayan quitado.'));
        }
        if (!pm[2]) return res.redirect(301, `/p/${pm[1]}/`);
        return sendPresentationFile(pool, pr.rows[0].id, pm[2], res, { sandbox: true });
      }
      return next();
    } catch (e) {
      if (e && e.code === '42P01') return next(); // tablas aún no creadas
      console.error('[presentaciones:public]', e);
      return res.status(500).type('text/plain').send('Error al cargar la presentación');
    }
  };
}

/* ---------- API privada ---------- */

function publicBase(req) {
  const env = String(process.env.PUBLIC_APP_URL || '').trim().replace(/\/$/, '');
  if (env.startsWith('http')) return env;
  return `${req.protocol}://${req.get('host')}`;
}

async function orgDomain(pool, orgId) {
  const r = await pool.query(
    `SELECT id, domain, status, render_domain_id, last_error, verified_at, created_at
       FROM org_custom_domains WHERE organization_id = $1 ORDER BY id LIMIT 1`,
    [orgId],
  );
  return r.rows[0] || null;
}

function shapePresentation(row, files, req, domain) {
  const fallback = `${publicBase(req)}/p/${row.public_id}/`;
  const custom = domain && domain.status === 'active' ? `https://${domain.domain}/${row.slug}/` : null;
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    public_id: row.public_id,
    created_at: row.created_at,
    updated_at: row.updated_at,
    folder_id: row.folder_id ?? null,
    files,
    url: custom || fallback,
    custom_url: custom,
    fallback_url: fallback,
  };
}

async function uniquePresentationSlug(pool, orgId, wanted, excludeId) {
  const base = slugify(wanted) || 'presentacion';
  for (let i = 0; i < 50; i += 1) {
    const s = i ? `${base}-${i + 1}` : base;
    const r = await pool.query(
      `SELECT 1 FROM presentations WHERE organization_id = $1 AND slug = $2 AND ($3::int IS NULL OR id <> $3)`,
      [orgId, s, excludeId || null],
    );
    if (!r.rows.length) return s;
  }
  return `${base}-${crypto.randomBytes(3).toString('hex')}`;
}

async function writeFiles(client, presentationId, files) {
  await client.query(`DELETE FROM presentation_files WHERE presentation_id = $1`, [presentationId]);
  for (const f of files) {
    await client.query(
      `INSERT INTO presentation_files (presentation_id, path, mime, size_bytes, data) VALUES ($1, $2, $3, $4, $5)`,
      [presentationId, f.path, f.mime, f.data.length, f.data],
    );
  }
}

function createPresentacionesRouter({ pool, verifyToken, scopeToOrganization }) {
  const router = express.Router();
  router.use(verifyToken, scopeToOrganization, founderOnly);

  router.get('/', async (req, res) => {
    try {
      const orgId = req.organizationId;
      const domain = await orgDomain(pool, orgId);
      const r = await pool.query(
        `SELECT id, slug, title, public_id, folder_id, created_at, updated_at FROM presentations
          WHERE organization_id = $1 ORDER BY updated_at DESC`,
        [orgId],
      );
      const ids = r.rows.map((x) => x.id);
      const fr = ids.length
        ? await pool.query(
            `SELECT presentation_id, path, size_bytes FROM presentation_files WHERE presentation_id = ANY($1::int[]) ORDER BY path`,
            [ids],
          )
        : { rows: [] };
      const byId = new Map();
      for (const f of fr.rows) {
        if (!byId.has(f.presentation_id)) byId.set(f.presentation_id, []);
        byId.get(f.presentation_id).push({ path: f.path, size: f.size_bytes });
      }
      res.json({
        presentations: r.rows.map((row) => shapePresentation(row, byId.get(row.id) || [], req, domain)),
        domain: domain ? { domain: domain.domain, status: domain.status } : null,
      });
    } catch (e) {
      console.error('[presentaciones:list]', e);
      res.status(500).json({ error: 'No se pudieron cargar las presentaciones' });
    }
  });

  router.post('/', async (req, res) => {
    const title = String((req.body && req.body.title) || '').trim().slice(0, 140);
    if (!title) return res.status(400).json({ error: 'Ponle un título a la presentación.' });
    const parsed = parseFiles(req.body && req.body.files);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const client = await pool.connect();
    try {
      const orgId = req.organizationId;
      const slug = await uniquePresentationSlug(pool, orgId, (req.body && req.body.slug) || title, null);
      const folderId = (await resolveFolder(pool, orgId, req.body && req.body.folder_id)) || null;
      await client.query('BEGIN');
      const ins = await client.query(
        `INSERT INTO presentations (organization_id, slug, title, public_id, created_by, folder_id)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, slug, title, public_id, folder_id, created_at, updated_at`,
        [orgId, slug, title, crypto.randomBytes(9).toString('base64url'), req.user.userId || null, folderId],
      );
      await writeFiles(client, ins.rows[0].id, parsed.files);
      await client.query('COMMIT');
      const domain = await orgDomain(pool, orgId);
      res.status(201).json({
        presentation: shapePresentation(
          ins.rows[0],
          parsed.files.map((f) => ({ path: f.path, size: f.data.length })),
          req,
          domain,
        ),
      });
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      console.error('[presentaciones:create]', e);
      res.status(500).json({ error: 'No se pudo guardar la presentación' });
    } finally {
      client.release();
    }
  });

  router.put('/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Presentación no válida' });
    const body = req.body || {};
    let parsed = null;
    if (body.files !== undefined) {
      parsed = parseFiles(body.files);
      if (parsed.error) return res.status(400).json({ error: parsed.error });
    }
    const client = await pool.connect();
    try {
      const orgId = req.organizationId;
      const cur = await pool.query(`SELECT id, slug, title FROM presentations WHERE id = $1 AND organization_id = $2`, [id, orgId]);
      if (!cur.rows.length) return res.status(404).json({ error: 'No existe esa presentación' });
      const title = body.title !== undefined ? String(body.title).trim().slice(0, 140) : cur.rows[0].title;
      if (!title) return res.status(400).json({ error: 'El título no puede quedar vacío.' });
      const slug =
        body.slug !== undefined && slugify(body.slug) !== cur.rows[0].slug
          ? await uniquePresentationSlug(pool, orgId, body.slug, id)
          : cur.rows[0].slug;
      await client.query('BEGIN');
      const up = await client.query(
        `UPDATE presentations SET title = $1, slug = $2, updated_at = now() WHERE id = $3
         RETURNING id, slug, title, public_id, folder_id, created_at, updated_at`,
        [title, slug, id],
      );
      if (parsed) await writeFiles(client, id, parsed.files);
      await client.query('COMMIT');
      const fr = await pool.query(`SELECT path, size_bytes FROM presentation_files WHERE presentation_id = $1 ORDER BY path`, [id]);
      const domain = await orgDomain(pool, orgId);
      res.json({
        presentation: shapePresentation(up.rows[0], fr.rows.map((f) => ({ path: f.path, size: f.size_bytes })), req, domain),
      });
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      console.error('[presentaciones:update]', e);
      res.status(500).json({ error: 'No se pudo actualizar la presentación' });
    } finally {
      client.release();
    }
  });

  router.delete('/:id', async (req, res) => {
    try {
      const r = await pool.query(`DELETE FROM presentations WHERE id = $1 AND organization_id = $2`, [
        Number(req.params.id),
        req.organizationId,
      ]);
      if (!r.rowCount) return res.status(404).json({ error: 'No existe esa presentación' });
      res.json({ ok: true });
    } catch (e) {
      console.error('[presentaciones:delete]', e);
      res.status(500).json({ error: 'No se pudo borrar la presentación' });
    }
  });

  return router;
}

/* ---------- Dominio propio ---------- */

function dnsInstructions(domain, target) {
  const labels = domain.split('.');
  const isApex = labels.length <= 2;
  return {
    is_apex: isApex,
    record: isApex
      ? null
      : { type: 'CNAME', name: labels.slice(0, -2).join('.'), value: target || '(dirección de Kovo en Render)' },
  };
}

async function checkDomain(domain, target) {
  const out = { dns_ok: false, dns_found: [], https_ok: false };
  try {
    const c = await dns.resolveCname(domain);
    out.dns_found = c;
    out.dns_ok = target ? c.some((x) => x.replace(/\.$/, '').toLowerCase() === target.toLowerCase()) : c.length > 0;
  } catch {
    /* sin CNAME todavía */
  }
  try {
    const r = await fetch(`https://${domain}/.well-known/kovo-domain`, { signal: AbortSignal.timeout(8000) });
    if (r.ok) {
      const j = await r.json().catch(() => null);
      out.https_ok = Boolean(j && j.kovo && j.domain === domain);
    }
  } catch {
    /* aún sin certificado o sin apuntar */
  }
  return out;
}

function createDominioRouter({ pool, verifyToken, scopeToOrganization, requireRole, domainCache }) {
  const router = express.Router();
  router.use(verifyToken, scopeToOrganization, founderOnly);

  router.get('/', async (req, res) => {
    try {
      const cfg = renderCfg();
      const d = await orgDomain(pool, req.organizationId);
      res.json({
        domain: d,
        cname_target: cfg.target || null,
        render_managed: Boolean(cfg.key && cfg.serviceId),
        instructions: d ? dnsInstructions(d.domain, cfg.target) : null,
      });
    } catch (e) {
      console.error('[dominio:get]', e);
      res.status(500).json({ error: 'No se pudo leer el dominio' });
    }
  });

  router.post('/', requireRole('owner', 'admin'), async (req, res) => {
    const domain = normalizeDomain(req.body && req.body.domain);
    if (!domain) return res.status(400).json({ error: 'Escribe un dominio válido, por ejemplo presentaciones.raizko.com' });
    if (domain.split('.').length <= 2) {
      return res.status(400).json({
        error: 'Usa un subdominio (por ejemplo presentaciones.' + domain + '): así tu web principal sigue funcionando igual.',
      });
    }
    const cfg = renderCfg();
    try {
      const taken = await pool.query(`SELECT organization_id FROM org_custom_domains WHERE domain = $1`, [domain]);
      if (taken.rows.length && taken.rows[0].organization_id !== req.organizationId) {
        return res.status(409).json({ error: 'Ese dominio ya está conectado a otra empresa.' });
      }
      const prev = await orgDomain(pool, req.organizationId);
      let renderId = null;
      let lastError = null;
      if (cfg.key && cfg.serviceId) {
        const r = await renderApi('POST', `/services/${cfg.serviceId}/custom-domains`, { name: domain });
        if (r.ok) {
          const list = Array.isArray(r.data) ? r.data : [r.data];
          const hit = list.find((x) => x && x.name === domain) || list[0];
          renderId = (hit && hit.id) || null;
        } else if (r.status === 409) {
          renderId = domain; // ya estaba dado de alta en Render
        } else {
          lastError = `Render respondió ${r.status}: ${typeof r.data === 'string' ? r.data : JSON.stringify(r.data)}`.slice(0, 400);
        }
      }
      if (prev && prev.domain !== domain) {
        await pool.query(`DELETE FROM org_custom_domains WHERE id = $1`, [prev.id]);
      }
      await pool.query(
        `INSERT INTO org_custom_domains (organization_id, domain, status, render_domain_id, last_error)
         VALUES ($1, $2, 'pending', $3, $4)
         ON CONFLICT (domain) DO UPDATE SET status = 'pending', render_domain_id = COALESCE(EXCLUDED.render_domain_id, org_custom_domains.render_domain_id), last_error = EXCLUDED.last_error, verified_at = NULL`,
        [req.organizationId, domain, renderId, lastError],
      );
      domainCache.invalidate();
      const d = await orgDomain(pool, req.organizationId);
      res.json({ domain: d, cname_target: cfg.target || null, render_managed: Boolean(cfg.key && cfg.serviceId), instructions: dnsInstructions(domain, cfg.target) });
    } catch (e) {
      console.error('[dominio:save]', e);
      res.status(500).json({ error: 'No se pudo guardar el dominio' });
    }
  });

  router.post('/verificar', async (req, res) => {
    const cfg = renderCfg();
    try {
      const d = await orgDomain(pool, req.organizationId);
      if (!d) return res.status(404).json({ error: 'Primero guarda tu dominio.' });
      if (cfg.key && cfg.serviceId) {
        await renderApi('POST', `/services/${cfg.serviceId}/custom-domains/${encodeURIComponent(d.render_domain_id || d.domain)}/verify`).catch(() => undefined);
      }
      const check = await checkDomain(d.domain, cfg.target);
      const status = check.https_ok ? 'active' : check.dns_ok ? 'dns_ok' : 'pending';
      await pool.query(
        `UPDATE org_custom_domains SET status = $1::varchar, verified_at = CASE WHEN $2::boolean THEN now() ELSE verified_at END WHERE id = $3`,
        [status, status === 'active', d.id],
      );
      domainCache.invalidate();
      res.json({ status, check, domain: await orgDomain(pool, req.organizationId) });
    } catch (e) {
      console.error('[dominio:verify]', e);
      res.status(500).json({ error: 'No se pudo comprobar el dominio' });
    }
  });

  router.delete('/', requireRole('owner', 'admin'), async (req, res) => {
    const cfg = renderCfg();
    try {
      const d = await orgDomain(pool, req.organizationId);
      if (!d) return res.json({ ok: true });
      if (cfg.key && cfg.serviceId) {
        await renderApi('DELETE', `/services/${cfg.serviceId}/custom-domains/${encodeURIComponent(d.render_domain_id || d.domain)}`).catch(() => undefined);
      }
      await pool.query(`DELETE FROM org_custom_domains WHERE id = $1`, [d.id]);
      domainCache.invalidate();
      res.json({ ok: true });
    } catch (e) {
      console.error('[dominio:delete]', e);
      res.status(500).json({ error: 'No se pudo quitar el dominio' });
    }
  });

  return router;
}

module.exports = {
  createDomainCache,
  createPresentationHostMiddleware,
  createPresentacionesRouter,
  createDominioRouter,
  founderOnly,
  publicBase,
  orgDomain,
};
