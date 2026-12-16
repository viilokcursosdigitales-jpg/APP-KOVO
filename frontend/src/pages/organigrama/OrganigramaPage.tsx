import { AreaIcon, TabIcon } from './AreaIcon';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Page } from '../../control/ui';
import { CreativeHeader } from '../../design-system/CreativeHeader';
import { ds } from '../../design-system/ds';
import { buttonSt } from '../../fisico/format';
import { Notice } from '../../fisico/ui';
import { useTeam, type TeamMember } from '../../marketing/api';
import { Avatar } from '../../marketing/CardBits';
import { initials } from '../../marketing/cards';
import { input } from '../../marketing/shared';
import { DropSlot, Loading } from '../../marketing/ui';
import { useBoardDrag } from '../../marketing/useBoardDrag';
import { useCanEdit } from '../../marketing/useCanEdit';
import {
  createArea, createRole, createTemplate, deleteArea, deleteRole, loadOrg, moveRole, saveArea, saveRole,
  type OgData, type OgRole,
} from '../../organigrama/api';
import { AREA_COLORS, applyMove, areaVars, headOf, isSameSpot, isVacant, rolesOf, stats } from '../../organigrama/calc';
import { AreaPanel, RolePanel } from './OgPanels';
import { PeopleView, RoleList } from './OgViews';

type View = 'arbol' | 'lista' | 'persona';
type Sel = { kind: 'role' | 'area'; id: number } | null;

const vars = (hex: string) => areaVars(hex) as CSSProperties;

