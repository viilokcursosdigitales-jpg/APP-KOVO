import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiFetch, clearApiGetCache } from '../auth/api';
import { ds } from '../design-system/ds';
import { CreativeHeader } from '../design-system/CreativeHeader';
import '../design-system/hoverCard.css';
import { pdfCover } from './pdfCover';
import { IconCopy, IconPencil, IconPlus, IconTrash } from '../design-system/icons';

/**
 * Archivos: carpetas y subcarpetas con los documentos de la empresa.
 * - Las páginas HTML (presentaciones) se comparten con un enlace público; con dominio propio activo salen con
 *   ese dominio (presentaciones.raizko.com/slug/).
 * - PDF, Word, Excel e imágenes son privados: solo se abren con la sesión iniciada.
 */

type PresFile = { path: string; size: number };
type Presentation = {
  id: number;
  slug: string;
  title: string;
  updated_at: string;
  files: PresFile[];
  url: string;
  custom_url: string | null;
  fallback_url: string;
  folder_id: number | null;
};
type Folder = { id: number; parent_id: number | null; name: string };
type OrgFile = { id: number; folder_id: number | null; name: string; mime: string; size_bytes: number; updated_at: string; share_url?: string | null };
type DomainInfo = { domain: string; status: string } | null;
type PickedFile = { path: string; size: number; data_base64: string };

const MAX_BYTES = 4 * 1024 * 1024;
const ACCEPT = '.html,.htm,.css,.js,.json,.csv,.png,.jpg,.jpeg,.gif,.webp,.svg,.ico,.mp4,.webm,.mp3,.wav,.woff,.woff2,.ttf,.otf';

const panel: React.CSSProperties = {
  background: ds.bgCard,
  border: `1px solid ${ds.borderCard}`,
  borderRadius: 14,
  padding: '18px 22px',
  marginBottom: 10,
};
/** Cabecera de marca: azul noche. */
const softBtn: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 8,
  padding: '9px 14px',
  borderRadius: 8,
  border: 'none',
  background: ds.bgSubtle,
  color: ds.textPrimary,
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
  fontFamily: ds.font,
  textDecoration: 'none',
};
const primaryBtn: React.CSSProperties = { ...softBtn, background: ds.brand, color: ds.textOnBrand };
const input: React.CSSProperties = {
  width: '100%',
  padding: '10px 12px',
  borderRadius: 8,
  border: `1px solid ${ds.borderCard}`,
  background: ds.bgCard,
  color: ds.textPrimary,
  fontSize: 14,
  fontFamily: ds.font,
  boxSizing: 'border-box',
};
const label: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: ds.textSecondary, marginBottom: 6, display: 'block' };

function slugify(s: string) {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function fmtSize(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

async function readFiles(list: FileList | null): Promise<PickedFile[]> {
  if (!list) return [];
  const out: PickedFile[] = [];
  for (const f of Array.from(list)) {
    const buf = new Uint8Array(await f.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    out.push({ path: f.name, size: f.size, data_base64: btoa(bin) });
  }
  return out;
}

function hasHtml(files: PickedFile[]) {
  return files.some((f) => /\.html?$/i.test(f.path));
}

async function errorOf(r: Response) {
  const j = (await r.json().catch(() => null)) as { error?: string } | null;
  return j?.error || `Error ${r.status}`;
}

/* ---------- Formulario: nueva o editar ---------- */

function PresentationForm({
  initial,
  folderId,
  baseUrl,
  onCancel,
  onSaved,
}: {
  initial: Presentation | null;
  folderId?: number | null;
  baseUrl: string;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [slug, setSlug] = useState(initial?.slug ?? '');
  const [slugTouched, setSlugTouched] = useState(Boolean(initial));
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const effectiveSlug = slugTouched ? slugify(slug) : slugify(title);
  const total = files.reduce((s, f) => s + f.size, 0);

  const addFiles = async (list: FileList | null) => {
    const picked = await readFiles(list);
    setFiles((prev) => {
      const map = new Map(prev.map((f) => [f.path, f]));
      for (const f of picked) map.set(f.path, f);
      return [...map.values()];
    });
    if (!title && picked.length) {
      const html = picked.find((f) => /\.html?$/i.test(f.path));
      if (html) setTitle(html.path.replace(/\.html?$/i, '').replace(/^\d{4}-\d{2}-\d{2}\s*/, ''));
    }
    if (fileRef.current) fileRef.current.value = '';
  };

  const save = async () => {
    setError('');
    if (!title.trim()) return setError('Ponle un título.');
    if (!initial && !hasHtml(files)) return setError('Sube el archivo HTML de la presentación.');
    if (files.length && !hasHtml(files)) return setError('Si reemplazas los archivos, incluye también el HTML.');
    if (total > MAX_BYTES) return setError('Pesa más de 4 MB. Reduce el tamaño de las imágenes.');
    setBusy(true);
    try {
      const body: Record<string, unknown> = { title: title.trim(), slug: effectiveSlug };
      if (!initial) body.folder_id = folderId ?? null;
      if (files.length) body.files = files.map((f) => ({ path: f.path, data_base64: f.data_base64 }));
      const r = await apiFetch(initial ? `/api/presentaciones/${initial.id}` : '/api/presentaciones', {
        method: initial ? 'PUT' : 'POST',
        body: JSON.stringify(body),
      });
      if (!r.ok) return setError(await errorOf(r));
      onSaved();
    } catch {
      setError('No se pudo guardar. Revisa tu conexión.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={panel}>
      <div style={{ fontSize: 15, fontWeight: 600, color: ds.textPrimary, marginBottom: 14 }}>
        {initial ? `Editar «${initial.title}»` : 'Nueva presentación'}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: 14 }}>
        <div>
          <label style={label} htmlFor="pres-title">Título</label>
          <input id="pres-title" style={input} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Flujo de ventas por WhatsApp" />
        </div>
        <div>
          <label style={label} htmlFor="pres-slug">Dirección del enlace</label>
          <input
            id="pres-slug"
            style={input}
            value={slugTouched ? slug : effectiveSlug}
            onChange={(e) => {
              setSlugTouched(true);
              setSlug(e.target.value);
            }}
            placeholder="flujo-ventas-whatsapp"
          />
          <div style={{ fontSize: 12, color: ds.textMuted, marginTop: 6, overflowWrap: 'anywhere' }}>
            {baseUrl}
            <b style={{ color: ds.textPrimary }}>{effectiveSlug || 'presentacion'}</b>/
          </div>
        </div>
      </div>

      <div style={{ marginTop: 16 }}>
        <span style={label}>Archivos {initial ? '(solo si quieres reemplazarlos)' : ''}</span>
        <div style={{ fontSize: 13, color: ds.textSecondary, marginBottom: 10 }}>
          Sube el HTML y, si las usa, sus imágenes (logos, fotos). Puedes elegir varios archivos a la vez. Máximo 4 MB en total.
        </div>
        <input ref={fileRef} type="file" multiple accept={ACCEPT} onChange={(e) => void addFiles(e.target.files)} style={{ display: 'none' }} />
        <button type="button" style={softBtn} onClick={() => fileRef.current?.click()}>
          <IconPlus size={14} /> Elegir archivos
        </button>
        {files.length ? (
          <div style={{ marginTop: 12, border: `1px solid ${ds.borderCard}`, borderRadius: 10 }}>
            {files.map((f) => (
              <div key={f.path} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderBottom: `1px solid ${ds.borderCard}`, fontSize: 13 }}>
                <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere', color: ds.textPrimary }}>
                  {f.path}
                  {/\.html?$/i.test(f.path) ? <span style={{ color: ds.successText, marginLeft: 8, fontSize: 11, fontWeight: 600 }}>página</span> : null}
                </span>
                <span style={{ color: ds.textMuted, whiteSpace: 'nowrap' }}>{fmtSize(f.size)}</span>
                <button
                  type="button"
                  aria-label={`Quitar ${f.path}`}
                  onClick={() => setFiles((prev) => prev.filter((x) => x.path !== f.path))}
                  style={{ ...softBtn, background: 'transparent', padding: 6 }}
                >
                  <IconTrash size={14} />
                </button>
              </div>
            ))}
            <div style={{ padding: '8px 12px', fontSize: 12, color: total > MAX_BYTES ? ds.dangerText : ds.textMuted }}>
              Total: {fmtSize(total)} de 4 MB
            </div>
          </div>
        ) : null}
      </div>

      {error ? <div style={{ marginTop: 14, padding: '10px 12px', borderRadius: 8, background: ds.dangerBg, color: ds.dangerText, fontSize: 13 }}>{error}</div> : null}

      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 18, flexWrap: 'wrap' }}>
        <button type="button" style={softBtn} onClick={onCancel} disabled={busy}>
          Cancelar
        </button>
        <button type="button" style={{ ...primaryBtn, opacity: busy ? 0.6 : 1 }} onClick={() => void save()} disabled={busy}>
          {busy ? 'Guardando…' : initial ? 'Guardar cambios' : 'Publicar presentación'}
        </button>
      </div>
    </div>
  );
}

