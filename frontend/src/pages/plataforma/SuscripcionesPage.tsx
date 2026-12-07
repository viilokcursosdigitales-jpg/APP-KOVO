import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { apiFetch, clearApiGetCache } from '../../auth/api';
import { useAuth } from '../../auth/AuthContext';
import { PageHeader } from '../../design-system/PageHeader';
import { ds } from '../../design-system/ds';
import { buttonSt, card, inputSt, td, th } from '../../fisico/format';
import { Grid, Notice, Pill, Stat } from '../../fisico/ui';
import { getOrgLocale } from '../../utils/orgCurrency';

type Connection = {
  connected: boolean;
  status?: string;
  account_title?: string | null;
  last_error?: string | null;
  last_sync_at?: string | null;
};

type Membership = {
  id: string;
  status: string;
  product: string | null;
  plan_id: string | null;
  price: number | null;
  currency: string;
  period_days: number | null;
  created_at: string | null;
  current_period_end: string | null;
  canceled_at: string | null;
  cancel_at_period_end: boolean;
  cancellation_reason: string | null;
  customer_name: string | null;
  customer_email: string | null;
};

type Payload = {
  memberships: Membership[];
  summary: {
    total: number;
    active: number;
    trialing: number;
    past_due: number;
    canceling: number;
    canceled: number;
    mrr: number;
    currency: string;
    revenue_30d: number;
    payments_30d: number;
    failed_30d: number;
    canceled_30d: number;
  };
  synced_at: string;
};

/** Estados de Whop en español, con su color. */
const STATUS: Record<string, { label: string; tone: 'good' | 'warn' | 'bad' | 'info' | 'neutral' }> = {
  active: { label: 'Activa', tone: 'good' },
  trialing: { label: 'En prueba', tone: 'info' },
  past_due: { label: 'Pago fallido', tone: 'bad' },
  canceling: { label: 'Se cancela', tone: 'warn' },
  canceled: { label: 'Cancelada', tone: 'neutral' },
  expired: { label: 'Vencida', tone: 'neutral' },
  completed: { label: 'Terminada', tone: 'neutral' },
  unresolved: { label: 'En disputa', tone: 'bad' },
  scheduled: { label: 'Programada', tone: 'info' },
  paused: { label: 'Pausada', tone: 'warn' },
};
const statusOf = (s: string) => STATUS[s] || { label: s || '—', tone: 'neutral' as const };

const FILTERS: Array<{ id: string; label: string; match: (s: string) => boolean }> = [
  { id: 'all', label: 'Todas', match: () => true },
  { id: 'active', label: 'Activas', match: (s) => s === 'active' },
  { id: 'trialing', label: 'En prueba', match: (s) => s === 'trialing' },
  { id: 'past_due', label: 'Pago fallido', match: (s) => s === 'past_due' },
  { id: 'canceling', label: 'Se cancelan', match: (s) => s === 'canceling' },
  { id: 'ended', label: 'Canceladas', match: (s) => ['canceled', 'expired', 'completed'].includes(s) },
];

function periodLabel(days: number | null) {
  if (!days) return '';
  if (days <= 8) return '/semana';
  if (days <= 31) return '/mes';
  if (days <= 95) return '/3 meses';
  if (days <= 190) return '/6 meses';
  if (days <= 370) return '/año';
  return ` cada ${days} días`;
}

const moneyFormats = new Map<string, Intl.NumberFormat>();

/** Importe con su moneda (los formatos se guardan para no crearlos en cada fila). */
function money(v: number | null | undefined, currency = 'USD') {
  if (v == null || !Number.isFinite(v)) return '—';
  let f = moneyFormats.get(currency);
  if (!f) {
    try {
      f = new Intl.NumberFormat(getOrgLocale(), { style: 'currency', currency, maximumFractionDigits: 2 });
    } catch {
      f = new Intl.NumberFormat(getOrgLocale(), { maximumFractionDigits: 2 });
    }
    moneyFormats.set(currency, f);
  }
  return f.format(v);
}

