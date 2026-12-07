import { useState } from 'react';
import { apiFetch } from '../auth/api';
import { ds } from '../design-system/ds';

export type PancakeChannel = {
  page_id: string;
  platform: 'whatsapp' | 'facebook' | 'instagram' | 'tiktok' | 'other';
  platform_label: string;
  name: string | null;
  main: boolean;
  status: string;
  last_error: string | null;
  last_sync_at: string | null;
  conversations: number;
};

const PLATFORM_COLORS: Record<PancakeChannel['platform'], string> = {
  whatsapp: '#25d366',
  facebook: '#1877f2',
  instagram: '#e1306c',
  tiktok: '#111111',
  other: '#6b7280',
};

const input: React.CSSProperties = {
  width: '100%',
  padding: '9px 12px',
  borderRadius: 8,
  border: `1px solid ${ds.borderCard}`,
  fontSize: 13,
  fontFamily: ds.font,
  boxSizing: 'border-box',
};

function PlatformDot({ platform }: { platform: PancakeChannel['platform'] }) {
  return (
    <span
      aria-hidden
      style={{ width: 10, height: 10, borderRadius: 999, background: PLATFORM_COLORS[platform], flex: '0 0 auto' }}
    />
  );
}

/** Redes sociales de la empresa en Pancake: la principal + Facebook, Instagram, TikTok u otro WhatsApp. */
export function PancakeChannelsCard({
  channels,
  canManage,
  onChanged,
}: {
  channels: PancakeChannel[];
  canManage: boolean;
  onChanged: (message: { ok: boolean; text: string }) => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [pageId, setPageId] = useState('');
  const [token, setToken] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy('add');
    setError(null);
    try {
      const r = await apiFetch('/api/pancake/channels', {
        method: 'POST',
        body: JSON.stringify({ page_id: pageId.trim(), page_access_token: token.trim(), name: name.trim() }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'No se pudo conectar esa red social');
      setPageId('');
      setToken('');
      setName('');
      setOpen(false);
      await onChanged({ ok: true, text: j.message });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function remove(ch: PancakeChannel) {
    if (!window.confirm(`¿Quitar ${ch.platform_label} (${ch.page_id})? Las conversaciones ya guardadas se conservan.`)) return;
    setBusy(ch.page_id);
    try {
      const r = await apiFetch(`/api/pancake/channels/${encodeURIComponent(ch.page_id)}`, { method: 'DELETE' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'No se pudo quitar');
      await onChanged({ ok: true, text: `${ch.platform_label} quitado.` });
    } catch (err) {
      await onChanged({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div
      style={{ background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 14, padding: 20, marginBottom: 16 }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 600, color: ds.textPrimary }}>Redes sociales</div>
          <div style={{ fontSize: 12, color: ds.textMuted, marginTop: 2 }}>
            Tu plan incluye las redes de tu cuenta de Pancake: WhatsApp, Facebook, Instagram y TikTok.
          </div>
        </div>
        {canManage && !open ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            style={{
              padding: '8px 14px',
              borderRadius: 8,
              border: 'none',
              background: ds.brand,
              color: ds.textOnBrand,
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
              fontFamily: ds.font,
            }}
          >
            + Agregar red social
          </button>
        ) : null}
      </div>

      <div style={{ marginTop: 14, border: `1px solid ${ds.borderCard}`, borderRadius: 10, overflow: 'hidden' }}>
        {channels.map((ch, i) => (
          <div
            key={ch.page_id}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '10px 14px',
              borderTop: i ? `1px solid ${ds.borderCard}` : 'none',
              fontSize: 13,
              flexWrap: 'wrap',
            }}
          >
            <PlatformDot platform={ch.platform} />
            <b style={{ color: ds.textPrimary, minWidth: 80 }}>{ch.platform_label}</b>
            <span style={{ color: ds.textSecondary, flex: '1 1 160px', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {ch.name ? `${ch.name} · ` : ''}
              {ch.page_id}
              {ch.main ? ' · principal' : ''}
            </span>
            <span style={{ color: ds.textMuted, fontSize: 12 }}>{ch.conversations} conversaciones</span>
            {ch.status === 'error' ? (
              <span style={{ color: ds.dangerText, fontSize: 12 }} title={ch.last_error || ''}>
                Con error
              </span>
            ) : null}
            {canManage && !ch.main ? (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => remove(ch)}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: ds.dangerText,
                  fontSize: 12,
                  cursor: 'pointer',
                  fontFamily: ds.font,
                }}
              >
                {busy === ch.page_id ? 'Quitando…' : 'Quitar'}
              </button>
            ) : null}
          </div>
        ))}
      </div>

      {open ? (
        <form onSubmit={add} autoComplete="off" style={{ marginTop: 16, display: 'grid', gap: 12 }}>
          <div style={{ fontSize: 12, color: ds.textSecondary, lineHeight: 1.5 }}>
            Abre Botcake y elige la página de la red social (Facebook, Instagram o TikTok): el ID es el <b>Page ID</b> que aparece
            debajo del nombre. El token está en Pancake → Configuración → Herramientas → «Public API access token».
          </div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <label style={{ flex: '1 1 220px', fontSize: 12, fontWeight: 600, color: ds.textPrimary }}>
              ID de la página
              <input
                style={{ ...input, marginTop: 4 }}
                name="pancake_channel_page_id"
                value={pageId}
                onChange={(e) => setPageId(e.target.value)}
                placeholder="1234567890 · igo_123… · tt_123…"
                required
              />
            </label>
            <label style={{ flex: '1 1 180px', fontSize: 12, fontWeight: 600, color: ds.textPrimary }}>
              Nombre (opcional)
              <input
                style={{ ...input, marginTop: 4 }}
                name="pancake_channel_name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ej. Instagram de la tienda"
              />
            </label>
          </div>
          <label style={{ fontSize: 12, fontWeight: 600, color: ds.textPrimary }}>
            Token de esa página
            <input
              style={{ ...input, marginTop: 4 }}
              type="password"
              name="pancake_channel_token"
              autoComplete="new-password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Pega el token"
              required
            />
          </label>
          {error ? <div style={{ fontSize: 12, color: ds.dangerText }}>{error}</div> : null}
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="submit"
              disabled={busy !== null}
              style={{
                padding: '9px 16px',
                borderRadius: 8,
                border: 'none',
                background: ds.brand,
                color: ds.textOnBrand,
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                fontFamily: ds.font,
              }}
            >
              {busy === 'add' ? 'Probando y guardando…' : 'Probar y conectar'}
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setError(null);
              }}
              style={{
                padding: '9px 16px',
                borderRadius: 8,
                border: `1px solid ${ds.borderCard}`,
                background: ds.bgCard,
                color: ds.textPrimary,
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                fontFamily: ds.font,
              }}
            >
              Cancelar
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