/* ---------- Utilidades de carpetas y archivos ---------- */

const FILE_ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.png,.jpg,.jpeg,.gif,.webp';
const DRAG_TYPE = 'text/kovo-archivo';

/** Un elemento guardado: una página HTML (presentación) o un archivo privado. */
type Entry =
  | { tipo: 'presentacion'; id: number; folder_id: number | null; title: string; p: Presentation }
  | { tipo: 'archivo'; id: number; folder_id: number | null; title: string; f: OrgFile };

const extOf = (name: string) => (name.split('.').pop() || '').toLowerCase();
const isImage = (f: OrgFile) => f.mime.startsWith('image/');
/** Word y Excel que se pueden dibujar en la página (los formatos viejos .doc y .ppt solo se descargan). */
const officeKind = (f: OrgFile): 'word' | 'sheet' | null => {
  const e = extOf(f.name);
  if (e === 'docx') return 'word';
  if (e === 'xlsx' || e === 'xls' || e === 'csv') return 'sheet';
  return null;
};
const canPreview = (f: OrgFile) => isImage(f) || f.mime === 'application/pdf' || officeKind(f) !== null;

const OFFICE_CSS = `body{font-family:Inter,Arial,sans-serif;color:#111d15;margin:0;padding:32px;line-height:1.5;font-size:14px;background:#fff}
h1,h2,h3{line-height:1.25}table{border-collapse:collapse;margin:12px 0}td,th{border:1px solid #cbd5e1;padding:6px 10px;vertical-align:top}
th{background:#f1f5f9}img{max-width:100%}h2.hoja{font-size:15px;margin:28px 0 4px;color:#475569}@media print{body{padding:0}}`;

/** Convierte un Word o un Excel en una página para verla dentro de KOVO. */
async function officeToHtml(blob: Blob, kind: 'word' | 'sheet'): Promise<string> {
  const buf = await blob.arrayBuffer();
  let body = '';
  if (kind === 'word') {
    const mammoth = await import('mammoth');
    body = (await mammoth.convertToHtml({ arrayBuffer: buf })).value;
  } else {
    const XLSX = await import('xlsx');
    const wb = XLSX.read(buf, { type: 'array' });
    body = wb.SheetNames.map((n) => `<h2 class="hoja">${n.replace(/[<>&]/g, '')}</h2>${XLSX.utils.sheet_to_html(wb.Sheets[n], { header: '', footer: '' })}`).join('');
    body = body.replace(/<title>[\s\S]*?<\/title>/gi, '').replace(/<\/?(html|body|head|meta)[^>]*>/gi, '');
  }
  return `<!doctype html><meta charset="utf-8"><style>${OFFICE_CSS}</style>${body}`;
}

function badgeOf(ext: string): { text: string; color: string } {
  if (ext === 'pdf') return { text: 'PDF', color: '#dc2626' };
  if (ext === 'doc' || ext === 'docx') return { text: 'WORD', color: '#2563eb' };
  if (ext === 'xls' || ext === 'xlsx' || ext === 'csv') return { text: 'EXCEL', color: '#15803d' };
  if (ext === 'ppt' || ext === 'pptx') return { text: 'PPT', color: '#c2410c' };
  if (ext === 'txt') return { text: 'TXT', color: '#475569' };
  return { text: 'IMG', color: '#7c3aed' };
}

/** Ruta de una carpeta, desde el inicio hasta ella. */
function trail(folders: Folder[], id: number | null): Folder[] {
  const out: Folder[] = [];
  let cur = folders.find((f) => f.id === id);
  while (cur && out.length < 20) {
    out.unshift(cur);
    const parent: number | null = cur.parent_id;
    cur = folders.find((f) => f.id === parent);
  }
  return out;
}

