import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch, clearApiGetCache } from '../auth/api';
import { useAuth } from '../auth/AuthContext';
import { ds } from '../design-system/ds';
import { normalizeBusinessModel, type BusinessModelId } from '../businessModels';
import { IconPlus, IconRefresh } from '../design-system/icons';

/**
 * Tablero de integraciones (estilo Pancake): lista las conexiones activas y un botón «Conectar»
 * que abre una ventana para elegir Shopify, Meta Ads, Pancake o Dropi. Solo es diseño: cada conexión
 * se sigue creando y gestionando en su pantalla de siempre.
 */

type ProviderId = 'claude' | 'claudeapi' | 'kie' | 'shopify' | 'meta' | 'pancake' | 'crm' | 'dropi' | 'whop' | 'dominio' | 'drive';

type Provider = {
  id: ProviderId;
  name: string;
  /** Vacío = visible para todos (como el menú «Reporte Dropi»). */
  moduleId: string;
  path: string;
  description: string;
  bullets: string[];
  /** Solo para estos modelos de negocio (vacío = todos). */
  models?: BusinessModelId[];
  /** Solo para el dueño de la herramienta (mismo correo que «KOVO admin»). */
  founderOnly?: boolean;
};

const FOUNDER_EMAIL = 'cavimo25@gmail.com';

const PROVIDERS: Provider[] = [
  {
    id: 'claude',
    name: 'Claude',
    moduleId: '',
    path: '/conexion-claude',
    description: 'Tu cuenta de Claude, conectada a esta empresa para trabajar el Motor creativo.',
    bullets: ['Avatares y ángulos', 'Guiones y textos de anuncios', 'Qué repetir y qué cambiar'],
    models: ['servicio'],
  },
  {
    id: 'claudeapi',
    name: 'Claude API',
    moduleId: '',
    path: '/conexion-claude-api',
    description: 'La llave de la API de Anthropic de esta empresa, con un tope de gasto mensual. El gasto queda en la cuenta del cliente.',
    bullets: ['Llave cifrada, una por cliente', 'Tope de gasto del mes', 'Base para investigar con un clic'],
    models: ['servicio'],
  },
  {
    id: 'kie',
    name: 'KIE.ai',
    moduleId: '',
    path: '/conexion-kie',
    description: 'Imágenes y videos para tus creativos, con la llave de esta empresa y un tope de gasto mensual.',
    bullets: ['Imágenes para tus piezas', 'Videos cortos', 'Tope de gasto del mes'],
    models: ['servicio'],
  },
  {
    id: 'shopify',
    name: 'Shopify',
    moduleId: 'canales',
    path: '/canales?tab=shopify',
    description: 'Tu tienda online: pedidos, productos e inventario.',
    bullets: ['Pedidos y estados', 'Productos y variantes', 'Inventario'],
  },
  {
    id: 'meta',
    name: 'Meta Ads',
    moduleId: 'meta_ads',
    path: '/conexion-meta',
    description: 'Tus cuentas publicitarias de Facebook e Instagram.',
    bullets: ['Gasto e impresiones', 'Campañas y anuncios', 'Resultados por producto'],
  },
  {
    id: 'pancake',
    name: 'Pancake',
    moduleId: 'embudo_whatsapp',
    path: '/conexion-pancake',
    description: 'Chat de WhatsApp y Pancake POS para el ciclo de venta completo.',
    bullets: ['Conversaciones desde anuncios', 'Pedidos y entregas', 'Ciclo de venta WhatsApp'],
  },
  {
    id: 'crm',
    name: 'Pancake CRM',
    moduleId: 'embudo_whatsapp',
    path: '/conexion-pancake-crm',
    description: 'Los estados de tus prospectos, sincronizados con tu embudo de WhatsApp.',
    bullets: ['Estados de prospectos', 'Estado automático', 'Embudo de WhatsApp'],
  },
  {
    id: 'dropi',
    name: 'Dropi',
    moduleId: '',
    path: '/reporte-dropi',
    description: 'Tus pedidos de Dropi en el Reporte Dropi, sin exportar el Excel. Solo lectura.',
    bullets: ['Estados y efectividad', 'Transportadoras y ciudades', 'Ventas por producto'],
  },
  {
    id: 'whop',
    name: 'Whop',
    moduleId: '',
    path: '/conexion-whop',
    description: 'Los pagos de tus clientes en Whop, en automático: suscripciones, ventas de cursos o anticipos de proyectos. Solo lectura.',
    bullets: ['Cobros y su estado', 'Ventas por producto o servicio', 'Pagos fallidos y reembolsos'],
    models: ['servicio', 'plataforma', 'coaching'],
  },
  {
    id: 'dominio',
    name: 'Dominio propio',
    moduleId: '',
    path: '/conexion-dominio',
    description: 'Tu dominio (por ejemplo presentaciones.raizko.com) para compartir tus presentaciones con tu marca.',
    bullets: ['Enlaces con tu dominio', 'Certificado HTTPS automático', 'Configuración guiada en GoDaddy'],
    founderOnly: true,
  },
  {
    id: 'drive',
    name: 'Google Drive',
    moduleId: '',
    path: '/conexion-drive',
    description: 'Tu Drive para guardar videos y archivos pesados, sin el límite de tamaño de Archivos.',
    bullets: ['Carpeta «KOVO» en tu Drive', 'Subida directa, hasta 2 GB', 'KOVO no ve el resto de tu Drive'],
    founderOnly: true,
  },
];

