import { useEffect, useRef, useState } from 'react';
import { ds } from '../design-system/ds';
import { IconChevronDown } from '../design-system/icons';

export type FilterDef = { id: string; label: string; options: Array<{ value: string; label: string }> };

/**
 * "Agregar filtro" (estilo Pancake POS): un botón que abre los filtros disponibles; cada filtro
 * elegido queda como etiqueta al lado, con su ✕ para quitarlo.
 */
export function FilterMenu({
  filters,
  value,
  onChange,
}: {
  filters: FilterDef[];
  value: Record<string, string>;
  onChange: (v: Record<string, string>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState<string | null>(null);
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

  const current = filters.find((f) => f.id === group) || null;
  const item = (active: boolean): React.CSSProperties => ({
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
  });

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      {filters
        .filter((f) => value[f.id])
        .map((f) => (
          <span
            key={f.id}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '6px 6px 6px 12px',
              borderRadius: 8,
              background: ds.brandBg,
              color: ds.brand,
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            {f.label}: {f.options.find((o) => o.value === value[f.id])?.label ?? value[f.id]}
            <button
              type="button"
              aria-label={`Quitar filtro ${f.label}`}
              onClick={() => {
                const next = { ...value };
                delete next[f.id];
                onChange(next);
              }}
              style={{ border: 'none', background: 'transparent', color: ds.brand, cursor: 'pointer', fontSize: 14, lineHeight: 1, padding: '0 4px' }}
            >
              ✕
            </button>
          </span>
        ))}
      <div ref={rootRef} style={{ position: 'relative' }}>
        <button
          type="button"
          onClick={() => {
            setGroup(null);
            setOpen((o) => !o);
          }}
          aria-haspopup="menu"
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
          Agregar filtro
          <IconChevronDown size={14} />
        </button>
        {open ? (
          <div
            role="menu"
            style={{
              position: 'absolute',
              top: 'calc(100% + 8px)',
              right: 0,
              zIndex: 60,
              minWidth: 240,
              maxHeight: 360,
              overflowY: 'auto',
              background: ds.bgCard,
              border: `1px solid ${ds.borderCard}`,
              borderRadius: 12,
              boxShadow: '0 18px 48px rgba(15, 23, 42, 0.18)',
              padding: '6px 0',
              fontFamily: ds.font,
            }}
          >
            {current ? (
              <>
                <button type="button" onClick={() => setGroup(null)} style={{ ...item(false), color: ds.textMuted, fontSize: 12 }}>
                  ‹ {current.label}
                </button>
                {current.options.length ? (
                  current.options.map((o) => (
                    <button
                      key={o.value}
                      type="button"
                      role="menuitemradio"
                      aria-checked={value[current.id] === o.value}
                      onClick={() => {
                        onChange({ ...value, [current.id]: o.value });
                        setOpen(false);
                      }}
                      style={item(value[current.id] === o.value)}
                    >
                      {o.label}
                    </button>
                  ))
                ) : (
                  <div style={{ padding: '10px 16px', fontSize: 13, color: ds.textMuted }}>Todavía no hay opciones.</div>
                )}
              </>
            ) : (
              filters.map((f) => (
                <button key={f.id} type="button" role="menuitem" onClick={() => setGroup(f.id)} style={item(Boolean(value[f.id]))}>
                  {f.label}
                  <span style={{ float: 'right', color: ds.textMuted }}>›</span>
                </button>
              ))
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
