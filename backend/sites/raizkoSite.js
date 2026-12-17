'use strict';

/**
 * Web pública de Raizko: la portada de raizko.com. Lo que venga con ruta (raizko.com/<presentación>/) sigue hacia
 * Presentaciones. El resto de Kovo no se entera.
 */
const path = require('path');

const PAGE = path.join(__dirname, 'raizko', 'index.html');

function raizkoSite(req, res, next) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0].trim().toLowerCase().replace(/:\d+$/, '');
  if (host !== 'raizko.com' && host !== 'www.raizko.com') return next();
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).end();
  if (host === 'www.raizko.com') return res.redirect(302, `https://raizko.com${req.originalUrl}`);
  if (req.path === '/.well-known/kovo-domain' || /^\/[a-z0-9-]+(\/.*)?$/.test(req.path)) return next();
  if (req.path !== '/') return res.redirect(302, 'https://raizko.com/');
  res.setHeader('Cache-Control', 'public, max-age=300');
  return res.sendFile(PAGE);
}

module.exports = { raizkoSite };
