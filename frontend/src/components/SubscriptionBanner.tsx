import { useState } from 'react';
import { IconAlertTriangle, IconX } from '@tabler/icons-react';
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
  /** Cobro fallido sin resolver: motivo de Whop y fecha límite para pagar sin perder el acceso. */
  paymentIssue?: { failedAt: string; reason: string | null; graceEndsAt: string } | null;
};

/** Pasa a español los motivos de rechazo más comunes de Whop o del banco; si no lo reconoce, muestra el original. */
function paymentReasonEs(reason: string | null | undefined): string {
  const r = String(reason || '').trim();
  if (!r) return 'El banco rechazó el pago.';
  const t = r.toLowerCase();
  const map: Array<[RegExp, string]> = [
    [/insufficient|fondos insuficientes|not enough/, 'Fondos insuficientes en la tarjeta.'],
    [/expired_card|card has expired|expired card|vencid/, 'La tarjeta está vencida.'],
    [/incorrect_cvc|security code|cvc|cvv/, 'El código de seguridad (CVC) no es correcto.'],
    [/incorrect_number|invalid_number|card number/, 'El número de la tarjeta no es válido.'],
    [/lost|stolen/, 'La tarjeta está reportada como perdida o robada.'],
    [/do_not_honor|do not honor/, 'El banco no autorizó el pago. Llama a tu banco o usa otra tarjeta.'],
    [/authentication|3d ?secure|3ds/, 'Faltó confirmar el pago con tu banco (verificación 3D Secure).'],
    [/limit|exceeds/, 'Se superó el límite de la tarjeta.'],
    [/fraud|suspect/, 'El banco bloqueó el pago por seguridad. Llama a tu banco o usa otra tarjeta.'],
    [/processing_error|processing error|try again/, 'Hubo un error al procesar el pago. Vuelve a intentarlo.'],
    [/declined|rechaz/, 'El banco rechazó la tarjeta.'],
  ];
  for (const [re, es] of map) if (re.test(t)) return es;
  return r;
}

function fmtDate(iso: string) {
  try {
    return new Date(iso).toLocaleDateString('es', { day: 'numeric', month: 'long' });
  } catch {
    return iso.slice(0, 10);
  }
}

function daysUntil(iso: string) {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000));
}

/**
 * Aviso de pago fallido al entrar (una vez por sesión): se puede cerrar mientras dure la gracia de 7 días.
 */
