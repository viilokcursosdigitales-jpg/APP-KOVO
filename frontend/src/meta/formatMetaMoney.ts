import { getOrgCurrency, getOrgLocale } from '../utils/orgCurrency';
/** Moneda mostrada en Meta Ads: análisis de creativos y embudo. */
const LOCALE = getOrgLocale();
const CURRENCY = getOrgCurrency();

export function formatMetaMoney(n: number): string {
  try {
    return new Intl.NumberFormat(LOCALE, {
      style: 'currency',
      currency: CURRENCY,
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(n);
  } catch {
    return `${n.toFixed(2)} ${CURRENCY}`;
  }
}

/** Misma moneda que formatMetaMoney, sin decimales (Meta Ads, embudo, objetivos). */
export function formatMetaMoneyWhole(n: number): string {
  try {
    return new Intl.NumberFormat(LOCALE, {
      style: 'currency',
      currency: CURRENCY,
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(n);
  } catch {
    return `${Math.round(n)} ${CURRENCY}`;
  }
}
