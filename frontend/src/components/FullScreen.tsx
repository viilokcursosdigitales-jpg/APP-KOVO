import type { CSSProperties, ReactNode } from 'react';
import { ds } from '../design-system/ds';

export const fullCard: CSSProperties = {
  background: ds.bgCard,
  color: ds.textPrimary,
  borderRadius: 20,
  padding: 22,
  textAlign: 'left',
};

export const fullLink: CSSProperties = {
  border: 'none',
  background: 'none',
  padding: 0,
  color: ds.brand,
  cursor: 'pointer',
  font: 'inherit',
  fontSize: 13,
};

/** Pantalla completa, sin menú: fondo negro con el logo de Kovo arriba a la izquierda. */
export function FullScreen({ title, subtitle, children }: { title?: string; subtitle?: string; children?: ReactNode }) {
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 50,
        overflow: 'auto',
        background: 'radial-gradient(ellipse at 50% 25%, #0f1719 0, #05090a 70%)',
        color: '#ffffff',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '24px 28px 0', fontSize: 24, fontWeight: 700 }}>
        <img src="/brand/kovo-icon-512.png?v=4" alt="" width={34} height={34} style={{ objectFit: 'contain' }} />
        Kovo
      </div>
      <div style={{ width: '100%', maxWidth: 452, margin: '0 auto', padding: '24px 16px 40px', textAlign: 'center' }}>
        {title ? <h1 style={{ margin: '0 0 8px', fontSize: 30, fontWeight: 500, color: '#ffffff' }}>{title}</h1> : null}
        {subtitle ? <p style={{ margin: '0 0 24px', fontSize: 17, color: '#b9c2c4' }}>{subtitle}</p> : null}
        {children}
      </div>
    </div>
  );
}