function PaymentFailedModal({
  issue,
  onPay,
  onClose,
}: {
  issue: NonNullable<SubscriptionStatusPayload['paymentIssue']>;
  onPay: () => void;
  onClose: () => void;
}) {
  const days = daysUntil(issue.graceEndsAt);
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="kovo-payfail-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: 'rgba(15, 23, 42, 0.45)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: 440,
          background: ds.bgCard,
          borderRadius: 16,
          border: `1px solid ${ds.borderCard}`,
          boxShadow: '0 20px 50px rgba(15, 23, 42, 0.25)',
          padding: '24px 24px 20px',
          fontFamily: ds.font,
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        <button
          type="button"
          aria-label="Cerrar"
          onClick={onClose}
          style={{ position: 'absolute', top: 14, right: 14, border: 'none', background: 'transparent', color: ds.textMuted, cursor: 'pointer', padding: 4, display: 'flex' }}
        >
          <IconX size={18} />
        </button>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingRight: 24 }}>
          <IconAlertTriangle size={24} color="#dc2626" style={{ flexShrink: 0 }} />
          <h2 id="kovo-payfail-title" style={{ margin: 0, fontSize: 17, fontWeight: 700, color: ds.textPrimary }}>
            No pudimos cobrar tu plan
          </h2>
        </div>
        <div style={{ fontSize: 14, color: ds.dangerText, background: ds.dangerBg, borderRadius: 10, padding: '10px 12px', lineHeight: 1.45 }}>
          <strong>Motivo:</strong> {paymentReasonEs(issue.reason)}
        </div>
        <p style={{ margin: 0, fontSize: 14, color: ds.textSecondary, lineHeight: 1.5 }}>
          {days > 0
            ? `Puedes seguir usando KOVO hasta el ${fmtDate(issue.graceEndsAt)} (${days} ${days === 1 ? 'día' : 'días'}). Si para entonces no se ha pagado, el acceso se bloquea hasta que pagues.`
            : 'Hoy es el último día para pagar antes de que se bloquee el acceso.'}{' '}
          Puedes pagar con otra tarjeta.
        </p>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginTop: 4 }}>
          <button
            type="button"
            onClick={onClose}
            style={{ padding: '9px 18px', borderRadius: 10, border: 'none', background: ds.bgSubtle, color: ds.textPrimary, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}
          >
            Ahora no
          </button>
          <button
            type="button"
            onClick={onPay}
            style={{ padding: '9px 18px', borderRadius: 10, border: 'none', background: ds.brand, color: ds.textOnBrand, fontSize: 14, fontWeight: 700, cursor: 'pointer' }}
          >
            Pagar ahora
          </button>
        </div>
      </div>
    </div>
  );
}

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
  // El aviso de pago fallido sale una vez por sesión (cada vez que entran) y se puede cerrar durante la gracia.
  const [payFailDismissed, setPayFailDismissed] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem('kovo-payfail-dismissed');
    } catch {
      return null;
    }
  });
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

  const issue = subscription.paymentIssue ?? null;
  const dismissPayFail = () => {
    if (!issue) return;
    try {
      sessionStorage.setItem('kovo-payfail-dismissed', issue.failedAt);
    } catch {
      /* sin almacenamiento: se cierra solo en esta vista */
    }
    setPayFailDismissed(issue.failedAt);
  };
  const payFailModal =
    issue && subscription.canAccess && payFailDismissed !== issue.failedAt && !pickerOpen ? (
      <PaymentFailedModal
        issue={issue}
        onClose={dismissPayFail}
        onPay={() => {
          dismissPayFail();
          setPickerOpen(true);
        }}
      />
    ) : null;

  const isUrgentTrial = subscription.status === 'trial' && subscription.daysLeft <= 2;
  const showExpiringActive = subscription.status === 'active' && subscription.daysLeft < 5;
  const isExpired = subscription.status === 'expired' || !subscription.canAccess;

  // Cobro fallido dentro de los 7 días de gracia: aviso fijo arriba (además de la ventana al entrar).
  if (!isExpired && issue) {
    const days = daysUntil(issue.graceEndsAt);
    return (
      <>
        {picker}
        {payFailModal}
        <div
          style={{
            background: 'var(--banner-danger-bg, #fee2e2)',
            border: '1px solid #ef4444',
            color: 'var(--banner-danger-text, #991b1b)',
            borderRadius: 10,
            padding: '12px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ fontSize: 14, fontWeight: 600 }}>
            No pudimos cobrar tu plan: {paymentReasonEs(issue.reason)} Paga antes del {fmtDate(issue.graceEndsAt)}
            {days > 0 ? ` (${days} ${days === 1 ? 'día' : 'días'})` : ''} para no perder el acceso.
          </div>
          <button
            type="button"
            onClick={openPayment}
            style={{ border: 'none', borderRadius: 8, padding: '8px 14px', fontSize: 13, fontWeight: 700, background: '#dc2626', color: '#fff', cursor: 'pointer' }}
          >
            Pagar ahora
          </button>
        </div>
      </>
    );
  }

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
          {issue && !neverStarted && !paidStart
            ? `No pudimos cobrar tu plan (${paymentReasonEs(issue.reason).replace(/\.$/, '')}) y pasaron los 7 días para pagar. Para volver a entrar a KOVO necesitas pagar tu plan.`
            : neverStarted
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
          {issue && !neverStarted && !paidStart
            ? 'Pagar ahora'
            : neverStarted
              ? `Ver planes · ${PLAN_COPY.trialDays} días gratis`
              : paidStart
                ? 'Pagar y activar'
                : 'Ver planes'}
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