async function fileBlob(id: number): Promise<Blob> {
  const r = await apiFetch(`/api/archivos/${id}/contenido`, { cache: 'no-store' });
  if (!r.ok) throw new Error(await errorOf(r));
  return r.blob();
}

function useBlobUrl(id: number | null) {
  const [state, setState] = useState<{ id: number; url: string; error: string } | null>(null);
  useEffect(() => {
    if (id === null) return undefined;
    let url = '';
    let off = false;
    fileBlob(id)
      .then((blob) => {
        if (off) return;
        url = URL.createObjectURL(blob);
        setState({ id, url, error: '' });
      })
      .catch((e: Error) => {
        if (!off) setState({ id, url: '', error: e.message });
      });
    return () => {
      off = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  return state && state.id === id ? state : { url: '', error: '' };
}

/** Primera página de un PDF. Se pide solo cuando la tarjeta está por verse. */
function usePdfCover(file: OrgFile | null) {
  const ref = useRef<HTMLDivElement>(null);
  const [cover, setCover] = useState<{ key: string; url: string } | null>(null);
  const id = file?.id ?? null;
  const key = file ? `${file.id}:${file.updated_at}` : '';
  useEffect(() => {
    const el = ref.current;
    if (id === null || !el) return undefined;
    let off = false;
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      seen.disconnect();
      pdfCover(key, () => fileBlob(id))
        .then((url) => {
          if (!off) setCover({ key, url });
        })
        .catch(() => {}); // si no se puede dibujar, queda el sello PDF
    }, { rootMargin: '200px' });
    seen.observe(el);
    return () => {
      off = true;
      seen.disconnect();
    };
  }, [id, key]);
  return { ref, url: cover && cover.key === key ? cover.url : '' };
}

/** Convierte una zona en destino para soltar un archivo arrastrado. */
function useDropTarget(onDropEntry: (tipo: string, id: number) => void) {
  const [over, setOver] = useState(false);
  return {
    over,
    props: {
      onDragOver: (e: React.DragEvent) => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        setOver(true);
      },
      onDragLeave: () => setOver(false),
      onDrop: (e: React.DragEvent) => {
        const [tipo, id] = e.dataTransfer.getData(DRAG_TYPE).split(':');
        setOver(false);
        if (!tipo || !id) return;
        e.preventDefault();
        onDropEntry(tipo, Number(id));
      },
    },
  };
}

