import { apiFetch } from '../auth/api';

/** Pago anterior (Hotmart): solo se usa si el servidor aún no tiene Whop configurado. */
const LEGACY_PAYMENT_URL = 'https://pay.hotmart.com/Y105356879N?bid=1776043385569';

/**
 * Abre el pago de Whop de la empresa (3 días gratis con tarjeta, luego 20 USD/mes).
 * Devuelve un mensaje de error si no se pudo abrir.
 */
export async function startCheckout(): Promise<string | null> {
  try {
    const r = await apiFetch('/api/billing/checkout', { method: 'POST' });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.url) {
      window.location.href = j.url;
      return null;
    }
    if (j.code === 'whop_not_configured') {
      window.open(LEGACY_PAYMENT_URL, '_blank', 'noopener,noreferrer');
      return null;
    }
    return typeof j.error === 'string' ? j.error : 'No se pudo abrir el pago.';
  } catch {
    return 'Error de red al abrir el pago.';
  }
}

export const PLAN_COPY = {
  price: '20 USD/mes',
  trialDays: 3,
} as const;
