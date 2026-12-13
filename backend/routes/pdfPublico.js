'use strict';

/**
 * Link público de un PDF de Archivos: /pdf/<código>. Sirve en kovo.services y en el dominio propio.
 * Solo responde si el dueño lo compartió (share_token) y la empresa sigue activa.
 */

const NOT_FOUND = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Documento no disponible</title><body style="font-family:system-ui,sans-serif;text-align:center;padding:60px 20px;color:#111827">
<h1 style="font-size:20px">Documento no disponible</h1><p style="color:#6b7280">Puede que el enlace haya cambiado o que ya no se comparta.</p></body></html>`;

function createSharedPdfMiddleware({ pool }) {
  return async (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const match = /^\/pdf\/([A-Za-z0-9_-]{32})\/?$/.exec(req.path || '');
    if (!match) return next();
    res.setHeader('X-Robots-Tag', 'noindex');
    res.setHeader('Cache-Control', 'no-store'); // al dejar de compartir, el link deja de abrir
    try {
      const r = await pool.query(
        `SELECT f.name, f.data FROM org_files f JOIN organizations o ON o.id = f.organization_id
          WHERE f.share_token = $1 AND f.mime = 'application/pdf' AND o.deleted_at IS NULL`,
        [match[1]],
      );
      if (!r.rows.length) return res.status(404).type('html').send(NOT_FOUND);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(r.rows[0].name)}`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.send(r.rows[0].data);
    } catch (e) {
      console.error('[pdf-publico]', e.message);
      return res.status(500).type('text/plain').send('No se pudo abrir el documento');
    }
  };
}

module.exports = { createSharedPdfMiddleware };
