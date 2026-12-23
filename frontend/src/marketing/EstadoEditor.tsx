/** Editor de un estado de WhatsApp: subes la foto, pides cambios en el chat y descargas el estado listo. */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../auth/api';
import { getJson } from '../control/api';
import { ds } from '../design-system/ds';
import { buttonSt } from '../fisico/format';
import { sendJson } from '../fisico/data';
import { Notice } from '../fisico/ui';
import type { Piece, Slide } from './api';
import { kindLabel } from './creativos';
import { pintarEstado, reducirFoto } from './estados';
import { usd } from './ia';
import { precioKie, type EstadoKie, type TrabajoKie } from './kie';
import { useImageUrl, type PieceImage } from './PieceImages';
import { area, input } from './shared';
import { useCanEdit } from './useCanEdit';

const soft: CSSProperties = { ...buttonSt(false), cursor: 'pointer' };
const cian: CSSProperties = { fontFamily: 'inherit', fontWeight: 700, fontSize: 13, borderRadius: 10, padding: '9px 13px', border: 0, background: '#22d3ee', color: '#081134', cursor: 'pointer' };
const etiqueta: CSSProperties = { display: 'grid', gap: 5, fontSize: 12, fontWeight: 600, color: '#cdd6f4' };
const campo: CSSProperties = { ...input, background: '#fff', color: '#0b1324' };
const pendiente = (t: TrabajoKie) => t.estado === 'creando' || t.estado === 'guardando';
const MAX = 6;

function bajar(url: string, nombre: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  a.click();
}

/** El video pide sesión, así que se baja y se muestra como blob. */
function useVideo(pieceId: number, version: number, activo: boolean) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!activo) return;
    let off = false;
    let hecho = '';
    apiFetch(`/api/marketing/pieces/${pieceId}/video`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error())))
      .then((b) => {
        if (off) return;
        hecho = URL.createObjectURL(b);
        setUrl(hecho);
      })
      .catch(() => undefined);
    return () => {
      off = true;
      if (hecho) URL.revokeObjectURL(hecho);
      setUrl('');
    };
  }, [pieceId, version, activo]);
  return url;
}

