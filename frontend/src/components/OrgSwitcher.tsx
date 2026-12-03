import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { IconCheck, IconPhoto, IconPlus, IconX } from '@tabler/icons-react';
import { apiFetch, clearApiGetCache, TOKEN_KEY } from '../auth/api';
import { firstAllowedPath } from '../appModules';
import { ds } from '../design-system/ds';
import { BRANDING_UPDATED_EVENT, orgInitials, resizeLogoFile } from '../utils/orgBranding';

type OrgItem = {
  id: number;
  name: string;
  logo_data_url: string | null;
  role: string;
  can_access: boolean;
  status: string | null;
};

type SessionWithToken = { token: string; module_access?: string[] | null; error?: string };

/** Abre la sesión de otra empresa: guarda el token nuevo y recarga la app desde cero. */
function enterOrganization(data: SessionWithToken, path?: string) {
  localStorage.setItem(TOKEN_KEY, data.token);
  clearApiGetCache();
  const target = path || firstAllowedPath(data.module_access ?? null);
  window.location.assign(target === '/dashboard' ? '/inicio' : target);
}

function useMyOrganizations() {
  const [orgs, setOrgs] = useState<OrgItem[] | null>(null);
  const [currentId, setCurrentId] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () => {
      apiFetch(`/api/organizations?_=${Date.now()}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { organizations: OrgItem[]; current_organization_id: number } | null) => {
          if (!alive || !j) return;
          setOrgs(j.organizations);
          setCurrentId(j.current_organization_id);
        })
        .catch(() => {
          /* sin red: el selector se queda como estaba */
        });
    };
    load();
    window.addEventListener(BRANDING_UPDATED_EVENT, load);
    return () => {
      alive = false;
      window.removeEventListener(BRANDING_UPDATED_EVENT, load);
    };
  }, []);

  return { orgs, currentId };
}

async function switchTo(orgId: number): Promise<string | null> {
  const r = await apiFetch('/api/auth/switch-organization', {
    method: 'POST',
    body: JSON.stringify({ organizationId: orgId }),
  });
  const j = (await r.json().catch(() => ({}))) as SessionWithToken;
  if (!r.ok || !j.token) return j.error || 'No se pudo cambiar de empresa';
  enterOrganization(j);
  return null;
}

function OrgTile({ org, size, active }: { org: { name: string; logo_data_url: string | null }; size: number; active?: boolean }) {
  return (
    <span
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.24),
        background: org.logo_data_url ? '#ffffff' : ds.brandBg,
        border: `1px solid ${ds.borderCard}`,
        boxShadow: active ? `0 0 0 2px ${ds.bgApp}, 0 0 0 4px ${ds.brand}` : 'none',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        flexShrink: 0,
      }}
    >
      {org.logo_data_url ? (
        <img src={org.logo_data_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
      ) : (
        <span style={{ fontSize: Math.round(size * 0.36), fontWeight: 700, color: ds.brand }}>{orgInitials(org.name)}</span>
      )}
    </span>
  );
}

/** Fila de empresas bajo el logo del menú lateral (como Whop): pulsar una cambia de empresa; «+» crea otra. */
export function OrgSwitcherStrip() {
  const { orgs, currentId } = useMyOrganizations();
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const others = (orgs || []).filter((o) => o.id !== currentId);

  const tileBtn: CSSProperties = {
    padding: 0,
    border: 'none',
    background: 'transparent',
    cursor: 'pointer',
    borderRadius: 8,
  };

  return (
    <div style={{ padding: '0 14px 16px' }}>
      <style>{`
        .kovo-org-tile { transition: transform 0.16s ease, box-shadow 0.16s ease, opacity 0.16s ease; }
        .kovo-org-tile:hover, .kovo-org-tile:focus-visible, .kovo-org-tile[data-busy="true"] {
          transform: translateY(-2px) scale(1.08);
          box-shadow: 0 0 0 2px ${ds.bgApp}, 0 0 0 4px ${ds.brand};
          outline: none;
        }
        .kovo-org-tile:active { transform: scale(0.94); }
        .kovo-org-add { transition: transform 0.16s ease, border-color 0.16s ease, color 0.16s ease; }
        .kovo-org-add:hover, .kovo-org-add:focus-visible { transform: translateY(-2px) scale(1.08); border-color: ${ds.brand} !important; color: ${ds.brand} !important; outline: none; }
        .kovo-org-add:active { transform: scale(0.94); }
        @media (prefers-reduced-motion: reduce) {
          .kovo-org-tile, .kovo-org-add { transition: none; }
          .kovo-org-tile:hover, .kovo-org-tile:focus-visible, .kovo-org-tile[data-busy="true"], .kovo-org-add:hover { transform: none; }
        }
      `}</style>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 8,
          justifyContent: 'center',
        }}
        aria-label="Tus empresas"
      >
        {others.map((o) => (
          <button
            key={o.id}
            type="button"
            title={o.can_access ? `Cambiar a ${o.name}` : `${o.name} (sin plan activo)`}
            aria-label={`Cambiar a ${o.name}`}
            className="kovo-org-tile"
            data-busy={busyId === o.id ? 'true' : undefined}
            disabled={busyId != null}
            onClick={async () => {
              setBusyId(o.id);
              setError(null);
              const err = await switchTo(o.id);
              if (err) {
                setError(err);
                setBusyId(null);
              }
            }}
            style={{ ...tileBtn, opacity: busyId != null && busyId !== o.id ? 0.5 : o.can_access ? 1 : 0.6 }}
          >
            <OrgTile org={o} size={32} />
          </button>
        ))}
        <button
          type="button"
          title="Crear otra empresa"
          aria-label="Crear otra empresa"
          className="kovo-org-add"
          onClick={() => setCreating(true)}
          style={{
            ...tileBtn,
            width: 32,
            height: 32,
            border: `1px dashed ${ds.textMuted}`,
            color: ds.textSecondary,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <IconPlus size={16} />
        </button>
      </div>
      {error ? <p style={{ margin: '8px 0 0', fontSize: 12, color: ds.dangerText, textAlign: 'center' }}>{error}</p> : null}
      {creating ? <CreateOrganizationModal onClose={() => setCreating(false)} /> : null}
    </div>
  );
}

/** Bloque de Configuración: lista de empresas de la cuenta, cambiar entre ellas y crear otra (sirve también en el móvil). */
export function MyOrganizationsSection() {
  const { orgs, currentId } = useMyOrganizations();
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary, lineHeight: 1.5 }}>
        Cada empresa tiene su propio logo, sus módulos, sus integraciones (Shopify, Facebook, Pancake) y su plan de
        20 USD/mes. Puedes cambiar de una a otra cuando quieras.
      </p>
      {(orgs || []).map((o) => {
        const isCurrent = o.id === currentId;
        return (
          <div
            key={o.id}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: '10px 12px',
              border: `1px solid ${isCurrent ? ds.brand : ds.borderCard}`,
              borderRadius: 10,
              background: ds.bgCard,
            }}
          >
            <OrgTile org={o} size={36} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: ds.textPrimary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {o.name}
              </div>
              <div style={{ fontSize: 12, color: o.can_access ? ds.textMuted : ds.warningText }}>
                {o.role === 'owner' ? 'Propietario' : o.role === 'admin' ? 'Administrador' : 'Miembro'}
                {' · '}
                {o.can_access ? (o.status === 'trial' ? 'En prueba' : 'Plan activo') : 'Sin plan activo'}
              </div>
            </div>
            {isCurrent ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 600, color: ds.brand }}>
                <IconCheck size={14} /> Abierta
              </span>
            ) : (
              <button
                type="button"
                disabled={busyId != null}
                onClick={async () => {
                  setBusyId(o.id);
                  setError(null);
                  const err = await switchTo(o.id);
                  if (err) {
                    setError(err);
                    setBusyId(null);
                  }
                }}
                style={{
                  padding: '7px 12px',
                  borderRadius: 8,
                  border: `1px solid ${ds.borderCard}`,
                  background: ds.bgCard,
                  color: ds.textPrimary,
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {busyId === o.id ? 'Abriendo…' : 'Entrar'}
              </button>
            )}
          </div>
        );
      })}
      {error ? <p style={{ margin: 0, fontSize: 13, color: ds.dangerText }}>{error}</p> : null}
      <div>
        <button
          type="button"
          onClick={() => setCreating(true)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '9px 14px',
            borderRadius: 8,
            border: 'none',
            background: ds.brand,
            color: ds.textOnBrand,
            fontSize: 13,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          <IconPlus size={16} /> Crear otra empresa
        </button>
      </div>
      {creating ? <CreateOrganizationModal onClose={() => setCreating(false)} /> : null}
    </div>
  );
}

/** Ventana para crear una empresa nueva con su nombre y su logo. */
export function CreateOrganizationModal({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const [logo, setLogo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)) {
      setError('Usa una imagen PNG, JPG, WebP o SVG.');
      return;
    }
    try {
      setLogo(await resizeLogoFile(file));
      setError(null);
    } catch {
      setError('No se pudo leer la imagen.');
    }
  };

  const submit = async () => {
    const n = name.trim();
    if (n.length < 2) {
      setError('Escribe el nombre de la empresa (mínimo 2 letras).');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await apiFetch('/api/organizations', {
        method: 'POST',
        body: JSON.stringify({ name: n, logo_data_url: logo }),
      });
      const j = (await r.json().catch(() => ({}))) as SessionWithToken;
      if (!r.ok || !j.token) throw new Error(j.error || 'No se pudo crear la empresa');
      // La empresa nueva empieza sin plan: Inicio muestra el aviso para activar sus 3 días gratis.
      enterOrganization(j, '/inicio');
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="kovo-create-org-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: 'rgba(15, 23, 42, 0.45)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <style>{`
        .kovo-new-org-logo { transition: border-color 0.16s ease, transform 0.16s ease; }
        .kovo-new-org-logo:hover, .kovo-new-org-logo:focus-visible { border-color: ${ds.brand} !important; color: ${ds.brand} !important; transform: scale(1.03); outline: none; }
        .kovo-new-org-input:focus { border-color: ${ds.brand} !important; box-shadow: 0 0 0 3px ${ds.brandBg}; outline: none; }
      `}</style>
      <div
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: 360,
          background: ds.bgCard,
          borderRadius: 16,
          border: `1px solid ${ds.borderCard}`,
          boxShadow: '0 20px 50px rgba(15, 23, 42, 0.25)',
          padding: '24px 24px 22px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 18,
          fontFamily: ds.font,
        }}
      >
        <button
          type="button"
          aria-label="Cerrar"
          onClick={onClose}
          disabled={busy}
          style={{
            position: 'absolute',
            top: 14,
            right: 14,
            border: 'none',
            background: 'transparent',
            color: ds.textMuted,
            cursor: 'pointer',
            padding: 4,
            display: 'flex',
          }}
        >
          <IconX size={18} />
        </button>

        <h2 id="kovo-create-org-title" style={{ margin: 0, fontSize: 18, fontWeight: 700, color: ds.textPrimary }}>
          Crear empresa
        </h2>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            className="kovo-new-org-logo"
            onClick={() => fileRef.current?.click()}
            aria-label={logo ? 'Cambiar logo' : 'Subir logo'}
            style={{
              padding: 0,
              width: 84,
              height: 84,
              borderRadius: 20,
              border: logo ? 'none' : `1.5px dashed ${ds.borderCard}`,
              background: logo ? 'transparent' : ds.bgSubtle,
              color: ds.textMuted,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
            }}
          >
            {logo ? <OrgTile org={{ name: name || '?', logo_data_url: logo }} size={84} /> : <IconPhoto size={26} />}
          </button>
          <div style={{ display: 'flex', gap: 12, fontSize: 13 }}>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              style={{ padding: 0, border: 'none', background: 'transparent', color: ds.brand, fontWeight: 600, cursor: 'pointer' }}
            >
              {logo ? 'Cambiar logo' : 'Subir logo'}
            </button>
            {logo ? (
              <button
                type="button"
                onClick={() => setLogo(null)}
                style={{ padding: 0, border: 'none', background: 'transparent', color: ds.textMuted, cursor: 'pointer' }}
              >
                Quitar
              </button>
            ) : null}
          </div>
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

        <input
          type="text"
          className="kovo-new-org-input"
          aria-label="Nombre de la empresa"
          value={name}
          autoFocus
          maxLength={80}
          placeholder="Nombre de la empresa"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void submit();
          }}
          style={{
            width: '100%',
            boxSizing: 'border-box',
            padding: '11px 14px',
            borderRadius: 10,
            border: `1px solid ${ds.borderCard}`,
            background: ds.bgCard,
            color: ds.textPrimary,
            fontSize: 14,
            textAlign: 'center',
            transition: 'border-color 0.16s ease, box-shadow 0.16s ease',
          }}
        />

        {error ? <p style={{ margin: '-6px 0 0', fontSize: 13, color: ds.dangerText, textAlign: 'center' }}>{error}</p> : null}

        <button
          type="button"
          onClick={() => void submit()}
          disabled={busy}
          style={{
            width: '100%',
            padding: '11px 16px',
            borderRadius: 10,
            border: 'none',
            background: ds.brand,
            color: ds.textOnBrand,
            fontSize: 14,
            fontWeight: 700,
            cursor: busy ? 'wait' : 'pointer',
          }}
        >
          {busy ? 'Creando…' : 'Crear empresa'}
        </button>
      </div>
    </div>
  );
}
