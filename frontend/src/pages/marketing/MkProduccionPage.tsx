import { useMemo, useState, type CSSProperties } from 'react';
import { Card, Page } from '../../control/ui';
import { LineIcon } from '../../design-system/LineIcon';
import { ProdFilters, ProdHero } from '../../marketing/ProdHeader';
import { filterPieces, NO_FILTER, STAGE_INFO } from '../../marketing/stages';
import { ds } from '../../design-system/ds';
import { buttonSt } from '../../fisico/format';
import { Notice, Pill } from '../../fisico/ui';
import { ANGLES, loadList, STAGE_LABEL, STAGES, TYPE_LABEL, useRows, useTeam, type Funnel, type Lead, type MkType, type Piece, type Slide, type Stage } from '../../marketing/api';
import { Avatar, FunnelTag, NetworkLogo } from '../../marketing/CardBits';
import { FUNNEL_INFO, NETWORKS } from '../../marketing/cards';
import { useBoardDrag } from '../../marketing/useBoardDrag';
import { useCanEdit } from '../../marketing/useCanEdit';
import { DateInput, DropSlot, Field, Loading } from '../../marketing/ui';
import { area, input } from '../../marketing/shared';
import { PieceImagePanel, PieceThumb, usePieceImages, type PieceImage } from '../../marketing/PieceImages';

const KINDS: [string, string][] = [
  ['reel', 'Reel'],
  ['carrusel', 'Carrusel'],
  ['historia', 'Historia'],
  ['anuncio', 'Anuncio'],
  ['pagina', 'Página'],
  ['video', 'Vídeo largo'],
  ['otro', 'Otro'],
];
const FUNNELS: [Funnel, string][] = (Object.keys(FUNNEL_INFO) as Funnel[]).map((k) => [k, FUNNEL_INFO[k].label]);

/** Vista previa de las láminas con la marca de Raizko: fondo azul noche, acento cian en la última. */
function SlidePreview({ slides }: { slides: Slide[] }) {
  if (!slides.length) return null;
  return (
    <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }} aria-label="Vista previa del carrusel">
      {slides.map((s, i) => {
        const last = i === slides.length - 1 && slides.length > 1;
        return (
          <div
            key={i}
            style={{
              flex: '0 0 120px',
              aspectRatio: '4 / 5',
              background: last ? '#22D3EE' : '#081134',
              color: last ? '#081134' : '#fff',
              borderRadius: 8,
              padding: 10,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              overflow: 'hidden',
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 800, lineHeight: 1.2 }}>{s.title || `Lámina ${i + 1}`}</div>
            <div style={{ fontSize: 9, opacity: 0.85, lineHeight: 1.3 }}>{s.body}</div>
          </div>
        );
      })}
    </div>
  );
}

