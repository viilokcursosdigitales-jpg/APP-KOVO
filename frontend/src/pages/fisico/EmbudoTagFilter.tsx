import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { ds } from '../../design-system/ds';
import { toolbarBtn } from '../../whop/whopShared';

const NO_COLOR = '#94a3b8';
export const tagKey = (t: string) => t.trim().toUpperCase();
/** Para buscar sin importar mayúsculas ni tildes. */
const plain = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Pancake manda el color en hexadecimal; si falta o no se entiende, la etiqueta sale en gris. */
const colorOf = (c?: string | null) => {
  const v = String(c || '').trim();
  if (/^(#|rgb|hsl)/i.test(v)) return v;
  return /^[0-9a-f]{6}$/i.test(v) ? `#${v}` : NO_COLOR;
};

export function TagIcon({ color }: { color?: string | null }) {
  return (
    <svg width={15} height={15} viewBox="0 0 16 16" aria-hidden style={{ flex: '0 0 auto' }}>
      <path d="M2 3a1 1 0 0 1 1-1h4.4a1.5 1.5 0 0 1 1.06.44l5.1 5.1a1.5 1.5 0 0 1 0 2.12l-3.9 3.9a1.5 1.5 0 0 1-2.12 0l-5.1-5.1A1.5 1.5 0 0 1 2 7.4z" fill={colorOf(color)} />
      <circle cx="5" cy="5" r="1.2" fill="#fff" />
    </svg>
  );
}

/** Lista desplegable de etiquetas con el color que tienen en Pancake (un <select> no permite iconos). */
export function TagSelect({
  tags,
  colors,
  value,
  onChange,
  emptyLabel,
  ariaLabel,
  title,
  disabled = false,
  highlight = false,
  style: buttonStyle,
}: {
  tags: string[];
  /** Color por nombre de etiqueta (clave de tagKey). */
  colors: Record<string, string | null>;
  value: string;
  onChange: (tag: string) => void;
  /** Texto de la opción sin etiqueta. */
  emptyLabel: string;
  ariaLabel: string;
  title?: string;
  disabled?: boolean;
  /** Resalta el botón cuando hay una etiqueta elegida. */
  highlight?: boolean;
  style?: CSSProperties;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const outside = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  // Las etiquetas se comparan sin mayúsculas ni espacios sobrantes («SALUDO » es «SALUDO»)
  const selected = value ? tags.find((t) => tagKey(t) === tagKey(value)) || value : '';
  const list = [...new Map([...tags, ...(selected ? [selected] : [])].map((t) => [tagKey(t), t])).values()].sort((a, b) => a.localeCompare(b, 'es'));
  const matches = list.filter((t) => plain(t).includes(plain(query)));
  const pick = (tag: string) => {
    onChange(tag);
    setOpen(false);
  };
  const option = (tag: string, label: string) => {
    const on = selected === tag;
    const style: CSSProperties = {
      display: 'flex',
      alignItems: 'center',
      gap: 8,
      width: '100%',
      textAlign: 'left',
      padding: '8px 10px',
      border: 0,
      borderRadius: 6,
      cursor: 'pointer',
      fontSize: 13,
      fontWeight: on ? 700 : 500,
      background: on ? ds.brandBg : 'transparent',
      color: ds.textPrimary,
    };
    return (
      <button
        key={tag || '_ninguna'}
        type="button"
        role="option"
        aria-selected={on}
        style={style}
        onClick={() => pick(tag)}
      >
        {tag ? <TagIcon color={colors[tagKey(tag)]} /> : <span style={{ width: 15 }} />}
        <span>{label}</span>
      </button>
    );
  };

  return (
    <div ref={root} style={{ position: 'relative' }}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        title={title}
        disabled={disabled}
        onClick={() => {
          setQuery('');
          setOpen((v) => !v);
        }}
        style={{
          ...toolbarBtn,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          padding: '4px 10px',
          fontSize: 12,
          maxWidth: 260,
          ...(highlight && selected ? { borderColor: ds.brand, color: ds.brand, fontWeight: 600 } : {}),
          ...(disabled ? { opacity: 0.6, cursor: 'default' } : {}),
          ...buttonStyle,
        }}
      >
        {selected ? <TagIcon color={colors[tagKey(selected)]} /> : null}
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: '1 1 auto', textAlign: 'left' }}>{selected || emptyLabel}</span>
        <ChevronDown size={14} aria-hidden />
      </button>
      {open && !disabled ? (
        <div
          style={{ position: 'absolute', top: 'calc(100% + 4px)', left: 0, zIndex: 30, width: 260, borderRadius: 8, border: `1px solid ${ds.borderCard}`, background: ds.bgCard, boxShadow: '0 8px 24px rgba(15, 23, 42, 0.14)' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: 8, padding: '6px 10px', borderRadius: 6, border: `1px solid ${ds.borderCard}`, background: ds.bgSubtle }}>
            <Search size={14} aria-hidden style={{ flex: '0 0 auto', color: ds.textMuted }} />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                if (query.trim() && matches.length) pick(matches[0]);
              }}
              placeholder="Buscar etiquetas…"
              aria-label="Buscar etiquetas"
              style={{ flex: '1 1 auto', minWidth: 0, border: 0, outline: 'none', background: 'transparent', fontSize: 13, color: ds.textPrimary }}
            />
          </div>
          <div role="listbox" aria-label="Etiquetas" style={{ maxHeight: 300, overflowY: 'auto', padding: '0 4px 4px' }}>
            {query.trim() ? null : option('', emptyLabel)}
            {matches.map((t) => option(t, t))}
            {matches.length ? null : <div style={{ padding: '8px 10px', fontSize: 12, color: ds.textMuted }}>{query.trim() ? 'No hay etiquetas con ese nombre.' : 'No hay etiquetas.'}</div>}
          </div>
        </div>
      ) : null}
    </div>
  );
}
