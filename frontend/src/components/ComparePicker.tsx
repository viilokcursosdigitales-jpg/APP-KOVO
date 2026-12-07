import { useEffect, useRef, useState } from 'react';
import { ds } from '../design-system/ds';
import { IconCalendar } from '../design-system/icons';
import { COMPARE_MODES, compareLabel, compareRange, fmtKey, type CompareMode } from '../utils/dateRange';

/**
 * "En comparación con" (estilo Pancake POS): botón con el período con el que se comparan
 * las cifras; al abrirlo se elige entre período anterior, mes pasado, año pasado o no comparar.
 */
export function ComparePicker({
  range,
  value,
  onChange,
  label = 'En comparación con',
  modes = COMPARE_MODES,
}: {
  range: { from: string; to: string };
  value: CompareMode;
  onChange: (v: CompareMode) => void;
  label?: string | null;
  /** Opciones que se ofrecen (por defecto, todas). */
  modes?: CompareMode[];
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
    <div ref={rootRef} style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 10 }}>
      {label ? <span style={{ fontSize: 13, fontWeight: 600, color: ds.textPrimary }}>{label}</span> : null}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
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
        <IconCalendar size={15} />
        {compareLabel(range, value)}
      </button>
      {open ? (
        <div
          role="listbox"
          style={{
            position: 'absolute',
            top: 'calc(100% + 8px)',
            left: label ? 'auto' : 0,
            right: label ? 0 : 'auto',
            zIndex: 60,
            minWidth: 280,
            background: ds.bgCard,
            border: `1px solid ${ds.borderCard}`,
            borderRadius: 12,
            boxShadow: '0 18px 48px rgba(15, 23, 42, 0.18)',
            padding: '6px 0',
            fontFamily: ds.font,
          }}
        >
          {modes.map((m) => {
            const active = m === value;
            const r = compareRange(range, m);
            return (
              <button
                key={m}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(m);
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
                {compareLabel(range, m)}
                {r ? (
                  <span style={{ display: 'block', fontSize: 12, fontWeight: 400, color: ds.textMuted, marginTop: 2 }}>
                    {fmtKey(r.from)} – {fmtKey(r.to)}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
