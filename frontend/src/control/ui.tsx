/** Piezas visuales propias de «Control de gestión». */
import type { CSSProperties, ReactNode } from 'react';
import { ds } from '../design-system/ds';
import { card, td, th } from '../fisico/format';

export function Page({ children }: { children: ReactNode }) {
  return <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>{children}</div>;
}

export function Bar({ children, right }: { children?: ReactNode; right?: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
      {children}
      {right ? <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>{right}</div> : null}
    </div>
  );
}

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section style={card}>
      {title ? <h2 style={{ margin: '0 0 10px', fontSize: 15, fontWeight: 600, color: ds.textPrimary }}>{title}</h2> : null}
      {children}
    </section>
  );
}

export function Table({ head, rows, empty }: { head: ReactNode[]; rows: ReactNode[][]; empty?: string }) {
  if (!rows.length) return <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary }}>{empty || 'Sin datos.'}</p>;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i} style={th}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, k) => (
                <td key={k} style={td}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Tabs<T extends string>({ items, value, onChange }: { items: [T, string][]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="tablist" style={{ display: 'flex', gap: 4, borderBottom: `1px solid ${ds.borderCard}` }}>
      {items.map(([id, label]) => {
        const on = id === value;
        const st: CSSProperties = {
          padding: '9px 18px',
          fontSize: 13,
          fontWeight: on ? 600 : 500,
          background: 'transparent',
          border: 'none',
          borderBottom: `3px solid ${on ? ds.brand : 'transparent'}`,
          color: on ? ds.brand : ds.textSecondary,
          cursor: 'pointer',
        };
        return (
          <button key={id} type="button" role="tab" aria-selected={on} style={st} onClick={() => onChange(id)}>
            {label}
          </button>
        );
      })}
    </div>
  );
}
