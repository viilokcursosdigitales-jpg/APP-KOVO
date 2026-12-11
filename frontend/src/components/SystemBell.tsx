import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ds } from '../design-system/ds';
import { LEVEL_COLOR, useSystemReport } from '../sistema';

/** Campanita de avisos del sistema (arriba a la derecha). */
export default function SystemBell() {
  const { report, error } = useSystemReport(true);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const location = useLocation();

  useEffect(() => setOpen(false), [location.pathname]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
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

  const alerts = report?.alerts ?? [];
  const count = alerts.length + (error ? 1 : 0);
  const worst = error || alerts.some((a) => a.level === 'critical') ? LEVEL_COLOR.critical : LEVEL_COLOR.warning;

  return (
    <div ref={box} style={{ position: 'relative', alignSelf: 'flex-end' }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={count ? `Avisos del sistema: ${count}` : 'Avisos del sistema: ninguno'}
        style={{
          display: 'grid',
          placeItems: 'center',
          width: 38,
          height: 38,
          borderRadius: 10,
          border: `1px solid ${ds.borderCard}`,
          background: ds.bgCard,
          color: ds.textPrimary,
          cursor: 'pointer',
        }}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8" />
          <path d="M10.3 20a2 2 0 0 0 3.4 0" />
        </svg>
        {count ? (
          <span
            style={{
              position: 'absolute',
              top: -5,
              right: -5,
              minWidth: 18,
              height: 18,
              padding: '0 5px',
              borderRadius: 999,
              background: worst,
              color: ds.bgCard,
              fontSize: 11,
              fontWeight: 700,
              lineHeight: '18px',
              textAlign: 'center',
            }}
          >
            {count}
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          style={{
            position: 'absolute',
            right: 0,
            top: 46,
            zIndex: 60,
            width: 'min(360px, calc(100vw - 32px))',
            maxHeight: '70vh',
            overflowY: 'auto',
            background: ds.bgCard,
            border: `1px solid ${ds.borderCard}`,
            borderRadius: 12,
            boxShadow: '0 12px 32px rgba(0,0,0,0.18)',
            padding: 14,
          }}
        >
          <div style={{ fontSize: 14, fontWeight: 700, color: ds.textPrimary, marginBottom: 8 }}>Avisos del sistema</div>
          {error ? <p style={{ margin: '0 0 8px', fontSize: 13, color: LEVEL_COLOR.critical }}>{error}</p> : null}
          {!report && !error ? <p style={{ margin: 0, fontSize: 13, color: ds.textMuted }}>Revisando…</p> : null}
          {report && !alerts.length && !error ? (
            <p style={{ margin: '0 0 8px', fontSize: 13, color: LEVEL_COLOR.ok }}>Todo funciona bien.</p>
          ) : null}
          {alerts.map((a) => (
            <div key={a.id} style={{ borderLeft: `3px solid ${LEVEL_COLOR[a.level]}`, paddingLeft: 10, marginBottom: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: ds.textPrimary }}>{a.title}</div>
              <div style={{ fontSize: 12, color: ds.textMuted, wordBreak: 'break-word' }}>{a.detail}</div>
            </div>
          ))}
          <Link to="/sistema" onClick={() => setOpen(false)} style={{ fontSize: 13, fontWeight: 600, color: ds.brand }}>
            Ver estado del sistema
          </Link>
        </div>
      ) : null}
    </div>
  );
}
