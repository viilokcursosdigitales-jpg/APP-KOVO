import { useEffect, useState } from 'react';
import { ds } from '../design-system/ds';
import { DEFAULT_PLANS, PLAN_INCLUDES, fetchPlans, startCheckout, type BillingPlan, type PlanKey } from '../utils/billing';

const fmtUsd = (n: number) => (Number.isInteger(n) ? `${n}` : n.toFixed(2));

function PlanCard({ plan, busy, onPick }: { plan: BillingPlan; busy: PlanKey | null; onPick: (k: PlanKey) => void }) {
  const isBusy = busy === plan.key;
  const isAnnual = plan.months === 12;
  return (
    <div
      style={{
        position: 'relative',
        flex: '1 1 200px',
        minWidth: 200,
        background: ds.bgCard,
        border: `${plan.popular ? 2 : 1}px solid ${plan.popular ? ds.brand : ds.borderCard}`,
        borderRadius: 12,
        padding: '22px 18px 18px',
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
      }}
    >
      {plan.popular ? (
        <span
          style={{
            position: 'absolute',
            top: -11,
            left: '50%',
            transform: 'translateX(-50%)',
            background: ds.brand,
            color: ds.textOnBrand,
            fontSize: 11,
            fontWeight: 700,
            padding: '3px 10px',
            borderRadius: 999,
            whiteSpace: 'nowrap',
            letterSpacing: 0.3,
          }}
        >
          MÁS POPULAR
        </span>
      ) : null}

      <div style={{ fontSize: 15, fontWeight: 700, color: ds.textPrimary }}>{plan.label}</div>
      <div style={{ fontSize: 12, color: ds.textMuted, minHeight: 16 }}>
        {plan.trialDays ? `${plan.trialDays} días gratis con tarjeta` : isAnnual ? '3 meses gratis' : plan.savingsPct ? `Ahorra ${plan.savingsPct} %` : ''}
      </div>

      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 8 }}>
        <span style={{ fontSize: 28, fontWeight: 700, color: ds.textPrimary }}>{fmtUsd(plan.price)} USD</span>
        {plan.listPrice ? (
          <span style={{ fontSize: 14, color: ds.textHint, textDecoration: 'line-through' }}>{fmtUsd(plan.listPrice)} USD</span>
        ) : null}
      </div>
      <div style={{ fontSize: 12, color: ds.textSecondary }}>
        {plan.months === 1 ? 'al mes, por empresa' : `cada ${plan.months} meses · ${fmtUsd(plan.monthlyEquivalent)} USD/mes por empresa`}
      </div>

      <div style={{ flex: 1, minHeight: 10 }} />
      <button
        type="button"
        disabled={!plan.available || busy !== null}
        onClick={() => onPick(plan.key)}
        style={{
          marginTop: 12,
          padding: '10px 14px',
          borderRadius: 8,
          border: plan.popular ? 'none' : `1px solid ${ds.brand}`,
          background: !plan.available ? ds.bgSubtle : plan.popular ? ds.brand : ds.bgCard,
          color: !plan.available ? ds.textHint : plan.popular ? ds.textOnBrand : ds.brand,
          fontSize: 13,
          fontWeight: 700,
          cursor: !plan.available ? 'not-allowed' : busy ? 'wait' : 'pointer',
          fontFamily: ds.font,
        }}
      >
        {!plan.available
          ? 'Próximamente'
          : isBusy
            ? 'Abriendo pago…'
            : plan.trialDays
              ? `Empezar ${plan.trialDays} días gratis`
              : `Pagar ${fmtUsd(plan.price)} USD`}
      </button>
    </div>
  );
}

/** Ventana con los 4 plazos de la oferta por empresa. */
export function PlanPickerModal({ onClose }: { onClose: () => void }) {
  const [plans, setPlans] = useState<BillingPlan[]>(DEFAULT_PLANS);
  const [busy, setBusy] = useState<PlanKey | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  const pick = async (key: PlanKey) => {
    setBusy(key);
    setError(null);
    const err = await startCheckout(key);
    if (err) setError(err);
    setBusy(null);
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
          width: 'min(980px, 100%)',
          maxHeight: 'calc(100vh - 32px)',
          overflow: 'auto',
          background: ds.bgApp,
          borderRadius: 16,
          padding: '22px 22px 18px',
          fontFamily: ds.font,
          boxShadow: '0 24px 60px rgba(15, 23, 42, 0.3)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <div>
            <div style={{ fontSize: 20, fontWeight: 700, color: ds.textPrimary }}>Elige tu plan</div>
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

        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 24 }}>
          {plans.map((p) => (
            <PlanCard key={p.key} plan={p} busy={busy} onPick={pick} />
          ))}
        </div>

        {error ? (
          <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 8, background: ds.dangerBg, color: ds.dangerText, fontSize: 13 }}>{error}</div>
        ) : null}

        <div style={{ marginTop: 18, background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 12, padding: '16px 18px' }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: ds.textPrimary, marginBottom: 10 }}>Cada empresa incluye</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '8px 18px' }}>
            {PLAN_INCLUDES.map((item) => (
              <div key={item} style={{ display: 'flex', gap: 8, fontSize: 13, color: ds.textSecondary, lineHeight: 1.4 }}>
                <span style={{ color: ds.successText, fontWeight: 700 }}>✓</span>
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
