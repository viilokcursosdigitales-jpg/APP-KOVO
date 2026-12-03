/**
 * Países donde se puede crear una empresa en Kovo y sus monedas.
 * La primera moneda de cada país es la que se usa por defecto.
 * Debe coincidir con frontend/src/utils/orgCurrency.ts.
 */
const ORG_COUNTRIES = {
  CO: { name: 'Colombia', currencies: ['COP'] },
  MX: { name: 'México', currencies: ['MXN'] },
  PA: { name: 'Panamá', currencies: ['USD'] },
  EC: { name: 'Ecuador', currencies: ['USD'] },
  PE: { name: 'Perú', currencies: ['PEN'] },
  CL: { name: 'Chile', currencies: ['CLP'] },
  PY: { name: 'Paraguay', currencies: ['PYG'] },
  VE: { name: 'Venezuela', currencies: ['USD', 'VES'] },
  AR: { name: 'Argentina', currencies: ['ARS'] },
  GT: { name: 'Guatemala', currencies: ['GTQ'] },
  CR: { name: 'Costa Rica', currencies: ['CRC'] },
  ES: { name: 'España', currencies: ['EUR'] },
};

/** Todas las monedas que admite Kovo (las de los países más las que ya se usaban). */
const ORG_CURRENCIES = new Set(['COP', 'USD', 'EUR', 'MXN', 'PEN', 'CLP', 'ARS', 'PYG', 'VES', 'GTQ', 'CRC']);

/**
 * Valida país y moneda. Devuelve { country, currency } o { error }.
 * Si no llega moneda, se usa la del país.
 */
function parseOrgCountryCurrency(rawCountry, rawCurrency) {
  const country = String(rawCountry || '').trim().toUpperCase();
  const info = ORG_COUNTRIES[country];
  if (!info) return { error: 'Elige el país de la empresa' };
  const wanted = String(rawCurrency || '').trim().toUpperCase();
  const currency = wanted || info.currencies[0];
  if (!info.currencies.includes(currency)) {
    return { error: `En ${info.name} la moneda debe ser ${info.currencies.join(' o ')}` };
  }
  return { country, currency };
}

module.exports = { ORG_COUNTRIES, ORG_CURRENCIES, parseOrgCountryCurrency };
