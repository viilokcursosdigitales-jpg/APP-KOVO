import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiFetch, clearApiGetCache } from '../auth/api';
import { ds } from '../design-system/ds';
import '../design-system/hoverCard.css';
import { IconCopy, IconPlus, IconTrash } from '../design-system/icons';

/**
 * Presentaciones: HTML propios (diagramas, propuestas) guardados en Kovo y compartidos con un enlace.
 * Si la empresa tiene dominio propio activo, el enlace sale con ese dominio (presentaciones.raizko.com/slug/).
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
};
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
/** Cabecera de marca: azul noche con el acento claro de la ficha de arquitectura. */
const HERO_BG = '#0f172a';
const HERO_ACCENT = '#8fb2ff';
const hero: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: 12,
  background: `var(--hero-bg, ${HERO_BG})`,
  border: `1px solid var(--hero-border, ${HERO_BG})`,
  borderRadius: 16,
  padding: '18px 22px',
  marginBottom: 10,
};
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
  baseUrl,
  onCancel,
  onSaved,
}: {
  initial: Presentation | null;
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

/* ---------- Tarjeta con portada ---------- */

/** Dirección para dibujar la página: cambia al editarla, para no ver la copia guardada por el navegador. */
const frameSrc = (p: Presentation) => `${p.url}${p.url.includes('?') ? '&' : '?'}v=${encodeURIComponent(p.updated_at)}`;
const shortUrl = (p: Presentation) => p.url.replace(/^https?:\/\//, '');

/** La portada es la propia página, dibujada 4 veces más ancha y reducida; toda la tarjeta la abre. */
function PresentationCard({ p, copied, onOpen, onCopy }: { p: Presentation; copied: boolean; onOpen: () => void; onCopy: () => void }) {
  return (
    <div className="kv-hover-card" style={{ position: 'relative', border: `1px solid ${ds.borderCard}`, borderRadius: 12, background: ds.bgCard, minWidth: 0 }}>
      <div style={{ position: 'relative', aspectRatio: '16 / 10', overflow: 'hidden', borderRadius: '12px 12px 0 0', background: ds.bgSubtle, borderBottom: `1px solid ${ds.borderCard}` }}>
        <iframe
          src={frameSrc(p)}
          title={`Portada de ${p.title}`}
          sandbox="allow-scripts"
          loading="lazy"
          tabIndex={-1}
          aria-hidden="true"
          scrolling="no"
          style={{ position: 'absolute', top: 0, left: 0, width: '400%', height: '400%', border: 0, transform: 'scale(0.25)', transformOrigin: '0 0', pointerEvents: 'none' }}
        />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 600, color: ds.textPrimary, overflowWrap: 'anywhere' }}>{p.title}</div>
          <div style={{ fontSize: 12, color: ds.brand, marginTop: 2, overflowWrap: 'anywhere' }}>{shortUrl(p)}</div>
        </div>
        <button
          type="button"
          onClick={onCopy}
          aria-label={`Copiar enlace de ${p.title}`}
          title="Copiar enlace"
          style={{ ...softBtn, position: 'relative', zIndex: 2, padding: copied ? '9px 12px' : 9, flexShrink: 0 }}
        >
          {copied ? '¡Copiado!' : <IconCopy size={15} />}
        </button>
        <a href={p.url} target="_blank" rel="noreferrer" style={{ ...primaryBtn, position: 'relative', zIndex: 2, flexShrink: 0 }}>
          Abrir
        </a>
      </div>
      <button type="button" onClick={onOpen} aria-label={`Abrir ${p.title}`} style={{ position: 'absolute', inset: 0, zIndex: 1, border: 0, background: 'transparent', borderRadius: 12, cursor: 'pointer' }} />
    </div>
  );
}

