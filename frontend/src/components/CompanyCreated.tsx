import { useNavigate } from 'react-router-dom';
import { IconCircleCheck } from '@tabler/icons-react';
import { useAuth } from '../auth/AuthContext';
import { normalizeBusinessModel } from '../businessModels';
import { ds } from '../design-system/ds';
import { primaryButton } from '../pages/authStyles';

/** Paso 4: empresa activada; invita a conectar las cuentas para ver los primeros números. */
export function CompanyCreated({ onDone }: { onDone: () => void }) {
  const { organization } = useAuth();
  const navigate = useNavigate();
  const physical = normalizeBusinessModel(organization?.business_model) === 'fisico';
  const steps = [
    ...(physical ? [{ label: 'Conectar Shopify', to: '/canales?tab=shopify' }] : []),
    { label: 'Conectar Meta (anuncios)', to: '/conexion-meta' },
    { label: 'Conectar Pancake (chats)', to: '/conexion-pancake' },
    { label: 'Subir el logo de tu empresa', to: '/settings' },
  ];

  function go(to: string) {
    onDone();
    navigate(to);
  }

  return (
    <div
      style={{
        maxWidth: 440,
        width: '100%',
        margin: '0 auto',
        background: ds.bgCard,
        border: `1px solid ${ds.borderCard}`,
        borderRadius: 14,
        padding: '28px 24px',
      }}
    >
      <div style={{ textAlign: 'center' }}>
        <div style={{ color: '#12a150' }}>
          <IconCircleCheck size={44} />
        </div>
        <h1 style={{ margin: '8px 0 6px', fontSize: 20, color: ds.textPrimary }}>¡Felicidades! Empresa creada</h1>
        <p style={{ margin: '0 0 16px', fontSize: 14, color: ds.textSecondary }}>Conecta tus cuentas para ver tus primeros números.</p>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
        {steps.map((s) => (
          <button
            key={s.to}
            type="button"
            onClick={() => go(s.to)}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 12,
              padding: '11px 14px',
              borderRadius: 10,
              border: `1px solid ${ds.borderCard}`,
              background: ds.bgCard,
              color: ds.textPrimary,
              font: 'inherit',
              fontSize: 14,
              textAlign: 'left',
              cursor: 'pointer',
            }}
          >
            <span>{s.label}</span>
            <span aria-hidden style={{ color: ds.brand }}>→</span>
          </button>
        ))}
      </div>
      <button type="button" style={{ ...primaryButton, cursor: 'pointer' }} onClick={() => go('/inicio')}>
        Ir a mi empresa
      </button>
    </div>
  );
}