const fmtDate = (s: string | null) =>
  s ? new Date(s).toLocaleDateString(getOrgLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

/** Conectar Whop: el cliente pega una clave de API de su cuenta de Whop. */
function ConnectWhop({ canManage, onDone, error: prevError }: { canManage: boolean; onDone: () => void; error?: string | null }) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await apiFetch('/api/whop-data/connection', { method: 'POST', body: JSON.stringify({ api_key: key.trim() }) });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(j.error || 'No se pudo conectar Whop');
      setKey('');
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ ...card, maxWidth: 680 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
        <img src="/integraciones/whop.svg" alt="" width={40} height={40} style={{ borderRadius: 9 }} />
        <div>
          <div style={{ fontSize: 16, fontWeight: 700, color: ds.textPrimary }}>Conecta tu cuenta de Whop</div>
          <div style={{ fontSize: 13, color: ds.textSecondary }}>
            KOVO lee tus suscripciones y pagos en automático. Solo lectura: no cambia nada en Whop.
          </div>
        </div>
      </div>
      {prevError ? <Notice tone="bad">{prevError}</Notice> : null}
      <ol style={{ margin: '4px 0 14px', paddingLeft: 20, fontSize: 13, color: ds.textSecondary, lineHeight: 1.7 }}>
        <li>En Whop, entra en tu empresa y abre <strong>Desarrollador</strong> (o Configuración) › <strong>Claves de API</strong>.</li>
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
          <button type="submit" style={buttonSt(true)} disabled={busy || key.trim().length < 20}>
            {busy ? 'Comprobando…' : 'Conectar Whop'}
          </button>
        </form>
      ) : (
        <Notice tone="info">Pídele al propietario o a un administrador de la empresa que conecte Whop.</Notice>
      )}
      {error ? <p style={{ margin: '10px 0 0', fontSize: 13, color: ds.dangerText }}>{error}</p> : null}
    </div>
  );
}

