import { useEffect, useState } from 'react';
import { IconCheck } from '@tabler/icons-react';
import { ds } from '../design-system/ds';
import {
  DEFAULT_PLANS,
  PLAN_ACCENTS,
  PLAN_INCLUDES,
  fetchPlans,
  readPlanInterest,
  startCheckout,
  type BillingPlan,
  type PlanKey,
} from '../utils/billing';
import { PlanCards } from './PlanCards';

const fmtUsd = (n: number) => (Number.isInteger(n) ? `${n}` : n.toFixed(2));

/**
 * Ventana con los 4 plazos de la oferta por empresa. Se elige un plan (cambia el color del borde) y se paga.
 * La prueba gratis solo aparece si la empresa nunca la usó (trialAvailable); si no, todo se paga ya.
 */
export function PlanPickerModal({
  onClose,
  inTrial = false,
  trialDaysLeft,
  currentPlan = null,
  trialAvailable = false,
  initialPlan,
}: {
  onClose: () => void;
  /** Está en la prueba gratis: puede pagar ya cualquier plan. */
  inTrial?: boolean;
  trialDaysLeft?: number;
  /** Plan pagado actual (para cambiar a otro plazo). */
  currentPlan?: PlanKey | null;
  /** La empresa nunca usó la prueba gratis: el mensual empieza con 3 días gratis. */
  trialAvailable?: boolean;
  /** Plan elegido al abrir (por ejemplo, el mensual para activar una empresa adicional). */
  initialPlan?: PlanKey;
}) {
  const [plans, setPlans] = useState<BillingPlan[]>(DEFAULT_PLANS);
  const [selected, setSelected] = useState<PlanKey>(() => {
    if (initialPlan) return initialPlan;
    const wanted = readPlanInterest();
    return wanted && wanted !== currentPlan ? wanted : currentPlan === 'semiannual' ? 'annual' : 'semiannual';
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const showTrial = trialAvailable && !inTrial && !currentPlan;
  const isUnavailable = (p: BillingPlan) => !(showTrial ? p.available : (p.payNowAvailable ?? p.available));

  useEffect(() => {
    let alive = true;
    fetchPlans().then((p) => {
      if (alive) setPlans(p);
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      alive = false;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const plan = plans.find((p) => p.key === selected) || plans[0];
  const accent = PLAN_ACCENTS[plan.key];
  const blocked = plan.key === currentPlan || isUnavailable(plan);
  const withTrial = showTrial && plan.trialDays > 0;

  const pay = async () => {
    if (blocked) return;
    setBusy(true);
    setError(null);
    const err = await startCheckout(plan.key);
    if (err) setError(err);
    setBusy(false);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Elige tu plan"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 120,
        background: 'rgba(15, 23, 42, 0.5)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(1020px, 100%)',
          maxHeight: 'calc(100vh - 32px)',
          overflow: 'auto',
          background: ds.bgApp,
          borderRadius: 18,
          padding: '22px 24px 20px',
          fontFamily: ds.font,
          boxShadow: '0 24px 60px rgba(15, 23, 42, 0.3)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <div>
            <div style={{ fontSize: 21, fontWeight: 700, color: ds.textPrimary }}>Elige tu plan</div>
            <div style={{ fontSize: 13, color: ds.textSecondary, marginTop: 4 }}>
              Un precio por empresa. Paga por adelantado y ahorra hasta 3 meses.
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            style={{ border: 'none', background: 'transparent', fontSize: 24, lineHeight: 1, cursor: 'pointer', color: ds.textSecondary }}
          >
            ×
          </button>
        </div>

        {inTrial ? (
          <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 10, background: ds.brandBg, color: ds.textPrimary, fontSize: 13, lineHeight: 1.45 }}>
            Estás en tu prueba gratis
            {trialDaysLeft != null ? ` (te quedan ${trialDaysLeft} ${trialDaysLeft === 1 ? 'día' : 'días'})` : ''}. Puedes pagar ya el
            plan que prefieras: al confirmarse el pago, la prueba se cancela y no se cobra dos veces.
          </div>
        ) : currentPlan ? (
          <div style={{ marginTop: 12, fontSize: 13, color: ds.textSecondary, lineHeight: 1.45 }}>
            Si cambias a otro plazo, tu plan actual no se renueva: se cancela al final del periodo que ya pagaste.
          </div>
        ) : null}

        <div style={{ marginTop: 26 }}>
          <PlanCards
            plans={plans}
            selected={selected}
            onSelect={setSelected}
            showTrial={showTrial}
            currentPlan={inTrial ? null : currentPlan}
            isUnavailable={isUnavailable}
          />
        </div>

        <div
          style={{
            marginTop: 18,
            padding: '14px 16px',
            borderRadius: 14,
            background: ds.bgCard,
            border: `1px solid ${ds.borderCard}`,
            display: 'flex',
            flexWrap: 'wrap',
            gap: 12,
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ fontSize: 14, color: ds.textPrimary }}>
            {blocked ? (
              <span style={{ color: ds.textMuted }}>Elige otro plan para continuar.</span>
            ) : (
              <>
                <b>{plan.label}</b>:{' '}
                <b style={{ color: accent }}>
                  {fmtUsd(plan.price)} USD {plan.months === 1 ? 'al mes' : `cada ${plan.months} meses`}
                </b>{' '}
                por empresa
                {withTrial ? '. Hoy no se cobra: empiezas con 3 días gratis.' : '. Se cobra hoy.'}
              </>
            )}
          </div>
          <button
            type="button"
            disabled={blocked || busy}
            onClick={pay}
            style={{
              padding: '12px 22px',
              borderRadius: 999,
              border: 'none',
              background: blocked ? ds.bgSubtle : accent,
              color: blocked ? ds.textHint : '#fff',
              fontSize: 14,
              fontWeight: 800,
              cursor: blocked ? 'not-allowed' : busy ? 'wait' : 'pointer',
              fontFamily: ds.font,
              whiteSpace: 'nowrap',
            }}
          >
            {busy ? 'Abriendo pago…' : withTrial ? 'Empezar 3 días gratis' : `Pagar ${fmtUsd(plan.price)} USD`}
          </button>
        </div>

        {error ? (
          <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 8, background: ds.dangerBg, color: ds.dangerText, fontSize: 13 }}>{error}</div>
        ) : null}

        <div style={{ marginTop: 14, background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 14, padding: '16px 18px' }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: ds.textPrimary, marginBottom: 10 }}>Cada empresa incluye</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '8px 18px' }}>
            {PLAN_INCLUDES.map((item) => (
              <div key={item} style={{ display: 'flex', gap: 8, fontSize: 13, color: ds.textSecondary, lineHeight: 1.4 }}>
                <IconCheck size={16} stroke={2.6} style={{ color: ds.successText, flexShrink: 0, marginTop: 1 }} />
                {item}
              </div>
            ))}
          </div>
          <div style={{ fontSize: 12, color: ds.textMuted, marginTop: 12 }}>
            ¿Tienes otra tienda o marca? Cada empresa adicional cuesta lo mismo (20 USD/mes o su plazo con descuento) y se paga desde esa empresa.
          </div>
        </div>
      </div>
    </div>
  );
}
