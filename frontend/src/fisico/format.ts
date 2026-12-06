/** Formatos y estilos compartidos por los tableros de productos físicos. */
import { useMemo, type CSSProperties } from 'react';
import { ds } from '../design-system/ds';
import { getOrgCurrency, getOrgLocale } from '../utils/orgCurrency';

export function useFmt(currency?: string | null) {
  return useMemo(() => {
    const locale = getOrgLocale();
    const cur = currency || getOrgCurrency();
    let mf: Intl.NumberFormat;
    try {
      mf = new Intl.NumberFormat(locale, { style: 'currency', currency: cur, maximumFractionDigits: 0 });
    } catch {
      mf = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
    }
    const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
    const ok = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);
    return {
      money: (v: number | null | undefined) => (ok(v) ? mf.format(v) : '—'),
      n: (v: number | null | undefined) => (ok(v) ? nf.format(v) : '—'),
      pct: (v: number | null | undefined, d = 1) =>
        ok(v) ? `${v.toLocaleString(locale, { maximumFractionDigits: d })} %` : '—',
      ratio: (v: number | null | undefined) => (ok(v) ? `${v.toLocaleString(locale, { maximumFractionDigits: 2 })}x` : '—'),
      date: (s: string | null | undefined) =>
        s ? new Date(`${s.slice(0, 10)}T12:00:00Z`).toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '—',
      currency: cur,
    };
  }, [currency]);
}

export type Fmt = ReturnType<typeof useFmt>;

export const card: CSSProperties = {
  background: ds.bgCard,
  border: `1px solid ${ds.borderCard}`,
  borderRadius: 14,
  padding: '18px 20px',
};

export const inputSt: CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '9px 11px',
  borderRadius: 9,
  border: `1px solid ${ds.borderCard}`,
  background: ds.bgCard,
  color: ds.textPrimary,
  fontSize: 13,
};

export const buttonSt = (primary = true): CSSProperties => ({
  padding: '9px 16px',
  borderRadius: 10,
  border: `1px solid ${primary ? ds.brand : ds.borderCard}`,
  background: primary ? ds.brand : ds.bgCard,
  color: primary ? ds.textOnBrand : ds.textPrimary,
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
});

export const th: CSSProperties = {
  textAlign: 'left',
  fontSize: 12,
  fontWeight: 600,
  color: ds.textSecondary,
  padding: '8px 10px',
  borderBottom: `1px solid ${ds.borderRow}`,
  whiteSpace: 'nowrap',
};

export const td: CSSProperties = {
  fontSize: 13,
  color: ds.textPrimary,
  padding: '8px 10px',
  borderBottom: `1px solid ${ds.borderRow}`,
  verticalAlign: 'middle',
};
