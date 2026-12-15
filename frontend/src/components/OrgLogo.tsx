import { useRef, useState } from 'react';
import { apiFetch } from '../auth/api';
import { ds } from '../design-system/ds';
import { BRANDING_UPDATED_EVENT, orgInitials, resizeLogoFile, useOrgBranding } from '../utils/orgBranding';

/** Logo cuadrado con esquinas redondeadas (como un ícono de app); si no hay imagen, sus iniciales. */
export function OrgAvatar({ logo, name, size = 64 }: { logo: string | null | undefined; name: string | null | undefined; size?: number }) {
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.24),
        background: logo ? '#ffffff' : ds.brandBg,
        border: `1px solid ${ds.borderCard}`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        flexShrink: 0,
        boxShadow: '0 1px 3px rgba(15, 23, 42, 0.08)',
      }}
    >
      {logo ? (
        <img src={logo} alt={name ? `Logo de ${name}` : 'Logo'} style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
      ) : (
        <span style={{ fontSize: Math.round(size * 0.34), fontWeight: 700, color: ds.brand }}>{orgInitials(name)}</span>
      )}
    </div>
  );
}

/** Bloque de Configuración para subir o quitar el logo de la empresa. */
export function OrgLogoUploader({ organizationId, name }: { organizationId: number | null | undefined; name: string | null | undefined }) {
  const branding = useOrgBranding(organizationId);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [preview, setPreview] = useState<string | null | undefined>(undefined);

  const current = preview !== undefined ? preview : branding?.logo_data_url ?? null;

  const save = async (logo: string | null) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await apiFetch('/api/organization/logo', { method: 'PUT', body: JSON.stringify({ logo_data_url: logo }) });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(j.error || 'No se pudo guardar el logo');
      setPreview(logo);
      setMsg({ ok: true, text: logo ? 'Logo guardado' : 'Logo quitado' });
      window.dispatchEvent(new Event(BRANDING_UPDATED_EVENT));
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)) {
      setMsg({ ok: false, text: 'Usa una imagen PNG, JPG, WebP o SVG.' });
      return;
    }
    try {
      const dataUrl = await resizeLogoFile(file);
      await save(dataUrl);
    } catch {
      setMsg({ ok: false, text: 'No se pudo leer la imagen.' });
    }
  };

  const btn: React.CSSProperties = {
    padding: '8px 14px',
    borderRadius: 8,
    border: `1px solid ${ds.borderCard}`,
    background: ds.bgCard,
    color: ds.textPrimary,
    fontSize: 13,
    fontWeight: 500,
    cursor: busy ? 'wait' : 'pointer',
    fontFamily: ds.font,
  };

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 18, flexWrap: 'wrap' }}>
      <OrgAvatar logo={current} name={name} size={72} />
      <div>
        <div style={{ fontSize: 13, fontWeight: 600, color: ds.textPrimary }}>Logo de la empresa</div>
        <div style={{ fontSize: 12, color: ds.textMuted, margin: '4px 0 10px' }}>
          Se muestra en el menú lateral junto al nombre. Mejor cuadrado y con fondo transparente.
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" style={{ ...btn, background: ds.brand, color: ds.textOnBrand, border: 'none' }} disabled={busy} onClick={() => fileRef.current?.click()}>
            {busy ? 'Guardando…' : current ? 'Cambiar logo' : 'Subir logo'}
          </button>
          {branding?.has_own_logo || preview ? (
            <button type="button" style={btn} disabled={busy} onClick={() => void save(null)}>
              Quitar
            </button>
          ) : null}
        </div>
        {msg ? <div style={{ fontSize: 12, marginTop: 8, color: msg.ok ? ds.successText : ds.dangerText }}>{msg.text}</div> : null}
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/svg+xml"
          style={{ display: 'none' }}
          onChange={(e) => {
            void onFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>
    </div>
  );
}

/** Cámara sobre la foto del espacio personal: elegir, cambiar o quitar la foto. Va posicionada sobre el avatar. */
export function PhotoBadge({ hasPhoto, style }: { hasPhoto: boolean; style?: React.CSSProperties }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (logo: string | null) => {
    setBusy(true);
    setError(null);
    try {
      const r = await apiFetch('/api/organization/logo', { method: 'PUT', body: JSON.stringify({ logo_data_url: logo }) });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(j.error || 'No se pudo guardar la foto');
      window.dispatchEvent(new Event(BRANDING_UPDATED_EVENT));
      setOpen(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      setError('Usa una imagen PNG, JPG o WebP.');
      return;
    }
    try {
      await save(await resizeLogoFile(file));
    } catch {
      setError('No se pudo leer la imagen.');
    }
  };
  const item: React.CSSProperties = { display: 'block', width: '100%', textAlign: 'left', padding: '7px 10px', border: 'none', background: 'transparent', borderRadius: 6, fontSize: 13, fontFamily: ds.font, cursor: 'pointer', color: ds.textPrimary };

  return (
    <div style={{ position: 'absolute', zIndex: 5, ...style }}>
      <button
        type="button"
        aria-label={hasPhoto ? 'Cambiar o quitar la foto' : 'Añadir foto'}
        title={hasPhoto ? 'Cambiar o quitar la foto' : 'Añadir foto'}
        disabled={busy}
        onClick={() => (hasPhoto ? setOpen((v) => !v) : fileRef.current?.click())}
        style={{ width: 24, height: 24, borderRadius: '50%', background: ds.brand, border: '2px solid #fff', color: '#fff', display: 'grid', placeItems: 'center', cursor: busy ? 'wait' : 'pointer', padding: 0, boxShadow: '0 1px 3px rgba(15,23,42,.25)' }}
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
          <circle cx="12" cy="13" r="4" />
        </svg>
      </button>
      {open ? (
        <div style={{ position: 'absolute', top: 28, left: -40, width: 150, background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 10, boxShadow: '0 6px 18px rgba(15,47,107,.18)', padding: 4 }}>
          <button type="button" style={item} onClick={() => fileRef.current?.click()}>Cambiar foto</button>
          <button type="button" style={{ ...item, color: ds.dangerText }} onClick={() => void save(null)}>Quitar foto</button>
        </div>
      ) : null}
      {error ? <div role="alert" style={{ position: 'absolute', top: 28, left: -60, width: 170, background: ds.bgCard, border: `1px solid ${ds.dangerText}`, borderRadius: 8, padding: '6px 8px', fontSize: 12, color: ds.dangerText }}>{error}</div> : null}
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" style={{ display: 'none' }} onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
}
