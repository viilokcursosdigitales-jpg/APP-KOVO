/**
 * Marco común del Sistema agéntico: cabecera, pestañas Inicio, Agentes y Ejecución, aviso de pausa y errores.
 * En Inicio, el chat va como panel izquierdo de alto completo (como en Vilma) y todo lo demás a su lado.
 */
import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { CreativeHeader, type HeroChip } from '../../design-system/CreativeHeader';
import { ds } from '../../design-system/ds';
import { Notice } from '../../fisico/ui';
import { useAuth } from '../../auth/AuthContext';
import { abiertos, porEstado, type Datos } from '../../marketing/agentes';

export const RUTA_AGENTICO = '/marketing/servicios/agentico';

const PESTANAS = [
  { to: RUTA_AGENTICO, label: 'Inicio', end: true },
  { to: `${RUTA_AGENTICO}/agentes`, label: 'Agentes', end: false },
  { to: `${RUTA_AGENTICO}/ejecucion`, label: 'Ejecución', end: false },
];

export function AgenticoShell({ d, error, izquierda, children }: { d: Datos | null; error: string; izquierda?: ReactNode; children: ReactNode }) {
  const { organization } = useAuth();
  const chips: HeroChip[] = d
    ? [
        { n: d.pausado ? 0 : d.agentes.filter((a) => a.activo).length, label: 'agentes activos' },
        { n: porEstado(d.tareas, 'apr').length, label: 'por aprobar' },
        { n: abiertos(d.errores), label: 'errores abiertos', warn: abiertos(d.errores) > 0 },
      ]
    : [];
  const centro = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
      <CreativeHeader kicker={`Marketing · ${organization?.name || 'Tu empresa'}`} line1="Sistema" line2="agéntico" sub="Elige qué quieres lograr, arma el paso a paso y deja que tu equipo lo ejecute con tu aprobación." chips={chips}>
        <nav aria-label="Secciones del Sistema agéntico" style={{ display: 'flex', gap: 8, marginTop: 16, flexWrap: 'wrap', position: 'relative', zIndex: 1 }}>
          {PESTANAS.map((p) => (
            <NavLink
              key={p.to}
              to={p.to}
              end={p.end}
              style={({ isActive }) => ({
                padding: '8px 18px',
                borderRadius: 999,
                fontSize: 13.5,
                fontWeight: 600,
                textDecoration: 'none',
                border: '1px solid rgba(255,255,255,.22)',
                background: isActive ? '#fff' : 'rgba(255,255,255,.08)',
                color: isActive ? '#081134' : '#dbe3ff',
              })}
            >
              {p.label}
            </NavLink>
          ))}
        </nav>
      </CreativeHeader>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {!d && !error ? <p style={{ fontSize: 13, color: ds.textSecondary }}>Cargando…</p> : null}
      {d && d.pausado ? <Notice tone="warn">Todos los agentes están en pausa. No empiezan nada hasta que los reactives, en Agentes.</Notice> : null}
      {children}
    </div>
  );
  if (!izquierda) return centro;
  return (
    <div className="kv-ag-inicio">
      <style>{`.kv-ag-inicio{display:grid;grid-template-columns:minmax(280px,330px) minmax(0,1fr);gap:18px;align-items:start}.kv-ag-chat{position:sticky;top:12px;align-self:start}@media (max-width:900px){.kv-ag-inicio{grid-template-columns:minmax(0,1fr)}.kv-ag-chat{position:static}.kv-ag-chat aside{height:420px!important}}`}</style>
      <div className="kv-ag-chat">{izquierda}</div>
      {centro}
    </div>
  );
}
