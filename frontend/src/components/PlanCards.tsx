import { IconCheck } from '@tabler/icons-react';
import { PLAN_ACCENTS, planTagline, type BillingPlan, type PlanKey } from '../utils/billing';

const fmtUsd = (n: number) => (Number.isInteger(n) ? `${n}` : n.toFixed(2));

const CSS = `
  .kovo-plan-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; }
  @media (max-width: 980px) { .kovo-plan-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @media (max-width: 520px) { .kovo-plan-grid { grid-template-columns: 1fr; } }
  .kovo-plan-card { transition: box-shadow .18s ease, transform .18s ease, border-color .18s ease; }
  .kovo-plan-card:not([aria-disabled="true"]):hover { transform: translateY(-3px); }
`;

type Props = {
  plans: BillingPlan[];
  selected: PlanKey | null;
  onSelect: (key: PlanKey) => void;
  /** Muestra los días gratis del mensual (solo si la persona aún no usó la prueba). */
  showTrial: boolean;
  /** Plan que ya tiene pagado: se ve pero no se puede elegir. */
  currentPlan?: PlanKey | null;
  /** Plan sin configurar todavía: se ve como «Próximamente». */
  isUnavailable?: (plan: BillingPlan) => boolean;
};

/** Tarjetas de los 4 plazos. Se elige una con clic; la elegida toma el color de su plan. */
export function PlanCards({ plans, selected, onSelect, showTrial, currentPlan = null, isUnavailable }: Props) {
  return (
    <div className="kovo-plan-grid" role="radiogroup" aria-label="Planes de Kovo">
      <style>{CSS}</style>
      {plans.map((p) => {
        const accent = PLAN_ACCENTS[p.key];
        const isCurrent = currentPlan === p.key;
        const unavailable = !isCurrent && Boolean(isUnavailable && isUnavailable(p));
        const disabled = isCurrent || unavailable;
        const isSel = selected === p.key && !disabled;
        return (
          <div
            key={p.key}
            role="radio"
            aria-label={`${p.label}: ${fmtUsd(p.price)} USD`}
            aria-checked={isSel}
            aria-disabled={disabled}
            tabIndex={disabled ? -1 : 0}
            className="kovo-plan-card"
            onClick={() => !disabled && onSelect(p.key)}
            onKeyDown={(e) => {
              if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                onSelect(p.key);
              }
            }}
            style={{
              position: 'relative',
              background: '#fff',
              borderRadius: 16,
              border: `2px solid ${isSel ? accent : '#e6e8ec'}`,
              boxShadow: isSel ? `0 14px 34px ${accent}33` : '0 6px 22px rgba(17, 24, 39, 0.06)',
              padding: '0 0 18px',
              cursor: disabled ? 'not-allowed' : 'pointer',
              opacity: disabled ? 0.62 : 1,
              overflow: 'visible',
              outline: 'none',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div style={{ height: 6, background: accent, borderRadius: '14px 14px 0 0' }} />
            {p.popular ? (
              <span
                style={{
                  position: 'absolute',
                  top: -13,
                  left: '50%',
                  transform: 'translateX(-50%)',
                  background: PLAN_ACCENTS.semiannual,
                  color: '#fff',
                  fontSize: 11,
                  fontWeight: 800,
                  padding: '4px 12px',
                  borderRadius: '8px 8px 0 0',
                  whiteSpace: 'nowrap',
                  letterSpacing: 0.3,
                }}
              >
                MÁS POPULAR
              </span>
            ) : null}
            <span
              aria-hidden
              style={{
                position: 'absolute',
                top: 18,
                right: 16,
                width: 22,
                height: 22,
                borderRadius: 999,
                border: `2px solid ${isSel ? accent : '#d0d4db'}`,
                background: isSel ? accent : '#fff',
                display: 'grid',
                placeItems: 'center',
              }}
            >
              {isSel ? <IconCheck size={14} stroke={3} color="#fff" /> : null}
            </span>

            <div style={{ padding: '18px 18px 0', display: 'flex', flexDirection: 'column', gap: 4, flex: 1 }}>
              <div style={{ fontSize: 17, fontWeight: 700, color: '#1f2329' }}>{p.label}</div>
              <div style={{ fontSize: 12, fontWeight: 700, color: accent }}>
                {isCurrent ? 'Tu plan actual' : unavailable ? 'Próximamente' : planTagline(p, showTrial)}
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 30, fontWeight: 800, color: '#1f2329', letterSpacing: '-0.02em' }}>
                  {fmtUsd(p.price)} USD
                </span>
                {p.listPrice ? (
                  <span style={{ fontSize: 14, color: '#9aa0a8', textDecoration: 'line-through' }}>{fmtUsd(p.listPrice)} USD</span>
                ) : null}
              </div>
              <div style={{ fontSize: 13, color: '#6b7280' }}>
                {p.months === 1 ? 'al mes, por empresa' : `cada ${p.months} meses · ${fmtUsd(p.monthlyEquivalent)} USD/mes`}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
