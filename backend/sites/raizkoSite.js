'use strict';

/** Web pública de Raizko: se sirve solo cuando la petición llega por raizko.com. El resto de Kovo no se entera. */
const path = require('path');

const PAGE = path.join(__dirname, 'raizko', 'index.html');

function raizkoSite(req, res, next) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0].trim().toLowerCase().replace(/:\d+$/, '');
  if (host !== 'raizko.com' && host !== 'www.raizko.com') return next();
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).end();
  if (host === 'www.raizko.com' || req.path !== '/') return res.redirect(302, 'https://raizko.com/');
  res.setHeader('Cache-Control', 'public, max-age=300');
  return res.sendFile(PAGE);
}

module.exports = { raizkoSite };