function MoveSelect({ entry, folders, onMove }: { entry: Entry; folders: Folder[]; onMove: (folderId: number | null) => void }) {
  const options = folders
    .filter((f) => f.id !== entry.folder_id)
    .map((f) => ({ id: f.id, label: trail(folders, f.id).map((x) => x.name).join(' / ') }))
    .sort((a, b) => a.label.localeCompare(b.label, 'es'));
  return (
    <select
      value=""
      aria-label={`Mover ${entry.title} a otra carpeta`}
      onChange={(e) => onMove(e.target.value === 'inicio' ? null : Number(e.target.value))}
      style={{ ...softBtn, position: 'relative', zIndex: 2, width: 92, padding: '8px 8px', flexShrink: 0 }}
    >
      <option value="" disabled>
        Mover…
      </option>
      {entry.folder_id !== null ? <option value="inicio">Inicio (sin carpeta)</option> : null}
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** Menú de tres puntos de un archivo: Descargar, Mover y Eliminar. */
function FileMenu({ entry, folders, onDownload, onMove, onAskDelete }: { entry: Entry; folders: Folder[]; onDownload: () => void; onMove: (folderId: number | null) => void; onAskDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const [moving, setMoving] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  const options = folders
    .filter((f) => f.id !== entry.folder_id)
    .map((f) => ({ id: f.id, label: trail(folders, f.id).map((x) => x.name).join(' / ') }))
    .sort((a, b) => a.label.localeCompare(b.label, 'es'));
  const item: React.CSSProperties = { display: 'block', width: '100%', textAlign: 'left', border: 0, background: 'transparent', padding: '9px 14px', fontSize: 13, fontWeight: 500, color: ds.textPrimary, cursor: 'pointer', fontFamily: 'inherit', overflowWrap: 'anywhere' };
  const close = () => {
    setOpen(false);
    setMoving(false);
  };
  return (
    <div ref={ref} style={{ position: 'relative', zIndex: 3, flexShrink: 0 }}>
      <button type="button" onClick={() => { setOpen(!open); setMoving(false); }} aria-label={`Más opciones de ${entry.title}`} aria-haspopup="menu" aria-expanded={open} title="Más opciones" style={{ ...softBtn, background: 'transparent', padding: 9, color: ds.textMuted }}>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
          <circle cx="8" cy="2.5" r="1.6" />
          <circle cx="8" cy="8" r="1.6" />
          <circle cx="8" cy="13.5" r="1.6" />
        </svg>
      </button>
      {open ? (
        <div role="menu" style={{ position: 'absolute', right: 0, top: 'calc(100% + 4px)', minWidth: 190, maxWidth: 280, maxHeight: 320, overflowY: 'auto', background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 10, boxShadow: '0 8px 24px rgba(15,23,42,0.16)', padding: '4px 0' }}>
          {moving ? (
            <>
              <button type="button" role="menuitem" style={{ ...item, color: ds.textMuted }} onClick={() => setMoving(false)}>← Volver</button>
              {entry.folder_id !== null ? (
                <button type="button" role="menuitem" style={item} onClick={() => { close(); onMove(null); }}>Inicio (sin carpeta)</button>
              ) : null}
              {options.map((o) => (
                <button key={o.id} type="button" role="menuitem" style={item} onClick={() => { close(); onMove(o.id); }}>{o.label}</button>
              ))}
              {options.length === 0 && entry.folder_id === null ? <div style={{ ...item, color: ds.textMuted, cursor: 'default' }}>No hay otras carpetas</div> : null}
            </>
          ) : (
            <>
              <button type="button" role="menuitem" style={item} onClick={() => { close(); onDownload(); }}>Descargar</button>
              <button type="button" role="menuitem" style={item} onClick={() => setMoving(true)}>Mover a…</button>
              <button type="button" role="menuitem" style={{ ...item, color: ds.dangerText }} onClick={() => { close(); onAskDelete(); }}>Eliminar</button>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

/* ---------- Tarjeta de carpeta ---------- */

function FolderIcon() {
  return (
    <svg width="44" height="36" viewBox="0 0 44 36" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M2 6a4 4 0 0 1 4-4h10l5 5h17a4 4 0 0 1 4 4v19a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4z" fill={ds.brand} opacity="0.28" />
      <path d="M2 13h40v17a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4z" fill={ds.brand} />
    </svg>
  );
}

function FolderCard({
  folder,
  count,
  onOpen,
  onRename,
  onDelete,
  onDropEntry,
}: {
  folder: Folder;
  count: number;
  onOpen: () => void;
  onRename: () => void;
  onDelete: () => void;
  onDropEntry: (tipo: string, id: number) => void;
}) {
  const drop = useDropTarget(onDropEntry);
  const iconBtn: React.CSSProperties = { ...softBtn, position: 'relative', zIndex: 2, background: 'transparent', padding: 7, color: ds.textMuted };
  return (
    <div
      {...drop.props}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, `carpeta:${folder.id}`);
        e.dataTransfer.effectAllowed = 'move';
      }}
      className="kv-hover-card"
      style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 14, border: `1px solid ${drop.over ? ds.brand : ds.borderCard}`, borderRadius: 12, background: drop.over ? ds.bgSubtle : ds.bgCard, padding: 16, minWidth: 0 }}
    >
      <FolderIcon />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: ds.textPrimary, overflowWrap: 'anywhere' }}>{folder.name}</div>
        <div style={{ fontSize: 12, color: ds.textMuted, marginTop: 2 }}>
          {count === 0 ? 'Vacía' : count === 1 ? '1 elemento' : `${count} elementos`}
        </div>
      </div>
      <button type="button" onClick={onRename} aria-label={`Cambiar el nombre de ${folder.name}`} title="Cambiar nombre" style={iconBtn}>
        <IconPencil size={15} />
      </button>
      {count === 0 ? (
        <button type="button" onClick={onDelete} aria-label={`Borrar la carpeta ${folder.name}`} title="Borrar carpeta vacía" style={iconBtn}>
          <IconTrash size={15} />
        </button>
      ) : null}
      <button type="button" onClick={onOpen} aria-label={`Abrir la carpeta ${folder.name}`} style={{ position: 'absolute', inset: 0, zIndex: 1, border: 0, background: 'transparent', borderRadius: 12, cursor: 'pointer' }} />
    </div>
  );
}

/* ---------- Tarjeta de archivo ---------- */

/** Dirección para dibujar la página: cambia al editarla, para no ver la copia guardada por el navegador. */
const frameSrc = (p: Presentation) => `${p.url}${p.url.includes('?') ? '&' : '?'}v=${encodeURIComponent(p.updated_at)}`;
const shortUrl = (p: Presentation) => p.url.replace(/^https?:\/\//, '');

function Thumb({ entry }: { entry: Entry }) {
  const blob = useBlobUrl(entry.tipo === 'archivo' && isImage(entry.f) ? entry.f.id : null);
  const pdf = usePdfCover(entry.tipo === 'archivo' && entry.f.mime === 'application/pdf' ? entry.f : null);
  if (entry.tipo === 'presentacion') {
    // La portada es la propia página, dibujada 4 veces más ancha y reducida.
    return (
      <iframe
        src={frameSrc(entry.p)}
        title={`Portada de ${entry.title}`}
        sandbox="allow-scripts"
        loading="lazy"
        tabIndex={-1}
        aria-hidden="true"
        scrolling="no"
        style={{ position: 'absolute', top: 0, left: 0, width: '400%', height: '400%', border: 0, transform: 'scale(0.25)', transformOrigin: '0 0', pointerEvents: 'none' }}
      />
    );
  }
  if (blob.url) return <img src={blob.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />;
  const badge = badgeOf(extOf(entry.f.name));
  if (pdf.url) {
    return (
      <div style={{ position: 'relative', height: '100%', overflow: 'hidden' }}>
        <img src={pdf.url} alt="" style={{ display: 'block', width: '74%', margin: '0 auto', paddingTop: '4%', filter: 'drop-shadow(0 2px 6px rgba(15, 23, 42, 0.18))' }} />
        <span style={{ position: 'absolute', right: 6, bottom: 6, background: badge.color, color: '#fff', fontWeight: 800, fontSize: 10, padding: '2px 6px', borderRadius: 5 }}>{badge.text}</span>
      </div>
    );
  }
  return (
    <div ref={pdf.ref} style={{ height: '100%', display: 'grid', placeItems: 'center' }}>
      <span style={{ background: badge.color, color: '#fff', fontWeight: 800, fontSize: 20, letterSpacing: '0.04em', padding: '14px 18px', borderRadius: 10 }}>{badge.text}</span>
    </div>
  );
}

type EntryProps = {
  entry: Entry;
  folders: Folder[];
  where: string;
  copied: boolean;
  confirming: boolean;
  asRow: boolean;
  onOpen: () => void;
  onCopy: () => void;
  onDownload: () => void;
  onMove: (folderId: number | null) => void;
  onAskDelete: (ask: boolean) => void;
  onDelete: () => void;
};

/** La misma información como tarjeta con portada o como fila. Se puede arrastrar sobre una carpeta. */
function EntryCard({ entry, folders, where, copied, confirming, asRow, onOpen, onCopy, onDownload, onMove, onAskDelete, onDelete }: EntryProps) {
  const detail = entry.tipo === 'presentacion' ? shortUrl(entry.p) : `${badgeOf(extOf(entry.f.name)).text} · ${fmtSize(entry.f.size_bytes)}`;
  const above: React.CSSProperties = { position: 'relative', zIndex: 2, flexShrink: 0 };
  const opensInPage = entry.tipo === 'presentacion' || canPreview(entry.f);
  const main = opensInPage ? onOpen : onDownload;

  let actions: React.ReactNode;
  if (entry.tipo === 'presentacion') {
    actions = (
      <>
        <button type="button" onClick={onCopy} aria-label={`Copiar enlace de ${entry.title}`} title="Copiar enlace" style={{ ...softBtn, ...above, padding: copied ? '9px 12px' : 9 }}>
          {copied ? '¡Copiado!' : <IconCopy size={15} />}
        </button>
        <a href={entry.p.url} target="_blank" rel="noreferrer" style={{ ...primaryBtn, ...above }}>
          Abrir
        </a>
      </>
    );
  } else if (confirming) {
    actions = (
      <>
        <button type="button" style={{ ...softBtn, ...above, background: ds.dangerBg, color: ds.dangerText }} onClick={onDelete}>
          Sí, borrar
        </button>
        <button type="button" style={{ ...softBtn, ...above }} onClick={() => onAskDelete(false)}>
          No
        </button>
      </>
    );
  } else {
    actions = (
      <>
        <button type="button" onClick={main} style={{ ...primaryBtn, ...above }}>
          {opensInPage ? 'Abrir' : 'Descargar'}
        </button>
      </>
    );
  }

  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, `${entry.tipo}:${entry.id}`);
        e.dataTransfer.effectAllowed = 'move';
      }}
      className="kv-hover-card"
      style={{ position: 'relative', border: `1px solid ${ds.borderCard}`, borderRadius: asRow ? 10 : 12, background: ds.bgCard, minWidth: 0 }}
    >
      {asRow ? null : (
        <div style={{ position: 'relative', aspectRatio: '16 / 10', overflow: 'hidden', borderRadius: '12px 12px 0 0', background: ds.bgSubtle, borderBottom: `1px solid ${ds.borderCard}` }}>
          <Thumb entry={entry} />
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10, padding: asRow ? '10px 14px' : '12px 14px' }}>
        <div style={{ flex: asRow ? '1 1 260px' : '1 1 100%', minWidth: 0 }}>
          <div style={{ fontSize: asRow ? 14 : 15, fontWeight: 600, color: ds.textPrimary, overflowWrap: 'anywhere' }}>{entry.title}</div>
          <div style={{ fontSize: 12, color: entry.tipo === 'presentacion' ? ds.brand : ds.textMuted, marginTop: 2, overflowWrap: 'anywhere' }}>{detail}</div>
          {where ? <div style={{ fontSize: 12, color: ds.textMuted, marginTop: 2, overflowWrap: 'anywhere' }}>En: {where}</div> : null}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginLeft: 'auto' }}>
          {entry.tipo === 'presentacion' ? <MoveSelect entry={entry} folders={folders} onMove={onMove} /> : null}
          {actions}
          {entry.tipo === 'archivo' && !confirming ? <FileMenu entry={entry} folders={folders} onDownload={onDownload} onMove={onMove} onAskDelete={() => onAskDelete(true)} /> : null}
        </div>
      </div>
      <button type="button" onClick={main} aria-label={`${opensInPage ? 'Abrir' : 'Descargar'} ${entry.title}`} style={{ position: 'absolute', inset: 0, zIndex: 1, border: 0, background: 'transparent', borderRadius: 12, cursor: 'pointer' }} />
    </div>
  );
}

