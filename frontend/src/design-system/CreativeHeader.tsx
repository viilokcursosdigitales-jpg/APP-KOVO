import type { ReactNode } from 'react';

export type HeroChip = { n: string | number; label: string; warn?: boolean };

/**
 * Cabecera creativa de módulo (estilo aprobado el 2026-12-15): banner azul noche con ramas de colores que nacen de la flecha,
 * título grande en dos líneas (la segunda con degradado), frase corta y contadores. Se usa en los módulos nuevos.
 */
export function CreativeHeader({ logo, kicker, line1, line2, sub, chips, children, compact = false }: { logo?: ReactNode; kicker: string; line1: string; line2: string; sub?: string; chips?: HeroChip[]; children?: ReactNode; compact?: boolean }) {
  // compact: mitad de alto, título en una línea y contadores a la derecha (pedido el 2026-12-21).
  const text = (
    <>
      <div className="kv-hero-kick">
        <i />
        {kicker}
      </div>
      <h1 className="kv-hero-title">
        {line1}
        {compact ? ' ' : <br />}
        <b>{line2}</b>
      </h1>
      {sub ? <p className="kv-hero-sub">{sub}</p> : null}
    </>
  );
  return (
    <header className={compact ? 'kv-hero kv-hero--compact' : 'kv-hero'}>
      <svg className="kv-hero-roots" viewBox="0 0 900 230" fill="none" aria-hidden>
        <defs>
          <linearGradient id="kv-hero-rg" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#22d3ee" stopOpacity="0" />
            <stop offset=".4" stopColor="#22d3ee" />
            <stop offset="1" stopColor="#ff7ac6" />
          </linearGradient>
        </defs>
        <g stroke="url(#kv-hero-rg)" strokeWidth="2.4" strokeLinecap="round">
          <path d="M120 115 C260 115 280 60 420 60 S600 28 760 40" />
          <path d="M120 115 C260 115 300 115 430 120 S640 112 800 118" />
          <path d="M120 115 C250 115 290 170 420 178 S620 196 770 196" />
          <path d="M420 60 C500 60 520 90 600 88 S700 70 840 78" opacity=".6" />
          <path d="M430 120 C520 130 560 150 640 150 S760 160 860 150" opacity=".6" />
          <path d="M420 178 C470 200 560 222 640 214" opacity=".5" />
        </g>
        <circle cx="120" cy="115" r="14" fill="#22d3ee" />
        <path d="M114 121 L126 109 M117 109 H126 V118" stroke="#081134" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        {[
          [420, 60, 9, '#7c4ddb'],
          [760, 40, 9, '#b06cf0'],
          [430, 120, 9, '#1f9d55'],
          [800, 118, 9, '#3fd17f'],
          [420, 178, 9, '#e08a14'],
          [770, 196, 9, '#ffb347'],
          [600, 88, 7, '#2f6fe4'],
          [840, 78, 7, '#4aa0ff'],
          [640, 150, 7, '#ff7ac6'],
          [860, 150, 7, '#ff7ac6'],
        ].map(([cx, cy, r, fill]) => (
          <circle key={`${cx}-${cy}`} cx={cx as number} cy={cy as number} r={r as number} fill={fill as string} stroke="#fff" strokeWidth="3" />
        ))}
      </svg>
      {logo ? <div className="kv-hero-logo">{logo}</div> : null}
      {compact ? <div className="kv-hero-text">{text}</div> : text}
      {chips?.length ? (
        <div className="kv-hero-chips">
          {chips.map((c) => (
            <span key={c.label} className="kv-hero-chip">
              <em style={c.warn ? { color: '#ff9a9a' } : undefined}>{c.n}</em>
              {c.label}
            </span>
          ))}
        </div>
      ) : null}
      {children}
    </header>
  );
}
