import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch, clearApiGetCache } from '../auth/api';
import { ds } from '../design-system/ds';
import { IconCopy, IconPlus, IconRefresh, IconTrash } from '../design-system/icons';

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

function fmtDate(iso: string) {
  try {
    return new Date(iso).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return iso;
  }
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
    void load();
  };

  return (
    <>
      <div style={panel}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 260px' }}>
            <div style={{ fontSize: 15, fontWeight: 600, color: ds.textPrimary }}>Presentaciones</div>
            <div style={{ fontSize: 13, color: ds.textSecondary, marginTop: 4 }}>
              Tus páginas HTML guardadas en un solo lugar, listas para compartir por WhatsApp o correo.
            </div>
          </div>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar"
            aria-label="Buscar presentaciones"
            style={{ ...input, flex: '0 1 220px', width: 'auto', border: 'none', background: ds.bgSubtle, fontSize: 13 }}
          />
          <button type="button" onClick={() => void load()} aria-label="Actualizar" title="Actualizar" style={{ ...softBtn, background: 'transparent', padding: 9 }}>
            <IconRefresh size={16} />
          </button>
          <button type="button" style={primaryBtn} onClick={() => setEditing('new')}>
            <IconPlus size={14} /> Nueva presentación
          </button>
        </div>
        <div
          style={{
            marginTop: 14,
            padding: '10px 12px',
            borderRadius: 8,
            fontSize: 13,
            background: domainActive ? ds.successBg : ds.warningBg,
            color: domainActive ? ds.successText : ds.warningText,
          }}
        >
          {domainActive ? (
            <>Tus enlaces salen con tu dominio: <b>{domain!.domain}</b></>
          ) : domain ? (
            <>
              Tu dominio <b>{domain.domain}</b> aún no está listo, así que los enlaces usan la dirección de Kovo.{' '}
              <Link to="/conexion-dominio" style={{ color: 'inherit', fontWeight: 600 }}>Terminar de conectarlo →</Link>
            </>
          ) : (
            <>
              Los enlaces usan la dirección de Kovo. Para que salgan con tu dominio (por ejemplo presentaciones.raizko.com),{' '}
              <Link to="/conexion-dominio" style={{ color: 'inherit', fontWeight: 600 }}>conecta tu dominio en Integraciones →</Link>
            </>
          )}
        </div>
      </div>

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
        {loading ? (
          <div style={{ fontSize: 13, color: ds.textMuted, padding: 20 }}>Cargando presentaciones…</div>
        ) : visible.length ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))', gap: 14 }}>
            {visible.map((p) => {
              const size = p.files.reduce((s, f) => s + f.size, 0);
              return (
                <div key={p.id} style={{ border: `1px solid ${ds.borderCard}`, borderRadius: 12, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div>
                    <div style={{ fontSize: 15, fontWeight: 600, color: ds.textPrimary }}>{p.title}</div>
                    <a href={p.url} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: ds.brand, overflowWrap: 'anywhere' }}>
                      {p.url.replace(/^https?:\/\//, '')}
                    </a>
                  </div>
                  <div style={{ fontSize: 12, color: ds.textMuted }}>
                    Actualizada el {fmtDate(p.updated_at)} · {p.files.length} archivo{p.files.length === 1 ? '' : 's'} · {fmtSize(size)}
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 'auto' }}>
                    <button type="button" style={primaryBtn} onClick={() => void copy(p)}>
                      <IconCopy size={14} /> {copied === p.id ? '¡Copiado!' : 'Copiar enlace'}
                    </button>
                    <a href={p.url} target="_blank" rel="noreferrer" style={softBtn}>
                      Abrir
                    </a>
                    <button type="button" style={softBtn} onClick={() => setEditing(p)}>
                      Editar
                    </button>
                    {confirmDelete === p.id ? (
                      <>
                        <button type="button" style={{ ...softBtn, background: ds.dangerBg, color: ds.dangerText }} onClick={() => void remove(p.id)}>
                          Sí, borrar
                        </button>
                        <button type="button" style={softBtn} onClick={() => setConfirmDelete(null)}>
                          No
                        </button>
                      </>
                    ) : (
                      <button type="button" aria-label={`Borrar ${p.title}`} title="Borrar" style={{ ...softBtn, background: 'transparent', padding: 9 }} onClick={() => setConfirmDelete(p.id)}>
                        <IconTrash size={15} />
                      </button>
                    )}
                  </div>
                </div>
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