/** Suscripciones e ingresos (modelo Plataformas): todo lo que viene de Whop, en automático. */
export default function SuscripcionesPage() {
  const { roleTier } = useAuth();
  const canManage = roleTier === 'owner' || roleTier === 'admin';
  const [conn, setConn] = useState<Connection | null>(null);
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');

  const loadData = useCallback(async (refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const r = await apiFetch(`/api/whop-data/subscriptions${refresh ? '?refresh=1' : ''}`);
      const j = (await r.json().catch(() => ({}))) as Payload & { error?: string };
      if (!r.ok) throw new Error(j.error || 'No se pudieron leer las suscripciones de Whop');
      setData(j);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadConn = useCallback(async () => {
    clearApiGetCache('/api/whop-data');
    try {
      const r = await apiFetch(`/api/whop-data/connection?_=${Date.now()}`);
      const j = (await r.json().catch(() => ({ connected: false }))) as Connection;
      setConn(j);
      if (j.connected) void loadData();
    } catch {
      setConn({ connected: false });
    }
  }, [loadData]);

  useEffect(() => {
    void loadConn();
  }, [loadConn]);

  const disconnect = async () => {
    if (!window.confirm('¿Desconectar Whop? Dejarás de ver tus suscripciones aquí hasta que lo vuelvas a conectar.')) return;
    await apiFetch('/api/whop-data/connection', { method: 'DELETE' });
    setData(null);
    void loadConn();
  };

  const rows = useMemo(() => {
    if (!data) return [];
    const f = FILTERS.find((x) => x.id === filter) || FILTERS[0];
    const q = query.trim().toLowerCase();
    return data.memberships.filter(
      (m) =>
        f.match(m.status) &&
        (!q || [m.customer_name, m.customer_email, m.product, m.id].some((v) => v && v.toLowerCase().includes(q))),
    );
  }, [data, filter, query]);

  const s = data?.summary;
  const cur = s?.currency || 'USD';

  return (
    <div>
      <PageHeader
        title="Suscripciones e ingresos"
        subtitle={
          conn?.connected
            ? `Tus suscripciones de Whop${conn.account_title ? ` (${conn.account_title})` : ''}, en automático.`
            : 'Ingreso recurrente de tu app, plan por plan.'
        }
        right={
          conn?.connected ? (
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" style={buttonSt(false)} onClick={() => void loadData(true)} disabled={loading}>
                {loading ? 'Actualizando…' : 'Actualizar'}
              </button>
              {canManage ? (
                <button type="button" style={{ ...buttonSt(false), color: ds.dangerText }} onClick={() => void disconnect()}>
                  Desconectar
                </button>
              ) : null}
            </div>
          ) : null
        }
      />

      {conn == null ? (
        <p style={{ fontSize: 13, color: ds.textMuted }}>Cargando…</p>
      ) : !conn.connected || conn.status === 'reauth' ? (
        <ConnectWhop
          canManage={canManage}
          onDone={() => void loadConn()}
          error={conn.status === 'reauth' ? conn.last_error || 'Whop rechazó la clave guardada: vuelve a conectarlo.' : null}
        />
      ) : (
        <>
          {error ? <Notice tone="bad">{error}</Notice> : null}
          {!data && loading ? <p style={{ fontSize: 13, color: ds.textMuted }}>Leyendo tus suscripciones de Whop…</p> : null}
          {s ? (
            <>
              <Grid min={170}>
                <Stat label="Ingreso mensual recurrente" value={money(s.mrr, cur)} hint="Suscripciones activas y con pago pendiente, llevadas a 1 mes." />
                <Stat label="Activas" value={s.active} tone="good" />
                <Stat label="En prueba" value={s.trialing} />
                <Stat label="Pago fallido" value={s.past_due} tone={s.past_due ? 'bad' : null} />
                <Stat label="Cobrado (30 días)" value={money(s.revenue_30d, cur)} hint={`${s.payments_30d} pagos`} />
                <Stat
                  label="Cancelaciones (30 días)"
                  value={s.canceled_30d}
                  hint={s.canceling ? `${s.canceling} más se cancelan al final de su periodo` : undefined}
                />
              </Grid>

              <div style={{ ...card, marginTop: 14 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
                  {FILTERS.map((f) => {
                    const n = data!.memberships.filter((m) => f.match(m.status)).length;
                    const active = f.id === filter;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setFilter(f.id)}
                        style={{
                          padding: '6px 12px',
                          borderRadius: 999,
                          border: `1px solid ${active ? ds.brand : ds.borderCard}`,
                          background: active ? ds.brandBg : ds.bgCard,
                          color: active ? ds.brand : ds.textPrimary,
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        {f.label} · {n}
                      </button>
                    );
                  })}
                  <input
                    style={{ ...inputSt, width: 240, marginLeft: 'auto' }}
                    placeholder="Buscar cliente, correo o producto"
                    aria-label="Buscar suscripción"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                    <thead>
                      <tr>
                        <th style={th}>Cliente</th>
                        <th style={th}>Producto</th>
                        <th style={th}>Precio</th>
                        <th style={th}>Estado</th>
                        <th style={th}>Desde</th>
                        <th style={th}>Próximo cobro / fin</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((m) => {
                        const st = statusOf(m.status);
                        const ended = ['canceled', 'expired', 'completed'].includes(m.status);
                        return (
                          <tr key={m.id}>
                            <td style={td}>
                              <div style={{ fontWeight: 600, color: ds.textPrimary }}>{m.customer_name || 'Cliente de Whop'}</div>
                              <div style={{ fontSize: 12, color: ds.textMuted }}>{m.customer_email || m.id}</div>
                            </td>
                            <td style={td}>{m.product || '—'}</td>
                            <td style={{ ...td, whiteSpace: 'nowrap' }}>
                              {m.price != null ? `${money(m.price, m.currency)}${periodLabel(m.period_days)}` : '—'}
                            </td>
                            <td style={td}>
                              <Pill tone={st.tone}>{st.label}</Pill>
                            </td>
                            <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(m.created_at)}</td>
                            <td style={{ ...td, whiteSpace: 'nowrap' }}>
                              {ended ? `Terminó ${fmtDate(m.canceled_at || m.current_period_end)}` : fmtDate(m.current_period_end)}
                            </td>
                          </tr>
                        );
                      })}
                      {!rows.length ? (
                        <tr>
                          <td style={{ ...td, color: ds.textMuted }} colSpan={6}>
                            {data!.memberships.length ? 'Ninguna suscripción coincide con el filtro.' : 'Todavía no hay suscripciones en tu Whop.'}
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
                <div style={{ marginTop: 10, fontSize: 12, color: ds.textMuted }}>
                  Actualizado {new Date(data!.synced_at).toLocaleString(getOrgLocale(), { dateStyle: 'medium', timeStyle: 'short' })} ·{' '}
                  {s.total} suscripciones en total
                </div>
              </div>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
