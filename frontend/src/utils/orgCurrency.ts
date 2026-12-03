import { ORG_STORAGE_KEY } from '../auth/api';

/**
 * País y moneda de la empresa abierta. La moneda se usa en toda la app:
 * importes, gráficos, informes y exportaciones. Al cambiar de empresa la página
 * se recarga, así que leerla del almacenamiento siempre da la de la empresa abierta.
 * Debe coincidir con backend/orgCountries.js.
 */
export type OrgCountry = {
  code: string;
  name: string;
  currencies: string[];
  locale: string;
};

export const ORG_COUNTRIES: OrgCountry[] = [
  { code: 'CO', name: 'Colombia', currencies: ['COP'], locale: 'es-CO' },
  { code: 'MX', name: 'México', currencies: ['MXN'], locale: 'es-MX' },
  { code: 'PA', name: 'Panamá', currencies: ['USD'], locale: 'es-PA' },
  { code: 'EC', name: 'Ecuador', currencies: ['USD'], locale: 'es-EC' },
  { code: 'PE', name: 'Perú', currencies: ['PEN'], locale: 'es-PE' },
  { code: 'CL', name: 'Chile', currencies: ['CLP'], locale: 'es-CL' },
  { code: 'PY', name: 'Paraguay', currencies: ['PYG'], locale: 'es-PY' },
  { code: 'VE', name: 'Venezuela', currencies: ['USD', 'VES'], locale: 'es-VE' },
  { code: 'AR', name: 'Argentina', currencies: ['ARS'], locale: 'es-AR' },
  { code: 'GT', name: 'Guatemala', currencies: ['GTQ'], locale: 'es-GT' },
  { code: 'CR', name: 'Costa Rica', currencies: ['CRC'], locale: 'es-CR' },
  { code: 'ES', name: 'España', currencies: ['EUR'], locale: 'es-ES' },
];

export const CURRENCY_NAMES: Record<string, string> = {
  COP: 'Peso colombiano',
  MXN: 'Peso mexicano',
  USD: 'Dólar estadounidense',
  PEN: 'Sol peruano',
  CLP: 'Peso chileno',
  PYG: 'Guaraní paraguayo',
  VES: 'Bolívar venezolano',
  ARS: 'Peso argentino',
  GTQ: 'Quetzal guatemalteco',
  CRC: 'Colón costarricense',
  EUR: 'Euro',
};

/** Monedas sin decimales en el uso diario. */
const NO_DECIMAL_CURRENCIES = new Set(['COP', 'CLP', 'PYG', 'CRC', 'ARS']);

export function findOrgCountry(code: string | null | undefined): OrgCountry | null {
  const c = String(code || '').toUpperCase();
  return ORG_COUNTRIES.find((x) => x.code === c) ?? null;
}

type StoredOrg = { country_code?: string | null; currency_code?: string | null };
let cachedRaw: string | null | undefined;
let cachedOrg: StoredOrg | null = null;

/** Se llama en tablas con miles de filas: solo se vuelve a leer el JSON si cambió. */
function storedOrg(): StoredOrg | null {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(ORG_STORAGE_KEY) : null;
    if (raw === cachedRaw) return cachedOrg;
    cachedRaw = raw;
    cachedOrg = raw ? (JSON.parse(raw) as StoredOrg) : null;
    return cachedOrg;
  } catch {
    return null;
  }
}

/** Formato «$1.234» de siempre si la empresa usa COP; si no, el de su moneda (sin decimales). */
export function formatOrgMoneyShort(n: number): string {
  if (!Number.isFinite(n)) return '—';
  if (getOrgCurrency() !== 'COP') return formatOrgMoney(n, { maximumFractionDigits: 0 });
  const rounded = Math.round(n);
  const sign = rounded < 0 ? '-' : '';
  const digits = Math.abs(rounded).toString();
  return `${sign}$${digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

/** Moneda de la empresa abierta (COP si no hay sesión o es una empresa antigua sin moneda). */
export function getOrgCurrency(): string {
  const cur = String(storedOrg()?.currency_code || '').trim().toUpperCase();
  return cur && CURRENCY_NAMES[cur] ? cur : 'COP';
}

/** Formato regional de números y fechas según el país de la empresa (siempre en español). */
export function getOrgLocale(): string {
  const org = storedOrg();
  const country = findOrgCountry(org?.country_code);
  if (country) return country.locale;
  const cur = getOrgCurrency();
  const byCurrency = ORG_COUNTRIES.find((c) => c.currencies[0] === cur);
  return byCurrency?.locale ?? 'es-CO';
}

/** Decimales que se muestran para una moneda. */
export function currencyFractionDigits(currency: string = getOrgCurrency()): number {
  return NO_DECIMAL_CURRENCIES.has(currency.toUpperCase()) ? 0 : 2;
}

/**
 * Importe con el símbolo de la moneda de la empresa, p. ej. «$ 120.000» o «120,00 €».
 * `opts.currency` permite forzar otra moneda (por ejemplo la de un pedido).
 */
export function formatOrgMoney(
  value: number | null | undefined,
  opts: { currency?: string; maximumFractionDigits?: number; minimumFractionDigits?: number } = {},
): string {
  const currency = (opts.currency || getOrgCurrency()).toUpperCase();
  const n = Number(value);
  const digits = opts.maximumFractionDigits ?? currencyFractionDigits(currency);
  const minDigits = Math.min(opts.minimumFractionDigits ?? digits, digits);
  try {
    return new Intl.NumberFormat(getOrgLocale(), {
      style: 'currency',
      currency,
      maximumFractionDigits: digits,
      minimumFractionDigits: minDigits,
    }).format(Number.isFinite(n) ? n : 0);
  } catch {
    return `${currency} ${Math.round(Number.isFinite(n) ? n : 0)}`;
  }
}

/** Número con el formato regional de la empresa (sin símbolo de moneda). */
export function formatOrgNumber(value: number | null | undefined, maximumFractionDigits = 0): string {
  const n = Number(value);
  return new Intl.NumberFormat(getOrgLocale(), { maximumFractionDigits }).format(Number.isFinite(n) ? n : 0);
}
