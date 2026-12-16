import type { CSSProperties } from 'react';
import { ds } from '../../design-system/ds';
import { AreaIcon } from './AreaIcon';
import { Avatar } from '../../marketing/CardBits';
import type { OgArea, OgRole } from '../../organigrama/api';
import { areaVars, isVacant, rolesOf } from '../../organigrama/calc';

export type PersonInfo = { name: string; photo: string | null; id: number; job: string };
type PersonOf = (r: OgRole) => PersonInfo;

/** Vista Lista: una tabla por área con puesto, persona y número de funciones. */
export function RoleList({ areas, roles, personOf, onPick }: { areas: OgArea[]; roles: OgRole[]; personOf: PersonOf; onPick: (id: number) => void }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {areas.map((a) => (
        <div key={a.id} style={{ ...(areaVars(a.color) as CSSProperties), background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 14, overflow: 'hidden' }}>
          <div style={{ padding: '9px 14px', color: '#fff', fontWeight: 800, display: 'flex', gap: 9, alignItems: 'center', background: `linear-gradient(135deg, ${a.color}, ${areaVars(a.color)['--c2']})` }}>
            <AreaIcon value={a.icon} size={28} /> {a.name}
          </div>
          {rolesOf(roles, a.id).map((r) => (
            <button key={r.id} type="button" onClick={() => onPick(r.id)} style={{ all: 'unset', boxSizing: 'border-box', width: '100%', cursor: 'pointer', display: 'flex', gap: 10, alignItems: 'center', padding: '9px 14px', borderTop: `1px solid ${ds.borderCard}` }}>
              <span style={{ flex: '1 1 40%', fontWeight: 700, fontSize: 13, color: ds.textPrimary }}>{r.title}</span>
              <span style={{ flex: '1 1 30%', fontSize: 12.5, color: isVacant(r) ? '#c0392b' : ds.textSecondary }}>{isVacant(r) ? 'Vacante' : personOf(r).name}</span>
              <span style={{ flex: '1 1 30%', fontSize: 12, color: ds.textMuted }}>
                {r.functions.length} {r.functions.length === 1 ? 'función' : 'funciones'}
              </span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Vista Por persona: los puestos de cada persona y las vacantes aparte. */
export function PeopleView({ areas, roles, hidden, personOf, onPick }: { areas: OgArea[]; roles: OgRole[]; hidden: Set<number>; personOf: PersonOf; onPick: (id: number) => void }) {
  const visible = roles.filter((r) => r.area_id === null || !hidden.has(r.area_id));
  const groups = new Map<string, { p: PersonInfo; rs: OgRole[] }>();
  visible
    .filter((r) => !isVacant(r))
    .forEach((r) => {
      const p = personOf(r);
      const key = r.user_id ? `u${r.user_id}` : `n${p.name.toLowerCase()}`;
      const g = groups.get(key) || { p, rs: [] };
      g.rs.push(r);
      groups.set(key, g);
    });
  const vacants = visible.filter(isVacant);
  const chip = (c: string): CSSProperties => ({ all: 'unset', cursor: 'pointer', fontSize: 12, fontWeight: 700, padding: '5px 11px', borderRadius: 999, background: `${c}1a`, color: c, border: `1px solid ${c}55` });
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {[...groups.values()].map(({ p, rs }) => (
        <div key={`${p.id}-${p.name}`} style={{ background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 14, padding: 12 }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 8 }}>
            <Avatar id={p.id} name={p.name} photo={p.photo} size={36} />
            <div>
              <div style={{ fontWeight: 800, fontSize: 13.5, color: ds.textPrimary }}>{p.name}</div>
              {p.job ? <div style={{ fontSize: 11.5, color: ds.textMuted }}>{p.job}</div> : null}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {rs.map((r) => (
              <button key={r.id} type="button" onClick={() => onPick(r.id)} style={chip(areas.find((x) => x.id === r.area_id)?.color || '#22d3ee')}>
                {r.title}
              </button>
            ))}
          </div>
        </div>
      ))}
      {vacants.length ? (
        <div style={{ border: '2px dashed #e0a3a3', borderRadius: 14, padding: 12 }}>
          <div style={{ fontWeight: 800, fontSize: 13, color: '#c0392b', marginBottom: 8 }}>Vacantes por cubrir</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {vacants.map((r) => (
              <button key={r.id} type="button" onClick={() => onPick(r.id)} style={{ all: 'unset', cursor: 'pointer', fontSize: 12, fontWeight: 700, padding: '5px 11px', borderRadius: 999, background: '#ffe9e9', color: '#c0392b' }}>
                {r.title}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
