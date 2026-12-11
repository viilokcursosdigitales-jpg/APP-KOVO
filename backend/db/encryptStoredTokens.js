'use strict';

/**
 * Cifra las claves que quedaron guardadas en texto plano (conexiones antiguas de Shopify y de Meta).
 *
 * Solo corre en el servidor publicado: la clave de cifrado de un equipo local puede ser distinta
 * y dejaría esas conexiones ilegibles en producción.
 */

const { encryptShopifyToken, decryptShopifyToken } = require('../shopifyTokenCrypto');
const { encryptToken, decryptToken } = require('../metaTokenService');

/** iv:etiqueta:contenido, los tres en base64. */
const ENCRYPTED_SQL = '^[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$';

const TARGETS = [
  { table: 'shopify_connections', encrypt: encryptShopifyToken, decrypt: decryptShopifyToken },
  { table: 'meta_connections', encrypt: encryptToken, decrypt: decryptToken },
];

/** Devuelve el valor cifrado solo si al descifrarlo se recupera exactamente el original. */
function encryptChecked(plain, { encrypt, decrypt }) {
  const value = String(plain || '').trim();
  if (!value) return null;
  let sealed;
  try {
    sealed = encrypt(value);
  } catch {
    return null; // sin clave de cifrado configurada
  }
  if (!sealed || sealed === value || decrypt(sealed) !== value) return null;
  return sealed;
}

function runsHere(env = process.env) {
  const cronsOff = ['1', 'true', 'yes', 'on'].includes(String(env.DISABLE_CRONS || '').trim().toLowerCase());
  return Boolean(env.RENDER) && !cronsOff;
}

async function encryptStoredTokens(pool, env = process.env) {
  if (!runsHere(env)) return null;
  const done = {};
  for (const target of TARGETS) {
    const { rows } = await pool.query(
      `SELECT id, access_token FROM ${target.table} WHERE access_token <> '' AND access_token !~ $1`,
      [ENCRYPTED_SQL],
    );
    let count = 0;
    for (const row of rows) {
      const sealed = encryptChecked(row.access_token, target);
      if (!sealed) continue;
      const r = await pool.query(`UPDATE ${target.table} SET access_token = $1 WHERE id = $2 AND access_token = $3`, [
        sealed,
        row.id,
        row.access_token,
      ]);
      count += r.rowCount;
    }
    if (rows.length) console.log(`[cifrado] ${target.table}: ${count} de ${rows.length} claves cifradas`);
    done[target.table] = count;
  }
  return done;
}

module.exports = { encryptStoredTokens, encryptChecked, runsHere, ENCRYPTED_SQL };
