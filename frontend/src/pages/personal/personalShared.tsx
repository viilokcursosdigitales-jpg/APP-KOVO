import type { ReactNode } from 'react';
import { ds } from '../../design-system/ds';
import { btn, card, cop, currentMonth, monthLabel, shiftMonth } from './personalApi';

export function Card({ title, children, right }: { title?: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section style={{ ...card, marginBottom: 16 }}>
      {title || right ? (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: ds.textPrimary }}>{title}</h2>
          {right}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Kpi({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'good' | 'bad' }) {
  return (
    <div style={{ ...card, flex: '1 1 180px', minWidth: 0 }}>
      <div style={{ fontSize: 12, color: ds.textMuted }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, marginTop: 2, color: tone === 'good' ? ds.successText : tone === 'bad' ? ds.dangerText : ds.textPrimary }}>{value}</div>
      {hint ? <div style={{ fontSize: 12, color: ds.textMuted, marginTop: 2 }}>{hint}</div> : null}
    </div>
  );
}

export function MonthPicker({ month, onChange }: { month: string; onChange: (m: string) => void }) {
  const isNow = month === currentMonth();
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <button type="button" aria-label="Mes anterior" style={btn} onClick={() => onChange(shiftMonth(month, -1))}>‹</button>
      <span style={{ minWidth: 130, textAlign: 'center', fontSize: 14, fontWeight: 600, textTransform: 'capitalize', color: ds.textPrimary }}>{monthLabel(month)}</span>
      <button type="button" aria-label="Mes siguiente" style={btn} disabled={isNow} onClick={() => onChange(shiftMonth(month, 1))}>›</button>
    </div>
  );
}

export function ErrorNote({ message }: { message: string | null }) {
  return message ? (
    <p role="alert" style={{ margin: '0 0 12px', fontSize: 13, color: ds.dangerText, background: ds.dangerBg, padding: '8px 12px', borderRadius: 8 }}>
      {message}
    </p>
  ) : null;
}

/** Barra horizontal con el valor a la derecha. */
export function BarRow({ label, value, max, color, right }: { label: string; value: number; max: number; color?: string; right?: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '8px 0', fontSize: 13 }}>
      <span style={{ width: 140, color: ds.textPrimary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
      <span style={{ flex: 1, height: 14, background: ds.bgSubtle, borderRadius: 6, overflow: 'hidden' }}>
        <span style={{ display: 'block', height: '100%', width: `${pct}%`, background: color || ds.brand, borderRadius: 6 }} />
      </span>
      <span style={{ width: 120, textAlign: 'right', color: ds.textPrimary }}>{right ?? cop(value)}</span>
    </div>
  );
}