type ConnectionCard = {
  key: string;
  provider: ProviderId;
  title: string;
  subtitle: string;
  ok: boolean;
  statusLabel: string;
};

/* ---------- Logos ---------- */

const PROVIDER_LOGOS: Record<ProviderId, { src: string; alt: string }> = {
  claude: { src: '/integraciones/claude.svg', alt: 'Claude' },
  claudeapi: { src: '/integraciones/claude.svg', alt: 'Claude API' },
  kie: { src: '/integraciones/kie.svg', alt: 'KIE.ai' },
  shopify: { src: '/integraciones/shopify.png', alt: 'Shopify' },
  meta: { src: '/integraciones/meta-ads.jpg', alt: 'Meta Ads' },
  pancake: { src: '/integraciones/pancake.webp', alt: 'Pancake' },
  crm: { src: '/integraciones/pancake-crm.png', alt: 'Pancake CRM' },
  dropi: { src: '/integraciones/dropi.png', alt: 'Dropi' },
  whop: { src: '/integraciones/whop.webp', alt: 'Whop' },
  dominio: { src: '/integraciones/dominio.svg', alt: 'Dominio propio' },
  drive: { src: '/integraciones/drive.svg', alt: 'Google Drive' },
};

function ProviderLogo({ id, size = 40 }: { id: ProviderId; size?: number }) {
  const radius = Math.round(size * 0.22);
  const inner = Math.round(size * (size >= 40 ? 0.72 : 0.82));
  const logo = PROVIDER_LOGOS[id];
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        background: '#FFFFFF',
        border: size >= 40 ? `1px solid ${ds.borderCard}` : 'none',
        boxSizing: 'border-box',
      }}
    >
      <img
        src={logo.src}
        alt={logo.alt}
        width={inner}
        height={inner}
        style={{ width: inner, height: inner, objectFit: 'contain', display: 'block' }}
      />
    </div>
  );
}

/* ---------- Estilos ---------- */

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
};

const primaryBtn: React.CSSProperties = {
  ...softBtn,
  background: ds.brand,
  color: ds.textOnBrand,
};

/* ---------- Ventana «Agregar conexión» ---------- */

