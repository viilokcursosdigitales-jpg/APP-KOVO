import type { CSSProperties, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useModuleHeader } from '../design-system/moduleHeaderContext';
import { ds } from '../design-system/ds';
import { Notice } from '../fisico/ui';

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: ds.textSecondary }}>
      <span style={{ fontWeight: 600 }}>{label}</span>
      {children}
      {hint ? <span style={{ fontSize: 11, color: ds.textMuted }}>{hint}</span> : null}
    </label>
  );
}

export function Header({ title, sub, right }: { title: string; sub: string; right?: ReactNode }) {
  const bar = useModuleHeader(title, sub);
  if (bar) return bar.slot && right ? createPortal(right, bar.slot) : null;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 12 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 20, color: ds.textPrimary }}>{title}</h1>
        <p style={{ margin: '4px 0 0', fontSize: 13, color: ds.textSecondary }}>{sub}</p>
      </div>
      {right ? <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>{right}</div> : null}
    </div>
  );
}

export function Loading({ error, ready, children }: { error: string; ready: boolean; children: ReactNode }) {
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!ready) return <p style={{ fontSize: 13, color: ds.textSecondary }}>Cargando…</p>;
  return <>{children}</>;
}

const DATE_OK = { date: /^\d{4}-\d{2}-\d{2}$/, month: /^\d{4}-\d{2}$/ };

/** Fecha o mes con año de 4 cifras: el selector del navegador deja escribir años de 5 o 6 cifras ("20026"). */
export function DateInput({
  value,
  onChange,
  type = 'date',
  style,
  disabled,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  type?: 'date' | 'month';
  style?: CSSProperties;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <input
      type={type}
      style={style}
      value={value}
      disabled={disabled}
      aria-label={label}
      min={type === 'date' ? '2000-01-01' : '2000-01'}
      max={type === 'date' ? '2099-12-31' : '2099-12'}
      onChange={(e) => {
        const v = e.target.value;
        if (v === '' || DATE_OK[type].test(v)) onChange(v);
      }}
    />
  );
}

/** Hueco del tamaño de una tarjeta al final de cada columna mientras se arrastra: da margen para soltar. */
export function DropSlot({ active }: { active: boolean }) {
  return (
    <div
      aria-hidden
      style={{
        minHeight: 76,
        borderRadius: 10,
        border: `2px dashed ${active ? 'var(--color-brand)' : 'rgba(100, 116, 139, 0.45)'}`,
        background: active ? 'rgba(29, 91, 216, 0.10)' : 'transparent',
        color: active ? 'var(--color-brand)' : ds.textMuted,
        display: 'grid',
        placeItems: 'center',
        fontSize: 12,
        fontWeight: 600,
        transition: 'background 0.12s ease, border-color 0.12s ease',
      }}
    >
      Suelta aquí
    </div>
  );
}
