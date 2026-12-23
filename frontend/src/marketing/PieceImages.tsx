/** Imágenes de una pieza de Producción creativa: miniatura en la tarjeta y vista para aprobarlas o pedir cambios. */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { apiFetch } from '../auth/api';
import { getJson } from '../control/api';
import { ds } from '../design-system/ds';
import { buttonSt } from '../fisico/format';
import { sendJson } from '../fisico/data';
import { Notice, Pill } from '../fisico/ui';
import { area } from './shared';

export type PieceImage = { id: number; piece_id: number; slot?: number; version: number; status: 'pendiente' | 'aprobada' | 'cambios'; comment: string; created_at: string };

const STATUS: Record<PieceImage['status'], { label: string; tone: 'good' | 'warn' | 'bad' }> = {
  pendiente: { label: 'Por aprobar', tone: 'warn' },
  aprobada: { label: 'Aprobada', tone: 'good' },
  cambios: { label: 'Pediste cambios', tone: 'bad' },
};

/** Versiones por pieza, de la más nueva a la más vieja. Se refresca al volver a la pestaña (Claude puede haber subido otra). */
export function usePieceImages() {
  const [images, setImages] = useState<PieceImage[]>([]);
  const reload = useCallback(
    () =>
      getJson<{ images: PieceImage[] }>('/api/marketing/piece-images')
        .then((r) => setImages(r.images || []))
        .catch(() => undefined),
    [],
  );
  useEffect(() => {
    void reload();
    const onFocus = () => void reload();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [reload]);
  const byPiece = useMemo(() => {
    const m = new Map<number, PieceImage[]>();
    for (const i of images) m.set(i.piece_id, [...(m.get(i.piece_id) || []), i]);
    return m;
  }, [images]);
  return { byPiece, reload };
}

/** La versión que manda: la aprobada si hay, y si no la más nueva. */
function principal(list: PieceImage[]) {
  return list.find((i) => i.status === 'aprobada') || list[0];
}

/** La imagen pide sesión, así que se baja con apiFetch y se muestra como blob. */
// eslint-disable-next-line react-refresh/only-export-components
export function useImageUrl(id: number | undefined) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!id) return;
    let off = false;
    let made = '';
    apiFetch(`/api/marketing/piece-images/${id}/file`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error())))
      .then((b) => {
        if (off) return;
        made = URL.createObjectURL(b);
        setUrl(made);
      })
      .catch(() => undefined);
    return () => {
      off = true;
      if (made) URL.revokeObjectURL(made);
      setUrl('');
    };
  }, [id]);
  return url;
}

