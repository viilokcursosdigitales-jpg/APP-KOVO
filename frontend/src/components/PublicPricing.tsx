import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IconCheck } from '@tabler/icons-react';
import { DEFAULT_PLANS, PLAN_ACCENTS, PLAN_INCLUDES, savePlanInterest, type PlanKey } from '../utils/billing';
import { PlanCards } from './PlanCards';
import { useAuth } from '../auth/AuthContext';
import { scrollToSignupFormIfHere } from '../utils/signup';

/** Precios en la web pública: se elige un plazo y se crea la cuenta. */
export function PublicPricing({ title = true }: { title?: boolean }) {
  const navigate = useNavigate();
  const [selected, setSelected] = useState<PlanKey>('semiannual');
  const plan = DEFAULT_PLANS.find((p) => p.key === selected) || DEFAULT_PLANS[0];
  const accent = PLAN_ACCENTS[plan.key];

  const { isAuthenticated } = useAuth();

  const start = () => {
    savePlanInterest(plan.key);
    // Con sesión abierta, el plan se elige dentro de la app (Configuración).
    if (isAuthenticated) {
      navigate('/configuracion');
      return;
    }
    if (scrollToSignupFormIfHere()) return;
    navigate('/register');
  };

  return (
    <div style={{ maxWidth: 1120, margin: '0 auto' }}>
      {title ? (
        <>
          <h2
            style={{
              textAlign: 'center',
              margin: '0 0 10px',
              fontSize: 'clamp(26px, 3.4vw, 38px)',
              fontWeight: 800,
              color: '#1f2329',
              letterSpacing: '-0.02em',
            }}
          >
            Un precio por empresa. <span style={{ color: '#7322ec' }}>Sin sorpresas.</span>
          </h2>
          <p style={{ textAlign: 'center', margin: '0 auto 40px', fontSize: 16, color: '#5b6270', maxWidth: 600 }}>
            Elige cuánto tiempo quieres pagar por adelantado: entre más largo, más ahorras. El plan mensual empieza con 3
            días gratis.
          </p>
        </>
      ) : null}

      <div style={{ background: '#fff', borderRadius: 22, padding: 'clamp(18px, 3vw, 30px)', boxShadow: '0 10px 40px rgba(115,34,236,0.08)' }}>
        <PlanCards plans={DEFAULT_PLANS} selected={selected} onSelect={setSelected} showTrial />

        <div
          style={{
            marginTop: 24,
            display: 'flex',
            flexWrap: 'wrap',
            gap: 16,
            alignItems: 'center',
            justifyContent: 'space-between',
            borderTop: '1px solid #eef0f3',
            paddingTop: 20,
          }}
        >
          <div style={{ fontSize: 15, color: '#1f2329' }}>
            Elegiste <b>{plan.label}</b>:{' '}
            <b style={{ color: accent }}>
              {plan.price} USD {plan.months === 1 ? 'al mes' : `cada ${plan.months} meses`}
            </b>{' '}
            por empresa{plan.trialDays ? ', con 3 días gratis para empezar' : ''}.
          </div>
          <button
            type="button"
            onClick={start}
            style={{
              padding: '14px 26px',
              borderRadius: 999,
              border: 'none',
              background: accent,
              color: '#fff',
              fontWeight: 800,
              fontSize: 15,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            {plan.trialDays ? 'Empezar 3 días gratis →' : `Empezar con ${plan.label} →`}
          </button>
        </div>
      </div>

      <div
        style={{
          marginTop: 24,
          borderRadius: 22,
          padding: 'clamp(18px, 3vw, 28px)',
          background: '#fff',
          border: '1px solid #eef0f3',
        }}
      >
        <div style={{ fontSize: 18, fontWeight: 800, color: '#1f2329', marginBottom: 16 }}>Cada empresa incluye</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '12px 26px' }}>
          {PLAN_INCLUDES.map((item) => (
            <div key={item} style={{ display: 'flex', gap: 10, fontSize: 15, color: '#1f2329', lineHeight: 1.45 }}>
              <IconCheck size={20} stroke={2.6} style={{ color: '#12a150', flexShrink: 0, marginTop: 1 }} />
              {item}
            </div>
          ))}
        </div>
        <div style={{ fontSize: 14, color: '#5b6270', marginTop: 16 }}>
          ¿Tienes otra tienda o marca? Cada empresa adicional cuesta lo mismo: 20 USD/mes o su plazo con descuento. Sin
          permanencia: cancelas cuando quieras.
        </div>
      </div>
    </div>
  );
}