function PieceEditor({ piece, images, onImages, onSave, onDelete, onClose }: { piece: Piece; images: PieceImage[] | undefined; onImages: () => Promise<Stage | void>; onSave: (p: Partial<Piece>) => Promise<void>; onDelete: () => Promise<void>; onClose: () => void }) {
  const canEdit = useCanEdit();
  const team = useTeam();
  const [f, setF] = useState<Piece>(piece);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Piece>(k: K, v: Piece[K]) => setF((cur) => ({ ...cur, [k]: v }));
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr('');
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const setSlide = (i: number, patch: Partial<Slide>) => set('slides', f.slides.map((s, k) => (k === i ? { ...s, ...patch } : s)));

  return (
    <Card title={`Pieza: ${piece.title}`}>
      <PieceImagePanel
        pieceId={piece.id}
        images={images}
        canEdit={canEdit}
        onChanged={async () => {
          // Aprobar mueve la pieza a Revisión: el formulario abierto no debe devolverla a la columna anterior al guardar.
          const stage = await onImages();
          if (stage) set('stage', stage);
        }}
      />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
        <Field label="Título">
          <input style={input} value={f.title} disabled={!canEdit} onChange={(e) => set('title', e.target.value)} />
        </Field>
        <Field label="Tipo de pieza">
          <select style={input} value={f.kind} disabled={!canEdit} onChange={(e) => set('kind', e.target.value)}>
            {KINDS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Segmento">
          <input style={input} value={f.segment} disabled={!canEdit} onChange={(e) => set('segment', e.target.value)} />
        </Field>
        <Field label="Ángulo">
          <input style={input} list="mk-angles" value={f.angle} disabled={!canEdit} onChange={(e) => set('angle', e.target.value)} />
          <datalist id="mk-angles">
            {ANGLES.map((a) => (
              <option key={a} value={a} />
            ))}
          </datalist>
        </Field>
        <Field label="Tipo de marketing">
          <select style={input} value={f.mk_type} disabled={!canEdit} onChange={(e) => set('mk_type', e.target.value as MkType)}>
            {(Object.keys(TYPE_LABEL) as MkType[]).map((t) => (
              <option key={t} value={t}>
                {TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Tipo de contenido">
          <select style={input} value={f.funnel_stage} disabled={!canEdit} onChange={(e) => set('funnel_stage', e.target.value as Funnel)}>
            {FUNNELS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Red social">
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {NETWORKS.map(([v, l]) => (
              <button
                key={v}
                type="button"
                title={l}
                aria-label={l}
                aria-pressed={f.network === v}
                disabled={!canEdit}
                onClick={() => set('network', f.network === v ? '' : v)}
                style={{ width: 36, height: 36, borderRadius: 9, display: 'grid', placeItems: 'center', background: ds.bgCard, cursor: canEdit ? 'pointer' : 'default', border: `1.5px solid ${f.network === v ? ds.brand : ds.borderCard}`, boxShadow: f.network === v ? `0 0 0 2px ${ds.brandBg}` : 'none' }}
              >
                <NetworkLogo network={v} size={24} />
              </button>
            ))}
          </div>
        </Field>
        <Field label="Responsable">
          <select style={input} value={f.owner_user_id ?? ''} disabled={!canEdit} onChange={(e) => set('owner_user_id', e.target.value ? Number(e.target.value) : null)}>
            <option value="">Sin responsable</option>
            {team.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
                {m.job_title ? ` · ${m.job_title}` : ''}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Fecha límite">
          <DateInput style={input} value={f.due_on || ''} disabled={!canEdit} onChange={(v) => set('due_on', v || null)} />
        </Field>
        <Field label="Enlace del archivo o de la publicación">
          <input style={input} value={f.link} disabled={!canEdit} onChange={(e) => set('link', e.target.value)} />
        </Field>
      </div>
      <div style={{ marginTop: 10 }}>
        <Field label="Guion o texto" hint="Gancho, desarrollo y cierre. Para un vídeo, aquí va lo que se dice.">
          <textarea style={{ ...area, minHeight: 130 }} value={f.script} disabled={!canEdit} onChange={(e) => set('script', e.target.value)} />
        </Field>
      </div>
      {f.kind === 'carrusel' ? (
        <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <strong style={{ fontSize: 13, color: ds.textPrimary }}>Láminas del carrusel</strong>
          <SlidePreview slides={f.slides} />
          {f.slides.map((s, i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 2fr auto', gap: 8, alignItems: 'start' }}>
              <input style={input} placeholder={`Título de la lámina ${i + 1}`} value={s.title} disabled={!canEdit} onChange={(e) => setSlide(i, { title: e.target.value })} />
              <input style={input} placeholder="Texto" value={s.body} disabled={!canEdit} onChange={(e) => setSlide(i, { body: e.target.value })} />
              {canEdit ? (
                <button type="button" style={buttonSt(false)} onClick={() => set('slides', f.slides.filter((_, k) => k !== i))}>
                  Quitar
                </button>
              ) : null}
            </div>
          ))}
          {canEdit && f.slides.length < 20 ? (
            <div>
              <button type="button" style={buttonSt(false)} onClick={() => set('slides', [...f.slides, { title: '', body: '' }])}>
                Agregar lámina
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
      <div style={{ marginTop: 10 }}>
        <Field label="Notas">
          <textarea style={area} value={f.notes} disabled={!canEdit} onChange={(e) => set('notes', e.target.value)} />
        </Field>
      </div>
      {err ? <div style={{ marginTop: 10 }}><Notice tone="bad">{err}</Notice></div> : null}
      <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
        {canEdit ? (
          <>
            <button type="button" style={buttonSt()} disabled={busy} onClick={() => void run(async () => { await onSave(f); onClose(); })}>
              Guardar
            </button>
            <button
              type="button"
              style={buttonSt(false)}
              disabled={busy}
              onClick={() => {
                if (window.confirm('¿Borrar esta pieza? No se puede deshacer.')) void run(async () => { await onDelete(); onClose(); });
              }}
            >
              Borrar
            </button>
          </>
        ) : null}
        <button type="button" style={buttonSt(false)} onClick={onClose}>
          Cerrar
        </button>
      </div>
    </Card>
  );
}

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
                          <Pill tone="info">{KINDS.find(([v]) => v === p.kind)?.[1] || p.kind}</Pill>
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