/** La misma información en una fila, sin portada. */
function PresentationRow({ p, copied, onOpen, onCopy }: { p: Presentation; copied: boolean; onOpen: () => void; onCopy: () => void }) {
  return (
    <div className="kv-hover-card" style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 12, border: `1px solid ${ds.borderCard}`, borderRadius: 10, background: ds.bgCard, padding: '10px 14px' }}>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 16 }}>
        <div style={{ flex: '1 1 260px', fontSize: 14, fontWeight: 600, color: ds.textPrimary, overflowWrap: 'anywhere' }}>{p.title}</div>
        <div style={{ flex: '2 1 320px', fontSize: 12, color: ds.brand, overflowWrap: 'anywhere' }}>{shortUrl(p)}</div>
      </div>
      <button
        type="button"
        onClick={onCopy}
        aria-label={`Copiar enlace de ${p.title}`}
        title="Copiar enlace"
        style={{ ...softBtn, position: 'relative', zIndex: 2, padding: copied ? '9px 12px' : 9, flexShrink: 0 }}
      >
        {copied ? '¡Copiado!' : <IconCopy size={15} />}
      </button>
      <a href={p.url} target="_blank" rel="noreferrer" style={{ ...primaryBtn, position: 'relative', zIndex: 2, flexShrink: 0 }}>
        Abrir
      </a>
      <button type="button" onClick={onOpen} aria-label={`Abrir ${p.title}`} style={{ position: 'absolute', inset: 0, zIndex: 1, border: 0, background: 'transparent', borderRadius: 10, cursor: 'pointer' }} />
    </div>
  );
}

const VIEW_KEY = 'kovo-presentaciones-vista';

/* ---------- Página ---------- */

