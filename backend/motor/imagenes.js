'use strict';

/**
 * Imágenes de una pieza de Producción creativa, por versiones, con su aprobación.
 * Todo va acotado a una empresa (orgId). Lo usan routes/marketing.js y el conector de Claude.
 */

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_VERSIONES = 30;

class ImagenError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** El tipo se decide por los primeros bytes del archivo, no por lo que diga quien lo manda. */
function tipoDe(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

const MAX_POSICIONES = 6;
const posicion = (v) => Math.min(MAX_POSICIONES, Math.max(1, Math.trunc(Number(v)) || 1));

async function guardar(pool, orgId, pieceId, buf, slot = 1) {
  const mime = tipoDe(buf);
  if (!mime) throw new ImagenError('El archivo tiene que ser una imagen PNG, JPG o WebP');
  if (buf.length > MAX_BYTES) throw new ImagenError('La imagen pesa más de 4 MB. Súbela más liviana', 413);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // La fila de la pieza se bloquea para que dos subidas a la vez no tomen el mismo número de versión.
    const p = await client.query('SELECT 1 FROM mk_pieces WHERE id=$1 AND organization_id=$2 FOR UPDATE', [pieceId, orgId]);
    if (!p.rowCount) throw new ImagenError('Esa pieza ya no existe', 404);
    const n = await client.query('SELECT COUNT(*)::int AS n, COALESCE(MAX(version), 0)::int AS v FROM mk_piece_images WHERE piece_id=$1', [pieceId]);
    if (n.rows[0].n >= MAX_VERSIONES) throw new ImagenError(`Esta pieza ya tiene ${MAX_VERSIONES} imágenes`);
    const q = await client.query(
      `INSERT INTO mk_piece_images (organization_id, piece_id, version, mime, data, slot) VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, piece_id, slot, version, status, comment, created_at`,
      [orgId, pieceId, n.rows[0].v + 1, mime, buf, posicion(slot)],
    );
    await client.query('COMMIT');
    return q.rows[0];
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/** Todas las versiones de la empresa sin los bytes, de la más nueva a la más vieja. */
async function listar(pool, orgId, pieceIds = null) {
  const q = await pool.query(
    `SELECT id, piece_id, slot, version, status, comment, created_at FROM mk_piece_images
      WHERE organization_id=$1 AND ($2::int[] IS NULL OR piece_id = ANY($2::int[]))
      ORDER BY piece_id, version DESC`,
    [orgId, pieceIds],
  );
  return q.rows;
}

async function archivo(pool, orgId, id) {
  const q = await pool.query('SELECT mime, data FROM mk_piece_images WHERE id=$1 AND organization_id=$2', [id, orgId]);
  return q.rows[0] || null;
}

/** Aprobar pasa la pieza a Revisión (si venía antes); pedir cambios guarda el comentario. */
async function revisar(pool, orgId, id, aprobar, comentario) {
  const comment = String(comentario == null ? '' : comentario).trim().slice(0, 2000);
  if (!aprobar && !comment) throw new ImagenError('Escribe qué le cambiarías');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const q = await client.query(
      `UPDATE mk_piece_images SET status=$3, comment=$4 WHERE id=$1 AND organization_id=$2
       RETURNING id, piece_id, version, status, comment, created_at`,
      [id, orgId, aprobar ? 'aprobada' : 'cambios', aprobar ? '' : comment],
    );
    const img = q.rows[0];
    if (!img) throw new ImagenError('Esa imagen ya no existe', 404);
    let stage = null;
    if (aprobar) {
      // Solo una versión queda aprobada a la vez.
      await client.query(`UPDATE mk_piece_images SET status='pendiente' WHERE piece_id=$1 AND id<>$2 AND status='aprobada'`, [img.piece_id, id]);
      const p = await client.query(
        `UPDATE mk_pieces SET stage='revision' WHERE id=$1 AND organization_id=$2 AND stage IN ('idea','guion','edicion') RETURNING stage`,
        [img.piece_id, orgId],
      );
      stage = p.rows[0] ? p.rows[0].stage : null;
    }
    await client.query('COMMIT');
    return { image: img, stage };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

module.exports = { posicion, guardar, listar, archivo, revisar, tipoDe, ImagenError, MAX_BYTES };