function Crumb({ text, current, onGo, onDropEntry }: { text: string; current: boolean; onGo: () => void; onDropEntry: (tipo: string, id: number) => void }) {
  const drop = useDropTarget(onDropEntry);
  return (
    <button
      type="button"
      {...drop.props}
      onClick={onGo}
      aria-current={current ? 'page' : undefined}
      style={{ ...softBtn, padding: '6px 10px', background: drop.over ? ds.bgSubtle : 'transparent', color: current ? ds.textPrimary : ds.brand, outline: drop.over ? `1px solid ${ds.brand}` : 'none' }}
    >
      {text}
    </button>
  );
}

/* ---------- Visor de un PDF o imagen ---------- */

/** Link público de un PDF: se crea al pulsar «Copiar link» y se puede quitar. */
function useShareLink(file: OrgFile, onChanged: (shareUrl: string) => void) {
  const [state, setState] = useState<{ id: number; url: string; copied: boolean; error: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const cur = state && state.id === file.id ? state : { url: file.share_url || '', copied: false, error: '' };

  const run = async (method: 'POST' | 'DELETE') => {
    setBusy(true);
    try {
      const r = await apiFetch(`/api/archivos/${file.id}/compartir`, { method });
      if (!r.ok) throw new Error(await errorOf(r));
      const url = method === 'POST' ? String((await r.json()).url) : '';
      let copied = false;
      if (url) {
        copied = await navigator.clipboard.writeText(url).then(() => true, () => false);
      }
      setState({ id: file.id, url, copied, error: '' });
      clearApiGetCache('/api/archivos');
      onChanged(url);
    } catch (e) {
      setState({ id: file.id, url: cur.url, copied: false, error: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return { ...cur, busy, share: () => void run('POST'), unshare: () => void run('DELETE') };
}

function FileViewer({ file, onBack, onDownload, onChanged }: { file: OrgFile; onBack: () => void; onDownload: () => void; onChanged: (shareUrl: string) => void }) {
  const blob = useBlobUrl(file.id);
  const link = useShareLink(file, onChanged);
  const kind = officeKind(file);
  const [office, setOffice] = useState<{ id: number; html: string; error: string } | null>(null);
  useEffect(() => {
    if (!kind || !blob.url) return;
    let off = false;
    fetch(blob.url)
      .then((r) => r.blob())
      .then((b) => officeToHtml(b, kind))
      .then((html) => !off && setOffice({ id: file.id, html, error: '' }))
      .catch(() => !off && setOffice({ id: file.id, html: '', error: 'No se pudo mostrar este documento. Descárgalo para abrirlo.' }));
    return () => {
      off = true;
    };
  }, [kind, blob.url, file.id]);
  const shown = office && office.id === file.id ? office : null;
  let content: React.ReactNode = null;
  if (blob.error || shown?.error) content = <div style={{ ...panel, background: ds.dangerBg, color: ds.dangerText, fontSize: 13 }}>{blob.error || shown?.error}</div>;
  else if (!blob.url || (kind && !shown)) content = <div style={{ ...panel, fontSize: 13, color: ds.textMuted }}>Abriendo…</div>;
  else if (kind && shown) {
    content = (
      <iframe srcDoc={shown.html} sandbox="" title={file.name} style={{ width: '100%', height: 'calc(100vh - 150px)', minHeight: 480, border: `1px solid ${ds.borderCard}`, borderRadius: 14, background: '#fff', display: 'block' }} />
    );
  } else if (isImage(file)) {
    content = (
      <div style={{ ...panel, textAlign: 'center' }}>
        <img src={blob.url} alt={file.name} style={{ maxWidth: '100%', borderRadius: 8 }} />
      </div>
    );
  } else {
    content = (
      <iframe src={blob.url} title={file.name} style={{ width: '100%', height: 'calc(100vh - 150px)', minHeight: 480, border: `1px solid ${ds.borderCard}`, borderRadius: 14, background: '#fff', display: 'block' }} />
    );
  }
  return (
    <>
      <div style={panel}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" style={softBtn} onClick={onBack}>
            ← Volver
          </button>
          <div style={{ flex: '1 1 220px', minWidth: 0, fontSize: 15, fontWeight: 600, color: ds.textPrimary, overflowWrap: 'anywhere' }}>{file.name}</div>
          {file.mime === 'application/pdf' ? (
            <button type="button" style={{ ...softBtn, background: 'transparent', color: ds.brand, border: `1px solid ${ds.brand}`, opacity: link.busy ? 0.6 : 1 }} disabled={link.busy} onClick={link.share}>
              <IconCopy size={14} /> {link.copied ? '¡Copiado!' : 'Copiar link'}
            </button>
          ) : null}
          <button type="button" style={primaryBtn} onClick={onDownload}>
            Descargar
          </button>
        </div>
        {link.error ? <div style={{ marginTop: 10, fontSize: 13, color: ds.dangerText }}>{link.error}</div> : null}
        {link.url ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginTop: 12, fontSize: 13, color: ds.textSecondary }}>
            <span>{link.copied ? 'Link copiado.' : 'Este PDF está compartido.'} Cualquiera que tenga el link puede verlo sin iniciar sesión.</span>
            <a href={link.url} target="_blank" rel="noreferrer" style={{ color: ds.brand, overflowWrap: 'anywhere' }}>{link.url}</a>
            <button type="button" style={{ ...softBtn, marginLeft: 'auto', background: 'transparent', color: ds.dangerText }} disabled={link.busy} onClick={link.unshare}>
              Dejar de compartir
            </button>
          </div>
        ) : null}
      </div>
      {content}
    </>
  );
}

const VIEW_KEY = 'kovo-presentaciones-vista';

/* ---------- Página ---------- */

export default function ArchivosPage() {
  const [items, setItems] = useState<Presentation[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [files, setFiles] = useState<OrgFile[]>([]);
  const [domain, setDomain] = useState<DomainInfo>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [editing, setEditing] = useState<Presentation | 'new' | null>(null);
  const [folderForm, setFolderForm] = useState<{ id: number | null; name: string } | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [params, setParams] = useSearchParams();
  const uploadRef = useRef<HTMLInputElement>(null);
  // La vista elegida se recuerda en este navegador
  const [view, setView] = useState<'tarjetas' | 'lista'>(() => (localStorage.getItem(VIEW_KEY) === 'lista' ? 'lista' : 'tarjetas'));
  const chooseView = (v: 'tarjetas' | 'lista') => {
    setView(v);
    localStorage.setItem(VIEW_KEY, v);
  };
  const viewId = Number(params.get('ver')) || null;
  const fileId = Number(params.get('archivo')) || null;
  const wantedFolder = Number(params.get('carpeta')) || null;
  const folder = folders.find((f) => f.id === wantedFolder) ?? null;
  const folderId = folder?.id ?? null;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      clearApiGetCache('/api/presentaciones');
      clearApiGetCache('/api/archivos');
      const [r, a] = await Promise.all([apiFetch('/api/presentaciones'), apiFetch('/api/archivos')]);
      if (!r.ok || !a.ok) {
        setError(await errorOf(r.ok ? a : r));
        return;
      }
      const j = (await r.json()) as { presentations: Presentation[]; domain: DomainInfo };
      const k = (await a.json()) as { folders: Folder[]; files: OrgFile[] };
      setItems(j.presentations || []);
      setDomain(j.domain);
      setFolders(k.folders || []);
      setFiles(k.files || []);
    } catch {
      setError('No se pudieron cargar los archivos.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const domainActive = domain?.status === 'active';
  const baseUrl = domainActive ? `https://${domain!.domain}/` : `${window.location.origin}/p/…/`;

  const entries = useMemo<Entry[]>(
    () => [
      ...items.map((p): Entry => ({ tipo: 'presentacion', id: p.id, folder_id: p.folder_id ?? null, title: p.title, p })),
      ...files.map((f): Entry => ({ tipo: 'archivo', id: f.id, folder_id: f.folder_id, title: f.name, f })),
    ],
    [items, files],
  );

  const q = query.trim().toLowerCase();
  const shownFolders = q ? folders.filter((f) => f.name.toLowerCase().includes(q)) : folders.filter((f) => f.parent_id === folderId);
  // Al buscar se mira en todas las carpetas
  const shownEntries = q
    ? entries.filter((e) => `${e.title} ${e.tipo === 'presentacion' ? e.p.slug : ''}`.toLowerCase().includes(q))
    : entries.filter((e) => e.folder_id === folderId);
  const countOf = (id: number) => folders.filter((f) => f.parent_id === id).length + entries.filter((e) => e.folder_id === id).length;

  const goTo = (id: number | null) => {
    setQuery('');
    setEditing(null);
    setFolderForm(null);
    setConfirmDelete(null);
    setError('');
    setParams(id ? { carpeta: String(id) } : {});
  };
  const openEntry = (e: Entry) => {
    setEditing(null);
    setFolderForm(null);
    setConfirmDelete(null);
    const base: Record<string, string> = folderId ? { carpeta: String(folderId) } : {};
    setParams({ ...base, [e.tipo === 'presentacion' ? 'ver' : 'archivo']: String(e.id) });
  };

  /** Hace un cambio en el servidor, vuelve a cargar y muestra el error si lo hay. */
  const send = async (path: string, init: RequestInit) => {
    setError('');
    try {
      const r = await apiFetch(path, init);
      const problem = r.ok ? '' : await errorOf(r);
      await load();
      if (problem) setError(problem);
      return r.ok;
    } catch {
      setError('No se pudo guardar. Revisa tu conexión.');
      return false;
    }
  };

  const move = (tipo: string, id: number, to: number | null) => {
    if (tipo === 'carpeta') {
      const f = folders.find((x) => x.id === id);
      if (!f || f.parent_id === to) return;
      if (to === id || trail(folders, to).some((x) => x.id === id)) {
        setError('No puedes meter una carpeta dentro de sí misma.');
        return;
      }
    } else {
      const entry = entries.find((e) => e.tipo === tipo && e.id === id);
      if (!entry || entry.folder_id === to) return;
    }
    void send('/api/archivos/mover', { method: 'POST', body: JSON.stringify({ tipo, id, folder_id: to }) });
  };

  const saveFolder = async () => {
    if (!folderForm?.name.trim()) return;
    const ok = await send(folderForm.id ? `/api/archivos/carpetas/${folderForm.id}` : '/api/archivos/carpetas', {
      method: folderForm.id ? 'PUT' : 'POST',
      body: JSON.stringify({ name: folderForm.name, parent_id: folderId }),
    });
    if (ok) setFolderForm(null);
  };

  const upload = async (list: FileList | null) => {
    const picked = Array.from(list ?? []);
    if (uploadRef.current) uploadRef.current.value = '';
    if (!picked.length) return;
    setError('');
    const problems: string[] = [];
    for (const [i, file] of picked.entries()) {
      if (file.size > MAX_BYTES) {
        problems.push(`${file.name} pesa más de 4 MB.`);
        continue;
      }
      setBusy(`Subiendo ${i + 1} de ${picked.length}…`);
      try {
        const buf = new Uint8Array(await file.arrayBuffer());
        let bin = '';
        for (let n = 0; n < buf.length; n += 0x8000) bin += String.fromCharCode(...buf.subarray(n, n + 0x8000));
        const r = await apiFetch('/api/archivos', { method: 'POST', body: JSON.stringify({ name: file.name, folder_id: folderId, data_base64: btoa(bin) }) });
        if (!r.ok) problems.push(await errorOf(r));
      } catch {
        problems.push(`No se pudo subir ${file.name}.`);
      }
    }
    setBusy('');
    await load();
    if (problems.length) setError(problems.join(' '));
  };

  const download = async (f: OrgFile) => {
    setError('');
    try {
      const url = URL.createObjectURL(await fileBlob(f.id));
      const a = document.createElement('a');
      a.href = url;
      a.download = f.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo descargar.');
    }
  };

  const copy = async (p: Presentation) => {
    try {
      await navigator.clipboard.writeText(p.url);
      setCopied(p.id);
      window.setTimeout(() => setCopied((c) => (c === p.id ? null : c)), 1800);
    } catch {
      window.prompt('Copia el enlace:', p.url);
    }
  };

  const viewing = items.find((p) => p.id === viewId) ?? null;
  const viewingFile = files.find((f) => f.id === fileId) ?? null;

  const errorBox = error ? <div style={{ ...panel, background: ds.dangerBg, color: ds.dangerText, fontSize: 13 }}>{error}</div> : null;

  if (viewingFile) {
    return (
      <>
        {errorBox}
        <FileViewer file={viewingFile} onBack={() => goTo(folderId)} onDownload={() => void download(viewingFile)} onChanged={(shareUrl) => setFiles((list) => list.map((f) => (f.id === viewingFile.id ? { ...f, share_url: shareUrl || null } : f)))} />
      </>
    );
  }

  if (viewing) {
    const deleteKey = `presentacion:${viewing.id}`;
    return (
      <>
        <div style={panel}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" style={softBtn} onClick={() => goTo(folderId)}>
              ← Volver
            </button>
            <div style={{ flex: '1 1 220px', minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 600, color: ds.textPrimary, overflowWrap: 'anywhere' }}>{viewing.title}</div>
              <a href={viewing.url} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: ds.brand, overflowWrap: 'anywhere' }}>
                {shortUrl(viewing)}
              </a>
            </div>
            <button type="button" style={primaryBtn} onClick={() => void copy(viewing)}>
              <IconCopy size={14} /> {copied === viewing.id ? '¡Copiado!' : 'Copiar enlace'}
            </button>
            <button type="button" style={softBtn} onClick={() => setEditing(viewing)}>
              Editar
            </button>
            {confirmDelete === deleteKey ? (
              <>
                <button
                  type="button"
                  style={{ ...softBtn, background: ds.dangerBg, color: ds.dangerText }}
                  onClick={() => void send(`/api/presentaciones/${viewing.id}`, { method: 'DELETE' }).then((ok) => { if (ok) goTo(folderId); })}
                >
                  Sí, borrar
                </button>
                <button type="button" style={softBtn} onClick={() => setConfirmDelete(null)}>
                  No
                </button>
              </>
            ) : (
              <button type="button" aria-label={`Borrar ${viewing.title}`} title="Borrar" style={{ ...softBtn, background: 'transparent', padding: 9 }} onClick={() => setConfirmDelete(deleteKey)}>
                <IconTrash size={15} />
              </button>
            )}
          </div>
        </div>

        {editing && editing !== 'new' ? (
          <PresentationForm
            key={editing.id}
            initial={editing}
            baseUrl={baseUrl}
            onCancel={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              void load();
            }}
          />
        ) : null}

        {errorBox}

        <iframe
          src={frameSrc(viewing)}
          title={viewing.title}
          sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms allow-modals allow-downloads"
          allow="fullscreen"
          style={{ width: '100%', height: 'calc(100vh - 150px)', minHeight: 480, border: `1px solid ${ds.borderCard}`, borderRadius: 14, background: '#fff', display: 'block' }}
        />
      </>
    );
  }

  const heroBtn: React.CSSProperties = { ...softBtn, background: 'transparent', color: '#fff', border: '1px dashed rgba(255,255,255,0.34)' };
  const grid = (min: number): React.CSSProperties => ({
    display: 'grid',
    gridTemplateColumns: view === 'lista' ? '1fr' : `repeat(auto-fill, minmax(min(100%, ${min}px), 1fr))`,
    gap: view === 'lista' ? 8 : 14,
  });
  const nothing = !shownFolders.length && !shownEntries.length;

  return (
    <>
      <CreativeHeader
        logo={<img src="/brand/raizko-logo-cian.png" alt="Raizko" />}
        kicker="Archivos"
        line1="Todo tu negocio"
        line2="en un solo lugar"
        sub="Documentos, procesos y presentaciones, listos para compartir con un enlace."
        chips={
          loading && !folders.length && !files.length && !items.length
            ? undefined
            : [
                { n: folders.length, label: folders.length === 1 ? 'carpeta' : 'carpetas' },
                { n: files.length, label: files.length === 1 ? 'archivo' : 'archivos' },
                { n: items.length, label: items.length === 1 ? 'presentación' : 'presentaciones' },
              ]
        }
      >
        <div className="kv-hero-bar">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar carpetas y archivos"
            aria-label="Buscar carpetas y archivos"
            style={{ ...input, flex: '1 1 200px', maxWidth: 360, width: 'auto', border: 'none', background: '#fff', color: '#081134', fontSize: 13 }}
          />
          <div role="group" aria-label="Forma de ver" style={{ display: 'inline-flex', gap: 2, padding: 3, borderRadius: 11, background: 'rgba(255,255,255,0.1)' }}>
            {(['tarjetas', 'lista'] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => chooseView(v)}
                style={{ ...softBtn, padding: '7px 14px', background: view === v ? '#fff' : 'transparent', color: view === v ? '#081134' : '#fff' }}
              >
                {v === 'tarjetas' ? 'Tarjetas' : 'Lista'}
              </button>
            ))}
          </div>
          <div style={{ flex: 1 }} />
          <button type="button" style={heroBtn} onClick={() => { setEditing(null); setFolderForm({ id: null, name: '' }); }}>
            <IconPlus size={14} /> Carpeta
          </button>
          <button type="button" style={heroBtn} onClick={() => { setFolderForm(null); setEditing('new'); }}>
            <IconPlus size={14} /> Página HTML
          </button>
          <input ref={uploadRef} type="file" multiple accept={FILE_ACCEPT} onChange={(e) => void upload(e.target.files)} style={{ display: 'none' }} />
          <button type="button" style={{ ...primaryBtn, background: '#22d3ee', color: '#081134', opacity: busy ? 0.7 : 1 }} disabled={Boolean(busy)} onClick={() => uploadRef.current?.click()}>
            <IconPlus size={14} /> {busy || 'Subir archivos'}
          </button>
        </div>
      </CreativeHeader>

      {folderForm ? (
        <form
          style={{ ...panel, display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}
          onSubmit={(e) => {
            e.preventDefault();
            void saveFolder();
          }}
        >
          <div style={{ flex: '1 1 260px' }}>
            <label style={label} htmlFor="folder-name">
              {folderForm.id ? 'Nuevo nombre de la carpeta' : folder ? `Nueva carpeta dentro de «${folder.name}»` : 'Nueva carpeta'}
            </label>
            <input id="folder-name" autoFocus style={input} value={folderForm.name} maxLength={100} onChange={(e) => setFolderForm({ ...folderForm, name: e.target.value })} />
          </div>
          <button type="button" style={softBtn} onClick={() => setFolderForm(null)}>
            Cancelar
          </button>
          <button type="submit" style={primaryBtn}>
            Guardar
          </button>
        </form>
      ) : null}

      {editing ? (
        <PresentationForm
          key={editing === 'new' ? 'new' : editing.id}
          initial={editing === 'new' ? null : editing}
          folderId={folderId}
          baseUrl={baseUrl}
          onCancel={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      ) : null}

      {errorBox}

      <div style={{ ...panel, minHeight: 260 }}>
        <nav aria-label="Ruta" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 2, marginBottom: 14 }}>
          <Crumb text="Inicio" current={!folder && !q} onGo={() => goTo(null)} onDropEntry={(t, id) => move(t, id, null)} />
          {trail(folders, folderId).map((f) => (
            <span key={f.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
              <span style={{ color: ds.textMuted }}>/</span>
              <Crumb text={f.name} current={f.id === folderId && !q} onGo={() => goTo(f.id)} onDropEntry={(t, id) => move(t, id, f.id)} />
            </span>
          ))}
          {q ? <span style={{ fontSize: 13, color: ds.textMuted, marginLeft: 8 }}>Resultados en todas las carpetas</span> : null}
        </nav>

        {loading && !entries.length && !folders.length ? (
          <div style={{ fontSize: 13, color: ds.textMuted, padding: 20 }}>Cargando archivos…</div>
        ) : nothing ? (
          <div style={{ textAlign: 'center', padding: '44px 20px', color: ds.textMuted }}>
            <div style={{ fontSize: 15, fontWeight: 600, color: ds.textPrimary, marginBottom: 6 }}>
              {q ? 'No hay nada que coincida' : folder ? 'Esta carpeta está vacía' : 'Aún no tienes carpetas ni archivos'}
            </div>
            <div style={{ fontSize: 13 }}>{q ? 'Prueba con otra búsqueda.' : 'Sube archivos o crea una carpeta con los botones de arriba.'}</div>
          </div>
        ) : (
          <>
            {shownFolders.length ? (
              <div style={{ ...grid(260), marginBottom: shownEntries.length ? 18 : 0 }}>
                {shownFolders.map((f) => (
                  <FolderCard
                    key={f.id}
                    folder={f}
                    count={countOf(f.id)}
                    onOpen={() => goTo(f.id)}
                    onRename={() => { setEditing(null); setFolderForm({ id: f.id, name: f.name }); }}
                    onDelete={() => void send(`/api/archivos/carpetas/${f.id}`, { method: 'DELETE' })}
                    onDropEntry={(t, id) => move(t, id, f.id)}
                  />
                ))}
              </div>
            ) : null}
            <div style={grid(300)}>
              {shownEntries.map((e) => {
                const key = `${e.tipo}:${e.id}`;
                return (
                  <EntryCard
                    key={key}
                    entry={e}
                    folders={folders}
                    asRow={view === 'lista'}
                    where={q ? trail(folders, e.folder_id).map((x) => x.name).join(' / ') || 'Inicio' : ''}
                    copied={e.tipo === 'presentacion' && copied === e.id}
                    confirming={confirmDelete === key}
                    onOpen={() => openEntry(e)}
                    onCopy={() => { if (e.tipo === 'presentacion') void copy(e.p); }}
                    onDownload={() => { if (e.tipo === 'archivo') void download(e.f); }}
                    onMove={(to) => move(e.tipo, e.id, to)}
                    onAskDelete={(ask) => setConfirmDelete(ask ? key : null)}
                    onDelete={() => {
                      setConfirmDelete(null);
                      void send(`/api/archivos/${e.id}`, { method: 'DELETE' });
                    }}
                  />
                );
              })}
            </div>
          </>
        )}
      </div>
    </>
  );
}