export default function PresentacionesPage() {
  const [items, setItems] = useState<Presentation[]>([]);
  const [domain, setDomain] = useState<DomainInfo>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Presentation | 'new' | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [params, setParams] = useSearchParams();
  // La vista elegida se recuerda en este navegador
  const [view, setView] = useState<'tarjetas' | 'lista'>(() => (localStorage.getItem(VIEW_KEY) === 'lista' ? 'lista' : 'tarjetas'));
  const chooseView = (v: 'tarjetas' | 'lista') => {
    setView(v);
    localStorage.setItem(VIEW_KEY, v);
  };
  const viewId = Number(params.get('ver')) || null;

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      clearApiGetCache('/api/presentaciones');
      const r = await apiFetch('/api/presentaciones');
      if (!r.ok) {
        setError(await errorOf(r));
        return;
      }
      const j = (await r.json()) as { presentations: Presentation[]; domain: DomainInfo };
      setItems(j.presentations || []);
      setDomain(j.domain);
    } catch {
      setError('No se pudieron cargar las presentaciones.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const domainActive = domain?.status === 'active';
  const baseUrl = domainActive ? `https://${domain!.domain}/` : `${window.location.origin}/p/…/`;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? items.filter((p) => `${p.title} ${p.slug}`.toLowerCase().includes(q)) : items;
  }, [items, query]);

  const copy = async (p: Presentation) => {
    try {
      await navigator.clipboard.writeText(p.url);
      setCopied(p.id);
      window.setTimeout(() => setCopied((c) => (c === p.id ? null : c)), 1800);
    } catch {
      window.prompt('Copia el enlace:', p.url);
    }
  };

  const remove = async (id: number) => {
    const r = await apiFetch(`/api/presentaciones/${id}`, { method: 'DELETE' });
    setConfirmDelete(null);
    if (!r.ok) setError(await errorOf(r));
    else setParams({});
    void load();
  };

  const viewing = items.find((p) => p.id === viewId) ?? null;
  const closeViewer = () => {
    setParams({});
    setEditing(null);
    setConfirmDelete(null);
  };

  if (viewing) {
    return (
      <>
        <div style={panel}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" style={softBtn} onClick={closeViewer}>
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
            {confirmDelete === viewing.id ? (
              <>
                <button type="button" style={{ ...softBtn, background: ds.dangerBg, color: ds.dangerText }} onClick={() => void remove(viewing.id)}>
                  Sí, borrar
                </button>
                <button type="button" style={softBtn} onClick={() => setConfirmDelete(null)}>
                  No
                </button>
              </>
            ) : (
              <button type="button" aria-label={`Borrar ${viewing.title}`} title="Borrar" style={{ ...softBtn, background: 'transparent', padding: 9 }} onClick={() => setConfirmDelete(viewing.id)}>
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

        {error ? <div style={{ ...panel, background: ds.dangerBg, color: ds.dangerText, fontSize: 13 }}>{error}</div> : null}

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

  return (
    <>
      <header style={hero}>
        <div style={{ flex: '1 1 360px', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 14, minWidth: 0 }}>
          <img src="/brand/raizko-logo.png" alt="Raizko" width={144} height={48} style={{ borderRadius: 12, flexShrink: 0 }} />
          <h1 style={{ margin: 0, whiteSpace: 'nowrap', fontSize: 24, fontWeight: 800, letterSpacing: '-0.02em', color: '#fff' }}>
            Presentaciones <span style={{ color: HERO_ACCENT }}>HTML</span>
          </h1>
        </div>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar"
          aria-label="Buscar presentaciones"
          style={{ ...input, flex: '1 1 150px', maxWidth: 260, width: 'auto', border: 'none', background: 'var(--hero-field-bg, #fff)', color: `var(--hero-field-text, ${HERO_BG})`, fontSize: 13 }}
        />
        <div role="group" aria-label="Forma de ver" style={{ display: 'inline-flex', gap: 2, padding: 3, borderRadius: 10, background: 'rgba(255,255,255,0.12)' }}>
          {(['tarjetas', 'lista'] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => chooseView(v)}
              style={{ ...softBtn, padding: '6px 12px', background: view === v ? 'var(--hero-tab-bg, #fff)' : 'transparent', color: view === v ? `var(--hero-tab-text, ${HERO_BG})` : '#fff' }}
            >
              {v === 'tarjetas' ? 'Tarjetas' : 'Lista'}
            </button>
          ))}
        </div>
        <button type="button" style={primaryBtn} onClick={() => setEditing('new')}>
          <IconPlus size={14} /> Nueva presentación
        </button>
      </header>

      {editing ? (
        <PresentationForm
          key={editing === 'new' ? 'new' : editing.id}
          initial={editing === 'new' ? null : editing}
          baseUrl={baseUrl}
          onCancel={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      ) : null}

      {error ? <div style={{ ...panel, background: ds.dangerBg, color: ds.dangerText, fontSize: 13 }}>{error}</div> : null}

      <div style={{ ...panel, minHeight: 260 }}>
        {loading && !items.length ? (
          <div style={{ fontSize: 13, color: ds.textMuted, padding: 20 }}>Cargando presentaciones…</div>
        ) : visible.length ? (
          <div style={{ display: 'grid', gridTemplateColumns: view === 'lista' ? '1fr' : 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))', gap: view === 'lista' ? 8 : 14 }}>
            {visible.map((p) => {
              const Item = view === 'lista' ? PresentationRow : PresentationCard;
              return (
                <Item
                  key={p.id}
                  p={p}
                  copied={copied === p.id}
                  onCopy={() => void copy(p)}
                  onOpen={() => {
                    setEditing(null);
                    setParams({ ver: String(p.id) });
                  }}
                />
              );
            })}
          </div>
        ) : (
          <div style={{ textAlign: 'center', padding: '56px 20px', color: ds.textMuted }}>
            <div style={{ fontSize: 15, fontWeight: 600, color: ds.textPrimary, marginBottom: 6 }}>
              {items.length ? 'No hay presentaciones que coincidan' : 'Aún no tienes presentaciones'}
            </div>
            <div style={{ fontSize: 13, marginBottom: 18 }}>
              {items.length ? 'Prueba con otra búsqueda.' : 'Sube tu primer HTML y compártelo con un enlace.'}
            </div>
            {!items.length ? (
              <button type="button" style={primaryBtn} onClick={() => setEditing('new')}>
                <IconPlus size={14} /> Nueva presentación
              </button>
            ) : null}
          </div>
        )}
      </div>
    </>
  );
}
