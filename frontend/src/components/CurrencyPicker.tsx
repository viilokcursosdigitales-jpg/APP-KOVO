import { useEffect, useRef, useState } from 'react';
import { ds } from '../design-system/ds';
import { IconChevronDown } from '../design-system/icons';

/**
 * "Moneda" (estilo Pancake POS): botón con la moneda en que se ven las cifras; al abrirlo se elige otra.
 * Abajo enseña la tasa usada, para que se sepa de dónde sale la conversión.
 */
export function CurrencyPicker({
  value,
  options,
  onChange,
  note,
}: {
  value: string;
  options: Array<{ code: string; label: string }>;
  onChange: (code: string) => void;
  /** Texto pequeño al pie del menú (p. ej. la tasa de cambio usada). */
  note?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} style={{ position: 'relative' }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Moneda"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 8,
          padding: '8px 14px',
          borderRadius: 8,
          border: `1px solid ${open ? ds.brand : ds.borderCard}`,
          background: ds.bgCard,
          color: ds.textPrimary,
          fontSize: 13,
          cursor: 'pointer',
          fontFamily: ds.font,
          whiteSpace: 'nowrap',
        }}
      >
        Moneda: <strong style={{ fontWeight: 600 }}>{value}</strong>
        <IconChevronDown size={14} />
      </button>
      {open ? (
        <div
          role="listbox"
          style={{
            position: 'absolute',
            top: 'calc(100% + 8px)',
            right: 0,
            zIndex: 60,
            minWidth: 240,
            background: ds.bgCard,
            border: `1px solid ${ds.borderCard}`,
            borderRadius: 12,
            boxShadow: '0 18px 48px rgba(15, 23, 42, 0.18)',
            padding: '6px 0',
            fontFamily: ds.font,
          }}
        >
          {options.map((o) => {
            const active = o.code === value;
            return (
              <button
                key={o.code}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(o.code);
                  setOpen(false);
                }}
                style={{
                  display: 'block',
                  width: '100%',
                  textAlign: 'left',
                  padding: '10px 16px',
                  border: 'none',
                  background: active ? ds.brandBg : 'transparent',
                  color: active ? ds.brand : ds.textPrimary,
                  fontWeight: active ? 600 : 400,
                  fontSize: 13,
                  cursor: 'pointer',
                  fontFamily: ds.font,
                }}
              >
                <strong style={{ fontWeight: 600 }}>{o.code}</strong> · {o.label}
              </button>
            );
          })}
          {note ? (
            <div style={{ borderTop: `1px solid ${ds.borderRow}`, marginTop: 6, padding: '8px 16px 4px', fontSize: 12, color: ds.textMuted, lineHeight: 1.5 }}>
              {note}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