export default function OrganigramaPage() {
  const canEdit = useCanEdit();
  const team = useTeam();
  const people = useMemo(() => new Map<number, TeamMember>(team.map((m) => [m.id, m])), [team]);
  const [data, setData] = useState<OgData | null>(null);
  const [err, setErr] = useState('');
  const [view, setView] = useState<View>('arbol');
  const [hidden, setHidden] = useState<Set<number>>(new Set());
  const [sel, setSel] = useState<Sel>(null);
  const [adding, setAdding] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [newArea, setNewArea] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const chartRef = useRef<HTMLDivElement>(null);

  const reload = useCallback(async () => {
    try {
      setData(await loadOrg());
      setErr('');
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);

  const areas = useMemo(() => (data?.areas || []).slice().sort((a, b) => a.position - b.position || a.id - b.id), [data]);
  const roles = useMemo(() => data?.roles || [], [data]);
  const head = headOf(roles);
  const shown = areas.filter((a) => !hidden.has(a.id));
  const st = stats(areas, roles);

  const move = async (id: number, areaId: number, beforeId: number | null) => {
    if (!data || isSameSpot(data.roles, id, areaId, beforeId)) return;
    const prev = data;
    setData({ ...data, roles: applyMove(data.roles, id, areaId, beforeId) });
    try {
      await moveRole(id, areaId, beforeId);
    } catch (e) {
      setData(prev);
      setErr((e as Error).message);
    }
  };
  const hasChart = data !== null && (areas.length > 0 || roles.length > 0);
  const { board, dragId, overCol } = useBoardDrag({
    enabled: canEdit && view === 'arbol' && hasChart,
    reorder: true,
    onMove: (id, col, before) => void move(id, Number(col), before),
  });

  const addRole = async (areaId: number) => {
    const title = draft.trim();
    if (!title || !data) return;
    setErr('');
    setDraft('');
    try {
      const r = await createRole({ area_id: areaId, title });
      setData((cur) => (cur ? { ...cur, roles: [...cur.roles, r] } : cur));
    } catch (e) {
      setDraft(title);
      setErr((e as Error).message);
    }
  };
  const addArea = async () => {
    const name = (newArea || '').trim();
    if (!name || !data) return;
    setErr('');
    try {
      const a = await createArea({ name, color: AREA_COLORS[areas.length % AREA_COLORS.length], icon: 'users' });
      setData((cur) => (cur ? { ...cur, areas: [...cur.areas, a] } : cur));
      setNewArea(null);
      setSel({ kind: 'area', id: a.id });
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const start = async (blank: boolean) => {
    setErr('');
    try {
      setData(await createTemplate(blank));
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const exportImage = async () => {
    const el = chartRef.current;
    if (!el) return;
    setExporting(true);
    try {
      const { default: html2canvas } = await import('html2canvas');
      const canvas = await html2canvas(el, { scale: 2, backgroundColor: '#f7f9fc', useCORS: true });
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = 'organigrama.png';
      a.click();
    } catch {
      setErr('No se pudo crear la imagen');
    } finally {
      setExporting(false);
    }
  };

  const personOf = (r: OgRole) => {
    const m = r.user_id ? people.get(r.user_id) : undefined;
    return { name: m?.name || r.person_name.trim(), photo: m?.photo || null, id: m?.id ?? -1, job: m?.job_title || '' };
  };

  const selRole = sel?.kind === 'role' ? roles.find((r) => r.id === sel.id) || null : null;
  const selArea = sel?.kind === 'area' ? areas.find((a) => a.id === sel.id) || null : null;
  const pick = (id: number) => setSel({ kind: 'role', id });

  const roleCard = (r: OgRole, color: string) => {
    const p = personOf(r);
    const vac = isVacant(r);
    return (
      <div
        key={r.id}
        className={`og-card${vac ? ' vac' : ''}${sel?.kind === 'role' && sel.id === r.id ? ' sel' : ''}`}
        data-card={r.id}
        onClick={() => pick(r.id)}
        style={{ ...vars(color), opacity: dragId === r.id ? 0.4 : 1, cursor: canEdit ? 'grab' : 'pointer' }}
      >
        <div style={{ display: 'flex', gap: 9, alignItems: 'center' }}>
          {vac ? (
            <span aria-hidden style={{ width: 36, height: 36, borderRadius: '50%', border: `2px dashed ${color}`, color, display: 'grid', placeItems: 'center', fontWeight: 900, flex: 'none' }}>
              +
            </span>
          ) : (
            <Avatar id={p.id} name={p.name} photo={p.photo} size={36} />
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12.8, fontWeight: 800, lineHeight: 1.15, color: ds.textPrimary }}>
              {r.title}
              {vac ? <span style={{ fontSize: 9.5, fontWeight: 900, padding: '2px 8px', borderRadius: 8, background: '#ffe9e9', color: '#c0392b', marginLeft: 6 }}>VACANTE</span> : null}
            </div>
            <div style={{ fontSize: 11, color: ds.textMuted, marginTop: 1 }}>{vac ? 'Sin asignar' : p.name}</div>
          </div>
        </div>
        {r.summary ? <div style={{ fontSize: 11, color: ds.textSecondary, lineHeight: 1.38, marginTop: 7 }}>{r.summary}</div> : null}
        {r.kpis.length ? (
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 7 }}>
            {r.kpis.map((k) => (
              <span key={k} style={{ fontSize: 9.5, fontWeight: 800, padding: '2px 7px', borderRadius: 8, background: `${color}1a`, color }}>
                {k}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    );
  };

  const empty = data !== null && areas.length === 0 && roles.length === 0;
  const headPerson = head ? personOf(head) : null;

  return (
    <Page>
      <CreativeHeader
        kicker="Organigrama · tu empresa"
        line1="Tu equipo,"
        line2="rama por rama"
        sub="Quién hace qué en cada área: puestos, personas, funciones e indicadores. Arrastra las tarjetas para reordenar."
        chips={
          data
            ? [
                { n: st.roles, label: st.roles === 1 ? 'puesto' : 'puestos' },
                { n: st.areas, label: st.areas === 1 ? 'área' : 'áreas' },
                { n: st.vacant, label: st.vacant === 1 ? 'vacante por cubrir' : 'vacantes por cubrir', warn: true },
                { n: st.people, label: st.people === 1 ? 'persona' : 'personas' },
              ]
            : []
        }
      />
      {err ? <Notice tone="bad">{err}</Notice> : null}
      <Loading error="" ready={data !== null || Boolean(err)}>
        {empty ? (
          <div style={{ background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 16, padding: 24, display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 640 }}>
            <b style={{ fontSize: 16, color: ds.textPrimary }}>Todavía no hay organigrama</b>
            {canEdit ? (
              <>
                <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary, lineHeight: 1.5 }}>
                  Empieza con la plantilla de un equipo de marketing completo (contenido orgánico, anuncios, venta por WhatsApp y venta en la web) y cámbiala a tu gusto, o parte de una hoja en blanco.
                </p>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" style={buttonSt()} onClick={() => void start(false)}>
                    Usar la plantilla de marketing
                  </button>
                  <button type="button" style={buttonSt(false)} onClick={() => void start(true)}>
                    Empezar en blanco
                  </button>
                </div>
              </>
            ) : (
              <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary }}>El dueño o un administrador puede crearlo.</p>
            )}
          </div>
        ) : data ? (
          <>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
              <div style={{ display: 'flex', background: ds.bgSubtle, borderRadius: 11, padding: 3 }}>
                {([['arbol', 'Árbol'], ['lista', 'Lista'], ['persona', 'Por persona']] as [View, string][]).map(([v, l]) => (
                  <button key={v} type="button" onClick={() => setView(v)} aria-pressed={view === v} style={{ all: 'unset', cursor: 'pointer', display: 'flex', gap: 7, alignItems: 'center', padding: '7px 14px', fontSize: 13, fontWeight: 700, borderRadius: 9, color: view === v ? ds.textPrimary : ds.textMuted, background: view === v ? ds.bgCard : 'transparent', boxShadow: view === v ? '0 1px 4px rgba(0,0,0,.12)' : 'none' }}>
                    <TabIcon view={v} />
                    {l}
                  </button>
                ))}
              </div>
              {areas.map((a) => {
                const off = hidden.has(a.id);
                return (
                  <button
                    key={a.id}
                    type="button"
                    aria-pressed={!off}
                    onClick={() =>
                      setHidden((cur) => {
                        const n = new Set(cur);
                        if (n.has(a.id)) n.delete(a.id);
                        else n.add(a.id);
                        return n;
                      })
                    }
                    style={{ all: 'unset', cursor: 'pointer', fontSize: 12, fontWeight: 800, padding: '6px 12px', borderRadius: 999, border: `1.5px solid ${a.color}`, color: off ? ds.textMuted : a.color, background: off ? 'transparent' : `${a.color}14`, display: 'flex', alignItems: 'center', gap: 6, opacity: off ? 0.6 : 1 }}
                  >
                    <span style={{ width: 9, height: 9, borderRadius: '50%', background: a.color }} />
                    {a.name}
                  </button>
                );
              })}
              <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" style={buttonSt(false)} disabled={exporting || view !== 'arbol'} title={view !== 'arbol' ? 'Disponible en la vista Árbol' : undefined} onClick={() => void exportImage()}>
                  {exporting ? 'Creando…' : 'Exportar imagen'}
                </button>
                {canEdit ? (
                  newArea === null ? (
                    <button type="button" style={buttonSt()} onClick={() => setNewArea('')}>
                      + Agregar área
                    </button>
                  ) : (
                    <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <input
                        autoFocus
                        style={{ ...input, width: 190 }}
                        placeholder="Nombre del área"
                        value={newArea}
                        onChange={(e) => setNewArea(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void addArea();
                          if (e.key === 'Escape') setNewArea(null);
                        }}
                      />
                      <button type="button" style={buttonSt()} disabled={!newArea.trim()} onClick={() => void addArea()}>
                        Agregar
                      </button>
                      <button type="button" style={buttonSt(false)} onClick={() => setNewArea(null)}>
                        Cancelar
                      </button>
                    </span>
                  )
                ) : null}
              </div>
            </div>

            <div style={{ display: 'flex', gap: 22, flexWrap: 'wrap', alignItems: 'flex-start' }}>
              <div style={{ flex: '1 1 560px', minWidth: 0 }}>
                {view === 'arbol' ? (
                  <div className="og-chart">
                    <div className="og-inner" ref={chartRef} style={{ '--min': `${Math.max(1, shown.length) * 235 + Math.max(0, shown.length - 1) * 18 + 48}px` } as CSSProperties}>
                    {head && headPerson ? (
                      <div className={`og-dir${sel?.kind === 'role' && sel.id === head.id ? ' sel' : ''}`} onClick={() => pick(head.id)}>
                        {headPerson.name ? (
                          <Avatar id={headPerson.id} name={headPerson.name} photo={headPerson.photo} size={54} />
                        ) : (
                          <span style={{ width: 54, height: 54, borderRadius: '50%', background: '#22d3ee', color: '#081134', display: 'grid', placeItems: 'center', fontWeight: 900, flex: 'none' }}>{initials(head.title)}</span>
                        )}
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 10, letterSpacing: 2, color: '#22d3ee', fontWeight: 800, marginBottom: 3 }}>DIRECCIÓN</div>
                          <div style={{ fontSize: 17, fontWeight: 900, lineHeight: 1.15 }}>{head.title}</div>
                          {headPerson.name ? <div style={{ fontSize: 12, color: '#c8d4f5', marginTop: 3 }}>{headPerson.name}</div> : null}
                          {head.summary ? <div style={{ fontSize: 12, color: '#c8d4f5', marginTop: 5, lineHeight: 1.4 }}>{head.summary}</div> : null}
                        </div>
                      </div>
                    ) : null}
                    {shown.length ? (
                      <>
                        <div className="og-stem" />
                        <div
                          className="og-bus"
                          style={{ margin: `0 ${50 / shown.length}%`, background: `linear-gradient(90deg, ${shown.length > 1 ? shown.map((a) => a.color).join(',') : `${shown[0].color},${shown[0].color}`})` }}
                        />
                      </>
                    ) : null}
                    <div ref={board} className="og-cols" style={{ '--n': Math.max(1, shown.length) } as CSSProperties}>
                      {shown.map((a) => {
                        const col = rolesOf(roles, a.id);
                        return (
                          <div key={a.id} className="og-col" data-col={a.id} style={{ ...vars(a.color), borderRadius: 14, outline: overCol === String(a.id) ? `2px dashed ${a.color}` : 'none', outlineOffset: 4 }}>
                            <div className={`og-area${sel?.kind === 'area' && sel.id === a.id ? ' sel' : ''}`} onClick={() => setSel({ kind: 'area', id: a.id })}>
                              <span style={{ position: 'absolute', right: 11, top: 11, background: 'rgba(255,255,255,.25)', borderRadius: 999, fontSize: 11, fontWeight: 800, padding: '2px 9px' }}>
                                {col.length} {col.length === 1 ? 'puesto' : 'puestos'}
                              </span>
                              <AreaIcon value={a.icon} />
                              <div style={{ fontSize: 16, fontWeight: 900, marginTop: 9, lineHeight: 1.1 }}>{a.name}</div>
                              {a.objective ? <div style={{ fontSize: 11.5, marginTop: 5, lineHeight: 1.35, opacity: 0.95 }}>{a.objective}</div> : null}
                            </div>
                            <div className="og-rail">
                              {col.map((r) => roleCard(r, a.color))}
                              {dragId != null ? <DropSlot active={overCol === String(a.id)} /> : null}
                              {canEdit && dragId == null ? (
                                adding === a.id ? (
                                  <div style={{ background: ds.bgCard, border: `1.5px solid ${a.color}`, borderRadius: 12, padding: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
                                    <input
                                      autoFocus
                                      style={input}
                                      placeholder="Nombre del puesto"
                                      value={draft}
                                      onChange={(e) => setDraft(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') void addRole(a.id);
                                        if (e.key === 'Escape') {
                                          setAdding(null);
                                          setDraft('');
                                        }
                                      }}
                                    />
                                    <div style={{ display: 'flex', gap: 6 }}>
                                      <button type="button" style={{ ...buttonSt(), padding: '5px 12px' }} disabled={!draft.trim()} onClick={() => void addRole(a.id)}>
                                        Agregar
                                      </button>
                                      <button type="button" style={{ ...buttonSt(false), padding: '5px 12px' }} onClick={() => { setAdding(null); setDraft(''); }}>
                                        Cancelar
                                      </button>
                                    </div>
                                  </div>
                                ) : (
                                  <button type="button" className="og-add" onClick={() => { setAdding(a.id); setDraft(''); }}>
                                    + Agregar puesto
                                  </button>
                                )
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    </div>
                  </div>
                ) : view === 'lista' ? (
                  <RoleList areas={shown} roles={roles} personOf={personOf} onPick={pick} />
                ) : (
                  <PeopleView areas={areas} roles={roles} hidden={hidden} personOf={personOf} onPick={pick} />
                )}
              </div>

              {selRole ? (
                <div style={{ flex: '0 1 390px', minWidth: 300, position: 'sticky', top: 10 }}>
                  <RolePanel
                    key={selRole.id}
                    role={selRole}
                    area={areas.find((a) => a.id === selRole.area_id) || null}
                    areas={areas}
                    team={team}
                    canEdit={canEdit}
                    onClose={() => setSel(null)}
                    onSave={async (body, areaId) => {
                      const saved = await saveRole(selRole.id, body);
                      setData((cur) => (cur ? { ...cur, roles: cur.roles.map((r) => (r.id === saved.id ? saved : r)) } : cur));
                      if (areaId !== null && selRole.area_id !== null && areaId !== selRole.area_id) {
                        await moveRole(selRole.id, areaId, null);
                        await reload();
                      }
                    }}
                    onDelete={async () => {
                      await deleteRole(selRole.id);
                      setData((cur) => (cur ? { ...cur, roles: cur.roles.filter((r) => r.id !== selRole.id) } : cur));
                      setSel(null);
                    }}
                  />
                </div>
              ) : selArea ? (
                <div style={{ flex: '0 1 390px', minWidth: 300, position: 'sticky', top: 10 }}>
                  <AreaPanel
                    key={selArea.id}
                    area={selArea}
                    count={rolesOf(roles, selArea.id).length}
                    canEdit={canEdit}
                    onClose={() => setSel(null)}
                    onSave={async (body) => {
                      const saved = await saveArea(selArea.id, body);
                      setData((cur) => (cur ? { ...cur, areas: cur.areas.map((a) => (a.id === saved.id ? saved : a)) } : cur));
                    }}
                    onDelete={async () => {
                      await deleteArea(selArea.id);
                      setSel(null);
                      await reload();
                    }}
                  />
                </div>
              ) : null}
            </div>
          </>
        ) : null}
      </Loading>
    </Page>
  );
}
