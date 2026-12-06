/** Piezas visuales compartidas por los tableros de productos físicos. */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ds } from '../design-system/ds';
import { card } from './format';

export function Grid({ children, min = 200 }: { children: ReactNode; min?: number }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${min}px, 1fr))`, gap: 12 }}>{children}</div>
  );
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, margin: '22px 0 10px' }}>
      <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600, color: ds.textPrimary }}>{children}</h2>
      {right}
    </div>
  );
}

/** Cifra con etiqueta y, si hay periodo anterior, la variación. */
export function Stat({
  label,
  value,
  hint,
  cur,
  prev,
  inverse,
  tone,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  cur?: number | null;
  prev?: number | null;
  /** true si subir es malo (gastos, devoluciones). */
  inverse?: boolean;
  tone?: 'good' | 'bad' | null;
}) {
  let delta: ReactNode = null;
  if (cur != null && prev != null && prev !== 0 && Number.isFinite(cur) && Number.isFinite(prev)) {
    const x = ((cur - prev) / Math.abs(prev)) * 100;
    if (Number.isFinite(x)) {
      const good = Math.abs(x) < 0.5 ? null : inverse ? x < 0 : x > 0;
      delta = (
        <span style={{ fontSize: 12, color: good == null ? ds.textMuted : good ? ds.successText : ds.dangerText }}>
          {Math.abs(x) < 0.5 ? '= igual' : `${x > 0 ? '▲' : '▼'} ${Math.abs(x).toFixed(0)} %`} vs periodo anterior
        </span>
      );
    }
  }
  return (
    <div style={card}>
      <div style={{ fontSize: 12, color: ds.textSecondary, marginBottom: 6 }}>{label}</div>
      <div
        style={{
          fontSize: 22,
          fontWeight: 700,
          lineHeight: 1.15,
          color: tone === 'bad' ? ds.dangerText : tone === 'good' ? ds.successText : ds.textPrimary,
        }}
      >
        {value}
      </div>
      {delta ? <div style={{ marginTop: 6 }}>{delta}</div> : null}
      {hint ? <div style={{ marginTop: 6, fontSize: 12, color: ds.textMuted, lineHeight: 1.4 }}>{hint}</div> : null}
    </div>
  );
}

export function Pill({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'good' | 'warn' | 'bad' | 'info' }) {
  const map = {
    neutral: { bg: ds.bgSubtle, fg: ds.textSecondary },
    good: { bg: ds.successBg, fg: ds.successText },
    warn: { bg: ds.warningBg, fg: ds.warningText },
    bad: { bg: ds.dangerBg, fg: ds.dangerText },
    info: { bg: ds.infoBg, fg: ds.infoText },
  }[tone];
  return (
    <span
      style={{
        display: 'inline-block',
        fontSize: 11,
        fontWeight: 600,
        background: map.bg,
        color: map.fg,
        borderRadius: 999,
        padding: '3px 9px',
        whiteSpace: 'nowrap',
      }}
    >
      {children}
    </span>
  );
}

export function PeriodSelect<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <select
      aria-label="Periodo"
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      style={{
        padding: '8px 12px',
        borderRadius: 10,
        border: `1px solid ${ds.borderCard}`,
        background: ds.bgCard,
        color: ds.textPrimary,
        fontSize: 13,
      }}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' | 'bad' }) {
  const map = {
    info: { bg: ds.infoBg, fg: ds.infoText },
    warn: { bg: ds.warningBg, fg: ds.warningText },
    bad: { bg: ds.dangerBg, fg: ds.dangerText },
  }[tone];
  return (
    <div style={{ background: map.bg, color: map.fg, borderRadius: 12, padding: '10px 14px', fontSize: 13, lineHeight: 1.45, marginBottom: 12 }}>
      {children}
    </div>
  );
}

export function LinkButton({ to, children, primary }: { to: string; children: ReactNode; primary?: boolean }) {
  return (
    <Link
      to={to}
      style={{
        display: 'inline-block',
        padding: '8px 14px',
        borderRadius: 10,
        fontSize: 13,
        fontWeight: 600,
        textDecoration: 'none',
        background: primary ? ds.brand : 'transparent',
        color: primary ? ds.textOnBrand : ds.brand,
        border: `1px solid ${primary ? ds.brand : ds.borderCard}`,
      }}
    >
      {children}
    </Link>
  );
}
