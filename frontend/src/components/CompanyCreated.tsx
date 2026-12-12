import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IconCircleCheck, IconClock } from '@tabler/icons-react';
import { ds } from '../design-system/ds';
import { primaryButton } from '../pages/authStyles';
import { startCheckout } from '../utils/billing';

/**
 * Al volver del pago: felicita cuando Whop confirma. Mientras no, revisa cada pocos segundos
 * y deja volver a abrir el pago por si se cerró sin terminar.
 */
export function CompanyCreated({ active, onRefresh, onDone }: { active: boolean; onRefresh: () => void; onDone: () => void }) {
  const [error, setError] = useState('');
  const [tries, setTries] = useState(0);
  const navigate = useNavigate();

  useEffect(() => {
    if (active || tries >= 20) return;
    const t = window.setTimeout(() => {
      setTries((n) => n + 1);
      onRefresh();
    }, 4000);
    return () => window.clearTimeout(t);
  }, [active, tries, onRefresh]);

  return (
    <div
      style={{
        maxWidth: 440,
        width: '100%',
        margin: '0 auto',
        textAlign: 'center',
        background: ds.bgCard,
        border: `1px solid ${ds.borderCard}`,
        borderRadius: 14,
        padding: '28px 24px',
      }}
    >
      <div style={{ color: active ? '#12a150' : ds.textMuted }}>{active ? <IconCircleCheck size={44} /> : <IconClock size={44} />}</div>
      <h1 style={{ margin: '8px 0 6px', fontSize: 20, color: ds.textPrimary }}>
        {active ? '¡Felicidades! Empresa creada' : 'Falta activar tu pago'}
      </h1>
      <p style={{ margin: '0 0 18px', fontSize: 14, color: ds.textSecondary }}>
        {active
          ? 'Ya tienes acceso a todo.'
          : 'Si ya pagaste, espera unos segundos mientras lo confirmamos. Si no, activa tus 3 días gratis.'}
      </p>
      {error ? (
        <p role="alert" style={{ margin: '0 0 12px', fontSize: 13, color: ds.dangerText }}>
          {error}
        </p>
      ) : null}
      {active ? (
        <button
          type="button"
          style={{ ...primaryButton, cursor: 'pointer' }}
          onClick={() => {
            onDone();
            navigate('/inicio');
          }}
        >
          Ir a mi empresa
        </button>
      ) : (
        <>
          <button
            type="button"
            style={{ ...primaryButton, cursor: 'pointer' }}
            onClick={() => void startCheckout('monthly').then((e) => setError(e ?? ''))}
          >
            Activar mis 3 días gratis
          </button>
          <button
            type="button"
            style={{ marginTop: 12, border: 'none', background: 'none', color: ds.brand, cursor: 'pointer', font: 'inherit', fontSize: 13 }}
            onClick={() => {
              setTries(0);
              onRefresh();
            }}
          >
            Ya pagué, revisar
          </button>
        </>
      )}
    </div>
  );
}
