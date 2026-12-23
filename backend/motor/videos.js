'use strict';

/** El video de un estado de WhatsApp: uno por pieza, siempre acotado a la empresa. */
const MAX_BYTES = 16 * 1024 * 1024;

/** MP4 y MOV llevan «ftyp» en los primeros bytes; no se confía en el tipo que diga quien lo manda. */
const tipoDe = (buf) => (Buffer.isBuffer(buf) && buf.length > 12 && buf.toString('ascii', 4, 8) === 'ftyp' ? (buf.toString('ascii', 8, 10) === 'qt' ? 'video/quicktime' : 'video/mp4') : null);

/** false si la pieza no es de esa empresa. */
async function guardar(pool, orgId, pieceId, buf) {
  const q = await pool.query(
    `INSERT INTO mk_piece_videos (piece_id, organization_id, mime, data)
     SELECT id, organization_id, $3, $4 FROM mk_pieces WHERE id=$1 AND organization_id=$2
     ON CONFLICT (piece_id) DO UPDATE SET mime=EXCLUDED.mime, data=EXCLUDED.data, created_at=now()
     RETURNING piece_id`,
    [pieceId, orgId, tipoDe(buf), buf],
  );
  return q.rows.length > 0;
}

async function archivo(pool, orgId, pieceId) {
  const q = await pool.query('SELECT mime, data FROM mk_piece_videos WHERE piece_id=$1 AND organization_id=$2', [pieceId, orgId]);
  return q.rows[0] || null;
}

module.exports = { guardar, archivo, tipoDe, MAX_BYTES };