function AddConnectionModal({
  providers,
  connectedCount,
  onClose,
  onPick,
}: {
  providers: Provider[];
  connectedCount: Record<ProviderId, number>;
  onClose: () => void;
  onPick: (p: Provider) => void;
}) {
  const [selected, setSelected] = useState<ProviderId>(providers[0]?.id ?? 'shopify');
  const current = providers.find((p) => p.id === selected) ?? providers[0];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Agregar conexión"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100,
        background: 'rgba(15, 23, 42, 0.45)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(880px, 100%)',
          maxHeight: 'min(560px, calc(100vh - 32px))',
          background: ds.bgSubtle,
          borderRadius: 16,
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 24px 60px rgba(15, 23, 42, 0.25)',
          fontFamily: ds.font,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 22px' }}>
          <span style={{ fontSize: 16, fontWeight: 600, color: ds.textPrimary }}>Agregar conexión</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            style={{ border: 'none', background: 'transparent', fontSize: 22, lineHeight: 1, cursor: 'pointer', color: ds.textSecondary }}
          >
            ×
          </button>
        </div>

        <div style={{ display: 'flex', gap: 10, padding: '0 10px 10px', minHeight: 0, flex: 1, flexWrap: 'wrap' }}>
          {/* Lista de plataformas */}
          <div
            style={{
              flex: '0 0 200px',
              maxHeight: 'calc(min(560px, 100vh - 32px) - 66px)',
              overflowY: 'auto',
              background: ds.bgCard,
              borderRadius: 12,
              padding: 8,
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
            }}
          >
            {providers.map((p) => {
              const active = p.id === selected;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelected(p.id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '9px 10px',
                    borderRadius: 8,
                    border: 'none',
                    background: active ? ds.brandBg : 'transparent',
                    color: active ? ds.brand : ds.textPrimary,
                    fontSize: 13,
                    fontWeight: active ? 600 : 500,
                    cursor: 'pointer',
                    textAlign: 'left',
                    fontFamily: ds.font,
                  }}
                >
                  <ProviderLogo id={p.id} size={28} />
                  <span style={{ flex: 1 }}>{p.name}</span>
                  {connectedCount[p.id] ? (
                    <span style={{ width: 8, height: 8, borderRadius: 999, background: ds.successText }} title="Conectado" />
                  ) : null}
                </button>
              );
            })}
          </div>

          {/* Detalle */}
          {current ? (
            <div
              style={{
                flex: '1 1 320px',
                background: ds.bgCard,
                borderRadius: 12,
                padding: 22,
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <ProviderLogo id={current.id} size={52} />
                <div>
                  <div style={{ fontSize: 16, fontWeight: 600, color: ds.textPrimary }}>{current.name}</div>
                  <div style={{ fontSize: 13, color: ds.textSecondary, marginTop: 2 }}>{current.description}</div>
                </div>
              </div>

              <div style={{ fontSize: 12, fontWeight: 600, color: ds.textMuted, textTransform: 'uppercase', letterSpacing: 0.4 }}>
                Qué trae a Kovo
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 8 }}>
                {current.bullets.map((b) => (
                  <div
                    key={b}
                    style={{
                      border: `1px solid ${ds.borderCard}`,
                      borderRadius: 10,
                      padding: '10px 12px',
                      fontSize: 13,
                      color: ds.textPrimary,
                    }}
                  >
                    {b}
                  </div>
                ))}
              </div>

              <div style={{ flex: 1 }} />

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, color: connectedCount[current.id] ? ds.successText : ds.textMuted }}>
                  {connectedCount[current.id] ? 'Ya está conectado. Puedes revisar o cambiar la conexión.' : 'Aún no está conectado.'}
                </span>
                <button type="button" style={primaryBtn} onClick={() => onPick(current)}>
                  {connectedCount[current.id] ? `Gestionar ${current.name}` : `Conectar ${current.name}`} →
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Lee el estado de cada conexión permitida (solo lectura, mismas rutas de siempre). */
async function fetchConnectionCards(allowed: Set<ProviderId>): Promise<ConnectionCard[]> {
  const out: ConnectionCard[] = [];
  const jobs: Promise<void>[] = [];

  if (allowed.has('claude')) {
    jobs.push(
      (async () => {
        clearApiGetCache('/api/claude-conector');
        const r = await apiFetch('/api/claude-conector/conexiones');
        if (!r.ok) return;
        const j = (await r.json()) as { conexiones?: Array<{ id: number; persona: string }> };
        for (const c of j.conexiones || []) {
          out.push({ key: `claude-${c.id}`, provider: 'claude', title: 'Claude', subtitle: c.persona, ok: true, statusLabel: 'Conectado' });
        }
      })().catch(() => undefined),
    );
  }
  if (allowed.has('kie')) {
    jobs.push(
      (async () => {
        clearApiGetCache('/api/kie');
        const r = await apiFetch('/api/kie');
        if (!r.ok) return;
        const j = (await r.json()) as { conectada?: boolean; ultimos4?: string | null };
        if (!j.conectada) return;
        out.push({ key: 'kie', provider: 'kie', title: 'KIE.ai', subtitle: `Llave terminada en ${j.ultimos4 || '····'}`, ok: true, statusLabel: 'Conectada' });
      })().catch(() => undefined),
    );
  }

  if (allowed.has('claudeapi')) {
    jobs.push(
      (async () => {
        clearApiGetCache('/api/ia');
        const r = await apiFetch('/api/ia');
        if (!r.ok) return;
        const j = (await r.json()) as { conectada?: boolean; ultimos4?: string | null; estado?: string };
        if (!j.conectada) return;
        const ok = j.estado === 'ok';
        out.push({ key: 'claudeapi', provider: 'claudeapi', title: 'Claude API', subtitle: `Llave terminada en ${j.ultimos4 || '····'}`, ok, statusLabel: ok ? 'Conectada' : 'Llave rechazada' });
      })().catch(() => undefined),
    );
  }
  if (allowed.has('shopify')) {
    jobs.push(
      (async () => {
        const r = await apiFetch('/api/shopify/connection');
        if (!r.ok) return;
        const j = (await r.json()) as { status?: string; shop_domain?: string | null };
        if (j.status === 'connected' && j.shop_domain) {
          out.push({
            key: `shopify-${j.shop_domain}`,
            provider: 'shopify',
            title: j.shop_domain.replace(/\.myshopify\.com$/i, ''),
            subtitle: j.shop_domain,
            ok: true,
            statusLabel: 'Conectado',
          });
        }
      })().catch(() => undefined),
    );
  }
  if (allowed.has('meta')) {
    jobs.push(
      (async () => {
        const r = await apiFetch(`/api/meta/connections?_=${Date.now()}`);
        if (!r.ok) return;
        const j = (await r.json()) as {
          connections?: Array<{ id: number; status: string; account_name?: string; selected_ad_account_ids?: string[] }>;
        };
        for (const c of j.connections || []) {
          if (c.status !== 'connected') continue;
          const n = c.selected_ad_account_ids?.length || 0;
          out.push({
            key: `meta-${c.id}`,
            provider: 'meta',
            title: c.account_name || 'Cuenta de Meta',
            subtitle: n ? `${n} cuenta${n === 1 ? '' : 's'} publicitaria${n === 1 ? '' : 's'}` : 'Sin cuentas publicitarias elegidas',
            ok: n > 0,
            statusLabel: n > 0 ? 'Conectado' : 'Falta elegir cuentas',
          });
        }
      })().catch(() => undefined),
    );
  }
  if (allowed.has('pancake')) {
    jobs.push(
      (async () => {
        clearApiGetCache('/api/pancake');
        const r = await apiFetch('/api/pancake/connection');
        if (!r.ok) return;
        const j = (await r.json()) as {
          connected?: boolean;
          page_id?: string;
          pos_connected?: boolean;
          pos_shop_id?: string | null;
          status?: string;
        };
        if (!j.connected) return;
        const isError = j.status === 'error';
        out.push({
          key: `pancake-${j.page_id}`,
          provider: 'pancake',
          title: 'WhatsApp · Pancake',
          subtitle: j.pos_connected ? `${j.page_id} · POS ${j.pos_shop_id}` : `${j.page_id} · POS sin conectar`,
          ok: !isError,
          statusLabel: isError ? 'Con error' : 'Conectado',
        });
      })().catch(() => undefined),
    );
  }

  if (allowed.has('crm')) {
    jobs.push(
      (async () => {
        clearApiGetCache('/api/pancake');
        const r = await apiFetch('/api/pancake/crm');
        if (!r.ok) return;
        const j = (await r.json()) as { hasKey?: boolean; enabled?: boolean; workspaceId?: string; error?: string };
        if (!j.hasKey) return;
        out.push({
          key: 'crm',
          provider: 'crm',
          title: 'CRM · Pancake',
          subtitle: `Espacio de trabajo ${j.workspaceId}`,
          ok: !j.error && Boolean(j.enabled),
          statusLabel: j.error ? 'Con error' : j.enabled ? 'Conectado' : 'Falta elegir los estados',
        });
      })().catch(() => undefined),
    );
  }

  if (allowed.has('dropi')) {
    jobs.push(
      (async () => {
        clearApiGetCache('/api/dropi');
        const r = await apiFetch('/api/dropi/connection');
        if (!r.ok) return;
        const j = (await r.json()) as { connected?: boolean; status?: string; counts?: { orders?: number } | null };
        if (!j.connected) return;
        const ok = j.status === 'connected';
        out.push({
          key: 'dropi',
          provider: 'dropi',
          title: 'Dropi',
          subtitle: `${(j.counts?.orders ?? 0).toLocaleString()} pedidos sincronizados`,
          ok,
          statusLabel: ok ? 'Conectado' : j.status === 'reauth' ? 'Volver a conectar' : 'Con error',
        });
      })().catch(() => undefined),
    );
  }

  if (allowed.has('whop')) {
    jobs.push(
      (async () => {
        clearApiGetCache('/api/whop-data');
        const r = await apiFetch('/api/whop-data/connection');
        if (!r.ok) return;
        const j = (await r.json()) as { connected?: boolean; status?: string; account_title?: string | null };
        if (!j.connected) return;
        const ok = j.status === 'connected';
        out.push({
          key: 'whop',
          provider: 'whop',
          title: j.account_title || 'Whop',
          subtitle: 'Pagos de Whop en automático',
          ok,
          statusLabel: ok ? 'Conectado' : j.status === 'reauth' ? 'Volver a conectar' : 'Con error',
        });
      })().catch(() => undefined),
    );
  }

  if (allowed.has('dominio')) {
    jobs.push(
      (async () => {
        clearApiGetCache('/api/dominio-propio');
        const r = await apiFetch('/api/dominio-propio');
        if (!r.ok) return;
        const j = (await r.json()) as { domain?: { domain: string; status: string } | null };
        if (!j.domain) return;
        const ok = j.domain.status === 'active';
        out.push({
          key: `dominio-${j.domain.domain}`,
          provider: 'dominio',
          title: j.domain.domain,
          subtitle: 'Enlaces de Presentaciones',
          ok,
          statusLabel: ok ? 'Funcionando' : 'Falta terminar la conexión',
        });
      })().catch(() => undefined),
    );
  }

  if (allowed.has('drive')) {
    jobs.push(
      (async () => {
        clearApiGetCache('/api/drive');
        const r = await apiFetch('/api/drive/status');
        if (!r.ok) return;
        const j = (await r.json()) as { connected?: boolean; status?: string; email?: string | null };
        if (!j.connected) return;
        const ok = j.status === 'connected';
        out.push({
          key: 'drive',
          provider: 'drive',
          title: 'Google Drive',
          subtitle: j.email || 'Carpeta «KOVO»',
          ok,
          statusLabel: ok ? 'Conectado' : 'Volver a conectar',
        });
      })().catch(() => undefined),
    );
  }

  await Promise.all(jobs);
  const order: ProviderId[] = ['claude', 'claudeapi', 'kie', 'shopify', 'meta', 'pancake', 'crm', 'dropi', 'whop', 'dominio', 'drive'];
  out.sort((a, b) => order.indexOf(a.provider) - order.indexOf(b.provider) || a.title.localeCompare(b.title));
  return out;
}

