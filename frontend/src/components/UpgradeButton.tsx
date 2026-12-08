import { useEffect, useState } from 'react';
import { apiFetch } from '../auth/api';
import { useAuth } from '../auth/AuthContext';
import { ds } from '../design-system/ds';
import { DEFAULT_PLANS } from '../utils/billing';
import { PlanPickerModal } from './PlanPickerModal';
import type { SubscriptionStatusPayload } from './SubscriptionBanner';

const badge = (bg: string, color: string, border: string): React.CSSProperties => ({
  display: 'inline-flex',
  alignItems: 'center',
  padding: '8px 14px',
  borderRadius: 10,
  background: bg,
  color,
  fontWeight: 700,
  fontSize: 13,
  border: `1px solid ${border}`,
});

const primaryBtn: React.CSSProperties = {
  padding: '10px 18px',
  borderRadius: 10,
  border: 'none',
  background: ds.brand,
  color: '#fff',
  fontWeight: 700,
  fontSize: 14,
  cursor: 'pointer',
};

const secondaryBtn: React.CSSProperties = {
  padding: '8px 14px',
  borderRadius: 10,
  border: `1px solid ${ds.brand}`,
  background: ds.bgCard,
  color: ds.brand,
  fontWeight: 700,
  fontSize: 13,
  cursor: 'pointer',
};

/**
 * Plan de la empresa en Configuración:
 * sin plan → ver planes; en prueba gratis → pagar ya; con plan → badge y cambiar a otro plazo.
 */
export function UpgradeButton() {
  const { organization } = useAuth();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [sub, setSub] = useState<SubscriptionStatusPayload | null>(null);

  useEffect(() => {
    let alive = true;
    apiFetch('/api/subscription/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (alive && j) setSub(j as SubscriptionStatusPayload);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (!organization) return null;

  const inTrial = sub?.status === 'trial';
  const picker = pickerOpen ? (
    <PlanPickerModal
      onClose={() => setPickerOpen(false)}
      inTrial={inTrial}
      trialDaysLeft={sub?.daysLeft}
      currentPlan={sub?.currentPlan ?? null}
      trialAvailable={Boolean(sub?.trialAvailable)}
    />
  ) : null;

  if (inTrial) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        {picker}
        <span style={badge('#fef3c7', '#92400e', '#fcd34d')}>
          Prueba gratis · {sub?.daysLeft ?? 0} {sub?.daysLeft === 1 ? 'día' : 'días'}
        </span>
        <button type="button" onClick={() => setPickerOpen(true)} style={primaryBtn}>
          Pagar ahora · ver planes
        </button>
      </div>
    );
  }

  if (organization.plan === 'free') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
        {picker}
        <button type="button" onClick={() => setPickerOpen(true)} style={primaryBtn}>
          Ver planes · desde 15 USD/mes
        </button>
      </div>
    );
  }

  if (organization.plan === 'pro') {
    const label = DEFAULT_PLANS.find((p) => p.key === sub?.currentPlan)?.label;
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        {picker}
        <span style={badge('#dcfce7', '#14532d', '#86efac')}>Plan Pro ✓{label ? ` · ${label}` : ''}</span>
        <button type="button" onClick={() => setPickerOpen(true)} style={secondaryBtn}>
          Cambiar plan
        </button>
      </div>
    );
  }

  return <span style={badge('#e0e7ff', '#312e81', '#a5b4fc')}>Plan Enterprise ✓</span>;
}
