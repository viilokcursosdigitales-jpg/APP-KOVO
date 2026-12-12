import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { ds } from '../design-system/ds';
import { primaryButton } from '../pages/authStyles';
import { startCheckout } from '../utils/billing';
import { NEW_COMPANY_KEY } from './BusinessSetup';

const PANEL_TEXT = '#b8c3e0';

/**
 * Paso 3: método de pago obligatorio para empezar la prueba. La tarjeta se escribe en el pago de Whop.
 * Mientras está abierta revisa si Whop ya confirmó (por si el cliente volvió sin recargar).
 */
export function ActivateCompany({ onRefresh }: { onRefresh: () => void }) {
  const { organization } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (organization) localStorage.setItem(NEW_COMPANY_KEY, String(organization.id));
  }, [organization]);

  useEffect(() => {
    if (tries >= 30) return;
    const t = window.setTimeout(() => {
      setTries((n) => n + 1);
      onRefresh();
    }, 5000);
    return () => window.clearTimeout(t);
    // Solo depende del contador: onRefresh cambia en cada render del padre.
  }, [tries]);

  async function pay() {
    setBusy(true);
    setError('');
    const e = await startCheckout('monthly');
    if (e) {
      setError(e);
      setBusy(false);
    }
  }

  const firstCharge = new Date(Date.now() + 3 * 86400000).toLocaleDateString('es', { day: 'numeric', month: 'short' });
  const row = (label: string, value: string, last = false) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '12px 0', borderBottom: last ? 'none' : '1px solid #2c3a66', fontSize: 14 }}>
      <span style={{ color: PANEL_TEXT }}>{label}</span>
      <span style={{ textAlign: 'right' }}>{value}</span>
    </div>
  );

  return (
    <div style={{ maxWidth: 720, width: '100%', margin: '0 auto' }}>
      <h1 style={{ margin: '0 0 14px', fontSize: 20, textAlign: 'center', color: ds.textPrimary }}>
        Tu empresa «{organization?.name}» está lista
      </h1>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 8, background: '#0b1430', borderRadius: 18, padding: 8 }}>
        <div style={{ padding: '18px 16px', color: '#ffffff' }}>
          <div style={{ fontSize: 24, fontWeight: 700, lineHeight: 1.3, marginBottom: 18 }}>Empieza gratis, sigue por 20 USD</div>
          {row('Hoy', '3 días gratis')}
          {row(firstCharge, '20 USD al mes')}
          {row('Siempre', 'Cancela cuando quieras', true)}
        </div>
        <div style={{ background: '#ffffff', color: '#1f2329', borderRadius: 12, padding: 20, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 12 }}>
          <div style={{ fontSize: 14, textAlign: 'center' }}>Agrega tu tarjeta en el pago seguro de Whop para activar la prueba.</div>
          <button type="button" disabled={busy} onClick={() => void pay()} style={{ ...primaryButton, borderRadius: 999, cursor: busy ? 'wait' : 'pointer' }}>
            {busy ? 'Abriendo el pago…' : 'Empezar 3 días gratis'}
          </button>
          {error ? (
            <div role="alert" style={{ fontSize: 13, color: '#b42318', textAlign: 'center' }}>
              {error}
            </div>
          ) : null}
          <div style={{ fontSize: 12, color: '#5b6270', textAlign: 'center', lineHeight: 1.5 }}>
            Hoy pagas 0 USD. Cancela antes del {firstCharge} para evitar cargos.
          </div>
          <button
            type="button"
            onClick={() => {
              setTries(0);
              onRefresh();
            }}
            style={{ border: 'none', background: 'none', color: '#1d5bd8', cursor: 'pointer', font: 'inherit', fontSize: 13 }}
          >
            Ya pagué, revisar
          </button>
        </div>
      </div>
    </div>
  );
}