/* ---------- Página ---------- */

export default function IntegracionesPage() {
  const { canAccessModule, organization, user } = useAuth();
  // El dominio propio es de las presentaciones: solo en la empresa Raizko (id 13)
  const isFounder = String(user?.email || '').trim().toLowerCase() === FOUNDER_EMAIL && Number(organization?.id) === 13;
  const navigate = useNavigate();
  const model = normalizeBusinessModel(organization?.business_model);
  const providers = useMemo(
    () =>
      PROVIDERS.filter(
        (p) =>
          (!p.founderOnly || isFounder) &&
          (!p.moduleId || canAccessModule(p.moduleId)) &&
          (!p.models || p.models.includes(model)),
      ),
    [canAccessModule, model, isFounder],
  );

  const [cards, setCards] = useState<ConnectionCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'all' | ProviderId>('all');
  const [modalOpen, setModalOpen] = useState(false);

  const allowedKey = providers.map((p) => p.id).join(',');

  const load = useCallback(
    () =>
      fetchConnectionCards(new Set(allowedKey.split(',').filter(Boolean) as ProviderId[])).then((list) => {
        setCards(list);
        setLoading(false);
      }),
    [allowedKey],
  );

  useEffect(() => {
    let cancelled = false;
    fetchConnectionCards(new Set(allowedKey.split(',').filter(Boolean) as ProviderId[])).then((list) => {
      if (cancelled) return;
      setCards(list);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [allowedKey]);

  const refresh = () => {
    setLoading(true);
    void load();
  };

  const counts = useMemo(() => {
    const c: Record<ProviderId, number> = { claude: 0, claudeapi: 0, kie: 0, shopify: 0, meta: 0, pancake: 0, crm: 0, dropi: 0, whop: 0, dominio: 0, drive: 0 };
    for (const card of cards) c[card.provider] += 1;
    return c;
  }, [cards]);

  const visible = cards.filter((c) => {
    if (tab !== 'all' && c.provider !== tab) return false;
    const q = query.trim().toLowerCase();
    return !q || `${c.title} ${c.subtitle}`.toLowerCase().includes(q);
  });

  const providerById = (id: ProviderId) => PROVIDERS.find((p) => p.id === id)!;

  const tabs: Array<{ id: 'all' | ProviderId; label: string; count: number }> = [
    { id: 'all', label: 'Todas', count: cards.length },
    ...providers.filter((p) => counts[p.id] > 0).map((p) => ({ id: p.id, label: p.name, count: counts[p.id] })),
  ];

  return (
    <>
      {/* Cabecera */}
      <div style={panel}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar"
            aria-label="Buscar conexiones"
            style={{
              flex: '0 1 340px',
              minWidth: 180,
              padding: '9px 12px',
              borderRadius: 8,
              border: 'none',
              background: ds.bgSubtle,
              fontSize: 13,
              fontFamily: ds.font,
              color: ds.textPrimary,
            }}
          />
          <div style={{ flex: 1 }} />
          <button type="button" onClick={refresh} aria-label="Actualizar" title="Actualizar" style={{ ...softBtn, background: 'transparent', padding: 9 }}>
            <IconRefresh size={16} />
          </button>
          {providers.length ? (
            <button type="button" style={softBtn} onClick={() => setModalOpen(true)}>
              <span
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: 999,
                  background: ds.textPrimary,
                  color: ds.bgCard,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <IconPlus size={12} />
              </span>
              Conectar
            </button>
          ) : null}
        </div>
      </div>

      {/* Pestañas */}
      <div style={{ ...panel, padding: '8px 12px', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '8px 12px',
                borderRadius: 8,
                border: 'none',
                background: active ? ds.brandBg : 'transparent',
                color: active ? ds.brand : ds.textPrimary,
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                fontFamily: ds.font,
              }}
            >
              {t.id !== 'all' ? <ProviderLogo id={t.id} size={20} /> : null}
              {t.label}
              <span
                style={{
                  minWidth: 18,
                  padding: '1px 6px',
                  borderRadius: 999,
                  fontSize: 11,
                  background: active ? ds.brand : ds.bgSubtle,
                  color: active ? ds.textOnBrand : ds.textMuted,
                }}
              >
                {t.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Conexiones */}
      <div style={{ ...panel, minHeight: 320 }}>
        {loading ? (
          <div style={{ fontSize: 13, color: ds.textMuted, padding: 20 }}>Cargando conexiones…</div>
        ) : visible.length ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 14 }}>
            {visible.map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => navigate(providerById(c.provider).path)}
                title={`Gestionar ${providerById(c.provider).name}`}
                className="kovo-integration-card"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                  padding: 10,
                  borderRadius: 12,
                  border: `1px solid ${ds.borderCard}`,
                  background: ds.bgCard,
                  cursor: 'pointer',
                  textAlign: 'left',
                  fontFamily: ds.font,
                }}
              >
                <ProviderLogo id={c.provider} size={60} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div
                    style={{
                      fontSize: 14,
                      fontWeight: 600,
                      color: ds.textPrimary,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {c.title}
                  </div>
                  <div
                    style={{
                      fontSize: 12,
                      color: ds.textMuted,
                      marginTop: 4,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {c.subtitle}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6, fontSize: 11, color: c.ok ? ds.successText : ds.warningText }}>
                    <span style={{ width: 7, height: 7, borderRadius: 999, background: 'currentColor' }} />
                    {c.statusLabel}
                  </div>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div style={{ textAlign: 'center', padding: '56px 20px', color: ds.textMuted }}>
            <div style={{ fontSize: 15, fontWeight: 600, color: ds.textPrimary, marginBottom: 6 }}>
              {cards.length ? 'No hay conexiones que coincidan' : 'Aún no tienes integraciones conectadas'}
            </div>
            <div style={{ fontSize: 13, marginBottom: 18 }}>
              {cards.length ? 'Prueba con otra búsqueda o pestaña.' : 'Conecta Shopify, Meta Ads, Pancake o Dropi para ver tus datos en Kovo.'}
            </div>
            {!cards.length && providers.length ? (
              <button type="button" style={primaryBtn} onClick={() => setModalOpen(true)}>
                <IconPlus size={14} /> Conectar
              </button>
            ) : null}
          </div>
        )}
      </div>

      {modalOpen ? (
        <AddConnectionModal
          providers={providers}
          connectedCount={counts}
          onClose={() => setModalOpen(false)}
          onPick={(p) => {
            setModalOpen(false);
            navigate(p.path);
          }}
        />
      ) : null}
    </>
  );
}
