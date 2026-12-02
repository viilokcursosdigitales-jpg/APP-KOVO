import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { ds } from '../design-system/ds';
import { PlanPickerModal } from './PlanPickerModal';

/**
 * Abre la ventana de planes si la empresa no tiene plan; badge si ya es Pro (u Enterprise).
 */
export function UpgradeButton() {
  const { organization } = useAuth();
  const [pickerOpen, setPickerOpen] = useState(false);
  if (!organization) return null;

  if (organization.plan === 'free') {
    const disabled = false;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
        {pickerOpen ? <PlanPickerModal onClose={() => setPickerOpen(false)} /> : null}
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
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
          Ver planes · desde 15 USD/mes
        </button>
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