export function PieceThumb({ images, title, onOpen }: { images: PieceImage[] | undefined; title: string; onOpen: () => void }) {
  const img = images && images.length ? principal(images) : undefined;
  const url = useImageUrl(img?.id);
  if (!img) return null;
  return (
    <>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Ver la imagen de ${title}`}
        style={{ padding: 0, border: `1px solid ${ds.borderCard}`, borderRadius: 9, overflow: 'hidden', background: ds.bgCard, height: 140, cursor: 'pointer', display: 'block', width: '100%' }}
      >
        {url ? <img src={url} alt="" draggable={false} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} /> : null}
      </button>
      <div>
        <Pill tone={STATUS[img.status].tone}>{STATUS[img.status].label}</Pill>
      </div>
    </>
  );
}

const readFile = (file: File) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => no(new Error('No se pudo leer el archivo'));
    r.readAsDataURL(file);
  });

export function PieceImagePanel({ pieceId, images, canEdit, onChanged }: { pieceId: number; images: PieceImage[] | undefined; canEdit: boolean; onChanged: (approved: boolean) => Promise<void> }) {
  const list = images || [];
  const [selId, setSelId] = useState<number | null>(null);
  const sel = list.find((i) => i.id === selId) || (list.length ? principal(list) : undefined);
  const url = useImageUrl(sel?.id);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  // La pieza se abre debajo del tablero: se lleva a la vista cuando ya se ve la imagen.
  const rootRef = useRef<HTMLDivElement>(null);
  const scrolled = useRef(false);
  useEffect(() => {
    if (!url || scrolled.current || !rootRef.current) return;
    scrolled.current = true;
    rootRef.current.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }, [url]);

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
  const upload = (file: File | undefined) => {
    if (!file) return;
    void run(async () => {
      if (file.size > 4 * 1024 * 1024) throw new Error('La imagen pesa más de 4 MB. Súbela más liviana');
      const img = await sendJson<PieceImage>(`/api/marketing/pieces/${pieceId}/images`, 'POST', { data_url: await readFile(file) });
      await onChanged(false);
      setSelId(img.id);
    });
  };
  const review = (aprobar: boolean) =>
    void run(async () => {
      if (!sel) return;
      if (!aprobar && !comment.trim()) throw new Error('Escribe qué le cambiarías');
      await sendJson(`/api/marketing/piece-images/${sel.id}/review`, 'POST', { aprobar, comentario: comment });
      setComment('');
      setSelId(sel.id);
      await onChanged(aprobar);
    });

  const picker = (
    <input
      ref={fileRef}
      type="file"
      accept="image/png,image/jpeg,image/webp"
      hidden
      onChange={(e) => {
        upload(e.target.files?.[0]);
        e.target.value = '';
      }}
    />
  );
  const small: CSSProperties = { ...buttonSt(false), padding: '5px 11px' };

  if (!sel) {
    return canEdit ? (
      <div style={{ border: `1.5px dashed ${ds.borderCard}`, borderRadius: 12, padding: 14, marginBottom: 14, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 200, fontSize: 13, color: ds.textSecondary }}>Esta pieza todavía no tiene imagen. Pídesela a Claude o súbela tú.</div>
        <button type="button" style={buttonSt(false)} disabled={busy} onClick={() => fileRef.current?.click()}>
          {busy ? 'Subiendo…' : 'Subir imagen'}
        </button>
        {picker}
        {err ? <div style={{ width: '100%' }}><Notice tone="bad">{err}</Notice></div> : null}
      </div>
    ) : null;
  }

  return (
    <div ref={rootRef} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))', gap: 18, marginBottom: 18, paddingBottom: 18, borderBottom: `1px solid ${ds.borderCard}` }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ border: `1px solid ${ds.borderCard}`, borderRadius: 12, overflow: 'hidden', background: ds.bgCard, minHeight: 220, display: 'grid', placeItems: 'center' }}>
          {url ? <img src={url} alt={`Versión ${sel.version}`} style={{ width: '100%', maxHeight: 560, objectFit: 'contain', display: 'block' }} /> : <span style={{ fontSize: 13, color: ds.textSecondary }}>Cargando imagen…</span>}
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12, color: ds.textSecondary }}>Versiones</span>
          {[...list].reverse().map((i) => (
            <button
              key={i.id}
              type="button"
              aria-pressed={i.id === sel.id}
              onClick={() => setSelId(i.id)}
              style={{ ...small, ...(i.id === sel.id ? { borderColor: ds.brand, color: ds.brand, background: ds.brandBg } : null) }}
            >
              v{i.version}
            </button>
          ))}
          {canEdit ? (
            <button type="button" style={small} disabled={busy} aria-label="Subir otra versión" title="Subir otra versión" onClick={() => fileRef.current?.click()}>
              +
            </button>
          ) : null}
          {picker}
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <strong style={{ fontSize: 14, color: ds.textPrimary }}>Versión {sel.version}</strong>
          <Pill tone={STATUS[sel.status].tone}>{STATUS[sel.status].label}</Pill>
        </div>
        {sel.status === 'cambios' && sel.comment ? (
          <div style={{ background: ds.brandBg, borderRadius: 10, padding: 10, fontSize: 13, color: ds.textPrimary, whiteSpace: 'pre-wrap' }}>{sel.comment}</div>
        ) : null}
        {canEdit ? (
          <>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, fontWeight: 600, color: ds.textSecondary }}>
              ¿Qué le cambiarías?
              <textarea style={{ ...area, minHeight: 90 }} placeholder="Pon la silla más grande" value={comment} onChange={(e) => setComment(e.target.value)} />
            </label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {sel.status !== 'aprobada' ? (
                <button type="button" style={buttonSt()} disabled={busy} onClick={() => review(true)}>
                  Aprobar imagen
                </button>
              ) : null}
              <button type="button" style={buttonSt(false)} disabled={busy} onClick={() => review(false)}>
                Pedir cambios
              </button>
            </div>
          </>
        ) : null}
        {url ? (
          <div>
            <a href={url} download={`pieza-${pieceId}-v${sel.version}`} style={{ ...buttonSt(false), display: 'inline-block', textDecoration: 'none' }}>
              Descargar
            </a>
          </div>
        ) : null}
        {err ? <Notice tone="bad">{err}</Notice> : null}
      </div>
    </div>
  );
}
