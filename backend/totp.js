/**
 * Verificación en dos pasos con app de autenticación (Google Authenticator, Microsoft
 * Authenticator, Authy, 1Password…): códigos TOTP de 6 dígitos cada 30 s (RFC 6238).
 * El secreto se guarda cifrado (AES-256-GCM) y los códigos de respaldo, como hash.
 */
const crypto = require('crypto');

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SECONDS = 30;
const DIGITS = 6;

function base32Encode(buf) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(str) {
  const clean = String(str || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of clean) {
    value = (value << 5) | BASE32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** Secreto nuevo de 160 bits en base32 (lo que se escanea con el QR). */
function generateSecret() {
  return base32Encode(crypto.randomBytes(20));
}

function hotp(secretBuf, counter) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', secretBuf).update(msg).digest();
  const off = h[h.length - 1] & 15;
  const bin = ((h[off] & 127) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(bin % 10 ** DIGITS).padStart(DIGITS, '0');
}

/**
 * Comprueba un código de 6 dígitos admitiendo ±1 paso (relojes desfasados ~30 s).
 * Devuelve el paso usado (para no aceptar el mismo código dos veces) o null.
 */
function verifyTotp(secretBase32, code, nowMs = Date.now()) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const key = base32Decode(secretBase32);
  if (!key.length) return null;
  const step = Math.floor(nowMs / 1000 / STEP_SECONDS);
  for (const d of [0, -1, 1]) {
    const candidate = hotp(key, step + d);
    if (crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(c))) return step + d;
  }
  return null;
}

function otpauthUrl(secretBase32, accountEmail, issuer = 'Kovo') {
  const label = encodeURIComponent(`${issuer}:${accountEmail}`);
  const params = new URLSearchParams({
    secret: secretBase32,
    issuer,
    algorithm: 'SHA1',
    digits: String(DIGITS),
    period: String(STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

function encryptionKey(baseSecret) {
  const raw = process.env.TOTP_ENCRYPTION_KEY || baseSecret;
  return crypto.createHash('sha256').update(`kovo-totp:${raw}`).digest();
}

/** Cifra el secreto antes de guardarlo: iv.tag.datos en base64. */
function encryptSecret(secretBase32, baseSecret) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(baseSecret), iv);
  const enc = Buffer.concat([cipher.update(secretBase32, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}

function decryptSecret(stored, baseSecret) {
  const [iv, tag, enc] = String(stored || '').split('.').map((s) => Buffer.from(s, 'base64'));
  if (!iv || !tag || !enc) return null;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(baseSecret), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** 8 códigos de respaldo de un solo uso, formato «abcd-efgh». */
function generateRecoveryCodes(count = 8) {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const codes = [];
  for (let i = 0; i < count; i++) {
    let s = '';
    const bytes = crypto.randomBytes(8);
    for (const b of bytes) s += alphabet[b % alphabet.length];
    codes.push(`${s.slice(0, 4)}-${s.slice(4)}`);
  }
  return codes;
}

function normalizeRecoveryCode(code) {
  return String(code || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function hashRecoveryCode(code) {
  return crypto.createHash('sha256').update(`kovo-recovery:${normalizeRecoveryCode(code)}`).digest('hex');
}

module.exports = {
  generateSecret,
  verifyTotp,
  otpauthUrl,
  encryptSecret,
  decryptSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
  normalizeRecoveryCode,
  hotp,
  base32Decode,
};
