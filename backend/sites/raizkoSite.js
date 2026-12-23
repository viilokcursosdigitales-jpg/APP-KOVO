'use strict';

/**
 * Web pública de Raizko: la portada de raizko.com. Lo que venga con ruta (raizko.com/<presentación>/) sigue hacia
 * Presentaciones. El resto de Kovo no se entera.
 */
const path = require('path');

const file = (name) => path.join(__dirname, 'raizko', `${name}.html`);
const PAGES = { '/': file('index'), '/autocontrol': file('autocontrol'), '/terminos': file('terminos'), '/reembolsos': file('reembolsos'), '/privacidad': file('privacidad') };
for (const name of ['favicon.ico', 'favicon.png', 'apple-touch-icon.png', 'robots.txt', 'sitemap.xml', 'og-portada.png', 'og-autocontrol.png']) PAGES[`/${name}`] = path.join(__dirname, 'raizko', name);

function raizkoSite(req, res, next) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0].trim().toLowerCase().replace(/:\d+$/, '');
  if (host !== 'raizko.com' && host !== 'www.raizko.com') return next();
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).end();
  if (host === 'www.raizko.com') return res.redirect(301, `https://raizko.com${req.originalUrl}`);
  const page = PAGES[req.path.replace(/(.)\/+$/, '$1')];
  if (page) {
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.sendFile(page);
  }
  if (req.path === '/.well-known/kovo-domain' || /^\/[a-z0-9-]+(\/.*)?$/.test(req.path)) return next();
  return res.redirect(302, 'https://raizko.com/');
}

module.exports = { raizkoSite };
