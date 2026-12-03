/**
 * Zona horaria de cada usuario (IANA, p. ej. «America/Bogota»).
 * Por defecto es automática: el navegador envía la del dispositivo al entrar.
 * El usuario puede fijar otra a mano en Cuenta.
 */

/** Zona por país de la empresa, para usuarios que aún no tienen una guardada. */
const COUNTRY_DEFAULT_TIMEZONE = {
  CO: 'America/Bogota',
  MX: 'America/Mexico_City',
  PA: 'America/Panama',
  EC: 'America/Guayaquil',
  PE: 'America/Lima',
  CL: 'America/Santiago',
  PY: 'America/Asuncion',
  VE: 'America/Caracas',
  AR: 'America/Argentina/Buenos_Aires',
  GT: 'America/Guatemala',
  CR: 'America/Costa_Rica',
  ES: 'Europe/Madrid',
};

const validCache = new Map();

/** true si el motor de JS reconoce la zona IANA. */
function isValidTimeZone(tz) {
  const s = String(tz || '').trim();
  if (!s || s.length > 64) return false;
  if (validCache.has(s)) return validCache.get(s);
  let ok = false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: s });
    ok = true;
  } catch {
    ok = false;
  }
  validCache.set(s, ok);
  return ok;
}

function countryDefaultTimezone(countryCode) {
  const c = String(countryCode || '').trim().toUpperCase();
  if (COUNTRY_DEFAULT_TIMEZONE[c]) return COUNTRY_DEFAULT_TIMEZONE[c];
  return 'America/Bogota';
}

/** Zona efectiva: la guardada del usuario, o la del país de la empresa. */
function effectiveTimezone(userTz, orgCountryCode) {
  if (isValidTimeZone(userTz)) return String(userTz).trim();
  return countryDefaultTimezone(orgCountryCode);
}

const partsFmtCache = new Map();
function partsFormatter(tz) {
  let f = partsFmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    partsFmtCache.set(tz, f);
  }
  return f;
}

/** Fecha y hora de pared en la zona: { y, m (1-12), d, hh, mi, ss }. */
function wallPartsInZone(ms, tz) {
  const out = {};
  for (const p of partsFormatter(tz).formatToParts(new Date(ms))) {
    if (p.type !== 'literal') out[p.type] = Number(p.value);
  }
  return { y: out.year, m: out.month, d: out.day, hh: out.hour, mi: out.minute, ss: out.second };
}

/** Día de calendario { y, m, d } de un instante en la zona. */
function ymdInZone(ms, tz) {
  const p = wallPartsInZone(ms, tz);
  return { y: p.y, m: p.m, d: p.d };
}

/** Instante (ms) en que empieza el día y-m-d (00:00) en la zona. Admite d fuera de rango (se normaliza). */
function zonedDayStartMs(y, m, d, tz) {
  const guess = Date.UTC(y, m - 1, d, 0, 0, 0);
  let ms = guess;
  // Dos pasadas bastan para corregir el desfase (incluido el horario de verano).
  for (let i = 0; i < 2; i += 1) {
    const p = wallPartsInZone(ms, tz);
    const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mi, p.ss);
    ms += guess - asUtc;
  }
  return ms;
}

function ymdString(y, m, d) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

module.exports = {
  COUNTRY_DEFAULT_TIMEZONE,
  isValidTimeZone,
  countryDefaultTimezone,
  effectiveTimezone,
  wallPartsInZone,
  ymdInZone,
  zonedDayStartMs,
  ymdString,
};
