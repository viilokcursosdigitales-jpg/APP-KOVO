import { useMemo, useState, type CSSProperties } from 'react';
import { Page } from '../../control/ui';
import { LineIcon } from '../../design-system/LineIcon';
import { ProdFilters, ProdHero } from '../../marketing/ProdHeader';
import { filterPieces, NO_FILTER, STAGE_INFO } from '../../marketing/stages';
import { ds } from '../../design-system/ds';
import { buttonSt } from '../../fisico/format';
import { Notice, Pill } from '../../fisico/ui';
import { loadList, STAGE_LABEL, STAGES, useRows, useTeam, type Lead, type Piece, type Stage } from '../../marketing/api';
import { Avatar, FunnelTag, NetworkLogo } from '../../marketing/CardBits';
import { FUNNEL_INFO } from '../../marketing/cards';
import { kindLabel } from '../../marketing/creativos';
import { PieceEditor } from '../../marketing/PieceEditor';
import { useBoardDrag } from '../../marketing/useBoardDrag';
import { useCanEdit } from '../../marketing/useCanEdit';
import { DropSlot, Loading } from '../../marketing/ui';
import { input } from '../../marketing/shared';
import { PieceThumb, usePieceImages } from '../../marketing/PieceImages';

export default function MkProduccionPage() {
  const pieces = useRows<Piece>('pieces');
  const leads = useRows<Lead>('leads');
  const team = useTeam();
  const imgs = usePieceImages();
  const people = useMemo(() => new Map(team.map((m) => [m.id, m])), [team]);
  const canEdit = useCanEdit();
  const [openId, setOpenId] = useState<number | null>(null);
  const [adding, setAdding] = useState<Stage | null>(null);
  const [draft, setDraft] = useState('');
  const [filter, setFilter] = useState(NO_FILTER);
  const shown = useMemo(() => filterPieces(pieces.rows || [], filter), [pieces.rows, filter]);
  const [err, setErr] = useState('');
  const leadsBy = useMemo(() => {
    const m = new Map<number, number>();
    for (const l of leads.rows || []) if (l.piece_id) m.set(l.piece_id, (m.get(l.piece_id) || 0) + 1);
    return m;
  }, [leads.rows]);
  const opened = (pieces.rows || []).find((p) => p.id === openId) || null;

  const create = async (st: Stage) => {
    const title = draft.trim();
    if (!title) return;
    setErr('');
    setDraft('');
    try {
      await pieces.add({ title, stage: st });
      setFilter(NO_FILTER);
    } catch (e) {
      setDraft(title);
      setErr((e as Error).message);
    }
  };
  const moveTo = async (id: number, next: Stage) => {
    const p = (pieces.rows || []).find((x) => x.id === id);
    if (!p || p.stage === next || !canEdit) return;
    setErr('');
    try {
      await pieces.patch(p.id, { stage: next });
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const { board, dragId, overCol: overStage } = useBoardDrag({ enabled: canEdit && pieces.rows !== null, onMove: (id, col) => void moveTo(id, col as Stage) });

  return (
    <Page>
      <ProdHero
        pieces={pieces.rows}
        canAdd={canEdit}
        onNew={() => {
          setAdding('idea');
          setDraft('');
        }}
      />
      <Loading error={pieces.error} ready={pieces.rows !== null}>
        {err ? <Notice tone="bad">{err}</Notice> : null}
        <ProdFilters pieces={pieces.rows || []} team={team} value={filter} onChange={setFilter} />
        <div ref={board} className="kvp-board">
          {STAGES.map((st) => {
            const col = shown.filter((p) => p.stage === st);
            return (
              <div
                key={st}
                data-col={st}
                className={`kvp-col${overStage === st ? ' over' : ''}`}
                style={STAGE_INFO[st].vars as CSSProperties}
              >
                <div className="kvp-col-hd">
                  <span className="kvp-col-ic">
                    <LineIcon name={STAGE_INFO[st].icon} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div className="kvp-col-name">{STAGE_LABEL[st]}</div>
                    <div className="kvp-col-hint">{STAGE_INFO[st].hint}</div>
                  </div>
                  <span className="kvp-col-n">{col.length}</span>
                </div>
                <div className="kvp-cards">
                  {col.map((p) => {
                    const fi = FUNNEL_INFO[p.funnel_stage] || FUNNEL_INFO.atraer;
                    const who = p.owner_user_id ? people.get(p.owner_user_id) : undefined;
                    return (
                      <div
                        key={p.id}
                        className="kv-drag-card kvp-card"
                        data-card={p.id}
                        style={{ '--k': fi.bar, '--kbg': fi.bg, '--kb': fi.border, cursor: canEdit ? 'grab' : 'default', opacity: dragId === p.id ? 0.4 : 1 } as CSSProperties}
                      >
                        <PieceThumb images={imgs.byPiece.get(p.id)} title={p.title} onOpen={() => setOpenId(p.id)} />
                        <div style={{ display: 'flex', gap: 9, alignItems: 'center' }}>
                          {p.network ? <NetworkLogo network={p.network} size={28} /> : null}
                          <button type="button" onClick={() => setOpenId(p.id)} style={{ all: 'unset', cursor: 'pointer', fontSize: 13, fontWeight: 700, lineHeight: 1.25, color: ds.textPrimary, flex: 1, minWidth: 0 }}>
                            {p.title}
                          </button>
                        </div>
                        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                          <FunnelTag funnel={p.funnel_stage} />
                          <Pill tone="info">{kindLabel(p.kind)}</Pill>
                          {p.angle ? <Pill>{p.angle}</Pill> : null}
                          {leadsBy.get(p.id) ? <Pill tone="good">{leadsBy.get(p.id)} leads</Pill> : null}
                        </div>
                        {who ? (
                          <div className="kvp-who">
                            <Avatar id={who.id} name={who.name} photo={who.photo} size={30} />
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: 12, fontWeight: 700, color: ds.textPrimary, lineHeight: 1.15 }}>{who.name}</div>
                              {who.job_title ? <div style={{ fontSize: 10.5, color: fi.text, lineHeight: 1.2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{who.job_title}</div> : null}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                  {dragId != null ? <DropSlot active={overStage === st} /> : null}
                  {canEdit && dragId == null ? (
                    adding === st ? (
                      <div style={{ background: ds.bgCard, border: `1px solid ${ds.brand}`, borderRadius: 10, padding: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <input
                          autoFocus
                          style={input}
                          placeholder="Título de la pieza"
                          value={draft}
                          onChange={(e) => setDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void create(st);
                            if (e.key === 'Escape') {
                              setAdding(null);
                              setDraft('');
                            }
                          }}
                        />
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button type="button" style={{ ...buttonSt(true), padding: '5px 12px' }} disabled={!draft.trim()} onClick={() => void create(st)}>
                            Agregar
                          </button>
                          <button
                            type="button"
                            style={{ ...buttonSt(false), padding: '5px 12px' }}
                            onClick={() => {
                              setAdding(null);
                              setDraft('');
                            }}
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="kvp-add"
                        onClick={() => {
                          setAdding(st);
                          setDraft('');
                        }}
                      >
                        <span aria-hidden>+</span> Agregar
                      </button>
                    )
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
        {opened ? (
          <PieceEditor
            key={opened.id}
            piece={opened}
            images={imgs.byPiece.get(opened.id)}
            onImages={async () => {
              await Promise.all([imgs.reload(), pieces.reload()]);
              const fresh = await loadList<Piece>('pieces');
              return fresh.find((x) => x.id === opened.id)?.stage;
            }}
            onSave={async (p) => void (await pieces.change(opened.id, p))}
            onDelete={() => pieces.remove(opened.id)}
            onClose={() => setOpenId(null)}
          />
        ) : null}
      </Loading>
    </Page>
  );
}
