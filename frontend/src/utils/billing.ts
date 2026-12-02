import { apiFetch } from '../auth/api';

/** Pago anterior (Hotmart): solo se usa si el servidor aún no tiene Whop configurado. */
const LEGACY_PAYMENT_URL = 'https://pay.hotmart.com/Y105356879N?bid=1776043385569';

export type PlanKey = 'monthly' | 'quarterly' | 'semiannual' | 'annual';

export type BillingPlan = {
  key: PlanKey;
  label: string;
  months: number;
  price: number;
  listPrice: number | null;
  monthlyEquivalent: number;
  savingsPct: number;
  trialDays: number;
  popular: boolean;
  available: boolean;
  /** Se puede pagar ya estando en la prueba gratis. */
  payNowAvailable?: boolean;
};

/** Oferta por empresa (se usa si el servidor no responde; el servidor manda la verdad). */
export const DEFAULT_PLANS: BillingPlan[] = [
  { key: 'monthly', label: 'Mensual', months: 1, price: 20, listPrice: null, monthlyEquivalent: 20, savingsPct: 0, trialDays: 3, popular: false, available: true, payNowAvailable: false },
  { key: 'quarterly', label: '3 meses', months: 3, price: 54, listPrice: 60, monthlyEquivalent: 18, savingsPct: 10, trialDays: 0, popular: false, available: false },
  { key: 'semiannual', label: '6 meses', months: 6, price: 102, listPrice: 120, monthlyEquivalent: 17, savingsPct: 15, trialDays: 0, popular: true, available: false },
  { key: 'annual', label: '12 meses', months: 12, price: 180, listPrice: 240, monthlyEquivalent: 15, savingsPct: 25, trialDays: 0, popular: false, available: false },
];

/** Lo que incluye cada empresa. */
export const PLAN_INCLUDES = [
  '1 tienda de Shopify',
  '1 conexión de Pancake con tus redes sociales (WhatsApp, Facebook, Instagram, TikTok) y POS',
  '1 plataforma logística',
  '1 BM de Facebook con cuentas publicitarias ilimitadas',
  'Usuarios ilimitados',
  'Todos los módulos: pedidos, inventario, embudo, finanzas y publicidad',
];

export async function fetchPlans(): Promise<BillingPlan[]> {
  try {
    const r = await apiFetch('/api/billing/plans');
    if (!r.ok) return DEFAULT_PLANS;
    const j = (await r.json()) as { plans?: BillingPlan[] };
    return Array.isArray(j.plans) && j.plans.length ? j.plans : DEFAULT_PLANS;
  } catch {
    return DEFAULT_PLANS;
  }
}

/**
 * Abre el pago de Whop de la empresa para el plan elegido.
 * Devuelve un mensaje de error si no se pudo abrir.
 */
export async function startCheckout(plan: PlanKey = 'monthly'): Promise<string | null> {
  try {
    const r = await apiFetch('/api/billing/checkout', { method: 'POST', body: JSON.stringify({ plan }) });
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
