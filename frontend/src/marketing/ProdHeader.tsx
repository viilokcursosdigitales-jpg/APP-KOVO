import { Fragment, type CSSProperties } from 'react';
import { LineIcon } from '../design-system/LineIcon';
import { STAGE_LABEL, STAGES, type Funnel, type Piece, type TeamMember } from './api';
import { FUNNEL_INFO, NETWORKS } from './cards';
import { STAGE_INFO, type PieceFilter } from './stages';

/** Encabezado de Producción creativa: banner con ilustración y la barra de flujo con el conteo por etapa. */
export function ProdHero({ pieces, canAdd, onNew }: { pieces: Piece[] | null; canAdd: boolean; onNew: () => void }) {
  return (
    <div>
      <header className="kvp-hero">
        <div className="kvp-kick">
          <i />
          Marketing · Producción creativa
        </div>
        <h1 className="kvp-title">
          De la idea,
          <br />
          <b>a la publicación</b>
        </h1>
        <p className="kvp-sub">Tu estudio de contenido: cada pieza avanza hasta salir al aire.</p>
        {canAdd ? (
          <button type="button" className="kvp-new" onClick={onNew}>
            + Nueva pieza
          </button>
        ) : null}
        <div className="kvp-art" aria-hidden>
          {['linear-gradient(135deg,#7c4ddb,#ff7ac6)', 'linear-gradient(135deg,#2f6fe4,#22d3ee)', 'linear-gradient(135deg,#e0457b,#ffb347)'].map((bg) => (
            <div key={bg} className="kvp-ph">
              <div style={{ background: bg }}>
                <span>▶</span>
              </div>
              <u />
              <u />
            </div>
          ))}
        </div>
      </header>
      <div className="kvp-flow">
        {STAGES.map((st, i) => (
          <Fragment key={st}>
            {i > 0 ? <div className="kvp-line" style={{ '--a': STAGE_INFO[STAGES[i - 1]].vars['--c'], '--z': STAGE_INFO[st].vars['--c'] } as CSSProperties} /> : null}
            <div className="kvp-step" style={STAGE_INFO[st].vars as CSSProperties}>
              <div className="kvp-step-ic">
                <LineIcon name={STAGE_INFO[st].icon} size={22} />
              </div>
              <div>
                <b>{pieces ? pieces.filter((p) => p.stage === st).length : '·'}</b>
                <small>{STAGE_LABEL[st]}</small>
              </div>
            </div>
          </Fragment>
        ))}
      </div>
    </div>
  );
}

/** Filtros del tablero: tipo de contenido, red, responsable y búsqueda. */
export function ProdFilters({ pieces, team, value, onChange }: { pieces: Piece[]; team: TeamMember[]; value: PieceFilter; onChange: (f: PieceFilter) => void }) {
  return (
    <div className="kvp-filters">
      <button type="button" className={`kvp-f${!value.funnel ? ' on' : ''}`} onClick={() => onChange({ ...value, funnel: '' })}>
        Todas · {pieces.length}
      </button>
      {(Object.keys(FUNNEL_INFO) as Funnel[]).map((k) => (
        <button key={k} type="button" className={`kvp-f${value.funnel === k ? ' on' : ''}`} aria-pressed={value.funnel === k} onClick={() => onChange({ ...value, funnel: value.funnel === k ? '' : k })}>
          <s style={{ background: FUNNEL_INFO[k].bar }} />
          {FUNNEL_INFO[k].label} · {pieces.filter((p) => p.funnel_stage === k).length}
        </button>
      ))}
      <select className="kvp-f" aria-label="Red social" value={value.network} onChange={(e) => onChange({ ...value, network: e.target.value })}>
        <option value="">Red social</option>
        {NETWORKS.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      <select className="kvp-f" aria-label="Responsable" value={value.owner} onChange={(e) => onChange({ ...value, owner: e.target.value })}>
        <option value="">Responsable</option>
        <option value="none">Sin responsable</option>
        {team.map((m) => (
          <option key={m.id} value={String(m.id)}>
            {m.name}
          </option>
        ))}
      </select>
      <input className="kvp-search" type="search" placeholder="Buscar pieza…" aria-label="Buscar pieza" value={value.q} onChange={(e) => onChange({ ...value, q: e.target.value })} />
    </div>
  );
}
