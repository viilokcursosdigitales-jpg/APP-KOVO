import { useEffect, useState, type CSSProperties } from 'react';
import { useAuth } from '../auth/AuthContext';
import { apiFetch, clearApiGetCache } from '../auth/api';
import { ds } from '../design-system/ds';
import { orgInitials } from '../utils/orgBranding';
import { FullScreen, fullCard, fullLink } from './FullScreen';

/** Marca puesta al iniciar sesión: mostrar el panel de empresas antes de entrar. */
export const CHOOSE_COMPANY_KEY = 'kovo_elegir';

type Org = { id: number; name: string; logo_data_url: string | null; can_access: boolean; needs_setup?: boolean };

const tile: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 14,
  width: '100%',
  padding: 16,
  marginBottom: 10,
  border: `1px solid ${ds.borderCard}`,
  borderRadius: 14,
  background: 'none',
  color: 'inherit',
  font: 'inherit',
  textAlign: 'left',
  cursor: 'pointer',
};

const icon: CSSProperties = {
  width: 42,
  height: 42,
  borderRadius: 12,
  background: ds.brandBg,
  color: ds.brand,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontWeight: 700,
  overflow: 'hidden',
  flexShrink: 0,
};

/** Panel de empresas: entrar a una que ya existe o crear otra (primero se paga). */
export function CompanyChooser({ onClose }: { onClose: () => void }) {
  const { user, organization, logout } = useAuth();
  const [orgs, setOrgs] = useState<Org[] | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function done() {
    sessionStorage.removeItem(CHOOSE_COMPANY_KEY);
    onClose();
  }

  useEffect(() => {
    let alive = true;
    apiFetch(`/api/organizations?_=${Date.now()}`)
      .then(async (r) => {
        if (!r.ok) throw new Error('organizations');
        const j = await r.json();
        if (!alive) return;
        const list: Org[] = j.organizations || [];
        // Recién registrado: no hay nada que elegir, sigue al pago o al formulario.
        if (list.length === 0 || (list.length === 1 && list[0].needs_setup)) return done();
        setOrgs(list);
        setBlocked(j.create_blocked || null);
      })
      .catch(() => alive && done());
    return () => {
      alive = false;
    };
  }, []);

  async function send(path: string, body: object, fallback: string) {
    setBusy(true);
    setError('');
    try {
      const r = await apiFetch(path, { method: 'POST', body: JSON.stringify(body) });
      const j = (await r.json().catch(() => ({}))) as { token?: string; error?: string };
      if (!r.ok || !j.token) throw new Error(j.error || fallback);
      sessionStorage.removeItem(CHOOSE_COMPANY_KEY);
      localStorage.setItem('kovo_token', j.token);
      clearApiGetCache();
      window.location.assign('/inicio');
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  function enter(id: number) {
    if (id === organization?.id) return done();
    void send('/api/auth/switch-organization', { organizationId: id }, 'No se pudo entrar a la empresa');
  }

  if (!orgs) return <FullScreen />;
  const first = (user?.name || '').trim().split(/\s+/)[0];

  return (
    <FullScreen title={first ? `Hola, ${first}` : 'Hola'} subtitle="¿Qué quieres hacer?">
      <div style={fullCard}>
        {orgs.map((o) => (
          <button key={o.id} type="button" disabled={busy} style={tile} onClick={() => enter(o.id)}>
            <span style={icon}>
              {o.logo_data_url ? <img src={o.logo_data_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} /> : orgInitials(o.name)}
            </span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <b style={{ display: 'block' }}>{o.needs_setup ? 'Empresa sin terminar' : o.name}</b>
              <span style={{ fontSize: 13, color: ds.textMuted }}>{o.needs_setup ? 'Falta terminar' : o.can_access ? 'Activa' : 'Falta el pago'}</span>
            </span>
            <b style={{ color: ds.brand }}>Entrar →</b>
          </button>
        ))}
        <button
          type="button"
          disabled={busy || Boolean(blocked)}
          style={{ ...tile, borderStyle: 'dashed', marginBottom: 0, cursor: blocked ? 'default' : 'pointer', opacity: blocked ? 0.6 : 1 }}
          onClick={() => {
            // Si quedó una sin terminar, se sigue con ella en vez de crear otra.
            const pending = orgs.find((o) => o.needs_setup);
            if (pending) return enter(pending.id);
            void send('/api/organizations', { name: 'Nueva empresa', pending: true }, 'No se pudo crear la empresa');
          }}
        >
          <span style={icon}>+</span>
          <span>
            <b style={{ display: 'block' }}>Crear otra empresa</b>
            {blocked ? <span style={{ fontSize: 13, color: ds.textMuted }}>{blocked}</span> : null}
          </span>
        </button>
        {error ? (
          <p role="alert" style={{ margin: '12px 0 0', fontSize: 13, color: ds.dangerText }}>
            {error}
          </p>
        ) : null}
        <p style={{ margin: '14px 0 0', textAlign: 'center' }}>
          <button type="button" style={fullLink} onClick={logout}>
            Cerrar sesión
          </button>
        </p>
      </div>
    </FullScreen>
  );
}
