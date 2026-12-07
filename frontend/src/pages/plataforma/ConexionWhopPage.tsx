import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiFetch, clearApiGetCache } from '../../auth/api';
import { useAuth } from '../../auth/AuthContext';
import { PageHeader } from '../../design-system/PageHeader';
import { ds } from '../../design-system/ds';
import { buttonSt, card, inputSt } from '../../fisico/format';
import { LinkButton, Notice, Pill } from '../../fisico/ui';
import { getOrgLocale } from '../../utils/orgCurrency';
import { whopTarget } from '../../whop/whopShared';

type Connection = {
  connected: boolean;
  status?: string;
  account_title?: string | null;
  last_error?: string | null;
  last_sync_at?: string | null;
  created_at?: string | null;
};

const fmtDateTime = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleString(getOrgLocale(), { dateStyle: 'medium', timeStyle: 'short' }) : '—';

/** Conexión de Whop (se abre desde Integraciones): pegar la clave de API, ver el estado y desconectar. */
export default function ConexionWhopPage() {
  const { roleTier, organization } = useAuth();
  const target = whopTarget(organization?.business_model);
  const canManage = roleTier === 'owner' || roleTier === 'admin';
  const [conn, setConn] = useState<Connection | null>(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [replacing, setReplacing] = useState(false);

  const load = useCallback(async () => {
    clearApiGetCache('/api/whop-data');
    try {
      const r = await apiFetch(`/api/whop-data/connection?_=${Date.now()}`);
      setConn((await r.json().catch(() => ({ connected: false }))) as Connection);
    } catch {
      setConn({ connected: false });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const k = key.trim();
    // Whop solo enseña la clave completa al crearla; en el detalle sale abreviada (apik_xxxx....xxxx).
    if (k.includes('...') || k.includes('…')) {
      setError('Esa es la clave abreviada que Whop enseña en el detalle. Pega la clave completa: Whop solo la muestra al crearla.');
      return;
    }
    if (k.length < 20) {
      setError('La clave parece incompleta. Pega la clave de API completa de Whop (empieza por apik_).');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await apiFetch('/api/whop-data/connection', { method: 'POST', body: JSON.stringify({ api_key: key.trim() }) });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(j.error || 'No se pudo conectar Whop');
      setKey('');
      setReplacing(false);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (!window.confirm(`¿Desconectar Whop? ${target.label} se quedará en cero hasta que lo vuelvas a conectar.`)) return;
    await apiFetch('/api/whop-data/connection', { method: 'DELETE' });
    await load();
  };

  const connected = Boolean(conn?.connected);
  const needsKey = !connected || conn?.status === 'reauth' || replacing;

  return (
    <div>
      <PageHeader
        title="Conexión con Whop"
        subtitle={`Tus ${target.what} de Whop llegan solos a ${target.label}. Solo lectura: KOVO no cambia nada en Whop.`}
        right={<LinkButton to="/integraciones">← Integraciones</LinkButton>}
      />

      {conn == null ? (
        <p style={{ fontSize: 13, color: ds.textMuted }}>Cargando…</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 680 }}>
          {connected ? (
            <div style={{ ...card, display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
              <img src="/integraciones/whop.webp" alt="" width={44} height={44} style={{ borderRadius: 10 }} />
              <div style={{ flex: 1, minWidth: 200 }}>
                <div style={{ fontSize: 15, fontWeight: 700, color: ds.textPrimary }}>{conn.account_title || 'Tu cuenta de Whop'}</div>
                <div style={{ fontSize: 12, color: ds.textMuted, marginTop: 2 }}>
                  {[
                    conn.created_at ? `Conectado el ${fmtDateTime(conn.created_at)}` : 'Conectado',
                    conn.last_sync_at ? `última lectura ${fmtDateTime(conn.last_sync_at)}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </div>
              <Pill tone={conn.status === 'connected' ? 'good' : 'bad'}>
                {conn.status === 'connected' ? 'Conectado' : conn.status === 'reauth' ? 'Volver a conectar' : 'Con error'}
              </Pill>
              <div style={{ display: 'flex', gap: 8, width: '100%', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                <LinkButton to={target.to} primary>
                  {target.cta} →
                </LinkButton>
                {canManage && !replacing ? (
                  <button type="button" style={buttonSt(false)} onClick={() => setReplacing(true)}>
                    Cambiar clave
                  </button>
                ) : null}
                {canManage ? (
                  <button type="button" style={{ ...buttonSt(false), color: ds.dangerText }} onClick={() => void disconnect()}>
                    Desconectar
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          {connected && conn.status !== 'connected' && conn.last_error ? <Notice tone="bad">{conn.last_error}</Notice> : null}

          {needsKey ? (
            <div style={card}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
                {!connected ? <img src="/integraciones/whop.webp" alt="" width={40} height={40} style={{ borderRadius: 9 }} /> : null}
                <div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: ds.textPrimary }}>
                    {connected ? 'Pega la clave nueva' : 'Conecta tu cuenta de Whop'}
                  </div>
                  <div style={{ fontSize: 13, color: ds.textSecondary }}>
                    KOVO lee tus {target.what} en automático. Solo lectura: no cambia nada en Whop.
                  </div>
                </div>
              </div>
              <ol style={{ margin: '4px 0 14px', paddingLeft: 20, fontSize: 13, color: ds.textSecondary, lineHeight: 1.7 }}>
                <li>
                  En Whop, entra en tu empresa y abre <strong>Desarrollador</strong> (o Configuración) › <strong>Claves de API</strong>.
                </li>
                <li>
                  Crea una clave nueva y dale permisos de lectura de <strong>miembros</strong> y de <strong>pagos</strong> (y de
                  correos de miembros, si quieres ver el correo de cada cliente).
                </li>
                <li>Copia la clave y pégala aquí.</li>
              </ol>
              {canManage ? (
                <form onSubmit={submit} style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <input
                    style={{ ...inputSt, flex: '1 1 320px' }}
                    type="password"
                    autoComplete="off"
                    placeholder="Clave de API de Whop"
                    aria-label="Clave de API de Whop"
                    value={key}
                    onChange={(e) => setKey(e.target.value)}
                    disabled={busy}
                  />
                  <button type="submit" style={buttonSt(true)} disabled={busy || !key.trim()}>
                    {busy ? 'Comprobando…' : 'Conectar Whop'}
                  </button>
                  {replacing ? (
                    <button type="button" style={buttonSt(false)} onClick={() => setReplacing(false)} disabled={busy}>
                      Cancelar
                    </button>
                  ) : null}
                </form>
              ) : (
                <Notice tone="info">Pídele al propietario o a un administrador de la empresa que conecte Whop.</Notice>
              )}
              {error ? <p style={{ margin: '10px 0 0', fontSize: 13, color: ds.dangerText }}>{error}</p> : null}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