export function EstadoEditor({ piece, images, onImages, onSave, onDelete, onClose }: { piece: Piece; images: PieceImage[] | undefined; onImages: () => Promise<unknown>; onSave: (p: Partial<Piece>) => Promise<void>; onDelete: () => Promise<void>; onClose: () => void }) {
  const canEdit = useCanEdit();
  const esVideo = piece.kind === 'estado_video';
  const varias = piece.kind === 'estado_varias';
  const lista = images || [];
  const usados = Math.max(1, ...lista.map((i) => i.slot || 1), piece.slides.length);
  const [titulo, setTitulo] = useState(piece.title);
  const [huecos, setHuecos] = useState(usados);
  const [slot, setSlot] = useState(1);
  const [verId, setVerId] = useState<number | null>(null);
  const [textos, setTextos] = useState<string[]>(() => Array.from({ length: MAX }, (_, i) => piece.slides[i]?.title || ''));
  const [pedido, setPedido] = useState('');
  const [duracion, setDuracion] = useState(5);
  const [sonido, setSonido] = useState(false);
  const [trabajos, setTrabajos] = useState<TrabajoKie[]>([]);
  const [conLlave, setConLlave] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [videoVersion, setVideoVersion] = useState(0);
  const lienzo = useRef<HTMLCanvasElement>(null);
  const archivo = useRef<HTMLInputElement>(null);
  const archivoVideo = useRef<HTMLInputElement>(null);
  const enCurso = useRef(new Set<number>());
  const avisar = useRef(onImages);
  useEffect(() => {
    avisar.current = onImages;
  });

  const delHueco = lista.filter((i) => (i.slot || 1) === slot);
  const sel = delHueco.find((i) => i.id === verId) || delHueco[0];
  const url = useImageUrl(sel?.id);
  const video = useVideo(piece.id, videoVersion, esVideo);
  const texto = textos[slot - 1];

  useEffect(() => {
    if (lienzo.current && (url || !sel)) void pintarEstado(lienzo.current, url, texto).catch(() => undefined);
  }, [url, texto, sel]);

  const leer = useCallback(async () => {
    const l = await getJson<TrabajoKie[]>(`/api/kie/trabajos?pieza=${piece.id}&t=${Date.now()}`, 'No se pudo leer el avance');
    const terminados = l.filter((t) => t.estado === 'listo' && enCurso.current.has(t.id));
    enCurso.current = new Set(l.filter(pendiente).map((t) => t.id));
    setTrabajos(l);
    if (terminados.length) {
      setVerId(null);
      setVideoVersion((v) => v + 1);
      await avisar.current();
    }
  }, [piece.id]);

  useEffect(() => {
    getJson<EstadoKie>('/api/kie', 'No se pudo leer KIE.ai').then(
      (r) => {
        setConLlave(r.conectada);
        if (r.conectada) void leer().catch(() => {});
      },
      () => setConLlave(false),
    );
  }, [leer]);

  const hayPendientes = trabajos.some(pendiente);
  useEffect(() => {
    if (!hayPendientes) return;
    const t = setInterval(() => void leer().catch(() => {}), 8000);
    return () => clearInterval(t);
  }, [hayPendientes, leer]);

  const correr = async (fn: () => Promise<void>) => {
    setError('');
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const guardar = () => {
    const slides: Slide[] = textos.slice(0, huecos).map((t) => ({ title: t, body: '' }));
    return onSave({ title: titulo.trim() || piece.title, slides });
  };

  const subirFoto = (file: File | undefined) => {
    if (!file) return;
    void correr(async () => {
      await sendJson(`/api/marketing/pieces/${piece.id}/images`, 'POST', { data_url: await reducirFoto(file), slot });
      setVerId(null);
      await onImages();
    });
  };
  const subirVideo = (file: File | undefined) => {
    if (!file) return;
    void correr(async () => {
      if (file.size > 16 * 1024 * 1024) throw new Error('El video pesa más de 16 MB. Súbelo más liviano.');
      const r = await apiFetch(`/api/marketing/pieces/${piece.id}/video`, { method: 'POST', headers: { 'Content-Type': file.type || 'video/mp4' }, body: file });
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error || 'No se pudo subir el video');
      setVideoVersion((v) => v + 1);
    });
  };
  const aplicar = () =>
    void correr(async () => {
      await sendJson('/api/kie/crear', 'POST', { id: piece.id, tipo: esVideo ? 'video' : 'imagen', prompt: pedido, base: sel?.id, slot, formato: '9:16', duracion, sonido });
      setPedido('');
      await leer();
    });

  const costo = usd(Math.round(precioKie(esVideo ? 'video' : 'imagen', duracion, sonido) * 100) / 100);
  const historial = [...trabajos].filter((t) => esVideo || t.slot === slot).reverse();

  return (
    <div style={{ background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 18, padding: 16, display: 'grid', gap: 14 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <input aria-label="Nombre del estado" style={{ ...input, flex: '1 1 220px', fontWeight: 700 }} value={titulo} disabled={!canEdit} onChange={(e) => setTitulo(e.target.value)} />
        <span style={{ fontSize: 12, fontWeight: 700, color: ds.textSecondary }}>{kindLabel(piece.kind)}</span>
      </div>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))', gap: 16, alignItems: 'start' }}>
        <div style={{ display: 'grid', gap: 10, justifyItems: 'center' }}>
          <div style={{ width: 270, height: 480, borderRadius: 22, background: '#0b1324', padding: 6 }}>
            {esVideo && video ? (
              <video src={video} controls style={{ width: '100%', height: '100%', objectFit: 'contain', borderRadius: 18 }} />
            ) : (
              <canvas ref={lienzo} aria-label="Vista previa del estado" style={{ width: '100%', height: '100%', borderRadius: 18, display: 'block' }} />
            )}
          </div>
          {varias ? (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
              {Array.from({ length: huecos }, (_, i) => (
                <button key={i} type="button" aria-pressed={slot === i + 1} onClick={() => { setSlot(i + 1); setVerId(null); }} style={{ ...soft, width: 40, ...(slot === i + 1 ? { border: `2px solid ${ds.brand}`, color: ds.brand } : {}) }}>
                  {i + 1}
                </button>
              ))}
              {canEdit && huecos < MAX ? (
                <button type="button" aria-label="Agregar otro estado" style={{ ...soft, width: 40 }} onClick={() => { setHuecos(huecos + 1); setSlot(huecos + 1); setVerId(null); }}>
                  +
                </button>
              ) : null}
            </div>
          ) : null}
          {delHueco.length > 1 ? (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center' }}>
              <span style={{ fontSize: 12, color: ds.textSecondary }}>Versiones</span>
              {[...delHueco].reverse().map((i, n) => (
                <button key={i.id} type="button" aria-pressed={i.id === sel?.id} onClick={() => setVerId(i.id)} style={{ ...soft, padding: '4px 9px', ...(i.id === sel?.id ? { border: `2px solid ${ds.brand}`, color: ds.brand } : {}) }}>
                  v{n + 1}
                </button>
              ))}
            </div>
          ) : null}
          {canEdit ? (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
              <button type="button" style={soft} disabled={busy} onClick={() => archivo.current?.click()}>
                {sel ? 'Cambiar foto' : 'Subir foto'}
              </button>
              {esVideo ? (
                <button type="button" style={soft} disabled={busy} onClick={() => archivoVideo.current?.click()}>
                  Subir video
                </button>
              ) : null}
              <input ref={archivo} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { subirFoto(e.target.files?.[0]); e.target.value = ''; }} />
              <input ref={archivoVideo} type="file" accept="video/mp4,video/quicktime" hidden onChange={(e) => { subirVideo(e.target.files?.[0]); e.target.value = ''; }} />
            </div>
          ) : null}
        </div>

        <div style={{ borderRadius: 18, padding: 14, background: 'linear-gradient(135deg,#081134,#1b2a6b)', color: '#fff', display: 'grid', gap: 10 }}>
          <b style={{ fontSize: 15 }}>✦ {esVideo ? 'Crear video desde tu foto' : 'Editar con indicaciones'}</b>
          {historial.map((t) => (
            <div key={t.id} style={{ display: 'grid', gap: 5, fontSize: 12.5 }}>
              <div style={{ justifySelf: 'end', maxWidth: '88%', background: '#22d3ee', color: '#081134', borderRadius: 12, padding: '8px 11px' }}>{t.prompt}</div>
              <div style={{ justifySelf: 'start', maxWidth: '88%', background: 'rgba(255,255,255,.12)', borderRadius: 12, padding: '8px 11px' }}>
                {pendiente(t) ? 'Creando… puede tardar unos minutos.' : t.estado === 'fallo' ? `No salió: ${t.error}` : t.error || 'Listo.'}
                {t.estado === 'listo' && t.error ? (
                  <>
                    {' '}
                    <a href={t.url} target="_blank" rel="noreferrer" style={{ color: '#22d3ee', fontWeight: 700 }}>Abrir archivo</a>
                  </>
                ) : null}
              </div>
            </div>
          ))}
          {conLlave === false ? (
            <div style={{ fontSize: 12.5 }}>
              Para pedir cambios, <Link to="/conexion-kie" style={{ color: '#22d3ee', fontWeight: 700 }}>conecta KIE.ai</Link>. El texto y la descarga funcionan sin ella.
            </div>
          ) : canEdit ? (
            <>
              <label style={etiqueta}>
                {esVideo ? '¿Qué debe pasar en el video?' : '¿Qué quieres cambiar en la foto?'}
                <textarea style={{ ...area, minHeight: 70, background: '#fff', color: '#0b1324' }} maxLength={2500} value={pedido} onChange={(e) => setPedido(e.target.value)} placeholder={esVideo ? 'La cámara se acerca despacio al producto' : 'Pon la foto más luminosa y quita el desorden del fondo'} />
              </label>
              {esVideo ? (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <label style={etiqueta}>
                    Duración
                    <select style={campo} value={duracion} onChange={(e) => setDuracion(Number(e.target.value))}>
                      <option value={5}>5 segundos</option>
                      <option value={10}>10 segundos</option>
                    </select>
                  </label>
                  <label style={etiqueta}>
                    Sonido
                    <select style={campo} value={sonido ? 'si' : 'no'} onChange={(e) => setSonido(e.target.value === 'si')}>
                      <option value="no">Sin audio</option>
                      <option value="si">Con audio</option>
                    </select>
                  </label>
                </div>
              ) : null}
              <div>
                <button type="button" style={cian} disabled={busy || !conLlave || !sel || !pedido.trim() || hayPendientes} onClick={aplicar}>
                  {esVideo ? 'Crear video' : 'Aplicar cambio'} · aprox. {costo}
                </button>
                {!sel ? <div style={{ fontSize: 11.5, color: '#cdd6f4', marginTop: 5 }}>Primero sube una foto.</div> : null}
              </div>
            </>
          ) : null}
          {!esVideo ? (
            <label style={etiqueta}>
              Texto sobre la imagen (queda exacto y sin costo)
              <textarea style={{ ...area, minHeight: 54, background: '#fff', color: '#0b1324' }} maxLength={120} disabled={!canEdit} value={texto} onChange={(e) => setTextos((c) => c.map((t, i) => (i === slot - 1 ? e.target.value : t)))} />
            </label>
          ) : null}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {esVideo ? (
              <button type="button" style={cian} disabled={!video} onClick={() => bajar(video, `estado-${piece.id}.mp4`)}>
                Descargar para WhatsApp
              </button>
            ) : (
              <button type="button" style={cian} disabled={!sel && !texto.trim()} onClick={() => lienzo.current && bajar(lienzo.current.toDataURL('image/jpeg', 0.92), `estado-${piece.id}-${slot}.jpg`)}>
                Descargar para WhatsApp
              </button>
            )}
          </div>
          <div style={{ fontSize: 11.5, color: '#cdd6f4' }}>Las fotos que edites se envían a KIE.ai. No subas fotos de clientes sin su permiso.</div>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {canEdit ? (
          <>
            <button type="button" style={{ ...buttonSt(), cursor: 'pointer' }} disabled={busy} onClick={() => void correr(async () => { await guardar(); onClose(); })}>
              Guardar
            </button>
            <button type="button" style={soft} disabled={busy} onClick={() => { if (window.confirm('¿Borrar este estado? No se puede deshacer.')) void correr(async () => { await onDelete(); onClose(); }); }}>
              Borrar
            </button>
          </>
        ) : null}
        <button type="button" style={soft} onClick={onClose}>
          Cerrar
        </button>
      </div>
    </div>
  );
}
