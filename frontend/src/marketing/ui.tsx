import type { ReactNode } from 'react';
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
