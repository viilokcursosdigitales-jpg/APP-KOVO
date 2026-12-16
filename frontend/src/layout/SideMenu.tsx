import { Fragment, useState, type CSSProperties, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { OrgAvatar, PhotoBadge } from '../components/OrgLogo';
import { LineIcon } from '../design-system/LineIcon';
import { AREA_STYLE, isRouteActive, matchesQuery, menuRows, type MenuEntry } from './menuAreas';

type Item = MenuEntry & { icon: ReactNode };
export type SideMenuGroup = { id: string; label: string; items: Item[] };

type Props = {
  orgName?: string;
  orgSubtitle: string;
  logo?: string | null;
  /** Espacio personal: se muestra el botón de foto. */
  photo?: { hasPhoto: boolean } | null;
  top: Item[];
  sections: { label: string; groups: SideMenuGroup[] }[];
  collapsed: boolean;
  onToggle: () => void;
};

const areaVars = (id: string) => {
  const s = AREA_STYLE[id] ?? AREA_STYLE.configuracion;
  return { '--c': s.c, '--c2': s.c2 } as CSSProperties;
};

/** Menú de módulos: azul KOVO oscuro, y cada área toma su color al abrirse. */
export function SideMenu({ orgName, orgSubtitle, logo, photo, top, sections, collapsed, onToggle }: Props) {
  const { pathname, search } = useLocation();
  const [query, setQuery] = useState('');
  const active = (to: string) => isRouteActive(to, pathname, search);
  const groups = sections.flatMap((s) => s.groups).filter((g) => g.items.length > 0);
  const routeGroup = groups.find((g) => g.items.some((it) => active(it.to)))?.id ?? null;
  // Al cambiar de pantalla se abre el área del módulo activo. Entre medias manda lo que toque el usuario.
  const [open, setOpen] = useState<{ route: string | null; id: string | null }>({ route: routeGroup, id: routeGroup });
  if (open.route !== routeGroup) setOpen({ route: routeGroup, id: routeGroup ?? open.id });
  const openId = open.id;
  const searching = query.trim() !== '';

  if (collapsed) {
    return (
      <aside className="kvm mini">
        <button type="button" className="kvm-fold" onClick={onToggle} title="Abrir menú" aria-label="Abrir menú">
          »
        </button>
        <div className="kvm-avatar">
          <NavLink to="/inicio" title={orgName || 'Inicio'}>
            <OrgAvatar logo={logo} name={orgName} size={44} />
          </NavLink>
          {photo ? <PhotoBadge hasPhoto={photo.hasPhoto} style={{ right: -10, bottom: -10 }} /> : null}
        </div>
        {top.map((it) => (
          <NavLink key={it.to} to={it.to} end className={`kvm-mini-link${active(it.to) ? ' act' : ''}`} title={it.label} aria-label={it.label}>
            {it.icon}
          </NavLink>
        ))}
        {groups.map((g) => (
          <button
            key={g.id}
            type="button"
            className={`kvm-ic${g.id === routeGroup ? ' on' : ''}`}
            style={areaVars(g.id)}
            title={g.label}
            aria-label={g.label}
            onClick={() => {
              setOpen({ route: routeGroup, id: g.id });
              onToggle();
            }}
          >
            <LineIcon name={(AREA_STYLE[g.id] ?? AREA_STYLE.configuracion).icon} />
          </button>
        ))}
      </aside>
    );
  }

  const anyMatch = groups.some((g) => menuRows(g.id, g.items).some((r) => matchesQuery(r.label, query)));
  const body = sections.map((sec) => {
    const rendered = sec.groups.map((g) => {
      const rows = menuRows(g.id, g.items).filter((r) => matchesQuery(r.label, query));
      if (!rows.length) return null;
      const isOpen = searching || openId === g.id;
      const st = AREA_STYLE[g.id] ?? AREA_STYLE.configuracion;
      return (
        <div key={g.id} className={`kvm-group${isOpen ? ' open' : ''}`} style={areaVars(g.id)}>
          <button type="button" className="kvm-head" aria-expanded={isOpen} onClick={() => setOpen({ route: routeGroup, id: isOpen ? null : g.id })}>
            <span className="kvm-ic">
              <LineIcon name={st.icon} />
            </span>
            <span className="kvm-name">
              <b>{g.label}</b>
              <small>{st.hint}</small>
            </span>
            <span className="kvm-n">{g.items.length}</span>
            <span className="kvm-ch" aria-hidden>
              ›
            </span>
          </button>
          {isOpen ? (
            <div className="kvm-items">
              {rows.map((r, i) => (
                <Fragment key={r.item.to}>
                  {r.section && r.section !== rows[i - 1]?.section ? <div className="kvm-sub">{r.section}</div> : null}
                  <NavLink to={r.item.to} end className={`kvm-item${active(r.item.to) ? ' act' : ''}`}>
                    <i>{r.step ?? r.item.icon}</i>
                    <span>{r.label}</span>
                    {r.item.soon ? <em>Pronto</em> : null}
                  </NavLink>
                </Fragment>
              ))}
            </div>
          ) : null}
        </div>
      );
    });
    if (!rendered.some(Boolean)) return null;
    return (
      <Fragment key={sec.label}>
        {searching ? null : <div className="kvm-label">{sec.label}</div>}
        {rendered}
      </Fragment>
    );
  });

  return (
    <aside className="kvm">
      <div className="kvm-who">
        <div className="kvm-avatar">
          <NavLink to="/inicio" title={orgName || 'Inicio'}>
            <OrgAvatar logo={logo} name={orgName} size={48} />
          </NavLink>
          {photo ? <PhotoBadge hasPhoto={photo.hasPhoto} style={{ right: -10, bottom: -10 }} /> : null}
        </div>
        <div className="kvm-org">
          <b>{orgName || 'Mi empresa'}</b>
          <small>{orgSubtitle}</small>
        </div>
        <button type="button" className="kvm-fold" onClick={onToggle} title="Contraer menú" aria-label="Contraer menú">
          «
        </button>
      </div>
      <label className="kvm-search">
        <LineIcon name="search" size={16} />
        <input type="search" placeholder="Buscar módulo…" aria-label="Buscar módulo" value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      <nav className="kvm-nav">
        <div className="kvm-top" style={{ gridTemplateColumns: `repeat(${top.length}, 1fr)` }}>
          {top.map((it) => (
            <NavLink key={it.to} to={it.to} end className={active(it.to) ? 'act' : ''}>
              {it.icon}
              {it.label}
            </NavLink>
          ))}
        </div>
        {body}
        {searching && !anyMatch ? <div className="kvm-empty">No hay módulos con ese nombre.</div> : null}
      </nav>
    </aside>
  );
}
