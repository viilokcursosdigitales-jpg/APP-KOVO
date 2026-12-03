import { useEffect, useRef, useState } from 'react';
import { ds } from '../design-system/ds';
import { IconCalendar } from '../design-system/icons';
import {
  DATE_PRESETS,
  addDays,
  dateKey,
  fmtKey,
  parseKey,
  rangeLabel,
  today,
  type DateRangeValue,
} from '../utils/dateRange';

/**
 * Selector de rango de fechas (estilo Pancake POS): atajos a la izquierda, dos meses a la derecha,
 * botones Cerrar / Aplicar. Las fechas van como 'YYYY-MM-DD' en hora local.
 */

const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

/* ---------- Mes ---------- */

function MonthGrid({
  year,
  month,
  from,
  to,
  hover,
  maxKey,
  onPick,
  onHover,
}: {
  year: number;
  month: number;
  from: string;
  to: string;
  hover: string | null;
  maxKey: string;
  onPick: (k: string) => void;
  onHover: (k: string | null) => void;
}) {
  const first = new Date(year, month, 1);
  const start = addDays(first, -((first.getDay() + 6) % 7));
  const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  // Rango que se pinta: el elegido, o el provisional mientras se mueve el ratón.
  const end = to || (from && hover ? hover : '');
  const lo = end && end < from ? end : from;
  const hi = end && end < from ? from : end;

  return (
    <div style={{ flex: '1 1 250px', minWidth: 250 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', rowGap: 4 }}>
        {WEEKDAYS.map((w) => (
          <div key={w} style={{ textAlign: 'center', fontSize: 12, color: ds.textSecondary, padding: '6px 0' }}>
            {w}
          </div>
        ))}
        {cells.map((d) => {
          const k = dateKey(d);
          const outside = d.getMonth() !== month;
          const disabled = k > maxKey;
          const isEdge = k === lo || k === hi;
          const inRange = lo && hi && k > lo && k < hi;
          return (
            <button
              key={k}
              type="button"
              disabled={disabled}
              onClick={() => onPick(k)}
              onMouseEnter={() => onHover(k)}
              style={{
                height: 32,
                border: 'none',
                borderRadius: isEdge ? 6 : 0,
                background: isEdge && !outside ? ds.brand : inRange && !outside ? ds.brandBg : 'transparent',
                color: isEdge && !outside ? ds.textOnBrand : outside || disabled ? ds.textHint : ds.textPrimary,
                fontSize: 13,
                fontWeight: isEdge && !outside ? 600 : 400,
                cursor: disabled ? 'not-allowed' : 'pointer',
                fontFamily: ds.font,
                opacity: disabled && !outside ? 0.45 : 1,
              }}
            >
              {d.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- Selector ---------- */

const navBtn: React.CSSProperties = {
  border: 'none',
  background: 'transparent',
  color: ds.textMuted,
  cursor: 'pointer',
  fontSize: 15,
  padding: '2px 6px',
  fontFamily: ds.font,
};

export function DateRangePicker({
  value,
  onChange,
  label = 'Rango de tiempo',
  align = 'right',
}: {
  value: DateRangeValue;
  onChange: (v: DateRangeValue) => void;
  /** Texto a la izquierda del botón; null para no mostrarlo. */
  label?: string | null;
  /** Hacia qué lado se abre el calendario. */
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DateRangeValue>(value);
  const [hover, setHover] = useState<string | null>(null);
  const [view, setView] = useState(() => {
    const d = parseKey(value.to);
    return { y: d.getFullYear(), m: d.getMonth() - 1 };
  });
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // Posición en pantalla del calendario: se ajusta para que nunca se salga de la ventana.
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const maxKey = dateKey(today());

  const openPicker = () => {
    setDraft(value);
    setHover(null);
    const d = parseKey(value.to);
    // El mes de la fecha final queda a la derecha (como Pancake).
    setView({ y: d.getFullYear(), m: d.getMonth() - 1 });
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return undefined;
    const place = () => {
      const btn = buttonRef.current;
      if (!btn) return;
      const r = btn.getBoundingClientRect();
      const vw = window.innerWidth;
      const width = Math.min(860, vw - 24);
      const preferred = align === 'left' ? r.left : r.right - width;
      const left = Math.max(12, Math.min(preferred, vw - width - 12));
      setPos({ top: r.bottom + 8, left, width });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, align]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const left = new Date(view.y, view.m, 1);
  const right = new Date(view.y, view.m + 1, 1);
  const shift = (months: number) => {
    const d = new Date(view.y, view.m + months, 1);
    setView({ y: d.getFullYear(), m: d.getMonth() });
  };

  const pick = (k: string) => {
    if (!draft.from || draft.to) {
      setDraft({ from: k, to: '', label: null });
      return;
    }
    const [a, b] = k < draft.from ? [k, draft.from] : [draft.from, k];
    setDraft({ from: a, to: b, label: null });
  };

  const canApply = Boolean(draft.from && draft.to);
  const apply = () => {
    if (!canApply) return;
    onChange(draft);
    setOpen(false);
  };

  const inputBox: React.CSSProperties = {
    flex: 1,
    padding: '7px 10px',
    fontSize: 13,
    color: ds.textPrimary,
    borderBottom: `2px solid transparent`,
  };

  return (
    <div ref={rootRef} style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 10 }}>
      {label ? <span style={{ fontSize: 13, fontWeight: 600, color: ds.textPrimary }}>{label}</span> : null}
      <button
        ref={buttonRef}
        type="button"
        onClick={() => (open ? setOpen(false) : openPicker())}
        aria-haspopup="dialog"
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
        {rangeLabel(value)}
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Elegir rango de fechas"
          style={{
            position: 'fixed',
            top: pos ? pos.top : 0,
            left: pos ? pos.left : 0,
            visibility: pos ? 'visible' : 'hidden',
            zIndex: 60,
            width: pos ? pos.width : 'min(860px, calc(100vw - 24px))',
            maxHeight: pos ? Math.max(300, window.innerHeight - pos.top - 12) : 'calc(100vh - 120px)',
            overflow: 'auto',
            background: ds.bgCard,
            border: `1px solid ${ds.borderCard}`,
            borderRadius: 12,
            boxShadow: '0 18px 48px rgba(15, 23, 42, 0.18)',
            fontFamily: ds.font,
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap' }}>
            {/* Atajos */}
            <div style={{ flex: '0 0 250px', borderRight: `1px solid ${ds.borderRow}`, padding: '8px 0' }}>
              {DATE_PRESETS.map((p) => {
                const r = p.range();
                const active = draft.label === p.label || (!draft.label && draft.from === r.from && draft.to === r.to);
                return (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setDraft({ ...r, label: p.label });
                      const d = parseKey(r.to);
                      setView({ y: d.getFullYear(), m: d.getMonth() - 1 });
                    }}
                    style={{
                      display: 'block',
                      width: '100%',
                      textAlign: 'left',
                      padding: '11px 18px',
                      border: 'none',
                      background: active ? ds.brandBg : 'transparent',
                      color: active ? ds.brand : ds.textPrimary,
                      fontWeight: active ? 600 : 400,
                      fontSize: 13,
                      cursor: 'pointer',
                      fontFamily: ds.font,
                    }}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>

            {/* Calendario */}
            <div style={{ flex: '1 1 520px', padding: '10px 14px 14px', minWidth: 0 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  border: `1px solid ${ds.brand}`,
                  borderRadius: 8,
                  padding: '0 8px',
                  marginBottom: 10,
                }}
              >
                <span style={{ ...inputBox, borderBottomColor: draft.to ? 'transparent' : ds.brand }}>
                  {fmtKey(draft.from) || 'Desde'}
                </span>
                <span style={{ color: ds.textMuted }}>→</span>
                <span style={{ ...inputBox, borderBottomColor: draft.from && !draft.to ? ds.brand : 'transparent', color: draft.to ? ds.textPrimary : ds.textHint }}>
                  {fmtKey(draft.to) || 'Hasta'}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 2px 6px' }}>
                <span>
                  <button type="button" style={navBtn} onClick={() => shift(-12)} aria-label="Año anterior">
                    «
                  </button>
                  <button type="button" style={navBtn} onClick={() => shift(-1)} aria-label="Mes anterior">
                    ‹
                  </button>
                </span>
                <span style={{ flex: 1, display: 'flex', justifyContent: 'space-around', fontSize: 14, fontWeight: 600, color: ds.textPrimary }}>
                  <span>
                    {MONTHS[left.getMonth()]} {left.getFullYear()}
                  </span>
                  <span>
                    {MONTHS[right.getMonth()]} {right.getFullYear()}
                  </span>
                </span>
                <span>
                  <button type="button" style={navBtn} onClick={() => shift(1)} aria-label="Mes siguiente">
                    ›
                  </button>
                  <button type="button" style={navBtn} onClick={() => shift(12)} aria-label="Año siguiente">
                    »
                  </button>
                </span>
              </div>

              <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }} onMouseLeave={() => setHover(null)}>
                <MonthGrid
                  year={left.getFullYear()}
                  month={left.getMonth()}
                  from={draft.from}
                  to={draft.to}
                  hover={hover}
                  maxKey={maxKey}
                  onPick={pick}
                  onHover={setHover}
                />
                <MonthGrid
                  year={right.getFullYear()}
                  month={right.getMonth()}
                  from={draft.from}
                  to={draft.to}
                  hover={hover}
                  maxKey={maxKey}
                  onPick={pick}
                  onHover={setHover}
                />
              </div>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              alignItems: 'center',
              gap: 8,
              padding: '10px 14px',
              borderTop: `1px solid ${ds.borderRow}`,
            }}
          >
            {!canApply ? <span style={{ fontSize: 12, color: ds.textMuted, marginRight: 'auto' }}>Elige la fecha final.</span> : null}
            <button
              type="button"
              onClick={() => setOpen(false)}
              style={{
                padding: '7px 14px',
                borderRadius: 7,
                border: `1px solid ${ds.borderCard}`,
                background: ds.bgCard,
                color: ds.textPrimary,
                fontSize: 13,
                cursor: 'pointer',
                fontFamily: ds.font,
              }}
            >
              Cerrar
            </button>
            <button
              type="button"
              onClick={apply}
              disabled={!canApply}
              style={{
                padding: '7px 16px',
                borderRadius: 7,
                border: 'none',
                background: ds.brand,
                color: ds.textOnBrand,
                fontSize: 13,
                fontWeight: 600,
                cursor: canApply ? 'pointer' : 'not-allowed',
                opacity: canApply ? 1 : 0.5,
                fontFamily: ds.font,
              }}
            >
              Aplicar
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
