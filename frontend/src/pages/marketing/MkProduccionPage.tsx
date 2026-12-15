import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { Card, Page } from '../../control/ui';
import { ds } from '../../design-system/ds';
import { buttonSt } from '../../fisico/format';
import { Notice, Pill } from '../../fisico/ui';
import { ANGLES, STAGE_LABEL, STAGES, TYPE_LABEL, useRows, type Funnel, type Lead, type MkType, type Piece, type Slide, type Stage } from '../../marketing/api';
import { useCanEdit } from '../../marketing/useCanEdit';
import { Field, Header, Loading } from '../../marketing/ui';
import { area, input } from '../../marketing/shared';

const KINDS: [string, string][] = [
  ['reel', 'Reel'],
  ['carrusel', 'Carrusel'],
  ['historia', 'Historia'],
  ['anuncio', 'Anuncio'],
  ['pagina', 'Página'],
  ['video', 'Vídeo largo'],
  ['otro', 'Otro'],
];
const FUNNELS: [Funnel, string][] = [
  ['atraer', 'Atraer'],
  ['nutrir', 'Nutrir'],
  ['cerrar', 'Cerrar'],
];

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

function PieceEditor({ piece, onSave, onDelete, onClose }: { piece: Piece; onSave: (p: Partial<Piece>) => Promise<void>; onDelete: () => Promise<void>; onClose: () => void }) {
  const canEdit = useCanEdit();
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
        <Field label="Etapa del embudo">
          <select style={input} value={f.funnel_stage} disabled={!canEdit} onChange={(e) => set('funnel_stage', e.target.value as Funnel)}>
            {FUNNELS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Fecha límite">
          <input style={input} type="date" value={f.due_on || ''} disabled={!canEdit} onChange={(e) => set('due_on', e.target.value || null)} />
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
  const canEdit = useCanEdit();
  const [openId, setOpenId] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [err, setErr] = useState('');
  const [dragId, setDragId] = useState<number | null>(null);
  const [overStage, setOverStage] = useState<Stage | null>(null);
  const leadsBy = useMemo(() => {
    const m = new Map<number, number>();
    for (const l of leads.rows || []) if (l.piece_id) m.set(l.piece_id, (m.get(l.piece_id) || 0) + 1);
    return m;
  }, [leads.rows]);
  const opened = (pieces.rows || []).find((p) => p.id === openId) || null;

  const create = async () => {
    if (!title.trim()) return;
    setErr('');
    try {
      const p = await pieces.add({ title });
      setTitle('');
      setOpenId(p.id);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const moveTo = async (id: number, next: Stage) => {
    const p = (pieces.rows || []).find((x) => x.id === id);
    if (!p || p.stage === next || !canEdit) return;
    setErr('');
    try {
      await pieces.change(p.id, { stage: next });
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const move = (p: Piece, dir: 1 | -1) => {
    const next = STAGES[STAGES.indexOf(p.stage) + dir];
    return next ? moveTo(p.id, next as Stage) : Promise.resolve();
  };
  const onDrop = (e: DragEvent, st: Stage) => {
    e.preventDefault();
    const id = Number(e.dataTransfer.getData('text/plain')) || dragId;
    setDragId(null);
    setOverStage(null);
    if (id) void moveTo(id, st);
  };

  // Arrastre con el dedo: se mantiene pulsada la tarjeta y se suelta sobre otra columna.
  const ready = pieces.rows !== null;
  const board = useRef<HTMLDivElement>(null);
  const moveRef = useRef(moveTo);
  useEffect(() => {
    moveRef.current = moveTo;
  });
  useEffect(() => {
    const el = board.current;
    if (!el || !canEdit) return undefined;
    let timer: number | undefined;
    let active: number | null = null;
    let col: Stage | null = null;
    let sx = 0;
    let sy = 0;
    const reset = () => {
      window.clearTimeout(timer);
      active = null;
      col = null;
      setDragId(null);
      setOverStage(null);
    };
    const start = (e: TouchEvent) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>('[data-card]');
      if (!card) return;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      timer = window.setTimeout(() => {
        active = Number(card.dataset.card);
        setDragId(active);
      }, 350);
    };
    const mv = (e: TouchEvent) => {
      const t0 = e.touches[0];
      if (active == null) {
        if (Math.abs(t0.clientX - sx) > 8 || Math.abs(t0.clientY - sy) > 8) window.clearTimeout(timer);
        return;
      }
      e.preventDefault();
      const c = document.elementFromPoint(t0.clientX, t0.clientY)?.closest<HTMLElement>('[data-col]');
      col = c ? (c.dataset.col as Stage) : null;
      setOverStage(col);
    };
    const end = () => {
      if (active != null && col != null) void moveRef.current(active, col);
      reset();
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', mv, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', reset);
    return () => {
      window.clearTimeout(timer);
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', mv);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', reset);
    };
  }, [canEdit, ready]);

  return (
    <Page>
      <Header title="Producción creativa" sub="Cada pieza pasa de idea a publicada. Aquí también se escribe y se edita." />
      <Loading error={pieces.error} ready={pieces.rows !== null}>
        {canEdit ? (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input style={{ ...input, maxWidth: 360 }} placeholder="Título de la nueva pieza" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void create()} />
            <button type="button" style={buttonSt()} onClick={() => void create()}>
              Agregar idea
            </button>
          </div>
        ) : null}
        {err ? <Notice tone="bad">{err}</Notice> : null}
        <div ref={board} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10, alignItems: 'start' }}>
          {STAGES.map((st) => {
            const col = (pieces.rows || []).filter((p) => p.stage === st);
            return (
              <div
                key={st}
                data-col={st}
                onDragOver={(e) => {
                  if (canEdit) {
                    e.preventDefault();
                    setOverStage(st);
                  }
                }}
                onDragLeave={() => setOverStage((c) => (c === st ? null : c))}
                onDrop={(e) => onDrop(e, st)}
                style={{ background: overStage === st ? '#e3ecfd' : ds.bgSubtle, outline: overStage === st ? `2px dashed ${ds.brand}` : 'none', borderRadius: 12, padding: 10, minHeight: 120 }}
              >
                <div style={{ fontSize: 12, fontWeight: 700, color: ds.textSecondary, marginBottom: 8 }}>
                  {STAGE_LABEL[st].toUpperCase()} · {col.length}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {col.map((p) => (
                    <div
                      key={p.id}
                      data-card={p.id}
                      draggable={canEdit}
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', String(p.id));
                        e.dataTransfer.effectAllowed = 'move';
                        setDragId(p.id);
                      }}
                      onDragEnd={() => {
                        setDragId(null);
                        setOverStage(null);
                      }}
                      style={{ background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 10, padding: 10, display: 'flex', flexDirection: 'column', gap: 6, cursor: canEdit ? 'grab' : 'default', opacity: dragId === p.id ? 0.4 : 1 }}
                    >
                      <button type="button" onClick={() => setOpenId(p.id)} style={{ all: 'unset', cursor: 'pointer', fontSize: 13, fontWeight: 600, color: ds.textPrimary }}>
                        {p.title}
                      </button>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        <Pill tone="info">{KINDS.find(([v]) => v === p.kind)?.[1] || p.kind}</Pill>
                        {p.angle ? <Pill>{p.angle}</Pill> : null}
                        {leadsBy.get(p.id) ? <Pill tone="good">{leadsBy.get(p.id)} leads</Pill> : null}
                      </div>
                      {canEdit ? (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button type="button" style={{ ...buttonSt(false), padding: '3px 9px' }} disabled={st === 'idea'} onClick={() => void move(p, -1)} aria-label="Mover a la etapa anterior">
                            ←
                          </button>
                          <button type="button" style={{ ...buttonSt(false), padding: '3px 9px' }} disabled={st === 'publicada'} onClick={() => void move(p, 1)} aria-label="Mover a la etapa siguiente">
                            →
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        {opened ? (
          <PieceEditor
            key={opened.id}
            piece={opened}
            onSave={async (p) => void (await pieces.change(opened.id, p))}
            onDelete={() => pieces.remove(opened.id)}
            onClose={() => setOpenId(null)}
          />
        ) : null}
      </Loading>
    </Page>
  );
}
