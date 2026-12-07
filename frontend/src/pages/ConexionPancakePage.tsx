import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch, clearApiGetCache } from '../auth/api';
import { useAuth } from '../auth/AuthContext';
import { ds } from '../design-system/ds';
import { PageHeader } from '../design-system/PageHeader';
import { StatusBadge } from '../design-system/StatusBadge';
import { PancakeChannelsCard, type PancakeChannel } from '../components/PancakeChannelsCard';

type Connection = {
  connected: boolean;
  page_id?: string;
  pos_shop_id?: string | null;
  pos_connected?: boolean;
  default_country_code?: string;
  status?: string;
  last_error?: string | null;
  last_sync_at?: string | null;
  counts?: { conversations: number; orders: number } | null;
  channels?: PancakeChannel[];
};

const card: React.CSSProperties = {
  background: ds.bgCard,
  border: `1px solid ${ds.borderCard}`,
  borderRadius: 14,
  padding: 20,
  marginBottom: 16,
};
const label: React.CSSProperties = { display: 'block', fontSize: 12, fontWeight: 600, color: ds.textPrimary, marginBottom: 4 };
const hint: React.CSSProperties = { fontSize: 11, color: ds.textMuted, marginTop: 4 };
const input: React.CSSProperties = {
  width: '100%',
  padding: '9px 12px',
  borderRadius: 8,
  border: `1px solid ${ds.borderCard}`,
  fontSize: 13,
  fontFamily: ds.font,
  boxSizing: 'border-box',
};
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

function fmtDate(iso?: string | null) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
}

