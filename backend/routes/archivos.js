'use strict';

/**
 * Archivos: carpetas (y subcarpetas) para guardar los documentos de la empresa.
 * Las páginas HTML siguen siendo «presentaciones» con enlace público; el resto (PDF, Word, Excel,
 * imágenes…) es privado: solo se descarga con la sesión abierta.
 *
 *   GET    /api/archivos                  → carpetas y archivos (sin su contenido)
 *   POST   /api/archivos                  → sube { name, folder_id, data_base64 }
 *   GET    /api/archivos/:id/contenido    → el archivo
 *   DELETE /api/archivos/:id              → borra un archivo
 *   POST   /api/archivos/mover            → { tipo: 'archivo' | 'presentacion' | 'carpeta', id, folder_id }
 *   POST   /api/archivos/carpetas         → crea { name, parent_id }
 *   PUT    /api/archivos/carpetas/:id     → renombra { name }
 *   DELETE /api/archivos/carpetas/:id     → borra una carpeta vacía
 */

const crypto = require('crypto');
const express = require('express');
const path = require('path');

const MAX_FILE_BYTES = 4 * 1024 * 1024;

const FILE_MIME = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  csv: 'text/csv; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

const toId = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};
const cleanName = (v, max) =>
  String(v || '')
    .replace(/[\u0000-\u001f\\/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

/** Carpeta de destino válida para la empresa: null = sin carpeta; undefined = no existe. */
async function resolveFolder(pool, orgId, value) {
  if (value === null || value === undefined || value === '') return null;
  const id = toId(value);
  if (!id) return undefined;
  const r = await pool.query(`SELECT id FROM file_folders WHERE id = $1 AND organization_id = $2`, [id, orgId]);
  return r.rows.length ? id : undefined;
}

const FILE_COLUMNS = 'id, folder_id, name, mime, size_bytes, updated_at';

function createArchivosRouter({ pool, verifyToken, scopeToOrganization, guard }) {
  const router = express.Router();
  router.use(verifyToken, scopeToOrganization, guard);

  const handle = (name, message, fn) => async (req, res) => {
    try {
      await fn(req, res, req.organizationId);
    } catch (e) {
      console.error(`[archivos:${name}]`, e.message);
      res.status(500).json({ error: message });
    }
  };

  /** Dirección pública de los PDF compartidos: el dominio propio si está activo; si no, el de KOVO. */
  const shareBase = async (req, orgId) => {
    // Se carga aquí porque presentaciones.js también importa este archivo.
    const { publicBase, orgDomain } = require('./presentaciones');
    const domain = await orgDomain(pool, orgId).catch(() => null);
    return domain && domain.status === 'active' ? `https://${domain.domain}` : publicBase(req);
  };

  router.get('/', handle('list', 'No se pudieron cargar los archivos', async (req, res, orgId) => {
    const folders = await pool.query(
      `SELECT id, parent_id, name FROM file_folders WHERE organization_id = $1 ORDER BY lower(name), id`,
      [orgId],
    );
    const files = await pool.query(
      `SELECT ${FILE_COLUMNS}, share_token FROM org_files WHERE organization_id = $1 ORDER BY lower(name), id`,
      [orgId],
    );
    const base = files.rows.some((f) => f.share_token) ? await shareBase(req, orgId) : '';
    res.json({
      folders: folders.rows,
      files: files.rows.map(({ share_token: token, ...f }) => ({ ...f, share_url: token ? `${base}/pdf/${token}` : null })),
    });
  }));

  router.post('/', handle('upload', 'No se pudo subir el archivo', async (req, res, orgId) => {
    const name = cleanName(req.body && req.body.name, 180);
    const mime = FILE_MIME[path.extname(name).slice(1).toLowerCase()];
    if (!name || !mime) return res.status(400).json({ error: 'Tipo de archivo no permitido. Usa PDF, Word, Excel, PowerPoint, CSV, texto o imagen.' });
    const data = Buffer.from(String((req.body && req.body.data_base64) || ''), 'base64');
    if (!data.length) return res.status(400).json({ error: `El archivo ${name} está vacío.` });
    if (data.length > MAX_FILE_BYTES) return res.status(400).json({ error: `${name} pesa más de 4 MB.` });
    const folderId = await resolveFolder(pool, orgId, req.body && req.body.folder_id);
    if (folderId === undefined) return res.status(404).json({ error: 'Esa carpeta ya no existe.' });
    const r = await pool.query(
      `INSERT INTO org_files (organization_id, folder_id, name, mime, size_bytes, data, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${FILE_COLUMNS}`,
      [orgId, folderId, name, mime, data.length, data, req.user.userId || null],
    );
    res.status(201).json({ file: r.rows[0] });
  }));

  router.get('/:id/contenido', handle('content', 'No se pudo abrir el archivo', async (req, res, orgId) => {
    const r = await pool.query(`SELECT name, mime, data FROM org_files WHERE id = $1 AND organization_id = $2`, [toId(req.params.id), orgId]);
    if (!r.rows.length) return res.status(404).json({ error: 'No existe ese archivo' });
    const f = r.rows[0];
    res.setHeader('Content-Type', f.mime);
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(f.data);
  }));

  router.post('/:id/compartir', handle('share', 'No se pudo crear el link', async (req, res, orgId) => {
    // Si ya estaba compartido se conserva el mismo código.
    const r = await pool.query(
      `UPDATE org_files SET share_token = COALESCE(share_token, $3)
        WHERE id = $1 AND organization_id = $2 AND mime = 'application/pdf' RETURNING share_token`,
      [toId(req.params.id), orgId, crypto.randomBytes(24).toString('base64url')],
    );
    if (!r.rows.length) return res.status(404).json({ error: 'Solo se puede compartir un PDF que exista.' });
    res.json({ url: `${await shareBase(req, orgId)}/pdf/${r.rows[0].share_token}` });
  }));

  router.delete('/:id/compartir', handle('unshare', 'No se pudo dejar de compartir', async (req, res, orgId) => {
    const r = await pool.query(`UPDATE org_files SET share_token = NULL WHERE id = $1 AND organization_id = $2`, [toId(req.params.id), orgId]);
    if (!r.rowCount) return res.status(404).json({ error: 'No existe ese archivo' });
    res.json({ ok: true });
  }));

  router.delete('/:id', handle('delete', 'No se pudo borrar el archivo', async (req, res, orgId) => {
    const r = await pool.query(`DELETE FROM org_files WHERE id = $1 AND organization_id = $2`, [toId(req.params.id), orgId]);
    if (!r.rowCount) return res.status(404).json({ error: 'No existe ese archivo' });
    res.json({ ok: true });
  }));

  router.post('/mover', handle('move', 'No se pudo mover', async (req, res, orgId) => {
    if (req.body && req.body.tipo === 'carpeta') {
      const id = toId(req.body.id);
      if (!id) return res.status(400).json({ error: 'Elemento no válido' });
      const cur = await pool.query(`SELECT id, name FROM file_folders WHERE id = $1 AND organization_id = $2`, [id, orgId]);
      if (!cur.rows.length) return res.status(404).json({ error: 'Esa carpeta ya no existe.' });
      const parentId = await resolveFolder(pool, orgId, req.body.folder_id);
      if (parentId === undefined) return res.status(404).json({ error: 'Esa carpeta ya no existe.' });
      if (parentId !== null) {
        // No se puede meter una carpeta dentro de sí misma ni de una de sus subcarpetas.
        const loop = await pool.query(
          `WITH RECURSIVE sub AS (
             SELECT id FROM file_folders WHERE id = $1 AND organization_id = $2
             UNION ALL
             SELECT f.id FROM file_folders f JOIN sub s ON f.parent_id = s.id WHERE f.organization_id = $2
           ) SELECT 1 FROM sub WHERE id = $3`,
          [id, orgId, parentId],
        );
        if (loop.rows.length) return res.status(400).json({ error: 'No puedes meter una carpeta dentro de sí misma.' });
      }
      if (await nameTaken(orgId, parentId, cur.rows[0].name, id)) return res.status(409).json({ error: 'Ya hay una carpeta con ese nombre en ese lugar.' });
      await pool.query(`UPDATE file_folders SET parent_id = $1 WHERE id = $2 AND organization_id = $3`, [parentId, id, orgId]);
      return res.json({ ok: true });
    }
    const table = { archivo: 'org_files', presentacion: 'presentations' }[req.body && req.body.tipo];
    const id = toId(req.body && req.body.id);
    if (!table || !id) return res.status(400).json({ error: 'Elemento no válido' });
    const folderId = await resolveFolder(pool, orgId, req.body.folder_id);
    if (folderId === undefined) return res.status(404).json({ error: 'Esa carpeta ya no existe.' });
    const r = await pool.query(`UPDATE ${table} SET folder_id = $1 WHERE id = $2 AND organization_id = $3`, [folderId, id, orgId]);
    if (!r.rowCount) return res.status(404).json({ error: 'Ese archivo ya no existe.' });
    res.json({ ok: true });
  }));

  const nameTaken = async (orgId, parentId, name, exceptId) => {
    const r = await pool.query(
      `SELECT 1 FROM file_folders WHERE organization_id = $1 AND parent_id IS NOT DISTINCT FROM $2::int
        AND lower(name) = lower($3) AND id IS DISTINCT FROM $4::int`,
      [orgId, parentId, name, exceptId],
    );
    return r.rows.length > 0;
  };

  router.post('/carpetas', handle('folder-create', 'No se pudo crear la carpeta', async (req, res, orgId) => {
    const name = cleanName(req.body && req.body.name, 100);
    if (!name) return res.status(400).json({ error: 'Ponle un nombre a la carpeta.' });
    const parentId = await resolveFolder(pool, orgId, req.body.parent_id);
    if (parentId === undefined) return res.status(404).json({ error: 'Esa carpeta ya no existe.' });
    if (await nameTaken(orgId, parentId, name, null)) return res.status(409).json({ error: 'Ya hay una carpeta con ese nombre aquí.' });
    const r = await pool.query(
      `INSERT INTO file_folders (organization_id, parent_id, name) VALUES ($1, $2, $3) RETURNING id, parent_id, name`,
      [orgId, parentId, name],
    );
    res.status(201).json({ folder: r.rows[0] });
  }));

  router.put('/carpetas/:id', handle('folder-rename', 'No se pudo cambiar el nombre', async (req, res, orgId) => {
    const name = cleanName(req.body && req.body.name, 100);
    if (!name) return res.status(400).json({ error: 'El nombre no puede quedar vacío.' });
    const cur = await pool.query(`SELECT id, parent_id FROM file_folders WHERE id = $1 AND organization_id = $2`, [toId(req.params.id), orgId]);
    if (!cur.rows.length) return res.status(404).json({ error: 'Esa carpeta ya no existe.' });
    if (await nameTaken(orgId, cur.rows[0].parent_id, name, cur.rows[0].id)) return res.status(409).json({ error: 'Ya hay una carpeta con ese nombre aquí.' });
    await pool.query(`UPDATE file_folders SET name = $1 WHERE id = $2`, [name, cur.rows[0].id]);
    res.json({ ok: true });
  }));

  router.delete('/carpetas/:id', handle('folder-delete', 'No se pudo borrar la carpeta', async (req, res, orgId) => {
    const id = toId(req.params.id);
    const r = await pool.query(
      `DELETE FROM file_folders f WHERE f.id = $1 AND f.organization_id = $2
        AND NOT EXISTS (SELECT 1 FROM file_folders c WHERE c.parent_id = f.id)
        AND NOT EXISTS (SELECT 1 FROM org_files a WHERE a.folder_id = f.id)
        AND NOT EXISTS (SELECT 1 FROM presentations p WHERE p.folder_id = f.id)`,
      [id, orgId],
    );
    if (!r.rowCount) return res.status(409).json({ error: 'Solo se pueden borrar carpetas vacías. Mueve o borra antes lo que tiene dentro.' });
    res.json({ ok: true });
  }));

  return router;
}

module.exports = { createArchivosRouter, resolveFolder, FILE_MIME };
