import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { ds } from '../design-system/ds';
import { primaryButton } from '../pages/authStyles';
import { startCheckout } from '../utils/billing';
import { NEW_COMPANY_KEY } from './BusinessSetup';
import { CHOOSE_COMPANY_KEY } from './CompanyChooser';
import { FullScreen, fullCard, fullLink } from './FullScreen';

/**
 * Paso 2: pago obligatorio, a pantalla completa. La tarjeta se escribe en el pago de Whop.
 * Mientras está abierta revisa si Whop ya confirmó (por si el cliente volvió sin recargar).
 */
export function ActivateCompany({ onRefresh }: { onRefresh: () => void }) {
  const { organization, logout } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [tries, setTries] = useState(0);
  const [returned] = useState(() => new URLSearchParams(window.location.search).get('pago') === 'whop');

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

  const row = { display: 'flex', justifyContent: 'space-between', gap: 12, padding: '10px 0', fontSize: 14 } as const;

  return (
    <FullScreen title="Activa tu cuenta" subtitle="20 USD al mes. Cancela cuando quieras.">
      <div style={fullCard}>
        {returned ? (
          <div role="status" style={{ fontSize: 13, textAlign: 'center', marginBottom: 10 }}>
            Estamos confirmando tu pago. Puede tardar un momento.
          </div>
        ) : null}
        <div style={{ ...row, borderBottom: `1px solid ${ds.borderCard}` }}>
          <span>Plan mensual por empresa</span>
          <span>20 USD</span>
        </div>
        <div style={{ ...row, fontWeight: 700, marginBottom: 12 }}>
          <span>Hoy pagas</span>
          <span>20 USD</span>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void pay()}
          style={{ ...primaryButton, width: '100%', background: '#0b0b0c', borderRadius: 999, cursor: busy ? 'wait' : 'pointer' }}
        >
          {busy ? 'Abriendo el pago…' : 'Ir al pago seguro'}
        </button>
        {error ? (
          <div role="alert" style={{ marginTop: 10, fontSize: 13, color: ds.dangerText, textAlign: 'center' }}>
            {error}
          </div>
        ) : null}
        <div style={{ marginTop: 12, fontSize: 13, color: ds.textMuted, textAlign: 'center', lineHeight: 1.5 }}>
          ¿Tienes un código de descuento? Escríbelo en la página de pago.
        </div>
        <div style={{ marginTop: 12, display: 'flex', flexWrap: 'wrap', gap: 16, justifyContent: 'center' }}>
          <button
            type="button"
            style={fullLink}
            onClick={() => {
              setTries(0);
              onRefresh();
            }}
          >
            Ya pagué, revisar
          </button>
          <button
            type="button"
            style={fullLink}
            onClick={() => {
              sessionStorage.setItem(CHOOSE_COMPANY_KEY, '1');
              window.location.reload();
            }}
          >
            Mis empresas
          </button>
          <button type="button" style={fullLink} onClick={logout}>
            Cerrar sesión
          </button>
        </div>
      </div>
    </FullScreen>
  );
}
