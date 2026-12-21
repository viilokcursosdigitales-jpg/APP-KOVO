import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch, clearApiGetCache } from '../auth/api';
import { useAuth } from '../auth/AuthContext';
import { ds } from '../design-system/ds';
import { PageHeader } from '../design-system/PageHeader';
import { StatusBadge } from '../design-system/StatusBadge';
import { sendJson } from '../fisico/data';

type Crm = { workspaceId: string; hasKey: boolean; enabled: boolean; standalone?: boolean; error?: string };

const card: React.CSSProperties = { background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 14, padding: 20, marginBottom: 16 };
const label: React.CSSProperties = { display: 'block', fontSize: 12, fontWeight: 600, color: ds.textPrimary, marginBottom: 4 };
const hint: React.CSSProperties = { fontSize: 11, color: ds.textMuted, marginTop: 4 };
const input: React.CSSProperties = { width: '100%', padding: '9px 12px', borderRadius: 8, border: `1px solid ${ds.borderCard}`, fontSize: 13, fontFamily: ds.font, boxSizing: 'border-box' };
const btn = (primary: boolean): React.CSSProperties => ({
  padding: '9px 16px',
  borderRadius: 8,
  border: primary ? 'none' : `1px solid ${ds.borderCard}`,
  background: primary ? ds.brand : ds.bgCard,
  color: primary ? ds.textOnBrand : ds.textPrimary,
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
  fontFamily: ds.font,
});

export default function ConexionPancakeCrmPage() {
  const { canManageOrg } = useAuth();
  const [crm, setCrm] = useState<Crm | null>(null);
  const [workspace, setWorkspace] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const apply = (c: Crm) => {
    setCrm(c);
    setWorkspace(c.workspaceId);
  };

  const load = useCallback(async () => {
    clearApiGetCache('/api/pancake');
    const r = await apiFetch('/api/pancake/crm');
    const j = (await r.json()) as Crm & { error?: string };
    if (!r.ok) throw new Error(j.error || 'No se pudo leer la conexión.');
    apply(j);
  }, []);

  useEffect(() => {
    if (canManageOrg) load().catch((e) => setMsg({ ok: false, text: (e as Error).message }));
  }, [load, canManageOrg]);

  async function send(what: string, body: Record<string, unknown>, ok: string) {
    setBusy(what);
    setMsg(null);
    try {
      const c = await sendJson<Crm>('/api/pancake/crm', 'PUT', body);
      clearApiGetCache('/api/pancake');
      apply(c);
      setApiKey('');
      setMsg({ ok: true, text: ok });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    void send('save', { workspace_id: workspace.trim(), ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}) }, 'CRM conectado.');
  };

  const connected = Boolean(crm?.hasKey);

  return (
    <>
      <PageHeader title="Conexión CRM de Pancake" subtitle="Sincroniza los estados de tus prospectos del CRM con tu embudo de WhatsApp." />

      {crm && connected ? (
        <div style={card}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
            <StatusBadge variant={crm.error ? 'error' : 'success'}>{crm.error ? 'Con error' : 'Conectado'}</StatusBadge>
            <span style={{ fontSize: 13, color: ds.textSecondary }}>
              Espacio de trabajo <b>{crm.workspaceId}</b> · {crm.standalone ? 'Sin Pancake: lo usa Automatización de procesos' : crm.enabled ? 'Sincronizando' : 'Falta elegir los estados'}
            </span>
          </div>
          {crm.error ? <div style={{ marginBottom: 8, fontSize: 12, color: ds.dangerText }}>{crm.error}</div> : null}
          <div style={{ fontSize: 12, color: ds.textMuted, marginBottom: 12 }}>
            {crm.standalone
              ? 'Las reservas de tu agenda ya pueden pasar al CRM. Cuando conectes Pancake, esta conexión pasa sola al embudo de WhatsApp.'
              : 'Qué Estado del Lead es cada etapa se elige en el embudo, en «Configurar etapas».'}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Link to={crm.standalone ? '/automatizacion/crm-pancake' : '/ciclo-venta?canal=whatsapp&config=autotag'} style={{ ...btn(true), textDecoration: 'none' }}>
              {crm.standalone ? 'Ir a Automatización de procesos' : 'Ir al embudo'}
            </Link>
            <button
              type="button"
              style={{ ...btn(false), color: ds.dangerText }}
              disabled={!!busy}
              onClick={() => {
                if (window.confirm('¿Desconectar el CRM? KOVO borra la API key y deja de sincronizar.')) void send('del', { remove_key: true }, 'CRM desconectado.');
              }}
            >
              Desconectar
            </button>
          </div>
        </div>
      ) : null}

      {msg ? (
        <div style={{ ...card, padding: '12px 16px', background: msg.ok ? ds.successBg : ds.dangerBg, color: msg.ok ? ds.successText : ds.dangerText, fontSize: 13 }}>{msg.text}</div>
      ) : null}

      {canManageOrg ? (
        <form style={card} onSubmit={save} autoComplete="off">
          <div style={{ fontSize: 14, fontWeight: 600, color: ds.textPrimary, marginBottom: 14 }}>{connected ? 'Actualizar credenciales' : 'Conectar CRM'}</div>
          <div style={{ marginBottom: 14 }}>
            <label style={label} htmlFor="crm_workspace">
              Espacio de trabajo
            </label>
            <input id="crm_workspace" style={input} autoComplete="off" value={workspace} onChange={(e) => setWorkspace(e.target.value)} placeholder="Pega la dirección de tu CRM" required />
            <div style={hint}>Abre tu CRM y copia la dirección completa del navegador (o solo el número que va después de /workspace/).</div>
          </div>
          <div style={{ marginBottom: 16 }}>
            <label style={label} htmlFor="crm_key">
              API key del CRM
            </label>
            <input
              id="crm_key"
              style={input}
              type="password"
              autoComplete="new-password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={connected ? 'Déjala vacía para conservar la guardada' : 'Pega la clave'}
              required={!connected}
            />
            <div style={hint}>Pancake CRM → Configuración → Herramientas → Webhook - API.</div>
          </div>
          <button type="submit" style={btn(true)} disabled={!!busy}>
            {busy === 'save' ? 'Probando y guardando…' : 'Probar y guardar'}
          </button>
          <div style={hint}>La clave se guarda cifrada. Funciona aunque aún no hayas conectado Pancake.</div>
        </form>
      ) : (
        <div style={{ ...card, fontSize: 13, color: ds.textMuted }}>Solo el dueño o un administrador puede cambiar la conexión.</div>
      )}
    </>
  );
}