export default function ConexionPancakePage() {
  const { canManageOrg } = useAuth();
  const [conn, setConn] = useState<Connection | null>(null);
  const [pageId, setPageId] = useState('');
  const [pageToken, setPageToken] = useState('');
  const [posKey, setPosKey] = useState('');
  const [posShopId, setPosShopId] = useState('');
  const [cc, setCc] = useState('57');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    clearApiGetCache('/api/pancake');
    const r = await apiFetch('/api/pancake/connection');
    const j = (await r.json()) as Connection;
    setConn(j);
    if (j.connected) {
      setPageId(j.page_id || '');
      setPosShopId(j.pos_shop_id || '');
      setCc(j.default_country_code || '57');
    }
  }, []);

  useEffect(() => {
    load().catch(() => setMsg({ ok: false, text: 'No se pudo leer la conexión.' }));
  }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!/^[a-z]+_\w+$/i.test(pageId.trim()) && !/^\d+$/.test(pageId.trim())) {
      setMsg({ ok: false, text: 'El ID de la página tiene que ser como waba_860970537089233 (no un correo).' });
      return;
    }
    setBusy('save');
    setMsg(null);
    try {
      const r = await apiFetch('/api/pancake/connection', {
        method: 'POST',
        body: JSON.stringify({
          page_id: pageId.trim(),
          page_access_token: pageToken.trim(),
          pos_api_key: posKey.trim(),
          pos_shop_id: posShopId.trim(),
          default_country_code: cc.trim(),
        }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Error');
      setPageToken('');
      setPosKey('');
      const shop = j.test?.pos_shop_name ? ` Tienda POS: ${j.test.pos_shop_name}.` : '';
      setMsg({ ok: true, text: `${j.message}${shop}` });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(null);
    }
  }

  async function sync(full: boolean) {
    setBusy(full ? 'full' : 'sync');
    setMsg(null);
    try {
      const r = await apiFetch(`/api/pancake/sync${full ? '?full=1' : ''}`, { method: 'POST' });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Error');
      setMsg({ ok: true, text: `Sincronizado: ${j.conversations} conversaciones y ${j.orders} pedidos actualizados.` });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(null);
    }
  }

  async function disconnect() {
    if (!window.confirm('¿Desconectar Pancake? Los datos ya sincronizados se conservan.')) return;
    setBusy('del');
    try {
      await apiFetch('/api/pancake/connection', { method: 'DELETE' });
      setPageToken('');
      setPosKey('');
      await load();
      setMsg({ ok: true, text: 'Pancake desconectado.' });
    } finally {
      setBusy(null);
    }
  }

  const connected = Boolean(conn?.connected);

  return (
    <>
      <PageHeader
        title="Conexión Pancake"
        subtitle="Conecta el chat de tus redes sociales (WhatsApp, Facebook, Instagram, TikTok) y Pancake POS para ver el embudo completo: anuncio → conversación → pedido → entrega."
      />

      {conn && connected ? (
        <div style={card}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
            <StatusBadge variant={conn.status === 'error' ? 'error' : 'success'}>
              {conn.status === 'error' ? 'Con error' : 'Conectado'}
            </StatusBadge>
            <span style={{ fontSize: 13, color: ds.textSecondary }}>
              Página <b>{conn.page_id}</b>
              {conn.pos_connected ? (
                <>
                  {' '}· Tienda POS <b>{conn.pos_shop_id}</b>
                </>
              ) : (
                ' · POS sin conectar'
              )}
            </span>
          </div>
          <div style={{ fontSize: 12, color: ds.textMuted }}>
            Última sincronización: {fmtDate(conn.last_sync_at)} · {conn.counts?.conversations ?? 0} conversaciones ·{' '}
            {conn.counts?.orders ?? 0} pedidos guardados. Se sincroniza solo cada 30 minutos.
          </div>
          {conn.last_error ? (
            <div style={{ marginTop: 8, fontSize: 12, color: ds.dangerText }}>Último error: {conn.last_error}</div>
          ) : null}
          <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
            <Link to="/embudo-whatsapp" style={{ ...btn(true), textDecoration: 'none' }}>
              Ver embudo
            </Link>
            {canManageOrg ? (
              <>
                <button type="button" style={btn(false)} disabled={!!busy} onClick={() => sync(false)}>
                  {busy === 'sync' ? 'Sincronizando…' : 'Sincronizar ahora'}
                </button>
                <button type="button" style={btn(false)} disabled={!!busy} onClick={() => sync(true)}>
                  {busy === 'full' ? 'Recargando…' : 'Recargar histórico'}
                </button>
                <button type="button" style={{ ...btn(false), color: ds.dangerText }} disabled={!!busy} onClick={disconnect}>
                  Desconectar
                </button>
              </>
            ) : null}
          </div>
        </div>
      ) : null}

      {conn && connected && conn.channels?.length ? (
        <PancakeChannelsCard
          channels={conn.channels}
          canManage={canManageOrg}
          onChanged={async (m) => {
            setMsg(m);
            await load();
          }}
        />
      ) : null}

      {msg ? (
        <div
          style={{
            ...card,
            padding: '12px 16px',
            background: msg.ok ? ds.successBg : ds.dangerBg,
            color: msg.ok ? ds.successText : ds.dangerText,
            fontSize: 13,
          }}
        >
          {msg.text}
        </div>
      ) : null}

      {canManageOrg ? (
        <form style={card} onSubmit={save} autoComplete="off">
          <div style={{ fontSize: 14, fontWeight: 600, color: ds.textPrimary, marginBottom: 14 }}>
            {connected ? 'Actualizar credenciales' : 'Conectar Pancake'}
          </div>

          <div style={{ marginBottom: 14 }}>
            <span style={label}>ID de la página (chat)</span>
            <input
              style={input}
              name="pancake_page_id"
              autoComplete="off"
              value={pageId}
              onChange={(e) => setPageId(e.target.value)}
              placeholder="waba_860970537089233"
              required
            />
            <div style={hint}>Abre Botcake y elige tu página: es el <b>Page ID</b> que aparece debajo del nombre (waba_…). No es tu número de WhatsApp.</div>
          </div>

          <div style={{ marginBottom: 14 }}>
            <span style={label}>Token de la página</span>
            <input
              style={input}
              type="password"
              name="pancake_page_token"
              autoComplete="new-password"
              value={pageToken}
              onChange={(e) => setPageToken(e.target.value)}
              placeholder={connected ? 'Déjalo vacío para conservar el guardado' : 'Pega el token'}
              required={!connected}
            />
            <div style={hint}>Pancake → Configuración → Herramientas → «Public API access token» → Crear token → Copiar.</div>
          </div>

          <div style={{ marginBottom: 14 }}>
            <span style={label}>Clave de API de Pancake POS (opcional, para pedidos y entregas)</span>
            <input
              style={input}
              type="password"
              name="pancake_pos_api_key"
              autoComplete="new-password"
              value={posKey}
              onChange={(e) => setPosKey(e.target.value)}
              placeholder={conn?.pos_connected ? 'Déjalo vacío para conservar la guardada' : 'Pega la clave de POS'}
            />
            <div style={hint}>Pancake POS → Ajustes → Avanzado → Integraciones de terceros → Webhook/API → Detalle.</div>
          </div>

          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
            <div style={{ flex: '1 1 200px' }}>
              <span style={label}>ID de tienda POS (opcional)</span>
              <input style={input} value={posShopId} onChange={(e) => setPosShopId(e.target.value)} placeholder="Se detecta solo" />
            </div>
            <div style={{ flex: '0 0 140px' }}>
              <span style={label}>Prefijo de país</span>
              <input style={input} value={cc} onChange={(e) => setCc(e.target.value)} placeholder="57" />
            </div>
          </div>

          <button type="submit" style={btn(true)} disabled={!!busy}>
            {busy === 'save' ? 'Probando y guardando…' : 'Probar y guardar'}
          </button>
          <div style={hint}>Las claves se guardan cifradas. Kovo solo lee datos: no envía mensajes ni cambia pedidos.</div>
        </form>
      ) : (
        <div style={{ ...card, fontSize: 13, color: ds.textMuted }}>Solo el dueño o un administrador puede cambiar la conexión.</div>
      )}
    </>
  );
}
