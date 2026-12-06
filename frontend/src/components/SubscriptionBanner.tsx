import { useState } from 'react';
import { ds } from '../design-system/ds';
import { PLAN_COPY, type PlanKey } from '../utils/billing';
import { PlanPickerModal } from './PlanPickerModal';

export type SubscriptionStatusPayload = {
  status: 'trial' | 'active' | 'expired';
  daysLeft: number;
  trialEndsAt: string | null;
  subscriptionExpiresAt: string | null;
  canAccess: boolean;
  /** Plan pagado actual: monthly, quarterly, semiannual o annual. */
  currentPlan?: PlanKey | null;
  /** Nunca usó la prueba gratis: puede empezarla con el plan mensual. */
  trialAvailable?: boolean;
  /** Empresa adicional del dueño: no tiene prueba gratis, se paga desde el inicio. */
  extraOrganization?: boolean;
};

type SubscriptionBannerProps = {
  subscription: SubscriptionStatusPayload | null;
  userEmail?: string | null;
};

function paymentButtonLabel(subscription: SubscriptionStatusPayload): string {
  if (subscription.status === 'trial') return 'Pagar ahora · ver planes';
  if (subscription.status === 'active') return 'Renovar plan';
  return 'Ver planes';
}

export default function SubscriptionBanner({ subscription, userEmail }: SubscriptionBannerProps) {
  // Al crear una empresa adicional se llega con ?pagar=1: se abre directamente la elección de plan.
  const [pickerOpen, setPickerOpen] = useState(
    () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('pagar') === '1',
  );
  if (String(userEmail || '').trim().toLowerCase() === 'cavimo25@gmail.com') return null;
  if (!subscription) return null;

  const openPayment = () => setPickerOpen(true);
  const picker = pickerOpen ? (
    <PlanPickerModal
      onClose={() => setPickerOpen(false)}
      inTrial={subscription.status === 'trial'}
      trialDaysLeft={subscription.daysLeft}
      currentPlan={subscription.currentPlan ?? null}
      trialAvailable={Boolean(subscription.trialAvailable)}
      initialPlan={subscription.extraOrganization && !subscription.canAccess ? 'monthly' : undefined}
    />
  ) : null;
  /** Cuenta nueva que aún no empezó la prueba en Whop. */
  const neverStarted =
    !subscription.canAccess &&
    !subscription.trialEndsAt &&
    !subscription.subscriptionExpiresAt &&
    subscription.trialAvailable !== false;

  /** Empresa adicional sin plan todavía: la prueba gratis fue para la primera empresa. */
  const paidStart =
    !subscription.canAccess &&
    !subscription.trialEndsAt &&
    !subscription.subscriptionExpiresAt &&
    subscription.trialAvailable === false &&
    Boolean(subscription.extraOrganization);

  const isUrgentTrial = subscription.status === 'trial' && subscription.daysLeft <= 2;
  const showExpiringActive = subscription.status === 'active' && subscription.daysLeft < 5;
  const isExpired = subscription.status === 'expired' || !subscription.canAccess;

  if (!isExpired && subscription.status === 'active' && !showExpiringActive) {
    return null;
  }

  if (isExpired) {
    return (
      <>
      {picker}
      <div
        style={{
          background: '#b91c1c',
          color: '#fff',
          borderRadius: 10,
          padding: '14px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ fontSize: 14, fontWeight: 600 }}>
          {neverStarted
            ? `Activa tu prueba gratis de ${PLAN_COPY.trialDays} días para empezar. Se pide tarjeta; no se cobra nada hasta el día ${PLAN_COPY.trialDays + 1} (luego ${PLAN_COPY.price}, cancela cuando quieras).`
            : paidStart
              ? `La prueba gratis de ${PLAN_COPY.trialDays} días es solo para tu primera empresa. Activa esta empresa pagando su plan: ${PLAN_COPY.price}, o 3, 6 o 12 meses con descuento.`
              : 'Tu acceso a Kovo no está activo. Elige tu plan para continuar.'}
        </div>
        <button
          type="button"
          onClick={openPayment}
          style={{
            border: 'none',
            borderRadius: 8,
            padding: '8px 14px',
            fontSize: 13,
            fontWeight: 700,
            background: '#fff',
            color: '#991b1b',
            cursor: 'pointer',
          }}
        >
          {neverStarted ? `Ver planes · ${PLAN_COPY.trialDays} días gratis` : paidStart ? 'Pagar y activar' : 'Ver planes'}
        </button>
      </div>
      </>
    );
  }

  // En modo oscuro las variables --banner-* dan un aviso oscuro legible; en claro se usan estos colores.
  let background = 'var(--banner-warning-bg, #fef3c7)';
  let border = '#f59e0b';
  let text = 'var(--banner-warning-text, #92400e)';
  let message = '';

  if (subscription.status === 'trial') {
    if (isUrgentTrial) {
      background = 'var(--banner-danger-bg, #fee2e2)';
      border = '#ef4444';
      text = 'var(--banner-danger-text, #991b1b)';
    }
    message = `Estás en tu prueba gratis: te quedan ${subscription.daysLeft} ${subscription.daysLeft === 1 ? 'día' : 'días'}. Puedes pagar ya y elegir tu plan (desde 15 USD/mes).`;
  } else if (showExpiringActive) {
    message = `Tu plan vence en ${subscription.daysLeft} días`;
  }

  return (
    <>
    {picker}
    <div
      style={{
        background,
        border: `1px solid ${border}`,
        color: text,
        borderRadius: 10,
        padding: '12px 14px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        flexWrap: 'wrap',
      }}
    >
      <div style={{ fontSize: 14, fontWeight: 600 }}>{message}</div>
      <button
        type="button"
        onClick={openPayment}
        style={{
          border: 'none',
          borderRadius: 8,
          padding: '8px 14px',
          fontSize: 13,
          fontWeight: 700,
          background: ds.brand,
          color: ds.textOnBrand,
          cursor: 'pointer',
        }}
      >
        {paymentButtonLabel(subscription)}
      </button>
    </div>
    </>
  );
}
