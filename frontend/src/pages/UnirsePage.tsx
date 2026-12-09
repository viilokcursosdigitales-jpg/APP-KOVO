import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { apiFetch, clearApiGetCache, TOKEN_KEY } from '../auth/api';
import { firstAllowedPath } from '../appModules';
import { ds } from '../design-system/ds';
import { PageHeader } from '../design-system/PageHeader';

/** Unirse a una empresa con un código de conexión (enlace /unirse/:codigo, QR o pegado a mano). */

type Info = {
  organization_id: number;
  organization_name: string;
  role_label: string;
  expires_at: string;
  already_member: boolean;
};

async function enterOrganization(orgId: number): Promise<string | null> {
  const r = await apiFetch('/api/auth/switch-organization', {
    method: 'POST',
    body: JSON.stringify({ organizationId: orgId }),
  });
  const j = (await r.json().catch(() => ({}))) as { token?: string; module_access?: string[] | null; error?: string };
  if (!r.ok || !j.token) return j.error || 'No se pudo abrir la empresa';
  localStorage.setItem(TOKEN_KEY, j.token);
  clearApiGetCache();
  const target = firstAllowedPath(j.module_access ?? null);
  window.location.assign(target === '/dashboard' ? '/inicio' : target);
  return null;
}

export default function UnirsePage() {
  const params = useParams<{ codigo?: string }>();
  const [code, setCode] = useState(params.codigo ? decodeURIComponent(params.codigo) : '');
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function check(value: string) {
    setError('');
    setInfo(null);
    const c = value.trim();
    if (!c) {
      setError('Pega el código de conexión que te enviaron.');
      return;
    }
    setBusy(true);
    try {
      clearApiGetCache();
      const r = await apiFetch(`/api/join-codes/info?code=${encodeURIComponent(c)}&_=${Date.now()}`);
      const j = (await r.json().catch(() => ({}))) as Info & { error?: string };
      if (!r.ok) {
        setError(j.error || 'No se pudo leer el código');
        return;
      }
      setInfo(j);
    } catch {
      setError('Error de red. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (params.codigo) void check(decodeURIComponent(params.codigo));
    // Solo al abrir el enlace.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function join() {
    if (!info) return;
    setBusy(true);
    setError('');
    try {
      if (!info.already_member) {
        const r = await apiFetch('/api/join-codes/redeem', { method: 'POST', body: JSON.stringify({ code: code.trim() }) });
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        if (!r.ok) {
          setError(j.error || 'No se pudo usar el código');
          return;
        }
      }
      const err = await enterOrganization(info.organization_id);
      if (err) setError(err);
    } catch {
      setError('Error de red. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  const btn = {
    height: 42,
    padding: '0 20px',
    borderRadius: 8,
    border: 'none',
    background: ds.brand,
    color: '#fff',
    fontWeight: 700,
    fontSize: 14,
    cursor: busy ? 'wait' : 'pointer',
  } as const;

  return (
    <div style={{ maxWidth: 560 }}>
      <PageHeader title="Unirme con código" subtitle="Entra a la empresa de otra persona con el código de conexión que te envió." />
      <div style={{ background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 14, padding: 22 }}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void check(code);
          }}
        >
          <label htmlFor="unirse-codigo" style={{ display: 'block', fontSize: 12, fontWeight: 600, color: ds.textSecondary, marginBottom: 6 }}>
            Código de conexión
          </label>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              id="unirse-codigo"
              value={code}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => {
                setCode(e.target.value);
                setInfo(null);
              }}
              placeholder="Pega aquí el código"
              style={{
                flex: '1 1 260px',
                minWidth: 0,
                height: 42,
                padding: '0 12px',
                borderRadius: 8,
                border: `1px solid ${ds.borderCard}`,
                background: ds.bgSubtle,
                fontFamily: 'ui-monospace, Consolas, monospace',
                fontSize: 14,
                color: ds.textPrimary,
              }}
            />
            <button type="submit" disabled={busy} style={{ ...btn, background: ds.bgSubtle, color: ds.textPrimary, border: `1px solid ${ds.borderCard}` }}>
              Ver código
            </button>
          </div>
        </form>

        {info ? (
          <div style={{ marginTop: 18, padding: 16, borderRadius: 10, background: ds.brandBg }}>
            <p style={{ margin: 0, fontSize: 15, color: ds.textPrimary, lineHeight: 1.5 }}>
              {info.already_member ? 'Ya formas parte de ' : 'Vas a entrar a '}
              <b>{info.organization_name}</b>
              {info.already_member ? '.' : (
                <>
                  {' '}como <b>{info.role_label}</b>.
                </>
              )}
            </p>
            <button type="button" disabled={busy} onClick={() => void join()} style={{ ...btn, marginTop: 14 }}>
              {busy ? 'Entrando…' : info.already_member ? 'Ir a la empresa' : 'Unirme a la empresa'}
            </button>
          </div>
        ) : null}

        {error ? (
          <p role="alert" style={{ margin: '14px 0 0', padding: '10px 12px', borderRadius: 8, background: ds.dangerBg, color: ds.dangerText, fontSize: 13 }}>
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
