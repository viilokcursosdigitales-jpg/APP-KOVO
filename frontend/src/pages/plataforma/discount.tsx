import { ds } from '../../design-system/ds';
import { Pill } from '../../fisico/ui';
import { getOrgLocale } from '../../utils/orgCurrency';

/** Cupón de Whop con el que entró una suscripción. */
export type Discount = {
  code?: string;
  label?: string;
  forever?: boolean;
  ends?: string | null;
  error?: 'permiso' | 'whop';
} | null;

export function DiscountPill({ discount }: { discount?: Discount }) {
  if (!discount) return <>—</>;
  if (discount.error) {
    return (
      <span style={{ fontSize: 12, color: ds.textMuted }}>
        {discount.error === 'permiso' ? 'Falta permiso de cupones en Whop' : 'No se pudo leer'}
      </span>
    );
  }
  return <Pill tone="info">{[discount.label, discount.code].filter(Boolean).join(' · ')}</Pill>;
}

export function discountEnds(discount?: Discount): string {
  if (!discount || discount.error) return '—';
  if (discount.forever) return 'Sin límite';
  if (!discount.ends) return '—';
  const date = new Date(discount.ends);
  const text = date.toLocaleDateString(getOrgLocale(), { day: '2-digit', month: 'short', year: 'numeric' });
  return date.getTime() < Date.now() ? `Venció ${text}` : text;
}
