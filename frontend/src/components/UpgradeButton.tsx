import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { ds } from '../design-system/ds';
import { PLAN_COPY, startCheckout } from '../utils/billing';

/**
 * CTA Hotmart: upgrade si el plan es free; badge si ya es Pro (u Enterprise).
 */
export function UpgradeButton() {
  const { organization } = useAuth();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!organization) return null;

  if (organization.plan === 'free') {
    const disabled = opening;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
        <button
          type="button"
          disabled={disabled}
          onClick={async () => {
            setOpening(true);
            setError(null);
            const err = await startCheckout();
            if (err) setError(err);
            setOpening(false);
          }}
          style={{
            padding: '10px 18px',
            borderRadius: 10,
            border: 'none',
            background: disabled ? ds.borderCard : ds.brand,
            color: disabled ? ds.textMuted : '#fff',
            fontWeight: 700,
            fontSize: 14,
            cursor: disabled ? 'not-allowed' : 'pointer',
          }}
        >
          {opening ? 'Abriendo pago…' : `Pasar a plan Pro · ${PLAN_COPY.price}`}
        </button>
        {error ? <span style={{ fontSize: 11, color: ds.dangerText }}>{error}</span> : null}
      </div>
    );
  }

  if (organization.plan === 'pro') {
    return (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          padding: '8px 14px',
          borderRadius: 10,
          background: '#dcfce7',
          color: '#14532d',
          fontWeight: 700,
          fontSize: 13,
          border: '1px solid #86efac',
        }}
      >
        Plan Pro ✓
      </span>
    );
  }

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '8px 14px',
        borderRadius: 10,
        background: '#e0e7ff',
        color: '#312e81',
        fontWeight: 700,
        fontSize: 13,
        border: '1px solid #a5b4fc',
      }}
    >
      Plan Enterprise ✓
    </span>
  );
}
