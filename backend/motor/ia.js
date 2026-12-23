'use strict';

/**
 * Llave de la API de Anthropic de cada empresa (la pone la persona que instala KOVO para el cliente)
 * y su tope de gasto mensual. La llave se guarda cifrada (AES-256-GCM, atada a la empresa) y nunca
 * vuelve a salir hacia la pantalla: solo se ven sus últimos 4 caracteres.
 * Si el servidor no tiene clave de cifrado, no se guarda nada: aquí no hay modo «sin cifrar».
 */

const crypto = require('crypto');
const { MotorError } = require('./datos');

const API = 'https://api.anthropic.com/v1/models?limit=1';
const FORMATO = /^sk-ant-[A-Za-z0-9_-]{20,300}$/;
const TOPE_INICIAL = 30;
const TOPE_MAX = 10000;

function claveDeCifrado() {
  const raw = String(process.env.AI_KEY_ENCRYPTION_KEY || process.env.SHOPIFY_TOKEN_ENCRYPTION_KEY || '').trim();
  if (!raw) return null;
  // Una clave distinta para cada uso, aunque se comparta el secreto del servidor.
  return crypto.createHmac('sha256', raw).update('kovo-ia-llave-v1').digest();
}

function cifrar(llave, orgId) {
  const key = claveDeCifrado();
  if (!key) throw new MotorError('El servidor no tiene configurada la clave de cifrado, así que no puede guardar llaves con seguridad.');
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(`org:${orgId}`));
  const enc = Buffer.concat([c.update(llave, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), enc.toString('base64')].join(':');
}

function descifrar(guardado, orgId) {
  const key = claveDeCifrado();
  const [v, iv, tag, enc] = String(guardado || '').split(':');
  if (!key || v !== 'v1' || !iv || !tag || !enc) throw new MotorError('No se pudo leer la llave guardada. Vuelve a pegarla.');
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
    d.setAAD(Buffer.from(`org:${orgId}`));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(enc, 'base64')), d.final()]).toString('utf8');
  } catch {
    throw new MotorError('No se pudo leer la llave guardada. Vuelve a pegarla.');
  }
}

function createIa({ pool, fetchImpl = globalThis.fetch }) {
  /** 'ok' | 'rechazada' | 'sin_respuesta'. Una llamada gratis a Anthropic; la llave no se escribe en ningún mensaje. */
  async function comprobar(llave) {
    try {
      const r = await fetchImpl(API, { headers: { 'x-api-key': llave, 'anthropic-version': '2023-06-01' }, signal: AbortSignal.timeout(10_000) });
      if (r.status === 200) return 'ok';
      if (r.status === 401 || r.status === 403) return 'rechazada';
      return 'sin_respuesta';
    } catch {
      return 'sin_respuesta';
    }
  }

  async function leer(orgId) {
    const [k, g] = await Promise.all([
      pool.query('SELECT last4, verified_at, status, cap_usd, key_enc IS NOT NULL AS conectada FROM mk_ai_keys WHERE organization_id=$1', [orgId]),
      pool.query("SELECT COALESCE(SUM(cost_usd),0) AS gasto FROM mk_ai_usage WHERE organization_id=$1 AND created_at >= date_trunc('month', now())", [orgId]),
    ]);
    const f = k.rows[0] || {};
    return {
      conectada: Boolean(f.conectada),
      ultimos4: f.last4 || null,
      probada_en: f.verified_at || null,
      estado: f.status || 'ok',
      tope_usd: f.cap_usd == null ? TOPE_INICIAL : Number(f.cap_usd),
      gasto_mes_usd: Number(g.rows[0].gasto),
      cifrado_listo: Boolean(claveDeCifrado()),
    };
  }

  return {
    leer,

    async guardarLlave(orgId, llave) {
      const k = String(llave == null ? '' : llave).trim();
      if (/^sk-ant-admin/i.test(k)) throw new MotorError('Esa es una llave de administración. Crea una llave normal, en «API keys» de la consola de Anthropic.');
      if (!FORMATO.test(k)) throw new MotorError('Esa no parece una llave de Anthropic. Empieza con «sk-ant-».');
      const enc = cifrar(k, orgId); // falla antes de llamar a nadie si no hay clave de cifrado
      const r = await comprobar(k);
      if (r === 'rechazada') throw new MotorError('Anthropic rechazó esa llave. Revisa que esté completa y que no la hayan borrado.');
      if (r !== 'ok') throw new MotorError('No pude comprobar la llave ahora mismo. Intenta otra vez en un minuto.');
      await pool.query(
        `INSERT INTO mk_ai_keys (organization_id, key_enc, last4, verified_at, status) VALUES ($1,$2,$3, now(), 'ok')
         ON CONFLICT (organization_id) DO UPDATE SET key_enc=EXCLUDED.key_enc, last4=EXCLUDED.last4, verified_at=now(), status='ok', updated_at=now()`,
        [orgId, enc, k.slice(-4)],
      );
      return leer(orgId);
    },

    async probar(orgId) {
      const q = await pool.query('SELECT key_enc FROM mk_ai_keys WHERE organization_id=$1 AND key_enc IS NOT NULL', [orgId]);
      if (!q.rows[0]) throw new MotorError('Todavía no hay una llave guardada.');
      const r = await comprobar(descifrar(q.rows[0].key_enc, orgId));
      if (r === 'sin_respuesta') throw new MotorError('No pude comprobar la llave ahora mismo. Intenta otra vez en un minuto.');
      await pool.query(
        `UPDATE mk_ai_keys SET status=$2, verified_at = CASE WHEN $2='ok' THEN now() ELSE verified_at END, updated_at=now() WHERE organization_id=$1`,
        [orgId, r === 'ok' ? 'ok' : 'rechazada'],
      );
      return leer(orgId);
    },

    async quitarLlave(orgId) {
      await pool.query("UPDATE mk_ai_keys SET key_enc=NULL, last4=NULL, verified_at=NULL, status='ok', updated_at=now() WHERE organization_id=$1", [orgId]);
      return leer(orgId);
    },

    async ponerTope(orgId, usd) {
      const n = typeof usd === 'string' ? Number(usd.replace(',', '.')) : usd;
      if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0 || n > TOPE_MAX) throw new MotorError(`El tope tiene que ser un número entre 1 y ${TOPE_MAX} USD.`);
      await pool.query(
        `INSERT INTO mk_ai_keys (organization_id, cap_usd) VALUES ($1,$2)
         ON CONFLICT (organization_id) DO UPDATE SET cap_usd=EXCLUDED.cap_usd, updated_at=now()`,
        [orgId, Math.round(n * 100) / 100],
      );
      return leer(orgId);
    },

    /** Solo para el servidor (cuando KOVO llame a Claude por su cuenta). Nunca se expone por una ruta. */
    async obtenerLlave(orgId) {
      const q = await pool.query('SELECT key_enc FROM mk_ai_keys WHERE organization_id=$1 AND key_enc IS NOT NULL', [orgId]);
      return q.rows[0] ? descifrar(q.rows[0].key_enc, orgId) : null;
    },
  };
}

module.exports = { createIa, cifrar, descifrar, claveDeCifrado };
