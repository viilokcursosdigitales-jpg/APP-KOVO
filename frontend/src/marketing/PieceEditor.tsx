/** Ficha de una pieza: imágenes, datos, guion y láminas. La usan Producción creativa y Creativos. */
import { useState } from 'react';
import { Card } from '../control/ui';
import { ds } from '../design-system/ds';
import { buttonSt } from '../fisico/format';
import { Notice } from '../fisico/ui';
import { sendJson } from '../fisico/data';
import { ANGLES, loadList, TYPE_LABEL, useTeam, type Funnel, type MkType, type Piece, type Slide, type Stage } from './api';
import { NetworkLogo } from './CardBits';
import { FUNNEL_INFO, NETWORKS } from './cards';
import { DESTINOS, KINDS } from './creativos';
import { GenerarMedia } from './GenerarMedia';
import { GenerarTexto } from './GenerarTexto';
import { PieceImagePanel, type PieceImage } from './PieceImages';
import { area, input } from './shared';
import { useCanEdit } from './useCanEdit';
import { DateInput, Field } from './ui';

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

export function PieceEditor({ piece, images, onImages, onSave, onDelete, onClose }: { piece: Piece; images: PieceImage[] | undefined; onImages: () => Promise<Stage | void>; onSave: (p: Partial<Piece>) => Promise<void>; onDelete: () => Promise<void>; onClose: () => void }) {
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
        <Field label="Destino (módulo Creativos)">
          <select style={input} value={f.destino || ''} disabled={!canEdit} onChange={(e) => set('destino', e.target.value)}>
            <option value="">Sin destino</option>
            {DESTINOS.map((d) => (
              <option key={d.id} value={d.id}>
                {d.nombre}
              </option>
            ))}
          </select>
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
      {canEdit ? (
        <GenerarTexto
          titulo={f.title}
          notas={f.notes}
          onGenerar={async (prompt) => {
            // Primero se guarda lo que esté editado, para que la IA lea eso y no se pierda.
            await onSave(f);
            await sendJson('/api/ia/creativo', 'POST', { id: piece.id, prompt });
            const fresh = (await loadList<Piece>('pieces')).find((x) => x.id === piece.id);
            if (fresh) setF((cur) => ({ ...cur, script: fresh.script, stage: fresh.stage }));
            await onImages();
          }}
        />
      ) : null}
      {canEdit ? (
        <GenerarMedia
          id={piece.id}
          onImagen={async () => {
            const stage = await onImages();
            if (stage) set('stage', stage);
          }}
        />
      ) : null}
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
